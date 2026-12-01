"""Funções de apoio compartilhadas pelos testes."""

from contextlib import asynccontextmanager

# Mesma origem do CORS_ORIGINS de desenvolvimento (porta própria do treino).
ORIGEM_FRONT = "http://localhost:5501"


@asynccontextmanager
async def criar_cliente(origem: str | None = ORIGEM_FRONT):
    """Cliente HTTP que chama a API em memória. Cada cliente tem seus próprios cookies,
    então dois clientes simulam dois navegadores (duas sessões)."""
    from httpx import ASGITransport, AsyncClient

    from main import app

    headers = {"Origin": origem} if origem else {}
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://testserver", headers=headers
    ) as c:
        yield c
