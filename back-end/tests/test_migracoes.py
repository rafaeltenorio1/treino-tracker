from pathlib import Path

RAIZ_BACKEND = Path(__file__).resolve().parent.parent


def _config():
    from alembic.config import Config

    cfg = Config(str(RAIZ_BACKEND / "alembic.ini"))
    cfg.set_main_option("script_location", str(RAIZ_BACKEND / "alembic"))
    return cfg


def test_models_e_migracoes_em_sincronia():
    """Equivale a `alembic check`: falha se algum model mudou sem migração
    (ou se um model novo não foi importado em models/__init__.py)."""
    from alembic import command

    command.check(_config())


def test_ultima_migracao_desce_e_sobe():
    """Garante que o downgrade da última migração funciona (inclusive a remoção
    manual de tipos enum) e que ela pode ser aplicada de novo."""
    from alembic import command

    cfg = _config()
    command.downgrade(cfg, "-1")
    command.upgrade(cfg, "head")
    command.check(cfg)


async def test_migracao_programa_as_fichas_que_ja_existiam(api, db):
    """Desce até antes da tabela programacao_ficha e sobe de novo, com fichas no banco."""
    import asyncio

    from alembic import command
    from sqlalchemy import select

    from models.programacao_ficha import ProgramacaoFicha

    for corpo in (
        {"nome": "A", "dias_semana": [1, 4]},
        {"nome": "Sem dia"},
        {"nome": "Arquivada", "dias_semana": [2]},
    ):
        ficha = (await api.pedir("POST", "/fichas", corpo)).json()
    await api.pedir("PATCH", f"/fichas/{ficha['id_ficha']}", {"arquivada": True})
    consulta = select(ProgramacaoFicha.id_ficha, ProgramacaoFicha.vezes, ProgramacaoFicha.desde, ProgramacaoFicha.ate)
    antes = (await db.execute(consulta)).all()
    await db.commit()  # solta a tabela para a migração poder apagá-la

    cfg = _config()
    await asyncio.to_thread(command.downgrade, cfg, "c340e5a07494")
    await asyncio.to_thread(command.upgrade, cfg, "head")

    assert len(antes) == 1
    assert (await db.execute(consulta)).all() == antes


async def test_migracao_do_descanso_padrao_com_dados(api, db, ex):
    import asyncio

    from alembic import command
    from sqlalchemy import text

    itens = [
        {"id_exercicio": ex["supino"], "descanso_s": segundos, "series": [{"repeticoes": 10}]}
        for segundos in (120, None, 90)
    ]
    await api.pedir("POST", "/fichas", {"nome": "A", "descanso_padrao_s": 60, "itens": itens})

    async def descansos():
        linhas = (await db.scalars(text("SELECT descanso_s FROM item_ficha ORDER BY ordem"))).all()
        await db.commit()  # solta a tabela para a próxima migração
        return linhas

    await db.commit()  # a fixture `ex` leu o catálogo: solta a tabela também
    cfg = _config()
    await asyncio.to_thread(command.downgrade, cfg, "7eee906a26aa")
    assert await descansos() == [120, 60, 90]
    await asyncio.to_thread(command.upgrade, cfg, "head")
    assert await descansos() == [120, 60, None]
