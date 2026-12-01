"""Sessão persistente: sem validade total, expira após SESSAO_INATIVIDADE_DIAS sem uso.
O uso renova o prazo no banco e no Max-Age do cookie, no máximo uma vez a cada
SESSAO_RENOVACAO_HORAS."""

from datetime import datetime, timedelta, timezone

from sqlalchemy import select, update


async def _sessoes(db):
    from models.sessao import Sessao

    db.expire_all()
    return (await db.scalars(select(Sessao))).all()


async def _mover_sessao(db, criada_ha: timedelta, ultimo_acesso_ha: timedelta):
    from models.sessao import Sessao

    agora = datetime.now(timezone.utc)
    await db.execute(
        update(Sessao).values(criada_em=agora - criada_ha, ultimo_acesso_em=agora - ultimo_acesso_ha)
    )
    await db.commit()
    return agora - ultimo_acesso_ha


def _max_age(resposta) -> int:
    for parte in resposta.headers["set-cookie"].split(";"):
        nome, _, valor = parte.strip().partition("=")
        if nome.lower() == "max-age":
            return int(valor)
    raise AssertionError("cookie sem Max-Age")


async def test_cookie_dura_o_prazo_de_inatividade(client):
    from apoio import cadastrar, login
    from utils.config import settings

    await cadastrar(client)
    resposta = await login(client)

    # Com Max-Age o cookie sobrevive ao fechar o navegador (e o PWA).
    assert _max_age(resposta) == settings.SESSAO_INATIVIDADE_DIAS * 24 * 60 * 60


async def test_sessao_sobrevive_a_semanas_sem_uso(logado, db):
    await _mover_sessao(db, timedelta(days=60), timedelta(days=60))

    assert (await logado.get("/auth/me")).status_code == 200


async def test_sessao_nao_tem_validade_total(logado, db):
    """Criada há mais de um ano, mas usada há pouco: continua valendo."""
    await _mover_sessao(db, timedelta(days=400), timedelta(days=2))

    assert (await logado.get("/auth/me")).status_code == 200


async def test_sessao_inativa_alem_do_prazo_e_recusada_e_apagada(logado, db):
    from utils.config import settings

    prazo = timedelta(days=settings.SESSAO_INATIVIDADE_DIAS)
    await _mover_sessao(db, prazo + timedelta(days=1), prazo + timedelta(minutes=1))

    assert (await logado.get("/auth/me")).status_code == 401
    assert await _sessoes(db) == []


async def test_uso_depois_do_periodo_renova_banco_e_cookie(logado, db):
    from utils.config import COOKIE_SESSAO, settings

    antigo = await _mover_sessao(
        db, timedelta(days=30), timedelta(hours=settings.SESSAO_RENOVACAO_HORAS + 1)
    )
    token = logado.cookies[COOKIE_SESSAO]

    resposta = await logado.get("/auth/me")

    assert resposta.status_code == 200
    # O mesmo token, com o prazo do cookie reiniciado.
    assert f"{COOKIE_SESSAO}={token}" in resposta.headers["set-cookie"]
    assert _max_age(resposta) == settings.SESSAO_INATIVIDADE_DIAS * 24 * 60 * 60
    [sessao] = await _sessoes(db)
    assert sessao.ultimo_acesso_em > antigo + timedelta(hours=1)


async def test_uso_dentro_do_periodo_nao_regrava(logado, db):
    antigo = await _mover_sessao(db, timedelta(days=1), timedelta(hours=1))

    resposta = await logado.get("/auth/me")

    assert resposta.status_code == 200
    assert "set-cookie" not in resposta.headers
    [sessao] = await _sessoes(db)
    assert sessao.ultimo_acesso_em == antigo
