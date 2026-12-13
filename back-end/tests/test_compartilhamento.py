"""Compartilhar a ficha por link: criar, ver sem conta, copiar e cancelar."""

import asyncio
import uuid

import pytest

from apoio import criar_cliente


@pytest.fixture
async def proprio(api):
    """Exercício personalizado da dona da ficha."""
    corpo = {
        "nome": "Rosca da Ana",
        "tipo": "carga_repeticoes",
        "equipamento": "polia",
        "musculos_principais": ["biceps"],
        "musculos_secundarios": ["antebraco"],
    }
    return (await api.pedir("POST", "/exercicios", corpo)).json()


@pytest.fixture
async def ficha(api, ex, proprio):
    corpo = {
        "nome": "Treino A",
        "descanso_padrao_s": 60,
        "dias_semana": [1, 4],
        "itens": [
            {
                "id_exercicio": ex["supino"],
                "descanso_s": 120,
                "grupo": 1,
                "observacao": "cotovelo fechado",
                "series": [{"repeticoes": 8, "repeticoes_max": 12}, {"tipo": "dropset", "repeticoes": 10, "extras": 2}],
            },
            {"id_exercicio": proprio["id_exercicio"], "grupo": 1, "series": [{"repeticoes": 15}]},
        ],
    }
    r = await api.pedir("POST", "/fichas", corpo)
    assert r.status_code == 201, r.text
    return r.json()


def _caminho(ficha):
    return f"/fichas/{ficha['id_ficha']}/compartilhamento"


async def _compartilhar(api, ficha):
    r = await api.pedir("POST", _caminho(ficha))
    assert r.status_code == 201, r.text
    return r.json()


async def _copiar(quem, link):
    r = await quem.pedir("POST", f"/compartilhadas/{link['token']}/copiar")
    assert r.status_code == 201, r.text
    return r.json()


def _chaves(valor):
    """Todas as chaves do JSON, em qualquer nível."""
    if isinstance(valor, dict):
        return set(valor) | {c for v in valor.values() for c in _chaves(v)}
    if isinstance(valor, list):
        return {c for v in valor for c in _chaves(v)}
    return set()


# --- Link ---


async def test_compartilhar_de_novo_devolve_o_mesmo_link(api, ficha):
    link = await _compartilhar(api, ficha)
    assert link["url"].endswith(f"/#/compartilhada/{link['token']}")
    assert len(link["token"]) >= 43  # 256 bits

    r = await api.pedir("POST", _caminho(ficha))
    assert r.status_code == 200 and r.json() == link
    assert (await api.client.get(_caminho(ficha))).json() == link


async def test_dois_toques_simultaneos_criam_um_link_so(api, ficha):
    respostas = await asyncio.gather(*(api.pedir("POST", _caminho(ficha)) for _ in range(4)))
    assert sorted(r.status_code for r in respostas) == [200, 200, 200, 201]
    assert len({r.json()["token"] for r in respostas}) == 1


async def test_cancelar_derruba_o_link_e_o_proximo_e_outro(api, ficha):
    link = await _compartilhar(api, ficha)
    assert (await api.pedir("DELETE", _caminho(ficha))).status_code == 204
    assert (await api.pedir("DELETE", _caminho(ficha))).status_code == 404
    assert (await api.client.get(_caminho(ficha))).status_code == 404
    assert (await api.client.get(f"/compartilhadas/{link['token']}")).status_code == 404
    assert (await _compartilhar(api, ficha))["token"] != link["token"]


async def test_so_o_dono_mexe_no_link(api, outra, ficha):
    await _compartilhar(api, ficha)
    for metodo in ("POST", "GET", "DELETE"):
        assert (await outra.pedir(metodo, _caminho(ficha))).status_code == 404, metodo
    assert (await api.client.get(_caminho(ficha))).status_code == 200


async def test_ficha_arquivada_nao_e_compartilhada(api, ficha):
    link = await _compartilhar(api, ficha)
    await api.pedir("PATCH", f"/fichas/{ficha['id_ficha']}", {"arquivada": True})
    assert (await api.client.get(f"/compartilhadas/{link['token']}")).status_code == 404
    assert (await api.pedir("POST", _caminho(ficha))).status_code == 409


async def test_apagar_a_ficha_apaga_o_link(api, ficha):
    link = await _compartilhar(api, ficha)
    r = await api.pedir("DELETE", f"/fichas/{ficha['id_ficha']}")
    assert r.json() == {"acao": "apagado"}
    assert (await api.client.get(f"/compartilhadas/{link['token']}")).status_code == 404


# --- Ver ---


async def test_quem_tem_o_link_ve_a_ficha_sem_conta(api, ficha):
    link = await _compartilhar(api, ficha)
    async with criar_cliente() as visitante:
        r = await visitante.get(f"/compartilhadas/{link['token']}")
    assert r.status_code == 200, r.text
    vista = r.json()
    assert (vista["nome"], vista["compartilhada_por"]) == ("Treino A", "Ana")
    supino, rosca = vista["itens"]
    assert supino["exercicio"]["nome"] == "Supino reto com barra"
    assert supino["observacao"] == "cotovelo fechado"
    assert supino["series"][1]["extras"] == 2
    # O descanso já vem resolvido: próprio e padrão da ficha.
    assert (supino["descanso_s"], rosca["descanso_s"]) == (120, 60)
    assert rosca["exercicio"]["nome"] == "Rosca da Ana"


async def test_o_link_nao_expoe_ids_nem_dados_pessoais(api, ex, ficha):
    await api.pedir("PATCH", "/auth/me", {"nome": "Ana Souza Lima"})
    treino = await api.iniciar(id_ficha=ficha["id_ficha"])
    await api.serie(treino, ex["supino"], carga="77.77")

    link = await _compartilhar(api, ficha)
    r = await api.client.get(f"/compartilhadas/{link['token']}")
    assert r.json()["compartilhada_por"] == "Ana"
    for segredo in ("Souza", "example.com", "77.77"):
        assert segredo not in r.text
    assert not [c for c in _chaves(r.json()) if c.startswith("id_") or c in ("carga", "dias_semana")]


async def test_o_link_mostra_a_versao_atual(api, ficha):
    link = await _compartilhar(api, ficha)
    await api.pedir("PATCH", f"/fichas/{ficha['id_ficha']}", {"nome": "Treino novo"})
    assert (await api.client.get(f"/compartilhadas/{link['token']}")).json()["nome"] == "Treino novo"


async def test_link_inexistente(api, ficha):
    assert (await api.client.get(f"/compartilhadas/{uuid.uuid4().hex}")).status_code == 404
    assert (await api.pedir("POST", f"/compartilhadas/{uuid.uuid4().hex}/copiar")).status_code == 404


# --- Copiar ---


async def test_copia_e_independente_da_original(api, outra, ex, ficha):
    link = await _compartilhar(api, ficha)
    copia = await _copiar(outra, link)

    assert copia["id_ficha"] != ficha["id_ficha"]
    assert copia["nome"] == "Treino A" and copia["descanso_padrao_s"] == 60
    assert copia["dias_semana"] == []  # não entra na sequência de quem copiou
    assert [i["descanso_s"] for i in copia["itens"]] == [120, None]
    assert [i["grupo"] for i in copia["itens"]] == [1, 1]
    sem_id = lambda i: [{k: v for k, v in s.items() if k != "id_serie_planejada"} for s in i["series"]]  # noqa: E731
    assert [sem_id(i) for i in copia["itens"]] == [sem_id(i) for i in ficha["itens"]]
    assert copia["itens"][0]["exercicio"]["id_exercicio"] == ex["supino"]

    # Cancelar o link e mudar a original não afetam a cópia, e vice-versa.
    await api.pedir("DELETE", _caminho(ficha))
    await api.pedir("PUT", f"/fichas/{ficha['id_ficha']}/itens", {"itens": []})
    assert (await outra.client.get(f"/fichas/{copia['id_ficha']}")).json() == copia
    # A pessoa treina com ela normalmente.
    treino = await outra.iniciar(id_ficha=copia["id_ficha"])
    assert len(treino["itens"]) == 2


async def test_exercicio_personalizado_vira_de_quem_copiou(api, outra, ficha, proprio):
    link = await _compartilhar(api, ficha)
    copiado = (await _copiar(outra, link))["itens"][1]["exercicio"]
    assert copiado["id_exercicio"] != proprio["id_exercicio"]
    assert copiado["personalizado"] is True
    assert {k: v for k, v in copiado.items() if k != "id_exercicio"} == {
        k: v for k, v in proprio.items() if k != "id_exercicio"
    }
    # O original continua invisível para quem copiou.
    assert (await outra.client.get(f"/exercicios/{proprio['id_exercicio']}")).status_code == 404

    # Copiar de novo aproveita o exercício já criado.
    de_novo = await _copiar(outra, link)
    assert de_novo["itens"][1]["exercicio"]["id_exercicio"] == copiado["id_exercicio"]
    assert de_novo["ordem"] == 1


async def test_copiar_a_propria_ficha_duplica(api, ficha, proprio):
    copia = await _copiar(api, await _compartilhar(api, ficha))
    assert copia["id_ficha"] != ficha["id_ficha"]
    assert copia["itens"][1]["exercicio"]["id_exercicio"] == proprio["id_exercicio"]


async def test_copiar_exige_conta_e_csrf(api, outra, ficha):
    link = await _compartilhar(api, ficha)
    caminho = f"/compartilhadas/{link['token']}/copiar"
    async with criar_cliente() as visitante:
        assert (await visitante.post(caminho)).status_code in (401, 403)
    assert (await outra.client.post(caminho)).status_code == 403
    assert (await outra.client.get("/fichas")).json() == []
