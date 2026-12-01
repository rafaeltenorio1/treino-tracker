import hashlib
import hmac

from fastapi import Cookie, Header, HTTPException, Request

from utils.config import COOKIE_SESSAO, settings

METODOS_SEGUROS = {"GET", "HEAD", "OPTIONS"}


def gerar_csrf(token_sessao: str) -> str:
    """Token CSRF derivado da sessão: não precisa ser guardado e morre junto com ela."""
    return hmac.new(
        settings.SECRET_KEY.encode(), token_sessao.encode(), hashlib.sha256
    ).hexdigest()


async def verificar_origem(request: Request) -> None:
    if request.method in METODOS_SEGUROS:
        return
    if request.headers.get("origin") not in settings.CORS_ORIGINS:
        raise HTTPException(status_code=403, detail="Requisição não permitida.")


async def verificar_csrf(
    request: Request,
    token: str | None = Cookie(default=None, alias=COOKIE_SESSAO),
    csrf: str | None = Header(default=None, alias="X-CSRF-Token"),
) -> None:
    if request.method in METODOS_SEGUROS:
        return
    # compare_digest: tempo constante, não revela quantos caracteres acertaram.
    if not token or not csrf or not hmac.compare_digest(csrf, gerar_csrf(token)):
        raise HTTPException(status_code=403, detail="Requisição não permitida.")
