"""Registro do que está programado em cada semana (tabela programacao_ficha)."""

from datetime import date

from sqlalchemy import Date, cast, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from models.ficha import Ficha
from models.programacao_ficha import ProgramacaoFicha


def segunda_de(momento, fuso: str):
    """Expressão SQL: a segunda-feira da semana de um instante, no fuso da pessoa.
    date_trunc('week') usa a semana ISO, que começa na segunda."""
    return cast(func.date_trunc("week", func.timezone(fuso, momento)), Date)


async def semana_atual(db: AsyncSession, fuso: str) -> date:
    return await db.scalar(select(segunda_de(func.now(), fuso)))


async def registrar_programacao(db: AsyncSession, ficha: Ficha, fuso: str) -> None:
    """Chamada depois de criar a ficha ou mudar os dias ou o arquivamento. A mudança vale já
    para a semana atual; as passadas ficam como estavam. A ficha precisa estar gravada
    (flush) e travada pela rota. Não faz commit."""
    segunda = await semana_atual(db, fuso)
    vezes = 0 if ficha.arquivada else len(ficha.dias)
    vigente = await db.scalar(
        select(ProgramacaoFicha).where(
            ProgramacaoFicha.id_ficha == ficha.id_ficha, ProgramacaoFicha.ate.is_(None)
        )
    )

    if vigente is not None:
        if vigente.vezes == vezes:
            return
        if vigente.desde >= segunda:
            # Começou nesta semana: não há passado a preservar.
            if vezes:
                vigente.vezes = vezes
            else:
                await db.delete(vigente)
            return
        vigente.ate = segunda
    if vezes:
        db.add(ProgramacaoFicha(id_ficha=ficha.id_ficha, vezes=vezes, desde=segunda))
