"""Lista de treinos, evolução por exercício, melhores marcas e músculos."""

from datetime import datetime, timedelta, timezone

import pytest


async def _treino(api, dias_atras, *series):
    """Treino finalizado há N dias. Cada série: (id_exercicio, dados)."""
    quando = datetime.now(timezone.utc) - timedelta(days=dias_atras)
    treino = await api.iniciar(nome=f"há {dias_atras}", iniciada_em=quando.isoformat())
    for id_exercicio, dados in series:
        r = await api.serie(treino, id_exercicio, concluida_em=quando.isoformat(), **dados)
        assert r.status_code == 201, r.text
    r = await api.editar(treino, finalizada_em=quando.isoformat())
    assert r.status_code == 200, r.text
    return treino


async def _get(api, caminho, **params):
    r = await api.client.get(caminho, params=params)
    assert r.status_code == 200, r.text
    return r.json()


# --- Lista de treinos ---


async def test_lista_do_mais_novo_para_o_mais_antigo(api, outra, ex):
    for dias in (3, 1, 2):
        await _treino(api, dias, (ex["supino"], {}))
    await _treino(outra, 1, (ex["supino"], {}))
    await api.iniciar()  # aberto: fica de fora

    assert [t["nome"] for t in await _get(api, "/treinos")] == ["há 1", "há 2", "há 3"]
    assert [t["nome"] for t in await _get(api, "/treinos", limit=1, offset=1)] == ["há 2"]
    dia = (datetime.now(timezone.utc) - timedelta(days=2)).astimezone().date()
    assert len(await _get(api, "/treinos", inicio="2000-01-01", fim=(dia - timedelta(days=5)).isoformat())) == 0
    assert len(await _get(api, "/treinos", inicio=(dia - timedelta(days=5)).isoformat())) == 3


async def test_resumo_do_treino(api, ex):
    await _treino(
        api, 1,
        (ex["supino"], {"tipo": "aquecimento", "carga": "20", "repeticoes": 15}),
        (ex["supino"], {"carga": "60", "repeticoes": 10}),
        (ex["rosca"], {"tipo": "dropset", "carga": "20", "repeticoes": 10, "quedas": [
            {"carga": "15", "repeticoes": 8}, {"carga": "10", "repeticoes": 5}]}),
        (ex["assistida"], {"carga": "30", "repeticoes": 10}),
        (ex["barra"], {"carga": "10", "repeticoes": 5}),
    )
    [treino] = await _get(api, "/treinos")
    assert (treino["quantidade_exercicios"], treino["quantidade_series"]) == (4, 5)
    # 60×10 + 20×10 + 15×8 + 10×5; sem aquecimento, assistido e peso corporal.
    assert treino["volume"] == "970.00"


# --- Evolução no exercício ---


async def test_evolucao_no_exercicio(api, ex):
    await _treino(api, 5, (ex["supino"], {"carga": "60", "repeticoes": 10}), (ex["rosca"], {}))
    await _treino(
        api, 2,
        (ex["supino"], {"tipo": "aquecimento", "carga": "100", "repeticoes": 5}),
        (ex["supino"], {"carga": "70", "repeticoes": 1}),
        (ex["supino"], {"carga": "62.5", "repeticoes": 8}),
        (ex["supino"], {"carga": "65", "repeticoes": 15}),
    )
    recente, antigo = await _get(api, f"/exercicios/{ex['supino']}/historico")

    assert antigo["um_rm_estimado"] == "80.00"  # 60 × (1 + 10/30)
    assert antigo["volume"] == "600.00" and antigo["recordes"] == []
    assert len(antigo["series"]) == 1
    # 62,5×8 dá 79,17; 70×1 vale 70; 65×15 passa de 12 repetições e não entra.
    assert recente["um_rm_estimado"] == "79.17"
    assert recente["melhor_serie"] == {"carga": "70.00", "repeticoes": 1, "duracao_s": None}
    assert recente["recordes"] == ["carga"]
    assert len(await _get(api, f"/exercicios/{ex['supino']}/historico", limit=1)) == 1


async def test_evolucao_sem_carga_nao_tem_1rm(api, ex):
    await _treino(api, 1, (ex["prancha"], {"carga": None, "repeticoes": None, "duracao_s": 45}))
    await _treino(api, 2, (ex["assistida"], {"carga": "30", "repeticoes": 5}), (ex["assistida"], {"carga": "20", "repeticoes": 3}))
    [prancha] = await _get(api, f"/exercicios/{ex['prancha']}/historico")
    assert prancha["um_rm_estimado"] is None and float(prancha["volume"]) == 0
    assert prancha["melhor_serie"]["duracao_s"] == 45
    [assistida] = await _get(api, f"/exercicios/{ex['assistida']}/historico")
    assert assistida["um_rm_estimado"] is None
    assert assistida["melhor_serie"]["carga"] == "20.00"  # menos ajuda


async def test_evolucao_so_com_aquecimento(api, ex):
    await _treino(api, 1, (ex["supino"], {"tipo": "aquecimento"}))
    [treino] = await _get(api, f"/exercicios/{ex['supino']}/historico")
    assert treino["melhor_serie"] is None and treino["um_rm_estimado"] is None


async def test_evolucao_de_exercicio_alheio_responde_404(api, outra):
    r = await outra.pedir(
        "POST", "/exercicios", {"nome": "Da Bia", "tipo": "repeticoes", "musculos_principais": ["biceps"]}
    )
    assert (await api.client.get(f"/exercicios/{r.json()['id_exercicio']}/historico")).status_code == 404


# --- Melhores marcas ---


async def test_melhor_marca_de_cada_exercicio(api, outra, ex):
    mais_antigo = await _treino(
        api, 5,
        (ex["supino"], {"carga": "80", "repeticoes": 6}),
        (ex["assistida"], {"carga": "20", "repeticoes": 4}),
    )
    await _treino(
        api, 2,
        (ex["supino"], {"carga": "80", "repeticoes": 6}),  # empate: vale a primeira vez
        (ex["supino"], {"carga": "75", "repeticoes": 12}),
        (ex["supino"], {"tipo": "aquecimento", "carga": "90"}),
        (ex["assistida"], {"carga": "30", "repeticoes": 10}),
        (ex["barra"], {"carga": None, "repeticoes": 9}),
    )
    await _treino(outra, 1, (ex["supino"], {"carga": "200"}))

    marcas = await _get(api, "/historico/recordes")
    assert marcas[0]["id_exercicio"] == ex["barra"]  # a mais recente primeiro
    por_exercicio = {m["id_exercicio"]: m for m in marcas}
    assert len(marcas) == 3
    supino = por_exercicio[ex["supino"]]
    assert (supino["carga"], supino["repeticoes"]) == ("80.00", 6)
    assert supino["id_sessao_treino"] == mais_antigo["id_sessao_treino"]
    assert por_exercicio[ex["assistida"]]["carga"] == "20.00"


# --- Evolução de todos os exercícios ---


async def test_evolucao_de_todos_os_exercicios(api, outra, ex):
    await _treino(api, 9, (ex["supino"], {"carga": "50", "repeticoes": 10}))
    await _treino(
        api, 6,
        (ex["supino"], {"tipo": "aquecimento", "carga": "90"}),
        (ex["supino"], {"carga": "55", "repeticoes": 8}),
        (ex["supino"], {"carga": "55", "repeticoes": 9}),
        (ex["supino"], {"carga": "52.5", "repeticoes": 12}),
        (ex["assistida"], {"carga": "30", "repeticoes": 10}),
        (ex["assistida"], {"carga": "20", "repeticoes": 4}),
    )
    await _treino(api, 2, (ex["supino"], {"carga": "57.5", "repeticoes": 6}))
    await _treino(api, 1, (ex["prancha"], {"carga": None, "repeticoes": None, "duracao_s": 45}))
    await _treino(api, 1, (ex["rosca"], {"tipo": "aquecimento"}))  # só aquecimento: fica de fora
    await _treino(outra, 1, (ex["supino"], {"carga": "200"}))
    aberto = await api.iniciar()  # aberto: fica de fora
    await api.serie(aberto, ex["supino"], carga="300")

    todos = await _get(api, "/historico/evolucao")
    assert [e["id_exercicio"] for e in todos] == [ex["prancha"], ex["supino"], ex["assistida"]]
    prancha, supino, assistida = todos
    assert [(p["carga"], p["repeticoes"]) for p in supino["pontos"]] == [("50.00", 10), ("55.00", 9), ("57.50", 6)]
    # 52,5×12 veio depois de 55×9: não supera nada. No último, só o peso.
    assert [p["recordes"] for p in supino["pontos"]] == [[], ["carga", "repeticoes"], ["carga"]]
    assert supino["quantidade_treinos"] == 3
    assert prancha["pontos"][0]["duracao_s"] == 45
    assert assistida["carga_assistida"] and assistida["pontos"][0]["carga"] == "20.00"  # menos ajuda


async def test_evolucao_de_todos_limita_os_pontos(api, ex):
    for dias in (4, 3, 2, 1):
        await _treino(api, dias, (ex["supino"], {"carga": str(50 - dias)}), (ex["rosca"], {"carga": "20"}))
    for exercicio in await _get(api, "/historico/evolucao", pontos=2):
        assert len(exercicio["pontos"]) == 2 and exercicio["quantidade_treinos"] == 4
        if exercicio["id_exercicio"] == ex["supino"]:
            assert [p["carga"] for p in exercicio["pontos"]] == ["48.00", "49.00"]  # os últimos, em ordem
    assert (await api.client.get("/historico/evolucao", params={"pontos": 1})).status_code == 422


async def test_evolucao_de_todos_sem_treinos(api):
    assert await _get(api, "/historico/evolucao") == []


# --- Músculos ---


async def test_series_por_musculo(api, outra, ex):
    await _treino(
        api, 0,
        (ex["supino"], {"tipo": "aquecimento"}),
        (ex["supino"], {"carga": "60", "repeticoes": 10}),
        (ex["supino"], {"carga": "60", "repeticoes": 10}),
        (ex["supino"], {"carga": "60", "repeticoes": 0}),
    )
    await _treino(outra, 0, (ex["supino"], {}))
    await _treino(api, 30, (ex["rosca"], {}))

    supino = (await _get(api, f"/exercicios/{ex['supino']}"))["musculos"]
    musculos = {m["musculo"]: m for m in await _get(api, "/historico/musculos")}
    assert musculos.keys() == {m["musculo"] for m in supino}
    for m in supino:
        feito = musculos[m["musculo"]]
        assert float(feito["series"]) == (2 if m["principal"] else 1)
        assert float(feito["volume"]) == (1200 if m["principal"] else 0)

    tudo = await _get(api, "/historico/musculos", inicio="2000-01-01")
    assert "biceps" in {m["musculo"] for m in tudo}


@pytest.mark.parametrize("caminho", ["semanas", "sequencia", "recordes", "evolucao", "musculos"])
async def test_historico_exige_login(client, caminho):
    assert (await client.get(f"/historico/{caminho}")).status_code == 401
