import uuid
from datetime import date, datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlalchemy import delete, func, select, tuple_
from sqlalchemy.dialects.postgresql import distinct_on
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from database import get_db
from models.exercicio import Exercicio
from models.ficha import Ficha
from models.item_ficha import ItemFicha
from models.item_treino import ItemTreino
from models.serie import Serie
from models.serie_planejada import SeriePlanejada
from models.serie_queda import SerieQueda
from models.sessao_treino import SessaoTreino
from models.usuario import Usuario
from schemas.ficha import MAXIMO_ITENS, TIPOS_COM_EXTRAS
from schemas.historico import TreinoResumoOut
from schemas.treino import (
    ItensTreinoIn,
    QuedaIn,
    SerieCreate,
    SerieFeitaOut,
    SerieOut,
    SerieUpdate,
    TreinoCreate,
    TreinoOut,
    TreinoUpdate,
    UltimaVezOut,
)
from utils.auth import get_usuario_atual
from utils.csrf import verificar_csrf, verificar_origem
from utils.historico import VOLUME, feitos_por, no_periodo
from utils.itens_ficha import exercicios_visiveis
from utils.recordes import calcular_recordes
from utils.salvar_na_ficha import fotografar, salvar_na_ficha
from utils.treinos import (
    abandonado,
    aplicar_itens_treino,
    copiar_itens,
    encaixar_serie,
    fechar_abandonados,
    sem_futuro,
    validar_serie,
)

router = APIRouter(
    prefix="/treinos",
    tags=["treinos"],
    dependencies=[Depends(verificar_origem), Depends(verificar_csrf)],
)

NAO_ENCONTRADO = HTTPException(status_code=404, detail="Treino não encontrado.")
SERIE_NAO_ENCONTRADA = HTTPException(status_code=404, detail="Série não encontrada.")
# O front busca o treino aberto em GET /treinos/em-andamento e pergunta o que fazer.
JA_EM_ANDAMENTO = HTTPException(status_code=409, detail="Já existe um treino em andamento.")

CARREGAR_TUDO = (
    selectinload(SessaoTreino.itens).options(
        selectinload(ItemTreino.exercicio),
        selectinload(ItemTreino.item_ficha).selectinload(ItemFicha.series),
    ),
    selectinload(SessaoTreino.series).selectinload(Serie.exercicio),
)


def _do_usuario(id_sessao_treino: uuid.UUID, id_usuario: uuid.UUID):
    return (SessaoTreino.id_sessao_treino == id_sessao_treino, SessaoTreino.id_usuario == id_usuario)


async def _montar(db: AsyncSession, id_usuario: uuid.UUID, *filtros) -> TreinoOut | None:
    """O treino completo, com os recordes de cada série."""
    treino = await db.scalar(
        select(SessaoTreino)
        .where(SessaoTreino.id_usuario == id_usuario, *filtros)
        .options(*CARREGAR_TUDO)
        # Recarrega do banco mesmo se o objeto já estiver na sessão.
        .execution_options(populate_existing=True)
    )
    if treino is None:
        return None
    saida = TreinoOut.model_validate(treino)
    if saida.series:
        recordes = await calcular_recordes(db, id_usuario, {s.id_exercicio for s in saida.series})
        for serie in saida.series:
            serie.recordes = recordes.get(serie.id_serie, [])
    return saida


async def _montar_por_id(db: AsyncSession, id_usuario: uuid.UUID, id_sessao_treino: uuid.UUID) -> TreinoOut:
    treino = await _montar(db, id_usuario, SessaoTreino.id_sessao_treino == id_sessao_treino)
    if treino is None:
        raise NAO_ENCONTRADO
    return treino


async def _montar_serie(db: AsyncSession, id_usuario: uuid.UUID, id_serie: uuid.UUID) -> SerieOut:
    serie = await db.scalar(
        select(Serie)
        .where(Serie.id_serie == id_serie)
        .options(selectinload(Serie.exercicio))
        .execution_options(populate_existing=True)
    )
    saida = SerieOut.model_validate(serie)
    recordes = await calcular_recordes(db, id_usuario, {serie.id_exercicio})
    saida.recordes = recordes.get(id_serie, [])
    return saida


async def _travar(
    db: AsyncSession, id_sessao_treino: uuid.UUID, id_usuario: uuid.UUID, *opcoes
) -> SessaoTreino:
    """Busca o treino travando a linha até o commit: alterações simultâneas no mesmo treino
    (reenvio em paralelo, duas abas) esperam uma pela outra."""
    treino = await db.scalar(
        select(SessaoTreino)
        .where(*_do_usuario(id_sessao_treino, id_usuario))
        .options(*opcoes)
        .with_for_update(of=SessaoTreino)
        .execution_options(populate_existing=True)
    )
    if treino is None:
        raise NAO_ENCONTRADO
    return treino


async def _travar_serie(db: AsyncSession, treino: SessaoTreino, id_serie: uuid.UUID) -> Serie:
    """A série, com o treino já travado."""
    serie = await db.scalar(
        select(Serie)
        .where(Serie.id_serie == id_serie, Serie.id_sessao_treino == treino.id_sessao_treino)
        .options(selectinload(Serie.exercicio))
    )
    if serie is None:
        raise SERIE_NAO_ENCONTRADA
    return serie


def _quedas(dados: list[QuedaIn]) -> list[SerieQueda]:
    return [
        SerieQueda(ordem=ordem, carga=q.carga, repeticoes=q.repeticoes)
        for ordem, q in enumerate(dados, start=1)
    ]


# --- Treino ---


@router.post("", status_code=201, response_model=TreinoOut)
async def iniciar(
    dados: TreinoCreate,
    response: Response,
    usuario: Usuario = Depends(get_usuario_atual),
    db: AsyncSession = Depends(get_db),
):
    """Inicia o treino copiando os exercícios da ficha. Reenviar o mesmo id devolve o treino
    que já existe (200), sem alterá-lo."""
    # Guardado à parte: depois de um rollback, ler usuario.id_usuario exigiria nova consulta.
    id_usuario = usuario.id_usuario
    id_treino = dados.id_sessao_treino or uuid.uuid4()

    async def existente() -> TreinoOut | None:
        dono = await db.scalar(
            select(SessaoTreino.id_usuario).where(SessaoTreino.id_sessao_treino == id_treino)
        )
        if dono is None:
            return None
        if dono != id_usuario:
            raise NAO_ENCONTRADO
        response.status_code = 200
        return await _montar_por_id(db, id_usuario, id_treino)

    if repetido := await existente():
        return repetido

    await fechar_abandonados(db, datetime.now(timezone.utc), id_usuario)

    ficha = None
    if dados.id_ficha is not None:
        # Ficha apagada antes de o registro offline chegar: o treino entra sem o vínculo.
        ficha = await db.scalar(
            select(Ficha)
            .where(Ficha.id_ficha == dados.id_ficha, Ficha.id_usuario == id_usuario)
            .options(selectinload(Ficha.itens))
        )
    db.add(
        SessaoTreino(
            id_sessao_treino=id_treino,
            id_usuario=id_usuario,
            id_ficha=ficha.id_ficha if ficha else None,
            nome=ficha.nome if ficha else dados.nome or "Treino livre",
            iniciada_em=sem_futuro(dados.iniciada_em),
            itens=copiar_itens(ficha.itens) if ficha else [],
        )
    )
    try:
        await db.commit()
    except IntegrityError:
        # O índice único (um treino aberto por pessoa) barrou, ou o mesmo id chegou duas
        # vezes ao mesmo tempo.
        await db.rollback()
        if repetido := await existente():
            return repetido
        raise JA_EM_ANDAMENTO
    return await _montar_por_id(db, id_usuario, id_treino)


@router.get("", response_model=list[TreinoResumoOut])
async def listar(
    inicio: date | None = Query(default=None, description="Dia do treino, no fuso da pessoa."),
    fim: date | None = Query(default=None),
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    usuario: Usuario = Depends(get_usuario_atual),
    db: AsyncSession = Depends(get_db),
):
    """Os treinos finalizados, do mais novo para o mais antigo. Os vazios ficam de fora."""
    consulta = (
        select(
            SessaoTreino,
            func.count(Serie.id_exercicio.distinct()),
            func.count(Serie.id_serie),
            func.sum(VOLUME),
        )
        .join(Serie, Serie.id_sessao_treino == SessaoTreino.id_sessao_treino)
        .join(Exercicio, Exercicio.id_exercicio == Serie.id_exercicio)
        .where(feitos_por(usuario), no_periodo(usuario, inicio, fim))
        .group_by(SessaoTreino.id_sessao_treino)
        .order_by(SessaoTreino.iniciada_em.desc(), SessaoTreino.id_sessao_treino)
        .limit(limit)
        .offset(offset)
    )
    return [
        TreinoResumoOut(
            id_sessao_treino=treino.id_sessao_treino,
            id_ficha=treino.id_ficha,
            nome=treino.nome,
            iniciada_em=treino.iniciada_em,
            finalizada_em=treino.finalizada_em,
            quantidade_exercicios=exercicios,
            quantidade_series=series,
            volume=volume,
        )
        for treino, exercicios, series, volume in (await db.execute(consulta)).all()
    ]


# Antes de /{id_sessao_treino}: senão estes caminhos seriam lidos como um id.
@router.get("/em-andamento", response_model=TreinoOut | None)
async def em_andamento(
    usuario: Usuario = Depends(get_usuario_atual),
    db: AsyncSession = Depends(get_db),
):
    """O treino aberto, ou null. Um treino esquecido já não aparece, mesmo que a limpeza
    periódica ainda não o tenha fechado (um GET não altera dados)."""
    return await _montar(
        db,
        usuario.id_usuario,
        SessaoTreino.finalizada_em.is_(None),
        ~abandonado(datetime.now(timezone.utc)),
    )


@router.get("/ultima-vez", response_model=list[UltimaVezOut])
async def ultima_vez(
    id_exercicio: list[uuid.UUID] = Query(min_length=1, max_length=MAXIMO_ITENS),
    usuario: Usuario = Depends(get_usuario_atual),
    db: AsyncSession = Depends(get_db),
):
    """Para preencher peso e repetições: as séries do último treino finalizado com cada
    exercício, em qualquer ficha. Exercício nunca feito não aparece na resposta."""
    # DISTINCT ON: uma linha por exercício, a do treino mais recente.
    ultimos = (
        await db.execute(
            select(
                Serie.id_exercicio,
                SessaoTreino.id_sessao_treino,
                SessaoTreino.nome,
                SessaoTreino.iniciada_em,
            )
            .join(SessaoTreino, SessaoTreino.id_sessao_treino == Serie.id_sessao_treino)
            .where(
                SessaoTreino.id_usuario == usuario.id_usuario,
                SessaoTreino.finalizada_em.is_not(None),
                Serie.id_exercicio.in_(id_exercicio),
            )
            .ext(distinct_on(Serie.id_exercicio))
            .order_by(Serie.id_exercicio, SessaoTreino.iniciada_em.desc(), SessaoTreino.id_sessao_treino)
        )
    ).all()

    series = await db.scalars(
        select(Serie)
        .where(
            tuple_(Serie.id_exercicio, Serie.id_sessao_treino).in_(
                [(u.id_exercicio, u.id_sessao_treino) for u in ultimos]
            )
        )
        .order_by(Serie.ordem)
    )
    por_exercicio: dict[uuid.UUID, list[SerieFeitaOut]] = {u.id_exercicio: [] for u in ultimos}
    for serie in series:
        por_exercicio[serie.id_exercicio].append(SerieFeitaOut.model_validate(serie))

    return [
        UltimaVezOut(
            id_exercicio=u.id_exercicio,
            id_sessao_treino=u.id_sessao_treino,
            nome_treino=u.nome,
            iniciada_em=u.iniciada_em,
            series=por_exercicio[u.id_exercicio],
        )
        for u in ultimos
    ]


@router.get("/{id_sessao_treino}", response_model=TreinoOut)
async def obter(
    id_sessao_treino: uuid.UUID,
    usuario: Usuario = Depends(get_usuario_atual),
    db: AsyncSession = Depends(get_db),
):
    return await _montar_por_id(db, usuario.id_usuario, id_sessao_treino)


@router.patch("/{id_sessao_treino}", response_model=TreinoOut)
async def editar(
    id_sessao_treino: uuid.UUID,
    dados: TreinoUpdate,
    usuario: Usuario = Depends(get_usuario_atual),
    db: AsyncSession = Depends(get_db),
):
    treino = await _travar(db, id_sessao_treino, usuario.id_usuario)
    alteracoes = dados.model_dump(exclude_unset=True)
    primeira, ultima = (
        await db.execute(
            select(func.min(Serie.concluida_em), func.max(Serie.concluida_em)).where(
                Serie.id_sessao_treino == treino.id_sessao_treino
            )
        )
    ).one()

    if "observacao" in alteracoes:
        treino.observacao = alteracoes["observacao"] or None
    if "iniciada_em" in alteracoes:
        treino.iniciada_em = sem_futuro(alteracoes["iniciada_em"])
        if primeira is not None and treino.iniciada_em > primeira:
            raise HTTPException(status_code=422, detail="O início não pode ser depois da primeira série.")
    if "finalizada_em" in alteracoes:
        if ultima is None:
            raise HTTPException(
                status_code=422, detail="Treino sem nenhuma série não pode ser finalizado. Descarte-o."
            )
        # O treino nunca termina antes da última série.
        treino.finalizada_em = max(sem_futuro(alteracoes["finalizada_em"]), ultima)
    if treino.finalizada_em is not None and treino.finalizada_em < treino.iniciada_em:
        raise HTTPException(status_code=422, detail="O fim não pode ser antes do início.")

    await db.commit()
    return await _montar_por_id(db, usuario.id_usuario, id_sessao_treino)


@router.delete("/{id_sessao_treino}", status_code=204)
async def descartar(
    id_sessao_treino: uuid.UUID,
    usuario: Usuario = Depends(get_usuario_atual),
    db: AsyncSession = Depends(get_db),
):
    """Apaga o treino com a lista e as séries (em cascata)."""
    resultado = await db.execute(
        delete(SessaoTreino).where(*_do_usuario(id_sessao_treino, usuario.id_usuario))
    )
    if resultado.rowcount == 0:
        raise NAO_ENCONTRADO
    await db.commit()
    return Response(status_code=204)


@router.put("/{id_sessao_treino}/itens", response_model=TreinoOut)
async def substituir_itens(
    id_sessao_treino: uuid.UUID,
    dados: ItensTreinoIn,
    usuario: Usuario = Depends(get_usuario_atual),
    db: AsyncSession = Depends(get_db),
):
    """Reordena, substitui, acrescenta ou tira exercícios deste treino. A ficha só muda com
    `salvar_na_ficha`, e as séries já feitas continuam, mesmo as de um exercício que saiu."""
    treino = await _travar(db, id_sessao_treino, usuario.id_usuario, selectinload(SessaoTreino.itens))
    antes = fotografar(treino)
    await aplicar_itens_treino(db, treino, dados.itens, usuario.id_usuario)
    if dados.salvar_na_ficha:
        await salvar_na_ficha(db, treino, antes)
    await db.commit()
    return await _montar_por_id(db, usuario.id_usuario, id_sessao_treino)


# --- Séries ---


@router.post("/{id_sessao_treino}/series", status_code=201, response_model=SerieOut)
async def registrar_serie(
    id_sessao_treino: uuid.UUID,
    dados: SerieCreate,
    response: Response,
    usuario: Usuario = Depends(get_usuario_atual),
    db: AsyncSession = Depends(get_db),
):
    """Registra a série e devolve o que ela superou. Reenviar o mesmo id devolve a série que
    já existe (200), sem alterá-la. Aceita séries em treino já finalizado."""
    treino = await _travar(db, id_sessao_treino, usuario.id_usuario)

    if dados.id_serie is not None:
        # Com o treino travado, o reenvio simultâneo já enxerga a série gravada pelo primeiro.
        onde = await db.scalar(select(Serie.id_sessao_treino).where(Serie.id_serie == dados.id_serie))
        if onde == treino.id_sessao_treino:
            response.status_code = 200
            return await _montar_serie(db, usuario.id_usuario, dados.id_serie)
        if onde is not None:
            raise SERIE_NAO_ENCONTRADA

    # Arquivado também vale: pode ter sido arquivado depois de a ficha ir para o aparelho.
    visiveis = await exercicios_visiveis(db, {dados.id_exercicio}, usuario.id_usuario)
    exercicio = visiveis.get(dados.id_exercicio)
    if exercicio is None:
        raise HTTPException(status_code=422, detail="Exercício não encontrado.")
    validar_serie(exercicio.tipo, dados.carga, dados.repeticoes, dados.duracao_s, dados.quedas)

    id_planejada = None
    if dados.id_serie_planejada is not None:
        # Meta apagada da ficha (ou de outra pessoa): a série entra sem o vínculo. A trava
        # impede que a meta seja apagada entre esta consulta e o commit.
        id_planejada = await db.scalar(
            select(SeriePlanejada.id_serie_planejada)
            .join(ItemFicha, ItemFicha.id_item_ficha == SeriePlanejada.id_item_ficha)
            .join(Ficha, Ficha.id_ficha == ItemFicha.id_ficha)
            .where(
                SeriePlanejada.id_serie_planejada == dados.id_serie_planejada,
                Ficha.id_usuario == usuario.id_usuario,
            )
            .with_for_update(read=True, key_share=True, of=SeriePlanejada)
        )

    ultima = await db.scalar(
        select(func.max(Serie.ordem)).where(Serie.id_sessao_treino == treino.id_sessao_treino)
    )
    serie = Serie(
        id_serie=dados.id_serie or uuid.uuid4(),
        id_sessao_treino=treino.id_sessao_treino,
        id_exercicio=exercicio.id_exercicio,
        id_serie_planejada=id_planejada,
        ordem=(ultima or 0) + 1,
        tipo=dados.tipo,
        carga=dados.carga,
        repeticoes=dados.repeticoes,
        duracao_s=dados.duracao_s,
        concluida_em=encaixar_serie(treino, dados.concluida_em),
        quedas=_quedas(dados.quedas),
    )
    db.add(serie)
    await db.commit()
    return await _montar_serie(db, usuario.id_usuario, serie.id_serie)


@router.patch("/{id_sessao_treino}/series/{id_serie}", response_model=SerieOut)
async def editar_serie(
    id_sessao_treino: uuid.UUID,
    id_serie: uuid.UUID,
    dados: SerieUpdate,
    usuario: Usuario = Depends(get_usuario_atual),
    db: AsyncSession = Depends(get_db),
):
    """Corrige a série, inclusive em treino já finalizado e sem limite de tempo."""
    treino = await _travar(db, id_sessao_treino, usuario.id_usuario)
    serie = await _travar_serie(db, treino, id_serie)
    enviados = dados.model_fields_set

    for campo in ("tipo", "carga", "repeticoes", "duracao_s"):
        if campo in enviados:
            setattr(serie, campo, getattr(dados, campo))

    if "quedas" in enviados:
        if dados.quedas and serie.tipo not in TIPOS_COM_EXTRAS:
            raise HTTPException(status_code=422, detail="Quedas só em drop-set e rest-pause.")
        serie.quedas = _quedas(dados.quedas)
    elif serie.tipo not in TIPOS_COM_EXTRAS:
        # Deixou de ser drop-set ou rest-pause: as quedas não fazem mais sentido.
        serie.quedas = []
    validar_serie(serie.exercicio.tipo, serie.carga, serie.repeticoes, serie.duracao_s, serie.quedas)

    await db.commit()
    return await _montar_serie(db, usuario.id_usuario, id_serie)


@router.delete("/{id_sessao_treino}/series/{id_serie}", status_code=204)
async def excluir_serie(
    id_sessao_treino: uuid.UUID,
    id_serie: uuid.UUID,
    usuario: Usuario = Depends(get_usuario_atual),
    db: AsyncSession = Depends(get_db),
):
    treino = await _travar(db, id_sessao_treino, usuario.id_usuario)
    resultado = await db.execute(
        delete(Serie).where(Serie.id_serie == id_serie, Serie.id_sessao_treino == treino.id_sessao_treino)
    )
    if resultado.rowcount == 0:
        raise SERIE_NAO_ENCONTRADA
    await db.commit()
    return Response(status_code=204)
