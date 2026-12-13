"""Programação semanal das fichas e a sequência de semanas cumpridas."""

from datetime import datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo

import pytest
from sqlalchemy import select, update

FUSO = ZoneInfo("America/Sao_Paulo")
UMA_SEMANA = timedelta(days=7)


def _segunda(semanas_atras=0):
    hoje = datetime.now(FUSO).date()
    return hoje - timedelta(days=hoje.weekday()) - UMA_SEMANA * semanas_atras


async def _ficha(api, ex, nome="A", dias=(1,)):
    corpo = {
        "nome": nome,
        "dias_semana": list(dias),
        "itens": [{"id_exercicio": ex["supino"], "series": [{"repeticoes": 10}]}],
    }
    r = await api.pedir("POST", "/fichas", corpo)
    assert r.status_code == 201, r.text
    return r.json()


async def _patch(api, ficha, **dados):
    r = await api.pedir("PATCH", f"/fichas/{ficha['id_ficha']}", dados)
    assert r.status_code == 200, r.text


async def _treinar(api, ex, ficha=None, semanas_atras=0, dia=2):
    """Treino feito e finalizado. `dia`: 1 = segunda ... 7 = domingo (só em semanas passadas)."""
    if semanas_atras:
        quando = datetime.combine(_segunda(semanas_atras) + timedelta(days=dia - 1), time(12), FUSO)
    else:
        quando = datetime.now(timezone.utc)
    treino = await api.iniciar(
        iniciada_em=quando.isoformat(), **({"id_ficha": ficha["id_ficha"]} if ficha else {})
    )
    await api.serie(treino, ex["supino"], concluida_em=quando.isoformat())
    r = await api.editar(treino, finalizada_em=quando.isoformat())
    assert r.status_code == 200, r.text
    return treino


async def _envelhecer(db, semanas):
    """Faz de conta que a programação atual começou há `semanas` semanas."""
    from models.programacao_ficha import ProgramacaoFicha

    await db.execute(
        update(ProgramacaoFicha)
        .where(ProgramacaoFicha.desde == _segunda())
        .values(desde=_segunda(semanas))
    )
    await db.commit()


async def _periodos(db):
    from models.programacao_ficha import ProgramacaoFicha

    db.expire_all()
    linhas = await db.scalars(select(ProgramacaoFicha).order_by(ProgramacaoFicha.desde))
    return [(p.vezes, p.desde, p.ate) for p in linhas]


async def _sequencia(api):
    r = await api.client.get("/historico/sequencia")
    assert r.status_code == 200, r.text
    return r.json()


# --- Registro da programação ---


async def test_criar_ficha_programa_a_semana_atual(api, ex, db):
    await _ficha(api, ex, dias=(1, 4))
    await _ficha(api, ex, nome="Sem dia", dias=())
    assert await _periodos(db) == [(2, _segunda(), None)]


async def test_mudanca_na_mesma_semana_so_atualiza(api, ex, db):
    ficha = await _ficha(api, ex, dias=(1, 4))
    await _patch(api, ficha, dias_semana=[1])
    assert await _periodos(db) == [(1, _segunda(), None)]
    await _patch(api, ficha, dias_semana=[])
    assert await _periodos(db) == []


async def test_mudanca_preserva_as_semanas_passadas(api, ex, db):
    ficha = await _ficha(api, ex, dias=(1, 4))
    await _envelhecer(db, 3)
    await _patch(api, ficha, dias_semana=[2, 5])  # outros dias, mesma quantidade
    assert await _periodos(db) == [(2, _segunda(3), None)]
    await _patch(api, ficha, dias_semana=[2])
    assert await _periodos(db) == [(2, _segunda(3), _segunda()), (1, _segunda(), None)]
    await _patch(api, ficha, arquivada=True)
    assert await _periodos(db) == [(2, _segunda(3), _segunda())]
    await _patch(api, ficha, arquivada=False)
    assert await _periodos(db) == [(2, _segunda(3), _segunda()), (1, _segunda(), None)]


async def test_ficha_de_semanas_passadas_e_arquivada_mesmo_sem_treino(api, ex, db):
    """Apagá-la transformaria semanas não cumpridas em semanas de férias."""
    ficha = await _ficha(api, ex)
    await _envelhecer(db, 2)
    r = await api.pedir("DELETE", f"/fichas/{ficha['id_ficha']}")
    assert r.json() == {"acao": "arquivado"}
    assert await _periodos(db) == [(1, _segunda(2), _segunda())]


# --- Sequência ---


async def test_sem_nada_programado(api):
    s = await _sequencia(api)
    assert (s["atual"], s["melhor"], s["faltam"]) == (0, 0, [])
    assert s["semana"]["situacao"] == "sem_programacao"


async def test_treinar_em_outro_dia_da_semana_vale(api, ex, db):
    """Programado na segunda, feito no domingo."""
    ficha = await _ficha(api, ex, dias=(1,))
    await _envelhecer(db, 2)
    await _treinar(api, ex, ficha, semanas_atras=2, dia=7)
    await _treinar(api, ex, ficha, semanas_atras=1, dia=1)

    s = await _sequencia(api)
    assert (s["atual"], s["melhor"]) == (2, 2)
    assert s["semana"]["situacao"] == "em_andamento"  # incompleta, mas não quebra
    assert s["faltam"] == [{"id_ficha": ficha["id_ficha"], "nome": "A", "vezes": 1}]

    await _treinar(api, ex, ficha)
    s = await _sequencia(api)
    assert (s["atual"], s["melhor"], s["faltam"]) == (3, 3, [])


async def test_repetir_uma_ficha_nao_compensa_outra(api, ex, db):
    a = await _ficha(api, ex, nome="A")
    await _ficha(api, ex, nome="B", dias=(3,))
    await _envelhecer(db, 1)
    for dia in (1, 3):
        await _treinar(api, ex, a, semanas_atras=1, dia=dia)
    await _treinar(api, ex, semanas_atras=1, dia=5)  # livre

    semana = (await api.client.get("/historico/semanas", params={"quantidade": 2})).json()[0]
    assert semana["situacao"] == "nao_cumprida"
    assert (semana["treinos"], semana["programados"], semana["cumpridos"]) == (3, 2, 1)
    assert semana["inicio"] == _segunda(1).isoformat()
    assert (await _sequencia(api))["atual"] == 0


async def test_ficha_duas_vezes_na_semana(api, ex, db):
    ficha = await _ficha(api, ex, dias=(1, 4))
    await _envelhecer(db, 1)
    await _treinar(api, ex, ficha, semanas_atras=1, dia=1)
    assert (await _sequencia(api))["atual"] == 0
    await _treinar(api, ex, ficha, semanas_atras=1, dia=2)
    assert (await _sequencia(api))["atual"] == 1


async def test_semana_perdida_zera_mas_a_melhor_fica(api, ex, db):
    ficha = await _ficha(api, ex)
    await _envelhecer(db, 4)
    for semanas_atras in (4, 3, 1):  # faltou há duas semanas
        await _treinar(api, ex, ficha, semanas_atras=semanas_atras)
    s = await _sequencia(api)
    assert (s["atual"], s["melhor"]) == (1, 2)


async def test_ferias_pausam_a_sequencia(api, ex, db):
    from models.programacao_ficha import ProgramacaoFicha

    ficha = await _ficha(api, ex)
    await _envelhecer(db, 1)
    # Também valeu de 4 a 3 semanas atrás; há 2 semanas não havia nada programado.
    db.add(ProgramacaoFicha(id_ficha=ficha["id_ficha"], vezes=1, desde=_segunda(4), ate=_segunda(2)))
    await db.commit()
    for semanas_atras in (4, 3, 1):
        await _treinar(api, ex, ficha, semanas_atras=semanas_atras)
    assert (await _sequencia(api))["atual"] == 3


async def test_mudar_a_rotina_nao_apaga_o_que_ja_foi_cumprido(api, ex, db):
    ficha = await _ficha(api, ex, dias=(1,))
    await _envelhecer(db, 2)
    for semanas_atras in (2, 1):
        await _treinar(api, ex, ficha, semanas_atras=semanas_atras)
    await _patch(api, ficha, dias_semana=[1, 3, 5])
    s = await _sequencia(api)
    assert s["atual"] == 2
    # A mudança já vale para esta semana.
    assert s["faltam"][0]["vezes"] == 3


async def test_excluir_ficha_usada_mantem_a_sequencia(api, ex, db):
    ficha = await _ficha(api, ex)
    await _envelhecer(db, 1)
    await _treinar(api, ex, ficha, semanas_atras=1)
    await api.pedir("DELETE", f"/fichas/{ficha['id_ficha']}")
    s = await _sequencia(api)
    assert s["atual"] == 1 and s["semana"]["situacao"] == "sem_programacao"


async def test_treino_aberto_ou_vazio_nao_conta(api, ex):
    from utils.treinos import prazo_abandono

    ficha = await _ficha(api, ex)
    antes = datetime.now(timezone.utc) - prazo_abandono() - timedelta(minutes=1)
    await api.iniciar(id_ficha=ficha["id_ficha"], iniciada_em=antes.isoformat())
    aberto = await api.iniciar(id_ficha=ficha["id_ficha"])  # fecha o anterior, vazio
    await api.serie(aberto, ex["supino"])
    assert (await _sequencia(api))["atual"] == 0


@pytest.mark.parametrize("fuso, semana", [("Pacific/Kiritimati", 1), ("Pacific/Pago_Pago", 2)])
async def test_a_semana_segue_o_fuso_da_pessoa(api, ex, db, fuso, semana):
    """Segunda-feira 0h30 em UTC: já é segunda em Kiritimati e ainda é domingo em Pago Pago."""
    from models.usuario import Usuario

    await db.execute(update(Usuario).values(fuso=fuso))
    await db.commit()
    hoje = datetime.now(ZoneInfo(fuso)).date()
    segunda = hoje - timedelta(days=hoje.weekday())
    quando = datetime.combine(segunda - UMA_SEMANA, time(0, 30), timezone.utc)
    treino = await api.iniciar(iniciada_em=quando.isoformat())
    await api.serie(treino, ex["supino"], concluida_em=quando.isoformat())
    await api.editar(treino, finalizada_em=quando.isoformat())

    semanas = (await api.client.get("/historico/semanas", params={"quantidade": 3})).json()
    assert semanas[-1]["inicio"] == segunda.isoformat()
    assert [s["treinos"] for s in reversed(semanas)].index(1) == semana


async def test_cada_pessoa_tem_a_propria_sequencia(api, outra, ex):
    await _treinar(outra, ex, await _ficha(outra, ex))
    assert (await _sequencia(outra))["atual"] == 1
    s = await _sequencia(api)
    assert s["atual"] == 0 and s["semana"]["treinos"] == 0
