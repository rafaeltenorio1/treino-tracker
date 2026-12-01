import uuid
from typing import Annotated

from pydantic import BaseModel, BeforeValidator, ConfigDict, EmailStr, Field, StringConstraints


def normalizar_email(v: str) -> str:
    # O EmailStr só põe o domínio em minúsculas; sem isto, "Ana@" e "ana@" seriam
    # duas contas diferentes.
    if isinstance(v, str):
        return v.strip().lower()
    return v


EmailNormalizado = Annotated[EmailStr, BeforeValidator(normalizar_email)]

NomeUsuario = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=255)]

# Limite superior evita que alguém mande megabytes para o Argon2 processar.
Senha = Annotated[str, Field(max_length=128)]
SenhaNova = Annotated[str, Field(min_length=8, max_length=128)]


class UsuarioCreate(BaseModel):
    nome: NomeUsuario
    email: EmailNormalizado
    senha: SenhaNova


class UsuarioUpdate(BaseModel):
    # O padrão None não é validado, mas um null explícito é (e é recusado):
    # campo ausente = não mexe; null = erro 422.
    nome: NomeUsuario = Field(default=None)
    # Nome IANA (ex.: "America/Sao_Paulo"); a rota confere se o Postgres o conhece.
    fuso: str = Field(default=None, min_length=1, max_length=64)


class UsuarioOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id_usuario: uuid.UUID
    nome: str
    email: str
    email_verificado: bool
    fuso: str
