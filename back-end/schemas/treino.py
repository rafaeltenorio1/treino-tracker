import uuid
from datetime import datetime
from decimal import Decimal
from typing import Annotated, Self

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, StringConstraints, model_validator

from models.enums import TipoRecorde, TipoSerie
from schemas.exercicio import ExercicioOut
from schemas.ficha import (
    MAXIMO_ITENS,
    TIPOS_COM_EXTRAS,
    Descanso,
    NomeFicha,
    Observacao,
    SeriePlanejadaOut,
)

ObservacaoTreino = Annotated[str, StringConstraints(strip_whitespace=True, max_length=1000)]
# Os mesmos limites da coluna: Numeric(6, 2).
Carga = Annotated[Decimal, Field(ge=0, max_digits=6, decimal_places=2)]
Repeticoes = Annotated[int, Field(ge=0, le=999)]
Duracao = Annotated[int, Field(ge=1, le=86400)]

# O mesmo limite de serie_planejada.extras.
MAXIMO_QUEDAS = 10


# --- Entrada ---
# Os horários são AwareDatetime: sem o fuso ("2026-12-13T18:00:00") o instante seria ambíguo.


class TreinoCreate(BaseModel):
    """Início do treino. Com `id_sessao_treino` gerado no aparelho, reenviar não duplica."""

    model_config = ConfigDict(extra="forbid")

    id_sessao_treino: uuid.UUID | None = None
    # Ausente = treino livre.
    id_ficha: uuid.UUID | None = None
    # Só é usado sem ficha (ou se ela foi apagada antes de o registro offline chegar).
    nome: NomeFicha | None = None
    # Ausente = agora.
    iniciada_em: AwareDatetime | None = None


class TreinoUpdate(BaseModel):
    """Edição parcial. Enviar `finalizada_em` finaliza o treino."""

    model_config = ConfigDict(extra="forbid")

    iniciada_em: AwareDatetime = Field(default=None)
    finalizada_em: AwareDatetime = Field(default=None)
    observacao: ObservacaoTreino | None = None


class ItemTreinoIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # Id conhecido = atualiza o item; ausente ou novo (gerado no aparelho) = cria.
    id_item_treino: uuid.UUID | None = None
    id_exercicio: uuid.UUID
    # Só para item novo: liga às metas da ficha. Item existente mantém a ligação que tem.
    id_item_ficha: uuid.UUID | None = None
    # Nulo = o descanso padrão da ficha (ou 90 s em treino livre).
    descanso_s: Descanso | None = None
    grupo: int | None = Field(default=None, ge=1, le=MAXIMO_ITENS)
    observacao: Observacao | None = None


class ItensTreinoIn(BaseModel):
    """Corpo do PUT /treinos/{id}/itens: a lista completa, na ordem desejada."""

    model_config = ConfigDict(extra="forbid")

    itens: list[ItemTreinoIn] = Field(max_length=MAXIMO_ITENS)
    # False: a mudança vale só para este treino. True: vai também para a ficha.
    salvar_na_ficha: bool = False


class QuedaIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    carga: Carga | None = None
    repeticoes: Repeticoes


class SerieCreate(BaseModel):
    """Série feita. A combinação com o tipo do exercício (repetições ou duração) é
    conferida na rota, que conhece o exercício."""

    model_config = ConfigDict(extra="forbid")

    id_serie: uuid.UUID | None = None
    id_exercicio: uuid.UUID
    id_serie_planejada: uuid.UUID | None = None
    tipo: TipoSerie = TipoSerie.NORMAL
    # Em drop-set e rest-pause, a primeira parte; as seguintes vão em `quedas`.
    carga: Carga | None = None
    repeticoes: Repeticoes | None = None
    duracao_s: Duracao | None = None
    quedas: list[QuedaIn] = Field(default_factory=list, max_length=MAXIMO_QUEDAS)
    concluida_em: AwareDatetime | None = None

    @model_validator(mode="after")
    def coerente(self) -> Self:
        if self.quedas and self.tipo not in TIPOS_COM_EXTRAS:
            raise ValueError("quedas só em drop-set e rest-pause")
        return self


class SerieUpdate(BaseModel):
    """Edição parcial. `quedas` é sempre a lista completa."""

    model_config = ConfigDict(extra="forbid")

    tipo: TipoSerie = Field(default=None)
    carga: Carga | None = None
    repeticoes: Repeticoes = Field(default=None)
    duracao_s: Duracao = Field(default=None)
    quedas: list[QuedaIn] = Field(default=None, max_length=MAXIMO_QUEDAS)


# --- Saída ---


class QuedaOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    carga: Decimal | None
    repeticoes: int


class SerieFeitaOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id_serie: uuid.UUID
    id_exercicio: uuid.UUID
    id_serie_planejada: uuid.UUID | None
    ordem: int
    tipo: TipoSerie
    carga: Decimal | None
    repeticoes: int | None
    duracao_s: int | None
    quedas: list[QuedaOut]
    concluida_em: datetime


class SerieOut(SerieFeitaOut):
    # O exercício pode ter saído da lista do treino (substituído): o nome vem junto.
    nome_exercicio: str
    # O que a série superou no momento em que foi feita; vazia = nenhum recorde.
    recordes: list[TipoRecorde] = []


class ItemTreinoOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id_item_treino: uuid.UUID
    id_item_ficha: uuid.UUID | None
    exercicio: ExercicioOut
    substituido: bool
    descanso_s: int
    grupo: int | None
    observacao: str | None
    series_planejadas: list[SeriePlanejadaOut]


class TreinoOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id_sessao_treino: uuid.UUID
    id_ficha: uuid.UUID | None
    nome: str
    iniciada_em: datetime
    finalizada_em: datetime | None
    observacao: str | None
    itens: list[ItemTreinoOut]
    series: list[SerieOut]


class UltimaVezOut(BaseModel):
    """As séries do último treino finalizado em que o exercício apareceu."""

    id_exercicio: uuid.UUID
    id_sessao_treino: uuid.UUID
    nome_treino: str
    iniciada_em: datetime
    series: list[SerieFeitaOut]
