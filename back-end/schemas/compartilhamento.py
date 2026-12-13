from datetime import datetime

from pydantic import BaseModel, ConfigDict

from models.enums import Equipamento, TipoExercicio, TipoSerie
from schemas.exercicio import MusculoOut


class CompartilhamentoOut(BaseModel):
    """Para o dono da ficha."""

    url: str
    token: str
    criado_em: datetime


# --- A ficha como quem recebe o link a vê ---
# Schemas próprios, em vez dos de ficha e exercício: a rota é pública, e um campo novo lá
# (ou qualquer id interno) não pode aparecer aqui sem querer.


class ExercicioCompartilhadoOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    nome: str
    tipo: TipoExercicio
    equipamento: Equipamento | None
    carga_assistida: bool
    imagem: str | None
    video_url: str | None
    musculos: list[MusculoOut]


class SerieCompartilhadaOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    tipo: TipoSerie
    repeticoes: int | None
    repeticoes_max: int | None
    duracao_s: int | None
    extras: int | None


class ItemCompartilhadoOut(BaseModel):
    exercicio: ExercicioCompartilhadoOut
    # Já resolvido: o próprio ou o padrão da ficha.
    descanso_s: int
    grupo: int | None
    observacao: str | None
    series: list[SerieCompartilhadaOut]


class FichaCompartilhadaOut(BaseModel):
    nome: str
    # Só o primeiro nome do dono.
    compartilhada_por: str
    itens: list[ItemCompartilhadoOut]
