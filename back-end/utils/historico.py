"""Cálculos do histórico: semanas, sequência, volume e 1RM estimado.

Nada disso fica guardado: tudo sai das séries e da programação, então corrigir um treino
antigo atualiza o histórico sozinho.
"""

import uuid
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import date, timedelta
from decimal import Decimal

from sqlalchemy import Date, and_, case, cast, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from models.enums import SituacaoSemana, TipoExercicio, TipoSerie
from models.exercicio import Exercicio
from models.ficha import Ficha
from models.programacao_ficha import ProgramacaoFicha
from models.serie import Serie
from models.serie_queda import SerieQueda
from models.sessao_treino import SessaoTreino
from models.usuario import Usuario
from utils.programacao import segunda_de, semana_atual

UMA_SEMANA = timedelta(days=7)
# Acima disto a estimativa de 1RM perde o sentido.
MAXIMO_REPETICOES_1RM = 12


# --- Filtros e expressões SQL ---


def feitos_por(usuario: Usuario):
    """Treinos que entram no histórico: finalizados e com ao menos uma série."""
    return and_(
        SessaoTreino.id_usuario == usuario.id_usuario,
        SessaoTreino.finalizada_em.is_not(None),
        # Correlação explícita: em consultas que também usam Serie, a automática tiraria a
        # tabela de dentro do EXISTS.
        select(Serie.id_serie)
        .where(Serie.id_sessao_treino == SessaoTreino.id_sessao_treino)
        .correlate(SessaoTreino)
        .exists(),
    )


def no_periodo(usuario: Usuario, inicio: date | None, fim: date | None):
    """O dia do treino é o do início, no fuso da pessoa. As duas pontas entram."""
    dia = cast(func.timezone(usuario.fuso, SessaoTreino.iniciada_em), Date)
    return and_(
        dia >= inicio if inicio else True,
        dia <= fim if fim else True,
    )


# Kg movidos numa série, somando as quedas. A consulta precisa ter Serie e Exercicio. Zero em
# aquecimento, em exercício assistido (a carga é ajuda) e nos que não são de carga e repetições.
VOLUME = case(
    (
        and_(
            Exercicio.tipo == TipoExercicio.CARGA_REPETICOES,
            Exercicio.carga_assistida.is_(False),
            Serie.tipo != TipoSerie.AQUECIMENTO,
        ),
        Serie.carga * Serie.repeticoes
        + func.coalesce(
            select(func.sum(SerieQueda.carga * SerieQueda.repeticoes))
            .where(SerieQueda.id_serie == Serie.id_serie)
            .correlate(Serie)
            .scalar_subquery(),
            0,
        ),
    ),
    else_=Decimal(0),
)


# --- 1RM ---


def estimar_1rm(exercicio: Exercicio, serie: Serie) -> Decimal | None:
    """Epley: carga × (1 + repetições / 30). Com uma repetição, a própria carga."""
    if (
        exercicio.tipo is not TipoExercicio.CARGA_REPETICOES
        or exercicio.carga_assistida
        or serie.tipo is TipoSerie.AQUECIMENTO
        or not serie.carga
        or not 1 <= serie.repeticoes <= MAXIMO_REPETICOES_1RM
    ):
        return None
    if serie.repeticoes == 1:
        return serie.carga
    return (serie.carga * (30 + serie.repeticoes) / 30).quantize(Decimal("0.01"))


# --- Semanas e sequência ---


@dataclass
class Semana:
    inicio: date
    atual: bool
    # Todos os treinos da semana, inclusive os livres.
    treinos: int = 0
    # Por ficha: quantas vezes estava programada e quantas foi feita.
    programadas: dict[uuid.UUID, int] = field(default_factory=dict)
    feitas: dict[uuid.UUID, int] = field(default_factory=dict)

    @property
    def fim(self) -> date:
        return self.inicio + timedelta(days=6)

    @property
    def faltam(self) -> dict[uuid.UUID, int]:
        """Repetir uma ficha não compensa outra: a conta é por ficha."""
        return {
            id_: vezes - self.feitas.get(id_, 0)
            for id_, vezes in self.programadas.items()
            if vezes > self.feitas.get(id_, 0)
        }

    @property
    def programados(self) -> int:
        return sum(self.programadas.values())

    @property
    def cumpridos(self) -> int:
        return self.programados - sum(self.faltam.values())

    @property
    def situacao(self) -> SituacaoSemana:
        if not self.programadas:
            return SituacaoSemana.SEM_PROGRAMACAO
        if not self.faltam:
            return SituacaoSemana.CUMPRIDA
        return SituacaoSemana.EM_ANDAMENTO if self.atual else SituacaoSemana.NAO_CUMPRIDA


async def carregar_semanas(
    db: AsyncSession, usuario: Usuario, quantidade: int | None = None
) -> list[Semana]:
    """As últimas `quantidade` semanas, da mais antiga até a atual. Sem quantidade, desde a
    primeira em que havia algo programado."""
    atual = await semana_atual(db, usuario.fuso)
    programacao = (
        await db.scalars(
            select(ProgramacaoFicha)
            .join(Ficha, Ficha.id_ficha == ProgramacaoFicha.id_ficha)
            .where(Ficha.id_usuario == usuario.id_usuario)
        )
    ).all()

    if quantidade is not None:
        primeira = atual - UMA_SEMANA * (quantidade - 1)
    else:
        primeira = min([p.desde for p in programacao], default=atual)

    semana = segunda_de(SessaoTreino.iniciada_em, usuario.fuso).label("semana")
    contagem = await db.execute(
        select(semana, SessaoTreino.id_ficha, func.count())
        .where(feitos_por(usuario), no_periodo(usuario, primeira, None))
        .group_by(semana, SessaoTreino.id_ficha)
    )
    feitas: dict[date, dict[uuid.UUID | None, int]] = defaultdict(dict)
    for inicio, id_ficha, quantos in contagem:
        feitas[inicio][id_ficha] = quantos

    semanas = []
    inicio = primeira
    while inicio <= atual:
        semanas.append(
            Semana(
                inicio=inicio,
                atual=inicio == atual,
                treinos=sum(feitas[inicio].values()),
                programadas={
                    p.id_ficha: p.vezes
                    for p in programacao
                    if p.desde <= inicio and (p.ate is None or inicio < p.ate)
                },
                feitas=feitas[inicio],
            )
        )
        inicio += UMA_SEMANA
    return semanas


def calcular_sequencia(semanas: list[Semana]) -> tuple[int, int]:
    """(atual, melhor), em semanas cumpridas seguidas. Semana sem nada programado (férias) e
    a atual ainda incompleta não somam nem quebram."""
    sequencia = melhor = 0
    for semana in semanas:
        if semana.situacao is SituacaoSemana.CUMPRIDA:
            sequencia += 1
            melhor = max(melhor, sequencia)
        elif semana.situacao is SituacaoSemana.NAO_CUMPRIDA:
            sequencia = 0
    return sequencia, melhor
