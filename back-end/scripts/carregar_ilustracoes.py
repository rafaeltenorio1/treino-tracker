"""Grava no banco as ilustrações de uma pasta, com <slug>.jpg (parada) e <slug>.gif (animada).

Da raiz do projeto, com a API no ar:
    docker compose cp .claude/ilustracoes api:/tmp/ilustracoes
    docker compose exec api python -m scripts.carregar_ilustracoes /tmp/ilustracoes

Pode rodar de novo à vontade: só grava o que mudou e não apaga nada.
"""

import asyncio
import hashlib
import sys
from dataclasses import dataclass, field
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

import models  # noqa: F401  (registra todas as tabelas, para as chaves estrangeiras)
from database import SessionLocal, engine
from models.exercicio import Exercicio
from models.ilustracao import Ilustracao

# Os primeiros bytes dizem o tipo de verdade, qualquer que seja o nome do arquivo.
INICIO_JPG = b"\xff\xd8\xff"
INICIO_GIF = (b"GIF87a", b"GIF89a")


@dataclass
class Resultado:
    gravadas: int = 0
    iguais: int = 0
    recusadas: list[str] = field(default_factory=list)


async def carregar(db: AsyncSession, pasta: Path) -> Resultado:
    resultado = Resultado()
    # Só o catálogo tem slug.
    consulta = select(Exercicio).where(Exercicio.slug.is_not(None))
    exercicios = {exercicio.slug: exercicio for exercicio in await db.scalars(consulta)}
    versoes = dict((await db.execute(select(Ilustracao.id_exercicio, Ilustracao.versao))).all())

    for slug in sorted({arquivo.stem for arquivo in pasta.iterdir() if arquivo.suffix in (".jpg", ".gif")}):
        exercicio = exercicios.get(slug)
        if exercicio is None:
            resultado.recusadas.append(f"{slug}: não está no catálogo")
            continue
        try:
            parada = (pasta / f"{slug}.jpg").read_bytes()
            animada = (pasta / f"{slug}.gif").read_bytes()
        except FileNotFoundError as erro:
            resultado.recusadas.append(f"{slug}: falta {Path(erro.filename).name}")
            continue
        if not parada.startswith(INICIO_JPG) or not animada.startswith(INICIO_GIF):
            resultado.recusadas.append(f"{slug}: o conteúdo não é de um .jpg e um .gif")
            continue

        versao = hashlib.sha256(parada + animada).hexdigest()[:12]
        if versoes.get(exercicio.id_exercicio) == versao:
            resultado.iguais += 1
            continue

        ilustracao = await db.scalar(
            select(Ilustracao).where(Ilustracao.id_exercicio == exercicio.id_exercicio)
        )
        if ilustracao is None:
            ilustracao = Ilustracao(id_exercicio=exercicio.id_exercicio)
            db.add(ilustracao)
        ilustracao.versao, ilustracao.parada, ilustracao.animada = versao, parada, animada
        exercicio.imagem = f"ilustracoes/{versao}/{slug}"
        resultado.gravadas += 1

    # Tudo ou nada: o endereço em exercicio.imagem nunca aponta para uma imagem que não entrou.
    await db.commit()
    return resultado


async def main(pasta: Path) -> None:
    async with SessionLocal() as db:
        resultado = await carregar(db, pasta)
    await engine.dispose()
    print(f"{resultado.gravadas} gravadas, {resultado.iguais} já estavam iguais.")
    for recusada in resultado.recusadas:
        print("Recusada:", recusada)


if __name__ == "__main__":
    if len(sys.argv) != 2 or not Path(sys.argv[1]).is_dir():
        sys.exit("Uso: python -m scripts.carregar_ilustracoes <pasta>")
    asyncio.run(main(Path(sys.argv[1])))
