import uuid
from typing import Annotated, Self

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator

from models.enums import Equipamento, Musculo, TipoExercicio

NomeExercicio = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]


class MusculoOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    musculo: Musculo
    principal: bool


class ExercicioOut(BaseModel):
    """Exercício como o front recebe. Sem `apelidos`, que servem só para a busca."""

    model_config = ConfigDict(from_attributes=True)

    id_exercicio: uuid.UUID
    # Chave do desenho no front (js/figuras.js). Nulo nos personalizados.
    slug: str | None
    nome: str
    tipo: TipoExercicio
    equipamento: Equipamento | None
    # True: a carga é ajuda da máquina (o front mostra "ajuda" no lugar de "carga").
    carga_assistida: bool
    imagem: str | None
    video_url: str | None
    personalizado: bool
    arquivado: bool
    musculos: list[MusculoOut]


class _MusculosValidados(BaseModel):
    @model_validator(mode="after")
    def musculos_coerentes(self) -> Self:
        principais = getattr(self, "musculos_principais", None) or []
        secundarios = getattr(self, "musculos_secundarios", None) or []
        if len(set(principais)) != len(principais) or len(set(secundarios)) != len(secundarios):
            raise ValueError("músculo repetido")
        if set(principais) & set(secundarios):
            raise ValueError("um músculo não pode ser principal e secundário ao mesmo tempo")
        return self


class ExercicioCreate(_MusculosValidados):
    """Exercício personalizado. Sem imagem e sem vídeo por enquanto (o front usa a imagem padrão)."""

    model_config = ConfigDict(extra="forbid")

    nome: NomeExercicio
    tipo: TipoExercicio
    equipamento: Equipamento | None = None
    musculos_principais: list[Musculo] = Field(min_length=1, max_length=5)
    musculos_secundarios: list[Musculo] = Field(default_factory=list, max_length=8)


class ExercicioUpdate(_MusculosValidados):
    """Edição parcial. O `tipo` não muda: as séries já registradas dependem dele
    (repetições ou duração). Para outro tipo, cria-se outro exercício."""

    model_config = ConfigDict(extra="forbid")

    nome: NomeExercicio = Field(default=None)
    equipamento: Equipamento | None = None
    musculos_principais: list[Musculo] = Field(default=None, min_length=1, max_length=5)
    musculos_secundarios: list[Musculo] = Field(default=None, max_length=8)
    arquivado: bool = Field(default=None)


class ExclusaoOut(BaseModel):
    """O DELETE (de exercício e de ficha) apaga o que nunca foi usado e arquiva o que está em uso."""

    acao: str = Field(examples=["apagado", "arquivado"])
