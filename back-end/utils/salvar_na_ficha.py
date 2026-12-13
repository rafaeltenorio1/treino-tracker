"""Leva para a ficha uma mudança feita na lista de um treino ("nos próximos também").

Só vai para a ficha o que mudou neste pedido. O que a pessoa já tinha mudado "só hoje"
(um exercício trocado porque o aparelho estava ocupado, por exemplo) continua só no treino.
"""

import uuid
from collections import Counter
from typing import NamedTuple

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from models.enums import TipoExercicio
from models.exercicio import Exercicio
from models.ficha import Ficha
from models.item_ficha import ItemFicha
from models.item_treino import ItemTreino
from models.serie_planejada import SeriePlanejada
from models.sessao_treino import SessaoTreino
from schemas.ficha import MAXIMO_ITENS


class ItemAntes(NamedTuple):
    """Como o item do treino estava antes do pedido."""

    id_exercicio: uuid.UUID
    id_item_ficha: uuid.UUID | None
    descanso_s: int
    grupo: int | None
    observacao: str | None


def fotografar(treino: SessaoTreino) -> dict[uuid.UUID, ItemAntes]:
    return {
        i.id_item_treino: ItemAntes(i.id_exercicio, i.id_item_ficha, i.descanso_s, i.grupo, i.observacao)
        for i in treino.itens
    }


def _metas_padrao(tipo: TipoExercicio) -> list[SeriePlanejada]:
    """3 × 10 (ou 3 × 30 s): um exercício acrescentado durante o treino não tem metas."""
    meta = {"duracao_s": 30} if tipo is TipoExercicio.TEMPO else {"repeticoes": 10}
    return [SeriePlanejada(ordem=ordem, **meta) for ordem in (1, 2, 3)]


def _copiar_metas(series: list[SeriePlanejada]) -> list[SeriePlanejada]:
    return [
        SeriePlanejada(
            ordem=s.ordem,
            tipo=s.tipo,
            repeticoes=s.repeticoes,
            repeticoes_max=s.repeticoes_max,
            duracao_s=s.duracao_s,
            extras=s.extras,
        )
        for s in series
    ]


def _descanso(
    ficha: Ficha, item: ItemTreino, anterior: ItemAntes | None, origem: ItemFicha | None
) -> int | None:
    """O descanso que vai para a ficha. No treino ele é sempre um número; na ficha, nulo
    significa "segue o padrão", e isso não pode se perder quando a pessoa não mexeu no tempo."""
    if origem is not None:
        na_ficha = ficha.descanso_padrao_s if origem.descanso_s is None else origem.descanso_s
        if item.descanso_s == (anterior.descanso_s if anterior else na_ficha):
            return origem.descanso_s
    return None if item.descanso_s == ficha.descanso_padrao_s else item.descanso_s


def _novo_item(item: ItemTreino, descanso_s: int | None, series: list[SeriePlanejada]) -> ItemFicha:
    return ItemFicha(
        id_item_ficha=uuid.uuid4(),
        id_exercicio=item.id_exercicio,
        descanso_s=descanso_s,
        grupo=item.grupo,
        observacao=item.observacao,
        series=series,
    )


def _encaixar(base: list[ItemFicha], referencia: list[ItemFicha]) -> list[ItemFicha]:
    """Acrescenta à `base` o que só existe na `referencia`, cada um logo depois do item que
    o antecede nela."""
    resultado = list(base)
    anterior = None
    for item in referencia:
        if item not in resultado:
            resultado.insert(0 if anterior is None else resultado.index(anterior) + 1, item)
        anterior = item
    return resultado


async def salvar_na_ficha(
    db: AsyncSession, treino: SessaoTreino, antes: dict[uuid.UUID, ItemAntes]
) -> None:
    """`antes` é a fotografia da lista, tirada antes de aplicar o pedido. Não faz commit."""
    if treino.id_ficha is None:
        raise HTTPException(status_code=422, detail="Este treino não está ligado a uma ficha.")
    ficha = await db.scalar(
        select(Ficha)
        .where(Ficha.id_ficha == treino.id_ficha)
        .options(selectinload(Ficha.itens).selectinload(ItemFicha.series))
        .with_for_update(of=Ficha)
        .execution_options(populate_existing=True)
    )
    da_ficha = {i.id_item_ficha: i for i in ficha.itens}

    # Saiu da lista neste pedido: sai da ficha.
    ligados = {i.id_item_ficha for i in treino.itens}
    removidos = {a.id_item_ficha for a in antes.values()} - ligados
    # Cada item da ficha e o que fica no lugar dele (ele mesmo ou o substituto).
    destino = {id_: item for id_, item in da_ficha.items() if id_ not in removidos}

    tipos = dict(
        (
            await db.execute(
                select(Exercicio.id_exercicio, Exercicio.tipo).where(
                    Exercicio.id_exercicio.in_({i.id_exercicio for i in treino.itens})
                )
            )
        ).all()
    )

    na_ordem_do_treino: list[ItemFicha] = []
    usados = set()
    for item in treino.itens:
        anterior = antes.get(item.id_item_treino)
        origem = da_ficha.get(item.id_item_ficha)
        if origem is None or origem.id_item_ficha in usados:
            if anterior is not None:
                continue  # acrescentado antes, "só hoje"
            descanso_s = _descanso(ficha, item, None, None)
            novo = _novo_item(item, descanso_s, _metas_padrao(tipos[item.id_exercicio]))
            item.id_item_ficha = novo.id_item_ficha
            na_ordem_do_treino.append(novo)
            continue
        usados.add(origem.id_item_ficha)
        descanso_s = _descanso(ficha, item, anterior, origem)

        trocou = anterior is None or anterior.id_exercicio != item.id_exercicio
        if trocou and origem.id_exercicio != item.id_exercicio:
            # Item novo com as mesmas metas, em vez de trocar o exercício do antigo: as séries
            # de outros dias apontam para as metas antigas e são do exercício antigo.
            alvo = _novo_item(item, descanso_s, _copiar_metas(origem.series))
            destino[origem.id_item_ficha] = alvo
            item.id_item_ficha = alvo.id_item_ficha
        else:
            alvo = origem
            alvo.descanso_s = descanso_s
            for campo in ("grupo", "observacao"):
                if anterior is None or getattr(anterior, campo) != getattr(item, campo):
                    setattr(alvo, campo, getattr(item, campo))
        na_ordem_do_treino.append(alvo)

    na_ordem_da_ficha = [destino[i.id_item_ficha] for i in ficha.itens if i.id_item_ficha in destino]

    # A ordem do treino só vai para a ficha se foi mudada neste pedido.
    atuais = [i.id_item_treino for i in treino.itens]
    reordenou = [i for i in antes if i in atuais] != [i for i in atuais if i in antes]
    if reordenou:
        itens = _encaixar(na_ordem_do_treino, na_ordem_da_ficha)
    else:
        itens = _encaixar(na_ordem_da_ficha, na_ordem_do_treino)
    if len(itens) > MAXIMO_ITENS:
        raise HTTPException(status_code=422, detail=f"A ficha passaria de {MAXIMO_ITENS} exercícios.")

    tamanhos = Counter(i.grupo for i in itens)
    for ordem, item in enumerate(itens, start=1):
        item.ordem = ordem
        if tamanhos[item.grupo] < 2:
            item.grupo = None  # o par do bi-set saiu
    ficha.itens = itens
    ficha.atualizado_em = func.now()
