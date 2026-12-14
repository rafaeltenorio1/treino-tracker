import uuid
from collections import defaultdict
from datetime import date
from decimal import Decimal

from fastapi import APIRouter, Depends, Query
from sqlalchemy import case, func, select
from sqlalchemy.dialects.postgresql import distinct_on
from sqlalchemy.ext.asyncio import AsyncSession

from database import get_db
from models.enums import TipoRecorde, TipoSerie
from models.exercicio import Exercicio
from models.exercicio_musculo import ExercicioMusculo
from models.ficha import Ficha
from models.serie import Serie
from models.sessao_treino import SessaoTreino
from models.usuario import Usuario
from schemas.historico import (
    EvolucaoResumidaOut,
    FichaFaltandoOut,
    MelhorMarcaOut,
    MusculoTreinadoOut,
    PontoEvolucaoOut,
    SemanaOut,
    SequenciaOut,
)
from utils.auth import get_usuario_atual
from utils.historico import VOLUME, calcular_sequencia, carregar_semanas, feitos_por, no_periodo
from utils.programacao import semana_atual
from utils.recordes import CARGA_COMPARAVEL, CONTA_COMO_MARCA, VALOR, calcular_recordes

# Só leitura: nenhuma rota daqui altera dados, então não há CSRF a verificar.
router = APIRouter(prefix="/historico", tags=["historico"])


@router.get("/semanas", response_model=list[SemanaOut])
async def semanas(
    quantidade: int = Query(default=12, ge=1, le=104),
    usuario: Usuario = Depends(get_usuario_atual),
    db: AsyncSession = Depends(get_db),
):
    """As últimas semanas (segunda a domingo), da mais antiga até a atual."""
    return await carregar_semanas(db, usuario, quantidade)


@router.get("/sequencia", response_model=SequenciaOut)
async def sequencia(
    usuario: Usuario = Depends(get_usuario_atual),
    db: AsyncSession = Depends(get_db),
):
    todas = await carregar_semanas(db, usuario)
    atual, melhor = calcular_sequencia(todas)
    desta_semana = todas[-1]
    fichas = await db.scalars(
        select(Ficha).where(Ficha.id_ficha.in_(desta_semana.faltam)).order_by(Ficha.ordem, Ficha.nome)
    )
    return SequenciaOut(
        atual=atual,
        melhor=melhor,
        semana=SemanaOut.model_validate(desta_semana),
        faltam=[
            FichaFaltandoOut(id_ficha=f.id_ficha, nome=f.nome, vezes=desta_semana.faltam[f.id_ficha])
            for f in fichas
        ],
    )


@router.get("/recordes", response_model=list[MelhorMarcaOut])
async def recordes(
    usuario: Usuario = Depends(get_usuario_atual),
    db: AsyncSession = Depends(get_db),
):
    """A melhor marca de cada exercício já feito, da mais recente para a mais antiga."""
    # DISTINCT ON: a primeira linha de cada exercício nesta ordem. Empate fica com a mais
    # antiga, que foi quando a marca foi alcançada.
    linhas = await db.execute(
        select(Serie, Exercicio)
        .ext(distinct_on(Serie.id_exercicio))
        .join(SessaoTreino, SessaoTreino.id_sessao_treino == Serie.id_sessao_treino)
        .join(Exercicio, Exercicio.id_exercicio == Serie.id_exercicio)
        .where(SessaoTreino.id_usuario == usuario.id_usuario, CONTA_COMO_MARCA)
        .order_by(
            Serie.id_exercicio, CARGA_COMPARAVEL.desc(), VALOR.desc(), Serie.concluida_em, Serie.ordem
        )
    )
    marcas = [
        MelhorMarcaOut(
            id_exercicio=exercicio.id_exercicio,
            nome_exercicio=exercicio.nome,
            tipo=exercicio.tipo,
            carga_assistida=exercicio.carga_assistida,
            carga=serie.carga,
            repeticoes=serie.repeticoes,
            duracao_s=serie.duracao_s,
            id_sessao_treino=serie.id_sessao_treino,
            alcancado_em=serie.concluida_em,
        )
        for serie, exercicio in linhas
    ]
    return sorted(marcas, key=lambda m: m.alcancado_em, reverse=True)


async def _recordes_por_treino(
    db: AsyncSession, usuario: Usuario, ids_exercicios: set[uuid.UUID]
) -> dict[tuple[uuid.UUID, uuid.UUID], set[TipoRecorde]]:
    """Os recordes de cada (exercício, treino)."""
    por_serie = await calcular_recordes(db, usuario.id_usuario, ids_exercicios)
    onde = await db.execute(
        select(Serie.id_serie, Serie.id_exercicio, Serie.id_sessao_treino).where(Serie.id_serie.in_(por_serie))
    )
    recordes = defaultdict(set)
    for id_serie, id_exercicio, id_sessao_treino in onde:
        recordes[id_exercicio, id_sessao_treino].update(por_serie[id_serie])
    return recordes


@router.get("/evolucao", response_model=list[EvolucaoResumidaOut])
async def evolucao(
    pontos: int = Query(default=12, ge=2, le=50, description="Últimos treinos de cada exercício."),
    usuario: Usuario = Depends(get_usuario_atual),
    db: AsyncSession = Depends(get_db),
):
    """A evolução de todos os exercícios já feitos, num pedido só; primeiro os feitos há menos
    tempo. Os detalhes de um exercício estão em GET /exercicios/{id}/historico."""
    # 1. A melhor série de cada exercício em cada treino.
    melhores = (
        select(
            Serie.id_exercicio,
            Serie.id_sessao_treino,
            SessaoTreino.iniciada_em,
            Serie.carga,
            Serie.repeticoes,
            Serie.duracao_s,
        )
        .ext(distinct_on(Serie.id_exercicio, Serie.id_sessao_treino))
        .join(SessaoTreino, SessaoTreino.id_sessao_treino == Serie.id_sessao_treino)
        .join(Exercicio, Exercicio.id_exercicio == Serie.id_exercicio)
        .where(feitos_por(usuario), CONTA_COMO_MARCA)
        .order_by(
            Serie.id_exercicio, Serie.id_sessao_treino, CARGA_COMPARAVEL.desc(), VALOR.desc(), Serie.ordem
        )
        .subquery()
    )
    # 2. Numera os treinos de cada exercício, do mais novo para o mais antigo, e conta todos.
    numeradas = select(
        melhores,
        func.row_number()
        .over(
            partition_by=melhores.c.id_exercicio,
            order_by=(melhores.c.iniciada_em.desc(), melhores.c.id_sessao_treino),
        )
        .label("posicao"),
        func.count().over(partition_by=melhores.c.id_exercicio).label("quantidade"),
    ).subquery()
    # 3. Fica só com os últimos de cada um.
    linhas = (
        await db.execute(
            select(numeradas, Exercicio)
            .join(Exercicio, Exercicio.id_exercicio == numeradas.c.id_exercicio)
            .where(numeradas.c.posicao <= pontos)
            .order_by(numeradas.c.id_exercicio, numeradas.c.posicao.desc())
        )
    ).all()
    recordes = await _recordes_por_treino(db, usuario, {linha.id_exercicio for linha in linhas})

    por_exercicio: dict[uuid.UUID, EvolucaoResumidaOut] = {}
    for linha in linhas:
        exercicio = linha.Exercicio
        if exercicio.id_exercicio not in por_exercicio:
            por_exercicio[exercicio.id_exercicio] = EvolucaoResumidaOut(
                id_exercicio=exercicio.id_exercicio,
                nome_exercicio=exercicio.nome,
                tipo=exercicio.tipo,
                carga_assistida=exercicio.carga_assistida,
                quantidade_treinos=linha.quantidade,
                pontos=[],
            )
        tipos = recordes[exercicio.id_exercicio, linha.id_sessao_treino]
        por_exercicio[exercicio.id_exercicio].pontos.append(
            PontoEvolucaoOut(
                id_sessao_treino=linha.id_sessao_treino,
                iniciada_em=linha.iniciada_em,
                carga=linha.carga,
                repeticoes=linha.repeticoes,
                duracao_s=linha.duracao_s,
                recordes=sorted(tipos, key=lambda t: t.value),
            )
        )
    return sorted(por_exercicio.values(), key=lambda e: e.pontos[-1].iniciada_em, reverse=True)


@router.get("/musculos", response_model=list[MusculoTreinadoOut])
async def musculos(
    inicio: date | None = Query(default=None, description="Sem início e sem fim: a semana atual."),
    fim: date | None = Query(default=None),
    usuario: Usuario = Depends(get_usuario_atual),
    db: AsyncSession = Depends(get_db),
):
    """Séries e volume por músculo no período. Músculo não treinado não aparece."""
    if inicio is None and fim is None:
        inicio = await semana_atual(db, usuario.fuso)

    series = func.sum(case((ExercicioMusculo.principal, Decimal("1")), else_=Decimal("0.5")))
    volume = func.sum(case((ExercicioMusculo.principal, VOLUME), else_=Decimal("0")))
    linhas = await db.execute(
        select(ExercicioMusculo.musculo, series, volume)
        .select_from(Serie)
        .join(SessaoTreino, SessaoTreino.id_sessao_treino == Serie.id_sessao_treino)
        .join(Exercicio, Exercicio.id_exercicio == Serie.id_exercicio)
        .join(ExercicioMusculo, ExercicioMusculo.id_exercicio == Exercicio.id_exercicio)
        .where(
            feitos_por(usuario),
            no_periodo(usuario, inicio, fim),
            Serie.tipo != TipoSerie.AQUECIMENTO,
            VALOR > 0,
        )
        .group_by(ExercicioMusculo.musculo)
        .order_by(series.desc(), ExercicioMusculo.musculo)
    )
    return [MusculoTreinadoOut(musculo=m, series=s, volume=v) for m, s, v in linhas]
