import asyncio
from contextlib import asynccontextmanager, suppress

from fastapi import Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession
from uvicorn.middleware.proxy_headers import ProxyHeadersMiddleware

from database import get_db
from routers import auth, compartilhamento, exercicios, fichas, historico, ilustracoes, lembrete, treinos
from utils.cabecalhos import CabecalhosDeSeguranca
from utils.config import settings
from utils.email import aguardar_envios
from utils.lembretes import executar_lembretes
from utils.limpeza import executar_limpeza_periodica


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Tarefas em segundo plano enquanto a API estiver no ar.
    tarefas = [
        asyncio.create_task(executar_limpeza_periodica()),
        asyncio.create_task(executar_lembretes()),
    ]
    yield
    for tarefa in tarefas:
        tarefa.cancel()
    for tarefa in tarefas:
        with suppress(asyncio.CancelledError):
            await tarefa
    # Dá até 10 s para os e-mails já agendados saírem antes de desligar.
    await aguardar_envios(timeout=10)


async def saude(db: AsyncSession = Depends(get_db)):
    """Usada pelo healthcheck do Docker: confere a API e a conexão com o banco."""
    resultado = await db.scalar(text("SELECT 1"))
    return {"api": "ok", "banco": resultado == 1}


def criar_app() -> FastAPI:
    # Em produção, a documentação some: não expõe o mapa das rotas.
    documentacao = settings.AMBIENTE == "desenvolvimento"
    app = FastAPI(
        title="Anilha",
        version="0.1.0",
        lifespan=lifespan,
        docs_url="/docs" if documentacao else None,
        redoc_url="/redoc" if documentacao else None,
        openapi_url="/openapi.json" if documentacao else None,
    )

    app.add_api_route("/saude", saude, methods=["GET"])
    app.include_router(auth.router)
    app.include_router(exercicios.router)
    app.include_router(ilustracoes.router)
    app.include_router(fichas.router)
    app.include_router(compartilhamento.router)
    app.include_router(treinos.router)
    app.include_router(historico.router)
    app.include_router(lembrete.router)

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
