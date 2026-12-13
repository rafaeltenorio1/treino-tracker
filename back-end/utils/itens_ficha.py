"""Aplica a lista completa de itens de uma ficha (PUT /fichas/{id}/itens e POST /fichas).

A lista recebida é a verdade: itens e séries com `id` são atualizados, os sem `id` são
criados e os que sumiram são apagados. A posição na lista define a ordem. Manter os `id`
preserva o vínculo das séries já feitas com a meta que cumpriam.
"""

import uuid
from collections import Counter

from fastapi import HTTPException
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from models.enums import TipoExercicio, TipoSerie
from models.exercicio import Exercicio
from models.ficha import Ficha
from models.item_ficha import ItemFicha
from models.serie_planejada import SeriePlanejada
from models.usuario import Usuario
from schemas.ficha import ItemFichaIn, SeriePlanejadaIn


def _erro(posicao: int, mensagem: str) -> HTTPException:
    # A posição (1, 2, 3...) deixa o front apontar qual exercício da lista tem problema.
    return HTTPException(status_code=422, detail=f"Exercício {posicao} da ficha: {mensagem}")


def _validar_meta(serie: SeriePlanejadaIn, tipo: TipoExercicio, posicao: int) -> None:
    """A combinação de meta que o tipo do exercício exige (o banco não enxerga o tipo)."""
    if tipo is TipoExercicio.TEMPO:
        if serie.repeticoes is not None:
            raise _erro(posicao, "exercício de tempo usa duração, não repetições.")
        if serie.duracao_s is None and serie.tipo is not TipoSerie.ATE_FALHA:
            raise _erro(posicao, "informe a duração de cada série.")
    else:
        if serie.duracao_s is not None:
            raise _erro(posicao, "este exercício usa repetições, não duração.")
        if serie.repeticoes is None and serie.tipo is not TipoSerie.ATE_FALHA:
            raise _erro(posicao, "informe as repetições de cada série.")


def _aplicar_series(item: ItemFicha, dados: list[SeriePlanejadaIn], tipo: TipoExercicio, posicao: int) -> None:
    atuais = {s.id_serie_planejada: s for s in item.series}
    novas = []
    for ordem, dado in enumerate(dados, start=1):
        _validar_meta(dado, tipo, posicao)
        if dado.id_serie_planejada is not None:
            serie = atuais.pop(dado.id_serie_planejada, None)
            if serie is None:
                raise _erro(posicao, "série planejada que não pertence a este exercício.")
        else:
            serie = SeriePlanejada()
        serie.ordem = ordem
        serie.tipo = dado.tipo
        serie.repeticoes = dado.repeticoes
        serie.repeticoes_max = dado.repeticoes_max
        serie.duracao_s = dado.duracao_s
        serie.extras = dado.extras
        novas.append(serie)
    # As que sumiram da lista são apagadas (delete-orphan); as séries já feitas que
    # apontavam para elas ficam com id_serie_planejada nulo (ON DELETE SET NULL).
    item.series = novas


def validar_grupos(grupos: list[int | None]) -> None:
    tamanhos = Counter(g for g in grupos if g is not None)
    if any(qtd < 2 for qtd in tamanhos.values()):
        raise HTTPException(status_code=422, detail="Um bi-set precisa de pelo menos dois exercícios.")


async def exercicios_visiveis(
    db: AsyncSession, ids: set[uuid.UUID], id_usuario: uuid.UUID
) -> dict[uuid.UUID, Exercicio]:
    """Dos ids pedidos, só os que a pessoa enxerga: o catálogo e os próprios."""
    consulta = select(Exercicio).where(
        Exercicio.id_exercicio.in_(ids),
        or_(Exercicio.id_usuario.is_(None), Exercicio.id_usuario == id_usuario),
    )
    return {e.id_exercicio: e for e in await db.scalars(consulta)}


async def aplicar_itens(db: AsyncSession, ficha: Ficha, dados: list[ItemFichaIn], usuario: Usuario) -> None:
    """Valida e aplica a lista na ficha, que precisa vir com itens e séries carregados.
    Não faz commit: se um item for recusado no meio do caminho, a exceção interrompe a
    rota antes do commit e nada do que foi alterado na sessão chega ao banco."""
    ids_itens = [d.id_item_ficha for d in dados if d.id_item_ficha is not None]
    if len(ids_itens) != len(set(ids_itens)):
        raise HTTPException(status_code=422, detail="O mesmo item aparece duas vezes na lista.")

    validar_grupos([d.grupo for d in dados])

    exercicios = await exercicios_visiveis(db, {d.id_exercicio for d in dados}, usuario.id_usuario)

    atuais = {i.id_item_ficha: i for i in ficha.itens}
    novos = []
    for posicao, dado in enumerate(dados, start=1):
        exercicio = exercicios.get(dado.id_exercicio)
        if exercicio is None:
            raise _erro(posicao, "exercício não encontrado.")

        if dado.id_item_ficha is not None:
            item = atuais.pop(dado.id_item_ficha, None)
            if item is None:
                raise _erro(posicao, "item que não pertence a esta ficha.")
            if item.id_exercicio != exercicio.id_exercicio:
                # Trocar o exercício de um item ligaria séries já feitas a outro exercício.
                raise _erro(posicao, "para trocar o exercício, remova o item e adicione outro.")
        else:
            if exercicio.arquivado:
                raise _erro(posicao, "exercício arquivado não pode ser adicionado.")
            item = ItemFicha(id_exercicio=exercicio.id_exercicio, series=[])
            item.exercicio = exercicio

        item.ordem = posicao
        item.descanso_s = dado.descanso_s
        item.grupo = dado.grupo
        item.observacao = dado.observacao or None
        _aplicar_series(item, dado.series, exercicio.tipo, posicao)
        novos.append(item)

    # Os itens que sumiram da lista são apagados, com as séries planejadas deles.
    ficha.itens = novos
