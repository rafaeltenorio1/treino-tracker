import uuid
from datetime import date, datetime
from decimal import Decimal

from pydantic import BaseModel, ConfigDict

from models.enums import Musculo, SituacaoSemana, TipoExercicio, TipoRecorde
from schemas.treino import SerieFeitaOut


class TreinoResumoOut(BaseModel):
    """Para a lista de treinos feitos: sem as séries."""

    id_sessao_treino: uuid.UUID
    id_ficha: uuid.UUID | None
    nome: str
    iniciada_em: datetime
    finalizada_em: datetime
    quantidade_exercicios: int
    quantidade_series: int
    volume: Decimal


class MarcaOut(BaseModel):
    """Uma série resumida no que ela vale como marca."""

    model_config = ConfigDict(from_attributes=True)

    carga: Decimal | None
    repeticoes: int | None
    duracao_s: int | None


class ExercicioNoTreinoOut(BaseModel):
    """O que foi feito de um exercício num treino (um ponto do gráfico de evolução)."""

    id_sessao_treino: uuid.UUID
    nome_treino: str
    iniciada_em: datetime
    # Nula se só houve aquecimento ou séries sem nenhuma repetição.
    melhor_serie: MarcaOut | None
    um_rm_estimado: Decimal | None
    volume: Decimal
    recordes: list[TipoRecorde]
    series: list[SerieFeitaOut]


class MelhorMarcaOut(MarcaOut):
    """A maior carga já feita no exercício e, com ela, o máximo de repetições ou de tempo."""

    id_exercicio: uuid.UUID
    nome_exercicio: str
    tipo: TipoExercicio
    carga_assistida: bool
    id_sessao_treino: uuid.UUID
    alcancado_em: datetime


class PontoEvolucaoOut(MarcaOut):
    """A melhor série de um treino e os recordes que aconteceram nele, em qualquer série."""

    id_sessao_treino: uuid.UUID
    iniciada_em: datetime
    recordes: list[TipoRecorde]


class EvolucaoResumidaOut(BaseModel):
    """Para a lista de exercícios do Progresso: o bastante para um gráfico pequeno."""

    id_exercicio: uuid.UUID
    nome_exercicio: str
    tipo: TipoExercicio
    carga_assistida: bool
    # Todos os treinos com uma marca no exercício, inclusive os que não couberam em `pontos`.
    quantidade_treinos: int
    # Do mais antigo para o mais novo.
    pontos: list[PontoEvolucaoOut]


class SemanaOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    inicio: date
    fim: date
    situacao: SituacaoSemana
    treinos: int
    programados: int
    # Dos programados, quantos foram feitos (repetir uma ficha não compensa outra).
    cumpridos: int


class FichaFaltandoOut(BaseModel):
    id_ficha: uuid.UUID
    nome: str
    vezes: int


class SequenciaOut(BaseModel):
    """Semanas seguidas em que todas as fichas programadas foram feitas."""

    atual: int
    melhor: int
    semana: SemanaOut
    faltam: list[FichaFaltandoOut]


class MusculoTreinadoOut(BaseModel):
    musculo: Musculo
    # 1 por série em que é músculo principal, 0,5 quando é secundário.
    series: Decimal
    # Só das séries em que é principal.
    volume: Decimal
