"""Regras do treino que não dependem da rota: fechamento automático, horários vindos do
aparelho, validação da série e edição da lista de exercícios do dia."""

import uuid
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from models.enums import TipoExercicio
from models.ficha import Ficha
from models.item_ficha import ItemFicha
from models.item_treino import ItemTreino
from models.serie import Serie
from models.sessao_treino import SessaoTreino
from schemas.ficha import DESCANSO_PADRAO
from schemas.treino import ItemTreinoIn, QuedaIn
from utils.config import settings
from utils.itens_ficha import exercicios_visiveis, validar_grupos

# --- Fechamento automático ---


def prazo_abandono() -> timedelta:
    return timedelta(hours=settings.TREINO_ABANDONADO_HORAS)


def _ultima_atividade():
    """Expressão SQL: horário da última série ou, sem nenhuma, o início do treino."""
    ultima = (
        select(func.max(Serie.concluida_em))
        .where(Serie.id_sessao_treino == SessaoTreino.id_sessao_treino)
        .correlate(SessaoTreino)
        .scalar_subquery()
    )
    # greatest ignora nulos no Postgres.
    return func.greatest(SessaoTreino.iniciada_em, ultima)


def abandonado(agora: datetime):
    return _ultima_atividade() < agora - prazo_abandono()


async def fechar_abandonados(
    db: AsyncSession, agora: datetime, id_usuario: uuid.UUID | None = None
) -> int:
    """Fecha os treinos esquecidos abertos, com o horário da última série. Não faz commit."""
    comando = (
        update(SessaoTreino)
        .where(SessaoTreino.finalizada_em.is_(None), abandonado(agora))
        .values(finalizada_em=_ultima_atividade())
        .execution_options(synchronize_session=False)
    )
    if id_usuario is not None:
        comando = comando.where(SessaoTreino.id_usuario == id_usuario)
    return (await db.execute(comando)).rowcount


# --- Horários do aparelho ---


def sem_futuro(momento: datetime | None) -> datetime:
    """Horário do aparelho, ou o do servidor se faltar ou estiver no futuro (relógio
    adiantado): recusar faria a pessoa perder o que registrou."""
    agora = datetime.now(timezone.utc)
    return agora if momento is None else min(momento, agora)


def encaixar_serie(treino: SessaoTreino, concluida_em: datetime | None) -> datetime:
    """Horário da série dentro do treino. Se o treino já foi fechado, uma série feita logo
    depois (registro offline que chegou atrasado) estende o fim; uma acrescentada muito
    depois (a pessoa lembrou no dia seguinte) fica no horário do fim."""
    if concluida_em is None and treino.finalizada_em is not None:
        return treino.finalizada_em

    momento = max(sem_futuro(concluida_em), treino.iniciada_em)
    if treino.finalizada_em is not None and momento > treino.finalizada_em:
        if momento - treino.finalizada_em > prazo_abandono():
            return treino.finalizada_em
        treino.finalizada_em = momento
    return momento


# --- Série ---


def validar_serie(tipo: TipoExercicio, carga, repeticoes, duracao_s, quedas: list[QuedaIn]) -> None:
    """O que cada tipo de exercício exige (o banco não enxerga o tipo)."""

    def recusar(mensagem: str):
        raise HTTPException(status_code=422, detail=mensagem)

    if tipo is TipoExercicio.TEMPO:
        if repeticoes is not None or quedas:
            recusar("Exercício de tempo usa duração, não repetições nem quedas.")
        if duracao_s is None:
            recusar("Informe a duração da série.")
        return

    if duracao_s is not None:
        recusar("Este exercício usa repetições, não duração.")
    if repeticoes is None:
        recusar("Informe as repetições da série.")
    if tipo is TipoExercicio.CARGA_REPETICOES and (carga is None or any(q.carga is None for q in quedas)):
        recusar("Informe a carga da série e de cada queda (zero, se não houver).")


# --- Lista de exercícios do dia ---


def copiar_itens(ficha: Ficha) -> list[ItemTreino]:
    return [
        ItemTreino(
            id_exercicio=i.id_exercicio,
            id_item_ficha=i.id_item_ficha,
            ordem=i.ordem,
            descanso_s=ficha.descanso_padrao_s if i.descanso_s is None else i.descanso_s,
            grupo=i.grupo,
            observacao=i.observacao,
        )
        for i in ficha.itens
    ]


def _erro(posicao: int, mensagem: str) -> HTTPException:
    return HTTPException(status_code=422, detail=f"Exercício {posicao} do treino: {mensagem}")


async def aplicar_itens_treino(
    db: AsyncSession, treino: SessaoTreino, dados: list[ItemTreinoIn], id_usuario: uuid.UUID
) -> None:
    """Aplica a lista completa no treino (que precisa vir com os itens carregados), no mesmo
    esquema do PUT da ficha. A diferença: aqui dá para trocar o exercício de um item, porque
    as séries já feitas apontam para o exercício, não para o item. Não faz commit."""
    ids = [d.id_item_treino for d in dados if d.id_item_treino is not None]
    if len(ids) != len(set(ids)):
        raise HTTPException(status_code=422, detail="O mesmo item aparece duas vezes na lista.")
    validar_grupos([d.grupo for d in dados])

    exercicios = await exercicios_visiveis(db, {d.id_exercicio for d in dados}, id_usuario)
    atuais = {i.id_item_treino: i for i in treino.itens}

    # Um id desconhecido é de item novo, criado no aparelho, desde que não exista em outro treino.
    if desconhecidos := set(ids) - atuais.keys():
        em_outro = await db.scalar(
            select(ItemTreino.id_item_treino).where(ItemTreino.id_item_treino.in_(desconhecidos)).limit(1)
        )
        if em_outro is not None:
            raise HTTPException(status_code=422, detail="Há um item que não pertence a este treino.")

    # Só itens da ficha deste treino; os de outra (ou já apagados) perdem a ligação com as metas.
    da_ficha = {}
    padrao = DESCANSO_PADRAO
    if treino.id_ficha is not None:
        padrao = await db.scalar(select(Ficha.descanso_padrao_s).where(Ficha.id_ficha == treino.id_ficha))
        consulta = select(ItemFicha).where(ItemFicha.id_ficha == treino.id_ficha)
        da_ficha = {i.id_item_ficha: i for i in await db.scalars(consulta)}
    tipos_ficha = {
        e.id_exercicio: e.tipo
        for e in (
            await exercicios_visiveis(db, {i.id_exercicio for i in da_ficha.values()}, id_usuario)
        ).values()
    }

    novos = []
    for posicao, dado in enumerate(dados, start=1):
        exercicio = exercicios.get(dado.id_exercicio)
        if exercicio is None:
            raise _erro(posicao, "exercício não encontrado.")

        item = atuais.get(dado.id_item_treino)
        if exercicio.arquivado and (item is None or item.id_exercicio != exercicio.id_exercicio):
            raise _erro(posicao, "exercício arquivado não pode ser adicionado.")
        if item is None:
            item = ItemTreino(
                id_item_treino=dado.id_item_treino or uuid.uuid4(),
                id_item_ficha=dado.id_item_ficha if dado.id_item_ficha in da_ficha else None,
            )

        # As metas da ficha (repetições ou duração) precisam servir para o substituto.
        origem = da_ficha.get(item.id_item_ficha)
        if origem is not None and tipos_ficha[origem.id_exercicio] is not exercicio.tipo:
            raise _erro(posicao, "o substituto precisa ter o mesmo tipo de registro do original.")

        item.id_exercicio = exercicio.id_exercicio
        item.ordem = posicao
        item.descanso_s = padrao if dado.descanso_s is None else dado.descanso_s
        item.grupo = dado.grupo
        item.observacao = dado.observacao or None
        novos.append(item)

    treino.itens = novos
