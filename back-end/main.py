from fastapi import Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession
from uvicorn.middleware.proxy_headers import ProxyHeadersMiddleware

from database import get_db
from utils.cabecalhos import CabecalhosDeSeguranca
from utils.config import settings


async def saude(db: AsyncSession = Depends(get_db)):
    """Usada pelo healthcheck do Docker: confere a API e a conexão com o banco."""
    resultado = await db.scalar(text("SELECT 1"))
    return {"api": "ok", "banco": resultado == 1}


def criar_app() -> FastAPI:
    # Em produção, a documentação some: não expõe o mapa das rotas.
    documentacao = settings.AMBIENTE == "desenvolvimento"
    app = FastAPI(
        title="Treino",
        version="0.1.0",
        docs_url="/docs" if documentacao else None,
        redoc_url="/redoc" if documentacao else None,
        openapi_url="/openapi.json" if documentacao else None,
    )

    app.add_api_route("/saude", saude, methods=["GET"])

    # O último middleware adicionado é o mais externo: o ProxyHeaders corrige o IP
    # antes de tudo, e os cabeçalhos de segurança cobrem também as respostas do CORS.
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.CORS_ORIGINS,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
        allow_headers=["Content-Type", "X-CSRF-Token"],
        # Retry-After: o front lê quanto esperar quando o login for bloqueado (429).
        expose_headers=["Retry-After"],
    )
    app.add_middleware(CabecalhosDeSeguranca, hsts=settings.AMBIENTE == "producao")
    if settings.PROXIES_CONFIAVEIS:
        app.add_middleware(ProxyHeadersMiddleware, trusted_hosts=settings.PROXIES_CONFIAVEIS)

    return app


app = criar_app()
