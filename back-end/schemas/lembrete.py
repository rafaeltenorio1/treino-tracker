from datetime import time
from typing import Annotated, Self

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from utils.push import conferir_chaves, endereco_permitido


class LembreteIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # Obrigatório, mas pode ser nulo: null desliga o lembrete.
    hora: time | None

    @field_validator("hora")
    @classmethod
    def so_hora_e_minuto(cls, hora: time | None) -> time | None:
        if hora is None:
            return None
        if hora.tzinfo is not None:
            raise ValueError("informe o horário sem fuso: vale o da conta")
        return hora.replace(second=0, microsecond=0)


class ChavesAparelho(BaseModel):
    p256dh: Annotated[str, Field(max_length=100)]
    auth: Annotated[str, Field(max_length=50)]


class AparelhoIn(BaseModel):
    """O PushSubscription.toJSON() do navegador, com os nomes do padrão. Ele manda também
    expirationTime, que é ignorado."""

    endpoint: Annotated[str, Field(max_length=2048)]
    keys: ChavesAparelho

    @field_validator("endpoint")
    @classmethod
    def de_um_servico_conhecido(cls, endpoint: str) -> str:
        if not endereco_permitido(endpoint):
            raise ValueError("serviço de notificação desconhecido")
        return endpoint

    @model_validator(mode="after")
    def chaves_validas(self) -> Self:
        conferir_chaves(self.keys.p256dh, self.keys.auth)
        return self


class LembreteOut(BaseModel):
    # False: o servidor está sem a chave do Web Push.
    disponivel: bool
    chave_publica: str | None
    hora: time | None
    hora_sugerida: time | None
    neste_aparelho: bool
