import uuid
from datetime import datetime, timedelta

from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from models.enums import FinalidadeToken
from models.token_email import TokenEmail
from models.usuario import Usuario
from utils.config import settings
from utils.security import gerar_token, hash_token

# Rotas do front (hash routing) que recebem o token do link.
PAGINAS = {
    FinalidadeToken.VERIFICACAO: "verificar-email",
    FinalidadeToken.REDEFINIR_SENHA: "redefinir-senha",
}


def validade(finalidade: FinalidadeToken) -> timedelta:
    if finalidade is FinalidadeToken.VERIFICACAO:
        return timedelta(hours=settings.TOKEN_VERIFICACAO_HORAS)
    return timedelta(minutes=settings.TOKEN_REDEFINIR_SENHA_MIN)


def montar_link(finalidade: FinalidadeToken, token: str) -> str:
    return f"{settings.FRONT_URL.rstrip('/')}/#/{PAGINAS[finalidade]}?token={token}"


async def criar_token(
    db: AsyncSession, usuario: Usuario, finalidade: FinalidadeToken, agora: datetime
) -> str | None:
    """Cria um link novo (invalidando o anterior da mesma finalidade) e devolve o token.
    Devolve None se o último foi criado há menos de TOKEN_INTERVALO_ENVIO_MIN: assim
    ninguém usa a API para encher a caixa de entrada de alguém."""
    criado_em_anterior = await db.scalar(
        select(TokenEmail.criado_em).where(
            TokenEmail.id_usuario == usuario.id_usuario,
            TokenEmail.finalidade == finalidade,
        )
    )
    intervalo = timedelta(minutes=settings.TOKEN_INTERVALO_ENVIO_MIN)
    if criado_em_anterior is not None and agora - criado_em_anterior < intervalo:
        return None

    await db.execute(
        delete(TokenEmail).where(
            TokenEmail.id_usuario == usuario.id_usuario,
            TokenEmail.finalidade == finalidade,
        )
    )
    token, token_hash = gerar_token()
    db.add(
        TokenEmail(
            id_usuario=usuario.id_usuario,
            finalidade=finalidade,
            token_hash=token_hash,
            criado_em=agora,
            expira_em=agora + validade(finalidade),
        )
    )
    try:
        await db.commit()
    except IntegrityError:
        # Dois pedidos simultâneos: a restrição única deixa só um passar.
        await db.rollback()
        await db.refresh(usuario)
        return None
    return token


async def consumir_token(
    db: AsyncSession, token: str, finalidade: FinalidadeToken, agora: datetime
) -> uuid.UUID | None:
    """Apaga o token e devolve o id do usuário, numa única instrução (DELETE ... RETURNING):
    dois cliques simultâneos no mesmo link não conseguem usá-lo duas vezes.
    Não faz commit: quem chama grava o token consumido junto com o efeito dele."""
    return await db.scalar(
        delete(TokenEmail)
        .where(
            TokenEmail.token_hash == hash_token(token),
            TokenEmail.finalidade == finalidade,
            TokenEmail.expira_em > agora,
        )
        .returning(TokenEmail.id_usuario)
    )
