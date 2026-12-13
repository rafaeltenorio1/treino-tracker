"""Rotas do treino: iniciar, retomar, editar a lista do dia, registrar séries e finalizar."""

import asyncio
import uuid
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import func, select


def _agora():
    return datetime.now(timezone.utc)


def _ha(**delta):
    """Horário no passado, no formato em que o aparelho envia."""
    return (_agora() - timedelta(**delta)).isoformat()


def _data(texto):
    return datetime.fromisoformat(texto)


def _entrada(treino):
    """A lista recebida, de volta no formato do PUT."""
    return [
        {
            "id_item_treino": i["id_item_treino"],
            "id_exercicio": i["exercicio"]["id_exercicio"],
            "descanso_s": i["descanso_s"],
            "grupo": i["grupo"],
            "observacao": i["observacao"],
        }
        for i in treino["itens"]
    ]


# --- Iniciar ---


async def test_inicia_com_os_exercicios_e_metas_da_ficha(api, ex):
    ficha = await api.ficha(ex["supino"], ex["rosca"])
    treino = await api.iniciar(id_ficha=ficha["id_ficha"])

    assert treino["nome"] == "Treino A" and treino["id_ficha"] == ficha["id_ficha"]
    assert treino["finalizada_em"] is None and treino["series"] == []
    assert [i["exercicio"]["id_exercicio"] for i in treino["itens"]] == [ex["supino"], ex["rosca"]]
    assert treino["itens"][0]["series_planejadas"] == ficha["itens"][0]["series"]
    assert treino["itens"][0]["substituido"] is False


async def test_treino_livre(api):
    treino = await api.iniciar()
    assert treino["nome"] == "Treino livre" and treino["itens"] == []


async def test_ficha_inexistente_ou_alheia_inicia_sem_vinculo(api, outra, ex):
    alheia = await outra.ficha(ex["supino"], nome="Da Bia")
    treino = await api.iniciar(id_ficha=alheia["id_ficha"], nome="Treino B")
    assert treino["id_ficha"] is None and treino["nome"] == "Treino B" and treino["itens"] == []


async def test_reenviar_o_inicio_nao_duplica_nem_altera(api):
    id_ = str(uuid.uuid4())
    original = await api.iniciar(id_sessao_treino=id_, nome="Original")
    r = await api.pedir("POST", "/treinos", {"id_sessao_treino": id_, "nome": "Outro"})
    assert r.status_code == 200
    assert r.json() == original


async def test_inicios_simultaneos_com_o_mesmo_id(api, db):
    from models.sessao_treino import SessaoTreino

    corpo = {"id_sessao_treino": str(uuid.uuid4())}
    respostas = await asyncio.gather(*(api.pedir("POST", "/treinos", corpo) for _ in range(4)))
    assert sorted(r.status_code for r in respostas) == [200, 200, 200, 201]
    assert await db.scalar(select(func.count()).select_from(SessaoTreino)) == 1


async def test_id_de_treino_alheio_responde_404(api, outra):
    treino = await outra.iniciar()
    r = await api.pedir("POST", "/treinos", {"id_sessao_treino": treino["id_sessao_treino"]})
    assert r.status_code == 404


async def test_segundo_treino_aberto_responde_409(api):
    await api.iniciar()
    assert (await api.pedir("POST", "/treinos", {})).status_code == 409


async def test_horario_futuro_vira_o_do_servidor(api):
    treino = await api.iniciar(iniciada_em=(_agora() + timedelta(days=2)).isoformat())
    assert _data(treino["iniciada_em"]) <= _agora()


async def test_horario_sem_fuso_e_recusado(api):
    assert (await api.pedir("POST", "/treinos", {"iniciada_em": "2026-12-13T18:00:00"})).status_code == 422


async def test_sem_csrf_e_recusado(logado):
    assert (await logado.post("/treinos", json={})).status_code == 403


async def test_sem_login_e_recusado(client):
    assert (await client.get("/treinos/em-andamento")).status_code == 401


# --- Em andamento e fechamento automático ---


async def test_em_andamento(api):
    assert (await api.client.get("/treinos/em-andamento")).json() is None
    treino = await api.iniciar()
    assert (await api.client.get("/treinos/em-andamento")).json() == treino


async def test_treino_esquecido_fecha_no_horario_da_ultima_serie(api, ex):
    esquecido = await api.iniciar(iniciada_em=_ha(hours=9))
    ultima = _ha(hours=8)
    await api.serie(esquecido, ex["supino"], concluida_em=ultima)

    # Já não aparece como aberto, mas o GET não o alterou.
    assert (await api.client.get("/treinos/em-andamento")).json() is None
    assert (await api.obter(esquecido))["finalizada_em"] is None

    await api.iniciar()
    assert _data((await api.obter(esquecido))["finalizada_em"]) == _data(ultima)


async def test_treino_com_serie_recente_nao_e_fechado(api, ex):
    treino = await api.iniciar(iniciada_em=_ha(hours=9))
    await api.serie(treino, ex["supino"], concluida_em=_ha(hours=5))
    assert (await api.pedir("POST", "/treinos", {})).status_code == 409


async def test_limpeza_fecha_os_esquecidos_de_todos(api, outra, db):
    from utils.limpeza import limpar_dados_vencidos

    um = await api.iniciar(iniciada_em=_ha(hours=7))
    recente = await outra.iniciar(iniciada_em=_ha(hours=5))

    assert (await limpar_dados_vencidos(db, _agora())).treinos_fechados == 1
    # Sem nenhuma série, fecha no próprio início.
    fechado = await api.obter(um)
    assert fechado["finalizada_em"] == fechado["iniciada_em"]
    assert (await outra.obter(recente))["finalizada_em"] is None


# --- Editar, finalizar e descartar ---


async def test_finaliza(api, ex):
    treino = await api.iniciar(iniciada_em=_ha(hours=1))
    await api.serie(treino, ex["supino"], concluida_em=_ha(minutes=10))
    fim = _ha(minutes=5)
    r = await api.editar(treino, finalizada_em=fim, observacao="  bom treino ")
    assert r.status_code == 200
    assert _data(r.json()["finalizada_em"]) == _data(fim)
    assert r.json()["observacao"] == "bom treino"
    # Livre para começar outro.
    await api.iniciar()


async def test_finalizar_sem_series_e_recusado(api):
    treino = await api.iniciar()
    assert (await api.editar(treino, finalizada_em=_ha(minutes=0))).status_code == 422


async def test_fim_nunca_antes_da_ultima_serie(api, ex):
    treino = await api.iniciar(iniciada_em=_ha(hours=1))
    serie = (await api.serie(treino, ex["supino"], concluida_em=_ha(minutes=10))).json()
    r = await api.editar(treino, finalizada_em=_ha(minutes=30))
    assert r.json()["finalizada_em"] == serie["concluida_em"]


async def test_inicio_depois_da_primeira_serie_e_recusado(api, ex):
    treino = await api.iniciar(iniciada_em=_ha(hours=1))
    await api.serie(treino, ex["supino"], concluida_em=_ha(minutes=30))
    assert (await api.editar(treino, iniciada_em=_ha(minutes=20))).status_code == 422
    assert (await api.editar(treino, iniciada_em=_ha(minutes=40))).status_code == 200


async def test_nao_reabre_treino(api):
    treino = await api.iniciar()
    assert (await api.editar(treino, finalizada_em=None)).status_code == 422


async def test_descarta_com_tudo(api, ex, db):
    from models.item_treino import ItemTreino
    from models.serie import Serie
    from models.serie_queda import SerieQueda

    ficha = await api.ficha(ex["supino"])
    treino = await api.iniciar(id_ficha=ficha["id_ficha"])
    await api.serie(treino, ex["supino"], tipo="dropset", quedas=[{"carga": "40", "repeticoes": 8}])
    caminho = f"/treinos/{treino['id_sessao_treino']}"
    assert (await api.pedir("DELETE", caminho)).status_code == 204
    assert (await api.pedir("DELETE", caminho)).status_code == 404
    for model in (ItemTreino, Serie, SerieQueda):
        assert await db.scalar(select(func.count()).select_from(model)) == 0


async def test_treino_alheio_responde_404_em_tudo(api, outra, ex):
    treino = await outra.iniciar()
    serie = (await outra.serie(treino, ex["supino"])).json()
    base = f"/treinos/{treino['id_sessao_treino']}"
    pedidos = [
        ("GET", base, None),
        ("PATCH", base, {"observacao": "x"}),
        ("DELETE", base, None),
        ("PUT", f"{base}/itens", {"itens": []}),
        ("POST", f"{base}/series", {"id_exercicio": ex["supino"], "carga": "1", "repeticoes": 1}),
        ("PATCH", f"{base}/series/{serie['id_serie']}", {"repeticoes": 1}),
        ("DELETE", f"{base}/series/{serie['id_serie']}", None),
    ]
    for metodo, caminho, corpo in pedidos:
        assert (await api.pedir(metodo, caminho, corpo)).status_code == 404, (metodo, caminho)
    assert len((await outra.obter(treino))["series"]) == 1


# --- Lista de exercícios do dia ---


async def test_reordena_e_substitui_sem_mudar_a_ficha(api, ex):
    ficha = await api.ficha(ex["supino"], ex["barra"])
    treino = await api.iniciar(id_ficha=ficha["id_ficha"])
    await api.serie(treino, ex["supino"])

    supino, barra = _entrada(treino)
    r = await api.itens(treino, [barra, {**supino, "id_exercicio": ex["rosca"]}])
    assert r.status_code == 200, r.text
    primeiro, segundo = r.json()["itens"]
    assert primeiro["exercicio"]["id_exercicio"] == ex["barra"]
    assert segundo["exercicio"]["id_exercicio"] == ex["rosca"]
    assert segundo["substituido"] is True
    # As metas da ficha continuam valendo para o substituto.
    assert segundo["series_planejadas"] == ficha["itens"][0]["series"]
    # A série já feita continua no exercício original.
    assert r.json()["series"][0]["id_exercicio"] == ex["supino"]
    assert r.json()["series"][0]["nome_exercicio"] == "Supino reto com barra"

    assert (await api.client.get(f"/fichas/{ficha['id_ficha']}")).json() == ficha


async def test_substituto_de_outro_tipo_e_recusado(api, ex):
    ficha = await api.ficha(ex["supino"])
    treino = await api.iniciar(id_ficha=ficha["id_ficha"])
    item = _entrada(treino)[0]
    r = await api.itens(treino, [{**item, "id_exercicio": ex["prancha"]}])
    assert r.status_code == 422
    assert (await api.obter(treino))["itens"] == treino["itens"]


async def test_acrescenta_item_com_id_do_aparelho_ligado_a_meta(api, ex):
    ficha = await api.ficha(ex["supino"])
    treino = await api.iniciar(id_ficha=ficha["id_ficha"])
    novo = {
        "id_item_treino": str(uuid.uuid4()),
        "id_exercicio": ex["supino"],
        "id_item_ficha": ficha["itens"][0]["id_item_ficha"],
    }
    for _ in range(2):  # reenviar dá no mesmo
        r = await api.itens(treino, [novo, {"id_exercicio": ex["prancha"]}])
        assert r.status_code == 200, r.text
    primeiro, livre = r.json()["itens"]
    assert primeiro["id_item_treino"] == novo["id_item_treino"]
    assert len(primeiro["series_planejadas"]) == 2
    assert livre["id_item_ficha"] is None and livre["series_planejadas"] == []


async def test_itens_invalidos_sao_recusados(api, outra, ex):
    treino = await api.iniciar()
    alheio = await outra.iniciar(id_ficha=(await outra.ficha(ex["supino"]))["id_ficha"])
    id_alheio = alheio["itens"][0]["id_item_treino"]
    id_ = str(uuid.uuid4())
    for itens in (
        [{"id_item_treino": id_alheio, "id_exercicio": ex["supino"]}],
        [{"id_item_treino": id_, "id_exercicio": ex["supino"]}] * 2,
        [{"id_exercicio": str(uuid.uuid4())}],
        [{"id_exercicio": ex["supino"], "grupo": 1}],
    ):
        assert (await api.itens(treino, itens)).status_code == 422, itens
    assert len((await outra.obter(alheio))["itens"]) == 1


async def test_tirar_o_exercicio_da_ficha_mantem_o_treino(api, ex):
    ficha = await api.ficha(ex["supino"])
    treino = await api.iniciar(id_ficha=ficha["id_ficha"])
    planejada = ficha["itens"][0]["series"][0]["id_serie_planejada"]
    r = await api.serie(treino, ex["supino"], id_serie_planejada=planejada)
    assert r.json()["id_serie_planejada"] == planejada

    r = await api.pedir("PUT", f"/fichas/{ficha['id_ficha']}/itens", {"itens": []})
    assert r.status_code == 200
    depois = await api.obter(treino)
    assert depois["itens"][0]["exercicio"]["id_exercicio"] == ex["supino"]
    assert depois["itens"][0]["series_planejadas"] == []
    assert depois["series"][0]["id_serie_planejada"] is None
    # Registro offline que ainda cita a meta apagada entra sem o vínculo.
    r = await api.serie(treino, ex["supino"], id_serie_planejada=planejada)
    assert r.status_code == 201 and r.json()["id_serie_planejada"] is None


# --- "Nos próximos também": a mudança vai para a ficha ---


async def _salvar_itens(api, treino, itens):
    return await api.pedir(
        "PUT",
        f"/treinos/{treino['id_sessao_treino']}/itens",
        {"itens": itens, "salvar_na_ficha": True},
    )


async def _exercicios_da_ficha(api, ficha):
    r = await api.client.get(f"/fichas/{ficha['id_ficha']}")
    return [i["exercicio"]["id_exercicio"] for i in r.json()["itens"]]


async def test_substituicao_definitiva_leva_as_metas(api, ex):
    metas = [{"repeticoes": 8, "repeticoes_max": 12}, {"tipo": "dropset", "repeticoes": 10, "extras": 2}]
    ficha = await api.ficha(ex["supino"], ex["barra"], series=metas)
    treino = await api.iniciar(id_ficha=ficha["id_ficha"])
    supino, barra = _entrada(treino)
    r = await _salvar_itens(api, treino, [{**supino, "id_exercicio": ex["rosca"], "descanso_s": 45}, barra])
    assert r.status_code == 200, r.text
    # O treino continua ligado às metas, agora as do item novo.
    assert r.json()["itens"][0]["substituido"] is False
    assert len(r.json()["itens"][0]["series_planejadas"]) == 2

    nova = (await api.client.get(f"/fichas/{ficha['id_ficha']}")).json()
    assert await _exercicios_da_ficha(api, ficha) == [ex["rosca"], ex["barra"]]
    assert nova["itens"][0]["descanso_s"] == 45
    sem_id = lambda series: [{k: v for k, v in s.items() if k != "id_serie_planejada"} for s in series]  # noqa: E731
    assert sem_id(nova["itens"][0]["series"]) == sem_id(ficha["itens"][0]["series"])
    assert nova["itens"][1] == ficha["itens"][1]


async def test_so_a_mudanca_deste_pedido_vai_para_a_ficha(api, ex):
    """Supino trocado por rosca "só hoje"; depois a barra sai em definitivo."""
    ficha = await api.ficha(ex["supino"], ex["barra"], ex["assistida"])
    treino = await api.iniciar(id_ficha=ficha["id_ficha"])
    supino, barra, assistida = _entrada(treino)
    trocado = {**supino, "id_exercicio": ex["rosca"]}
    # Só hoje: troca o supino e muda a ordem.
    assert (await api.itens(treino, [barra, trocado, assistida])).status_code == 200
    # Nos próximos também: tira a barra.
    assert (await _salvar_itens(api, treino, [trocado, assistida])).status_code == 200

    assert await _exercicios_da_ficha(api, ficha) == [ex["supino"], ex["assistida"]]
    depois = await api.obter(treino)
    assert [i["exercicio"]["id_exercicio"] for i in depois["itens"]] == [ex["rosca"], ex["assistida"]]
    assert depois["itens"][0]["substituido"] is True


async def test_nova_ordem_definitiva_preserva_o_que_saiu_so_hoje(api, ex):
    ficha = await api.ficha(ex["supino"], ex["rosca"], ex["barra"])
    treino = await api.iniciar(id_ficha=ficha["id_ficha"])
    supino, rosca, barra = _entrada(treino)
    await api.itens(treino, [supino, barra])  # só hoje, sem rosca
    assert (await _salvar_itens(api, treino, [barra, supino])).status_code == 200
    # A rosca continua na ficha, logo depois do supino, como antes.
    assert await _exercicios_da_ficha(api, ficha) == [ex["barra"], ex["supino"], ex["rosca"]]


async def test_acrescentar_em_definitivo_cria_metas_padrao(api, ex):
    ficha = await api.ficha(ex["supino"], ex["barra"])
    treino = await api.iniciar(id_ficha=ficha["id_ficha"])
    supino, barra = _entrada(treino)
    r = await _salvar_itens(api, treino, [supino, {"id_exercicio": ex["prancha"]}, barra])
    assert r.status_code == 200, r.text
    assert [s["duracao_s"] for s in r.json()["itens"][1]["series_planejadas"]] == [30, 30, 30]
    assert await _exercicios_da_ficha(api, ficha) == [ex["supino"], ex["prancha"], ex["barra"]]


async def test_tirar_um_do_bi_set_desfaz_o_par(api, ex):
    itens = [{"id_exercicio": e, "grupo": 1, "series": [{"repeticoes": 10}]} for e in (ex["supino"], ex["rosca"])]
    ficha = (await api.pedir("POST", "/fichas", {"nome": "A", "itens": itens})).json()
    treino = await api.iniciar(id_ficha=ficha["id_ficha"])
    supino, _ = _entrada(treino)
    assert (await _salvar_itens(api, treino, [{**supino, "grupo": None}])).status_code == 200
    nova = (await api.client.get(f"/fichas/{ficha['id_ficha']}")).json()
    assert [i["grupo"] for i in nova["itens"]] == [None]


async def test_treino_livre_nao_tem_ficha_para_salvar(api, ex):
    treino = await api.iniciar()
    assert (await _salvar_itens(api, treino, [{"id_exercicio": ex["supino"]}])).status_code == 422
    assert (await api.obter(treino))["itens"] == []


async def test_exercicio_so_na_lista_do_treino_e_arquivado(api):
    r = await api.pedir(
        "POST", "/exercicios", {"nome": "Meu", "tipo": "repeticoes", "musculos_principais": ["abdomen"]}
    )
    id_ = r.json()["id_exercicio"]
    treino = await api.iniciar()
    assert (await api.itens(treino, [{"id_exercicio": id_}])).status_code == 200
    assert (await api.pedir("DELETE", f"/exercicios/{id_}")).json() == {"acao": "arquivado"}


# --- Séries ---


async def test_registra_series_em_ordem(api, ex):
    treino = await api.iniciar()
    for repeticoes in (12, 10):
        r = await api.serie(treino, ex["supino"], carga="62.5", repeticoes=repeticoes)
        assert r.status_code == 201, r.text
    series = (await api.obter(treino))["series"]
    assert [(s["ordem"], s["carga"], s["repeticoes"]) for s in series] == [(1, "62.50", 12), (2, "62.50", 10)]


async def test_reenviar_a_serie_nao_duplica_nem_altera(api, ex):
    treino = await api.iniciar()
    id_ = str(uuid.uuid4())
    original = await api.serie(treino, ex["supino"], id_serie=id_)
    reenvio = await api.serie(treino, ex["supino"], id_serie=id_, repeticoes=99)
    assert (original.status_code, reenvio.status_code) == (201, 200)
    assert reenvio.json() == original.json()


async def test_reenvios_simultaneos_da_serie(api, ex):
    treino = await api.iniciar()
    id_ = str(uuid.uuid4())
    respostas = await asyncio.gather(*(api.serie(treino, ex["supino"], id_serie=id_) for _ in range(4)))
    assert sorted(r.status_code for r in respostas) == [200, 200, 200, 201]
    assert len((await api.obter(treino))["series"]) == 1


async def test_id_de_serie_de_outro_treino_responde_404(api, outra, ex):
    alheia = (await outra.serie(await outra.iniciar(), ex["supino"])).json()
    treino = await api.iniciar()
    assert (await api.serie(treino, ex["supino"], id_serie=alheia["id_serie"])).status_code == 404


async def test_dropset_com_quedas_e_uma_serie_so(api, ex):
    treino = await api.iniciar()
    quedas = [{"carga": "30.00", "repeticoes": 8}, {"carga": "20.00", "repeticoes": 6}]
    serie = (await api.serie(treino, ex["rosca"], tipo="dropset", carga="40", quedas=quedas)).json()
    assert serie["quedas"] == quedas

    caminho = f"/treinos/{treino['id_sessao_treino']}/series/{serie['id_serie']}"
    r = await api.pedir("PATCH", caminho, {"quedas": [{"carga": "25", "repeticoes": 9}]})
    assert r.json()["quedas"] == [{"carga": "25.00", "repeticoes": 9}]
    # Não mexer nas quedas as mantém; deixar de ser drop-set as remove.
    assert len((await api.pedir("PATCH", caminho, {"repeticoes": 11})).json()["quedas"]) == 1
    assert (await api.pedir("PATCH", caminho, {"tipo": "normal"})).json()["quedas"] == []
    r = await api.pedir("PATCH", caminho, {"quedas": [{"carga": "25", "repeticoes": 9}]})
    assert r.status_code == 422


@pytest.mark.parametrize(
    "exercicio, dados",
    [
        ("supino", {"carga": None}),
        ("supino", {"repeticoes": None}),
        ("supino", {"duracao_s": 30}),
        ("supino", {"carga": "-1"}),
        ("supino", {"carga": "10000"}),
        ("supino", {"carga": "1.255"}),
        ("supino", {"quedas": [{"carga": "10", "repeticoes": 5}]}),  # quedas em série normal
        ("supino", {"tipo": "dropset", "quedas": [{"repeticoes": 5}]}),  # queda sem carga
        ("prancha", {}),  # repetições em exercício de tempo
        ("prancha", {"repeticoes": None}),  # sem duração
    ],
)
async def test_series_invalidas_sao_recusadas(api, ex, exercicio, dados):
    treino = await api.iniciar()
    assert (await api.serie(treino, ex[exercicio], **dados)).status_code == 422
    assert (await api.obter(treino))["series"] == []


async def test_series_sem_carga(api, ex):
    treino = await api.iniciar()
    assert (await api.serie(treino, ex["barra"], carga=None)).status_code == 201
    r = await api.serie(treino, ex["prancha"], carga=None, repeticoes=None, duracao_s=45)
    assert r.status_code == 201
    r = await api.serie(treino, ex["barra"], carga=None, tipo="rest_pause", quedas=[{"repeticoes": 3}])
    assert r.status_code == 201


async def test_exercicio_alheio_e_recusado(api, outra):
    r = await outra.pedir(
        "POST", "/exercicios", {"nome": "Da Bia", "tipo": "repeticoes", "musculos_principais": ["biceps"]}
    )
    treino = await api.iniciar()
    assert (await api.serie(treino, r.json()["id_exercicio"])).status_code == 422


async def test_corrige_serie_de_treino_antigo(api, ex):
    """Quem esqueceu de ajustar o peso corrige depois, mesmo dias após o fechamento."""
    treino = await api.iniciar(iniciada_em=_ha(days=10))
    serie = (await api.serie(treino, ex["supino"], concluida_em=_ha(days=10))).json()
    await api.iniciar()  # fecha o antigo

    caminho = f"/treinos/{treino['id_sessao_treino']}/series/{serie['id_serie']}"
    r = await api.pedir("PATCH", caminho, {"carga": "70"})
    assert r.status_code == 200 and r.json()["carga"] == "70.00"
    assert r.json()["repeticoes"] == 10
    assert (await api.pedir("PATCH", caminho, {"carga": None})).status_code == 422
    assert (await api.pedir("PATCH", caminho, {"repeticoes": None})).status_code == 422
    assert (await api.pedir("DELETE", caminho)).status_code == 204
    assert (await api.pedir("DELETE", caminho)).status_code == 404


async def _fechado(api, ex, horas):
    treino = await api.iniciar(iniciada_em=_ha(hours=horas))
    await api.serie(treino, ex["supino"], concluida_em=_ha(hours=horas - 1))
    r = await api.editar(treino, finalizada_em=_ha(hours=horas - 1))
    return r.json()


async def test_serie_atrasada_estende_o_fim(api, ex):
    treino = await _fechado(api, ex, 10)
    feita = _ha(hours=8)
    assert (await api.serie(treino, ex["supino"], concluida_em=feita)).status_code == 201
    assert _data((await api.obter(treino))["finalizada_em"]) == _data(feita)


async def test_serie_lembrada_muito_depois_nao_estica_o_treino(api, ex):
    treino = await _fechado(api, ex, 48)
    for horario in (None, _ha(minutes=1)):
        r = await api.serie(treino, ex["supino"], concluida_em=horario)
        assert r.json()["concluida_em"] == treino["finalizada_em"]
    assert (await api.obter(treino))["finalizada_em"] == treino["finalizada_em"]


async def test_serie_antes_do_inicio_fica_no_inicio(api, ex):
    treino = await api.iniciar(iniciada_em=_ha(hours=1))
    r = await api.serie(treino, ex["supino"], concluida_em=_ha(hours=3))
    assert r.json()["concluida_em"] == treino["iniciada_em"]


# --- Última vez ---


async def _ultima_vez(api, *ids):
    r = await api.client.get("/treinos/ultima-vez", params={"id_exercicio": list(ids)})
    assert r.status_code == 200, r.text
    return {u["id_exercicio"]: u for u in r.json()}


async def test_ultima_vez_vale_para_qualquer_ficha(api, outra, ex):
    a = await api.ficha(ex["supino"], ex["rosca"], nome="Treino A")
    c = await api.ficha(ex["supino"], nome="Treino C")

    for ficha, dias, carga in ((a, 5, "60"), (c, 2, "65")):
        treino = await api.iniciar(id_ficha=ficha["id_ficha"], iniciada_em=_ha(days=dias))
        await api.serie(treino, ex["supino"], carga=carga, concluida_em=_ha(days=dias))
        if ficha is a:
            await api.serie(treino, ex["rosca"], carga="20", concluida_em=_ha(days=dias))
        await api.editar(treino, finalizada_em=_ha(days=dias))

    # Nem o treino aberto nem o de outra pessoa contam.
    await api.serie(await api.iniciar(), ex["supino"], carga="99")
    await outra.serie(await outra.iniciar(), ex["barra"], carga=None)

    ultima = await _ultima_vez(api, ex["supino"], ex["rosca"], ex["barra"])
    assert ultima.keys() == {ex["supino"], ex["rosca"]}
    assert ultima[ex["supino"]]["nome_treino"] == "Treino C"
    assert [s["carga"] for s in ultima[ex["supino"]]["series"]] == ["65.00"]
    assert ultima[ex["rosca"]]["nome_treino"] == "Treino A"


async def test_ultima_vez_exige_exercicio(api):
    assert (await api.client.get("/treinos/ultima-vez")).status_code == 422


# --- Descanso ---


async def _ficha_com_descansos(api, ex):
    corpo = {
        "nome": "A",
        "descanso_padrao_s": 60,
        "itens": [
            {"id_exercicio": ex["supino"], "descanso_s": 120, "series": [{"repeticoes": 10}]},
            {"id_exercicio": ex["rosca"], "series": [{"repeticoes": 10}]},
        ],
    }
    return (await api.pedir("POST", "/fichas", corpo)).json()


async def test_treino_recebe_o_descanso_ja_resolvido(api, ex):
    ficha = await _ficha_com_descansos(api, ex)
    treino = await api.iniciar(id_ficha=ficha["id_ficha"])
    assert [i["descanso_s"] for i in treino["itens"]] == [120, 60]
    r = await api.itens(treino, [*_entrada(treino), {"id_exercicio": ex["barra"]}])
    assert [i["descanso_s"] for i in r.json()["itens"]] == [120, 60, 60]


async def test_salvar_na_ficha_preserva_quem_segue_o_padrao(api, ex):
    ficha = await _ficha_com_descansos(api, ex)
    treino = await api.iniciar(id_ficha=ficha["id_ficha"])
    supino, rosca = _entrada(treino)

    async def descansos():
        itens = (await api.client.get(f"/fichas/{ficha['id_ficha']}")).json()["itens"]
        return [i["descanso_s"] for i in itens]

    # Troca de exercício e acréscimo, sem mexer nos tempos.
    trocada = {**rosca, "id_exercicio": ex["assistida"]}
    r = await _salvar_itens(api, treino, [supino, trocada, {"id_exercicio": ex["barra"]}])
    assert r.status_code == 200, r.text
    assert await descansos() == [120, None, None]

    # Agora muda os tempos: o supino volta ao padrão e o segundo ganha um próprio.
    supino, segundo, terceiro = _entrada(r.json())
    r = await _salvar_itens(api, treino, [{**supino, "descanso_s": 60}, {**segundo, "descanso_s": 30}, terceiro])
    assert r.status_code == 200, r.text
    assert await descansos() == [None, 30, None]
