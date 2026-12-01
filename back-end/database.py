import os
from urllib.parse import quote_plus

from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase

# quote_plus protege a URL se a senha tiver caracteres como "@", ":" ou "/".
postgres_user = quote_plus(os.getenv("POSTGRES_USER", "postgres"))
postgres_password = quote_plus(os.getenv("POSTGRES_PASSWORD", "postgres"))
postgres_host = os.getenv("POSTGRES_HOST", "db")
postgres_port = os.getenv("POSTGRES_PORT", "5432")
postgres_db = os.getenv("POSTGRES_DB", "treino")

URL = (
    f"postgresql+psycopg://{postgres_user}:{postgres_password}"
    f"@{postgres_host}:{postgres_port}/{postgres_db}"
)

engine = create_async_engine(URL)
# expire_on_commit=False: os objetos continuam legíveis depois do commit,
# sem disparar uma nova consulta (que no modo assíncrono daria erro).
SessionLocal = async_sessionmaker(engine, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


async def get_db():
    async with SessionLocal() as session:
        yield session
