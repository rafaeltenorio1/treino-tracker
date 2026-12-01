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
