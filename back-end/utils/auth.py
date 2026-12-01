from datetime import datetime, timedelta, timezone

from fastapi import Cookie, Depends, HTTPException, Response
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from database import get_db
from models.sessao import Sessao
from models.usuario import Usuario
from utils.config import COOKIE_SESSAO, settings
from utils.security import hash_token

NAO_AUTENTICADO = HTTPException(status_code=401, detail="Não autenticado.")


def inatividade_maxima() -> timedelta:
    return timedelta(days=settings.SESSAO_INATIVIDADE_DIAS)


def gravar_cookie_sessao(response: Response, token: str) -> None:
    # Max-Age igual à inatividade máxima: o navegador guarda o cookie pelo mesmo
    # prazo que o servidor aceita a sessão, e cada renovação reinicia os dois.
    response.set_cookie(
        key=COOKIE_SESSAO,
        value=token,
        max_age=int(inatividade_maxima().total_seconds()),
        httponly=True,
        secure=settings.COOKIE_SECURE,
        samesite="lax",
        path="/",
    )


def apagar_cookie_sessao(response: Response) -> None:
    response.delete_cookie(
        key=COOKIE_SESSAO,
        path="/",
        httponly=True,
        secure=settings.COOKIE_SECURE,
        samesite="lax",
    )


async def get_usuario_atual(
    response: Response,
    token: str | None = Cookie(default=None, alias=COOKIE_SESSAO),
    db: AsyncSession = Depends(get_db),
) -> Usuario:
    if not token:
        raise NAO_AUTENTICADO

    sessao = await db.scalar(select(Sessao).where(Sessao.token_hash == hash_token(token)))
    if sessao is None:
        raise NAO_AUTENTICADO

    agora = datetime.now(timezone.utc)
    if agora - sessao.ultimo_acesso_em > inatividade_maxima():
        await db.delete(sessao)
        await db.commit()
        raise NAO_AUTENTICADO

    # Prazo deslizante: renova o último acesso no banco e o Max-Age do cookie,
    # no máximo uma vez a cada SESSAO_RENOVACAO_HORAS.
    if agora - sessao.ultimo_acesso_em > timedelta(hours=settings.SESSAO_RENOVACAO_HORAS):
        sessao.ultimo_acesso_em = agora
        await db.commit()
        gravar_cookie_sessao(response, token)

    return await db.get(Usuario, sessao.id_usuario)
