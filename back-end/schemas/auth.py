from typing import Annotated

from pydantic import BaseModel, BeforeValidator, Field, StringConstraints

from schemas.usuario import EmailNormalizado, Senha, SenhaNova, normalizar_email


class LoginIn(BaseModel):
    # Sem EmailStr de propósito: um e-mail malformado recebe o mesmo 401 genérico
    # (e conta como tentativa), em vez de um 422 diferente.
    email: Annotated[str, BeforeValidator(normalizar_email), Field(max_length=255)]
    senha: Senha


class TrocaSenhaIn(BaseModel):
    senha_atual: Senha
    senha_nova: SenhaNova


class ExcluirContaIn(BaseModel):
    senha: Senha


TokenEmailStr = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=128)]


class TokenIn(BaseModel):
    token: TokenEmailStr


class EsqueciSenhaIn(BaseModel):
    email: EmailNormalizado


class RedefinirSenhaIn(BaseModel):
    token: TokenEmailStr
    senha_nova: SenhaNova


class MensagemOut(BaseModel):
    mensagem: str


class CSRFTokenOut(BaseModel):
    csrf_token: str
