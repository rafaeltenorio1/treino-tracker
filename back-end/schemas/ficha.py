import uuid
from typing import Annotated, Self

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator, model_validator

from models.enums import TipoSerie
from schemas.exercicio import ExercicioOut

NomeFicha = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
Observacao = Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)]
Descanso = Annotated[int, Field(ge=0, le=3600, description="Segundos entre as séries.")]
DiaSemana = Annotated[int, Field(ge=1, le=7, description="ISO: 1 = segunda ... 7 = domingo")]

DESCANSO_PADRAO = 90
MAXIMO_ITENS = 30
MAXIMO_SERIES = 20
TIPOS_COM_EXTRAS = {TipoSerie.DROPSET, TipoSerie.REST_PAUSE}


def _dias_sem_repeticao(dias: list[int] | None) -> list[int] | None:
    if dias is not None and len(set(dias)) != len(dias):
        raise ValueError("dia da semana repetido")
    return dias


# --- Entrada ---


class SeriePlanejadaIn(BaseModel):
    """Meta de uma série. A combinação com o tipo do exercício (repetições ou duração)
    é conferida na rota, que conhece o exercício."""

    model_config = ConfigDict(extra="forbid")

    # Presente = atualiza a série existente (mantém o vínculo com as séries já feitas).
    id_serie_planejada: uuid.UUID | None = None
    tipo: TipoSerie = TipoSerie.NORMAL
    repeticoes: int | None = Field(default=None, ge=1, le=999)
    repeticoes_max: int | None = Field(default=None, ge=1, le=999)
    duracao_s: int | None = Field(default=None, ge=1, le=86400)
    extras: int | None = Field(default=None, ge=1, le=10)

    @model_validator(mode="after")
    def coerente(self) -> Self:
        if self.repeticoes is not None and self.duracao_s is not None:
            raise ValueError("informe repetições ou duração, não as duas")
        if self.repeticoes_max is not None and (self.repeticoes is None or self.repeticoes_max <= self.repeticoes):
            raise ValueError("repeticoes_max precisa ser maior que repeticoes")
        if self.extras is not None and self.tipo not in TIPOS_COM_EXTRAS:
            raise ValueError("extras (quedas ou pausas) só em drop-set e rest-pause")
        return self


class ItemFichaIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # Presente = atualiza o item existente; ausente = item novo.
    id_item_ficha: uuid.UUID | None = None
    id_exercicio: uuid.UUID
    # Nulo = segue o descanso padrão da ficha.
    descanso_s: Descanso | None = None
    # Bi-set: itens com o mesmo número são feitos alternados.
    grupo: int | None = Field(default=None, ge=1, le=MAXIMO_ITENS)
    observacao: Observacao | None = None
    series: list[SeriePlanejadaIn] = Field(min_length=1, max_length=MAXIMO_SERIES)


class ItensFichaIn(BaseModel):
    """Corpo do PUT /fichas/{id}/itens: a lista completa, na ordem desejada."""

    model_config = ConfigDict(extra="forbid")

    itens: list[ItemFichaIn] = Field(max_length=MAXIMO_ITENS)


class FichaCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    nome: NomeFicha
    descanso_padrao_s: Descanso = DESCANSO_PADRAO
    dias_semana: list[DiaSemana] = Field(default_factory=list, max_length=7)
    itens: list[ItemFichaIn] = Field(default_factory=list, max_length=MAXIMO_ITENS)

    _dias = field_validator("dias_semana")(_dias_sem_repeticao)


class FichaUpdate(BaseModel):
    """Edição parcial. Os itens mudam pelo PUT /fichas/{id}/itens."""

    model_config = ConfigDict(extra="forbid")

    nome: NomeFicha = Field(default=None)
    ordem: int = Field(default=None, ge=0, le=1000)
    descanso_padrao_s: Descanso = Field(default=None)
    # Junto com descanso_padrao_s: apaga os tempos próprios, e todos passam a seguir o padrão.
    descanso_em_todos: bool = False
    dias_semana: list[DiaSemana] = Field(default=None, max_length=7)
    arquivada: bool = Field(default=None)

    _dias = field_validator("dias_semana")(_dias_sem_repeticao)

    @model_validator(mode="after")
    def descanso_coerente(self) -> Self:
        if self.descanso_em_todos and self.descanso_padrao_s is None:
            raise ValueError("descanso_em_todos precisa de descanso_padrao_s")
        return self


# --- Saída ---


class SeriePlanejadaOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id_serie_planejada: uuid.UUID
    tipo: TipoSerie
    repeticoes: int | None
    repeticoes_max: int | None
    duracao_s: int | None
    extras: int | None


class ItemFichaOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id_item_ficha: uuid.UUID
    exercicio: ExercicioOut
    # Nulo = segue ficha.descanso_padrao_s.
    descanso_s: int | None
    grupo: int | None
    observacao: str | None
    series: list[SeriePlanejadaOut]


class FichaResumoOut(BaseModel):
    """Para a lista de fichas: sem os itens."""

    model_config = ConfigDict(from_attributes=True)

    id_ficha: uuid.UUID
    nome: str
    ordem: int
    dias_semana: list[int]
    arquivada: bool
    quantidade_exercicios: int


class FichaOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id_ficha: uuid.UUID
    nome: str
    ordem: int
    descanso_padrao_s: int
    dias_semana: list[int]
    arquivada: bool
    itens: list[ItemFichaOut]
