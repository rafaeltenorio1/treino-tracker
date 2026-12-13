"""Quando uma série é recorde (regra em utils/recordes.py), pela API."""

from datetime import datetime, timedelta, timezone

import pytest

from test_treinos import api, ex, outra  # noqa: F401  (fixtures)


@pytest.fixture
async def treino(api):  # noqa: F811
    inicio = datetime.now(timezone.utc) - timedelta(hours=2)
    return await api.iniciar(iniciada_em=inicio.isoformat())


async def _fazer(api, treino, id_exercicio, *series, **campos):  # noqa: F811
    """Registra (carga, repetições) em sequência; devolve os recordes de cada série."""
    saida = []
    for carga, repeticoes in series:
        r = await api.serie(treino, id_exercicio, carga=carga, repeticoes=repeticoes, **campos)
        assert r.status_code == 201, r.text
        saida.append(r.json()["recordes"])
    return saida


async def test_primeira_serie_nao_e_recorde(api, treino, ex):  # noqa: F811
    assert await _fazer(api, treino, ex["supino"], ("60", 10)) == [[]]


async def test_mais_carga_e_recorde_mesmo_com_menos_repeticoes(api, treino, ex):  # noqa: F811
    assert await _fazer(api, treino, ex["supino"], ("60", 10), ("62.5", 3)) == [[], ["carga"]]


async def test_mais_repeticoes_com_o_mesmo_peso(api, treino, ex):  # noqa: F811
    feito = await _fazer(api, treino, ex["supino"], ("60", 10), ("60", 10), ("60", 11))
    assert feito == [[], [], ["repeticoes"]]


async def test_peso_menor_nao_bate_o_que_ja_foi_feito_com_mais_peso(api, treino, ex):  # noqa: F811
    feito = await _fazer(api, treino, ex["supino"], ("75", 8), ("80", 10), ("75", 9), ("75", 11))
    assert feito == [[], ["carga"], [], ["repeticoes"]]


async def test_peso_menor_nunca_usado_nao_e_recorde(api, treino, ex):  # noqa: F811
    assert await _fazer(api, treino, ex["supino"], ("80", 5), ("40", 30)) == [[], []]


async def test_aquecimento_e_serie_sem_repeticao_nao_contam(api, treino, ex):  # noqa: F811
    await _fazer(api, treino, ex["supino"], ("60", 10))
    assert await _fazer(api, treino, ex["supino"], ("90", 10), tipo="aquecimento") == [[]]
    assert await _fazer(api, treino, ex["supino"], ("100", 0)) == [[]]
    assert await _fazer(api, treino, ex["supino"], ("61", 1)) == [["carga"]]


async def test_quedas_nao_somam(api, treino, ex):  # noqa: F811
    await _fazer(api, treino, ex["supino"], ("60", 10))
    quedas = [{"carga": "50", "repeticoes": 10}]
    assert await _fazer(api, treino, ex["supino"], ("60", 9), tipo="dropset", quedas=quedas) == [[]]
    # A primeira parte conta como qualquer série.
    assert await _fazer(api, treino, ex["supino"], ("60", 11), tipo="dropset", quedas=quedas) == [["repeticoes"]]


async def test_peso_corporal_e_carga_extra(api, treino, ex):  # noqa: F811
    feito = await _fazer(api, treino, ex["barra"], (None, 8), (None, 9), ("10", 5), (None, 10))
    assert feito == [[], ["repeticoes"], ["carga"], ["repeticoes"]]


async def test_exercicio_de_tempo(api, treino, ex):  # noqa: F811
    recordes = []
    for segundos in (45, 40, 60):
        r = await api.serie(treino, ex["prancha"], carga=None, repeticoes=None, duracao_s=segundos)
        recordes.append(r.json()["recordes"])
    assert recordes == [[], [], ["duracao"]]


async def test_cada_pessoa_e_cada_exercicio_tem_as_proprias_marcas(api, outra, treino, ex):  # noqa: F811
    await _fazer(api, treino, ex["supino"], ("60", 10))
    assert await _fazer(api, treino, ex["rosca"], ("70", 10)) == [[]]
    da_outra = await outra.iniciar()
    assert await _fazer(outra, da_outra, ex["supino"], ("50", 5), ("55", 5)) == [[], ["carga"]]


async def test_corrigir_ou_apagar_muda_os_recordes_seguintes(api, treino, ex):  # noqa: F811
    await _fazer(api, treino, ex["supino"], ("60", 10), ("600", 10), ("65", 10))
    _, errada, _ = (await api.obter(treino))["series"]

    async def recordes():
        return [s["recordes"] for s in (await api.obter(treino))["series"]]

    assert await recordes() == [[], ["carga"], []]
    caminho = f"/treinos/{treino['id_sessao_treino']}/series/{errada['id_serie']}"
    r = await api.pedir("PATCH", caminho, {"carga": "60"})
    assert r.json()["recordes"] == []
    assert await recordes() == [[], [], ["carga"]]
    await api.pedir("DELETE", caminho)
    assert await recordes() == [[], ["carga"]]


async def test_serie_offline_atrasada_e_comparada_com_o_que_veio_antes_dela(api, treino, ex):  # noqa: F811
    agora = datetime.now(timezone.utc)
    horario = lambda minutos: (agora - timedelta(minutes=minutos)).isoformat()  # noqa: E731
    await _fazer(api, treino, ex["supino"], ("60", 10), concluida_em=horario(60))
    assert await _fazer(api, treino, ex["supino"], ("70", 10), concluida_em=horario(20)) == [["carga"]]
    # Feita antes da de 70 kg, mas chegou depois: na hora, foi recorde.
    assert await _fazer(api, treino, ex["supino"], ("65", 10), concluida_em=horario(40)) == [["carga"]]


async def test_em_exercicio_assistido_menos_ajuda_e_recorde(api, treino, ex):  # noqa: F811
    feito = await _fazer(
        api, treino, ex["assistida"],
        ("30", 8), ("40", 12), ("20", 5), ("30", 9), ("40", 9), ("0", 1),
    )
    # Mais ajuda (40 kg) nunca é recorde; menos ajuda é; e 30×9 supera 30×8.
    assert feito == [[], [], ["carga"], ["repeticoes"], [], ["carga"]]
