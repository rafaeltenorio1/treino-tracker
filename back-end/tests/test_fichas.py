"""Rotas de fichas: criar, listar, editar, apagar, substituir itens e a ficha de hoje."""

import uuid
from datetime import datetime, timezone
from decimal import Decimal
from zoneinfo import ZoneInfo

import pytest
from sqlalchemy import select

from apoio import cadastrar, criar_cliente, login, obter_csrf

# Fusos 25 horas distantes: o dia da semana local é sempre diferente entre eles.
FUSO_ADIANTADO = "Pacific/Kiritimati"  # UTC+14
FUSO_ATRASADO = "Pacific/Pago_Pago"  # UTC-11


@pytest.fixture
async def csrf(logado):
    return await obter_csrf(logado)


@pytest.fixture
async def ex(db):
    """Ids de exercícios do catálogo, um de cada tipo."""
    from models.exercicio import Exercicio

    slugs = {
        "supino": "supino-reto-barra",  # carga e repetições
        "rosca": "rosca-direta-barra",  # carga e repetições
        "barra": "barra-fixa-pronada",  # repetições
        "prancha": "prancha",  # tempo
    }
    linhas = (await db.execute(select(Exercicio.slug, Exercicio.id_exercicio).where(Exercicio.slug.in_(slugs.values())))).all()
    por_slug = {slug: str(id_) for slug, id_ in linhas}
    return {apelido: por_slug[slug] for apelido, slug in slugs.items()}


def _item(id_exercicio, series=None, **campos):
    return {"id_exercicio": id_exercicio, "series": series or [{"repeticoes": 12}] * 3, **campos}


async def _criar(client, csrf, **dados):
    corpo = {"nome": "Treino A", **dados}
    return await client.post("/fichas", json=corpo, headers={"X-CSRF-Token": csrf})


async def _criada(client, csrf, **dados):
    resposta = await _criar(client, csrf, **dados)
    assert resposta.status_code == 201, resposta.text
    return resposta.json()


async def _put_itens(client, csrf, id_ficha, itens):
    return await client.put(f"/fichas/{id_ficha}/itens", json={"itens": itens}, headers={"X-CSRF-Token": csrf})


async def _patch(client, csrf, id_ficha, **dados):
    return await client.patch(f"/fichas/{id_ficha}", json=dados, headers={"X-CSRF-Token": csrf})


def _como_entrada(ficha):
    """Converte a ficha recebida de volta para o formato do PUT (com os ids)."""
    return [
        {
            "id_item_ficha": item["id_item_ficha"],
            "id_exercicio": item["exercicio"]["id_exercicio"],
            "descanso_s": item["descanso_s"],
            "grupo": item["grupo"],
            "observacao": item["observacao"],
            "series": [
                {k: s[k] for k in ("id_serie_planejada", "tipo", "repeticoes", "repeticoes_max", "duracao_s", "extras")}
                for s in item["series"]
            ],
        }
        for item in ficha["itens"]
    ]


# --- Criar, listar e obter ---


async def test_cria_ficha_so_com_nome(logado, csrf):
    ficha = await _criada(logado, csrf)

    assert ficha["nome"] == "Treino A"
    assert ficha["itens"] == [] and ficha["dias_semana"] == []
    assert ficha["ordem"] == 0 and ficha["arquivada"] is False


async def test_novas_fichas_entram_no_fim_da_lista(logado, csrf):
    await _criada(logado, csrf, nome="A")
    b = await _criada(logado, csrf, nome="B")
    assert b["ordem"] == 1


async def test_cria_ficha_completa(logado, csrf, ex):
    ficha = await _criada(
        logado, csrf,
        dias_semana=[4, 1],
        itens=[
            _item(ex["supino"], [{"tipo": "aquecimento", "repeticoes": 15}, {"repeticoes": 8, "repeticoes_max": 12}], descanso_s=120),
            _item(ex["prancha"], [{"duracao_s": 45}, {"duracao_s": 45}], observacao="  contrair o abdômen  "),
        ],
    )

    assert ficha["dias_semana"] == [1, 4]
    supino, prancha = ficha["itens"]
    assert supino["exercicio"]["nome"] == "Supino reto com barra"
    assert supino["exercicio"]["musculos"][0] == {"musculo": "peitoral", "principal": True}
    assert supino["descanso_s"] == 120
    assert [(s["tipo"], s["repeticoes"], s["repeticoes_max"]) for s in supino["series"]] == [
        ("aquecimento", 15, None),
        ("normal", 8, 12),
    ]
    assert prancha["observacao"] == "contrair o abdômen"
    assert [s["duracao_s"] for s in prancha["series"]] == [45, 45]


async def test_lista_resumida_em_ordem(logado, csrf, ex):
    await _criada(logado, csrf, nome="A", dias_semana=[1], itens=[_item(ex["supino"]), _item(ex["rosca"])])
    await _criada(logado, csrf, nome="B")

    resposta = await logado.get("/fichas")

    assert resposta.status_code == 200
    assert [(f["nome"], f["quantidade_exercicios"], f["dias_semana"]) for f in resposta.json()] == [
        ("A", 2, [1]),
        ("B", 0, []),
    ]
    assert "itens" not in resposta.json()[0]


async def test_obter_ficha(logado, csrf, ex):
    criada = await _criada(logado, csrf, itens=[_item(ex["supino"])])

    resposta = await logado.get(f"/fichas/{criada['id_ficha']}")

    assert resposta.status_code == 200
    assert resposta.json() == criada


async def test_ficha_inexistente_responde_404(logado):
    assert (await logado.get(f"/fichas/{uuid.uuid4()}")).status_code == 404


@pytest.mark.parametrize(
    "dados",
    [
        {"nome": "  "},
        {"nome": "x" * 101},
        {"dias_semana": [0]},
        {"dias_semana": [8]},
        {"dias_semana": [1, 1]},
        {"id_usuario": str(uuid.uuid4())},
    ],
)
async def test_criacao_invalida_e_recusada(logado, csrf, dados):
    assert (await _criar(logado, csrf, **dados)).status_code == 422


# --- Editar, arquivar e apagar ---


async def test_edita_nome_ordem_e_dias(logado, csrf):
    ficha = await _criada(logado, csrf, dias_semana=[1, 4])

    resposta = await _patch(logado, csrf, ficha["id_ficha"], nome="Treino B", ordem=5, dias_semana=[4, 6])

    assert resposta.status_code == 200, resposta.text
    editada = resposta.json()
    assert (editada["nome"], editada["ordem"], editada["dias_semana"]) == ("Treino B", 5, [4, 6])


async def test_remover_todos_os_dias(logado, csrf):
    ficha = await _criada(logado, csrf, dias_semana=[1, 4])
    assert (await _patch(logado, csrf, ficha["id_ficha"], dias_semana=[])).json()["dias_semana"] == []


@pytest.mark.parametrize(
    "dados",
    [{"nome": None}, {"arquivada": None}, {"ordem": -1}, {"dias_semana": [2, 2]}, {"itens": []}],
)
async def test_edicao_invalida_e_recusada(logado, csrf, dados):
    ficha = await _criada(logado, csrf)
    assert (await _patch(logado, csrf, ficha["id_ficha"], **dados)).status_code == 422


async def test_arquivar_e_desarquivar(logado, csrf):
    ficha = await _criada(logado, csrf)

    assert (await _patch(logado, csrf, ficha["id_ficha"], arquivada=True)).json()["arquivada"] is True
    assert (await logado.get("/fichas")).json() == []
    assert len((await logado.get("/fichas", params={"incluir_arquivadas": "true"})).json()) == 1

    await _patch(logado, csrf, ficha["id_ficha"], arquivada=False)
    assert len((await logado.get("/fichas")).json()) == 1


async def test_apagar_ficha_mantem_os_treinos_feitos(logado, csrf, db, ex):
    from models.sessao_treino import SessaoTreino
    from models.usuario import Usuario

    ficha = await _criada(logado, csrf, itens=[_item(ex["supino"])])
    id_usuario = await db.scalar(select(Usuario.id_usuario))
    agora = datetime.now(timezone.utc)
    sessao = SessaoTreino(
        id_usuario=id_usuario, id_ficha=uuid.UUID(ficha["id_ficha"]), nome="Treino A",
        iniciada_em=agora, finalizada_em=agora,
    )
    db.add(sessao)
    await db.commit()
    id_sessao = sessao.id_sessao_treino

    resposta = await logado.delete(f"/fichas/{ficha['id_ficha']}", headers={"X-CSRF-Token": csrf})

    # Ficha com treinos é arquivada: some da lista, mas o histórico continua ligado a ela.
    assert resposta.json() == {"acao": "arquivado"}
    assert (await logado.get("/fichas")).json() == []
    assert (await logado.get(f"/fichas/{ficha['id_ficha']}")).json()["arquivada"] is True
    db.expire_all()
    restante = await db.get(SessaoTreino, id_sessao)
    assert restante.id_ficha == uuid.UUID(ficha["id_ficha"])


async def test_apaga_de_verdade_a_ficha_nunca_usada(logado, csrf, ex):
    ficha = await _criada(logado, csrf, dias_semana=[1], itens=[_item(ex["supino"])])
    resposta = await logado.delete(f"/fichas/{ficha['id_ficha']}", headers={"X-CSRF-Token": csrf})
    assert resposta.json() == {"acao": "apagado"}
    assert (await logado.get(f"/fichas/{ficha['id_ficha']}")).status_code == 404


# --- Substituir itens (PUT) ---


async def test_put_reordena_mantendo_os_ids(logado, csrf, ex):
    ficha = await _criada(logado, csrf, itens=[_item(ex["supino"]), _item(ex["rosca"])])
    itens = _como_entrada(ficha)

    resposta = await _put_itens(logado, csrf, ficha["id_ficha"], [itens[1], itens[0]])

    assert resposta.status_code == 200, resposta.text
    nova = resposta.json()
    assert [i["exercicio"]["nome"] for i in nova["itens"]] == ["Rosca direta com barra", "Supino reto com barra"]
    assert {i["id_item_ficha"] for i in nova["itens"]} == {i["id_item_ficha"] for i in ficha["itens"]}


async def test_put_acrescenta_altera_e_remove(logado, csrf, ex):
    ficha = await _criada(logado, csrf, itens=[_item(ex["supino"]), _item(ex["rosca"])])
    supino, _rosca = _como_entrada(ficha)
    supino["series"] = supino["series"][:2]
    supino["series"][0]["repeticoes"] = 10
    supino["descanso_s"] = 60

    nova = (await _put_itens(logado, csrf, ficha["id_ficha"], [supino, _item(ex["barra"])])).json()

    assert [i["exercicio"]["nome"] for i in nova["itens"]] == ["Supino reto com barra", "Barra fixa pegada pronada"]
    assert [s["repeticoes"] for s in nova["itens"][0]["series"]] == [10, 12]
    assert nova["itens"][0]["descanso_s"] == 60
    assert nova["itens"][0]["series"][0]["id_serie_planejada"] == supino["series"][0]["id_serie_planejada"]


async def test_put_lista_vazia_esvazia_a_ficha(logado, csrf, ex):
    ficha = await _criada(logado, csrf, itens=[_item(ex["supino"])])
    assert (await _put_itens(logado, csrf, ficha["id_ficha"], [])).json()["itens"] == []


async def test_put_preserva_o_vinculo_das_series_feitas(logado, csrf, db, ex):
    """Editar a meta mantém o vínculo; remover a meta solta a série feita, sem apagá-la."""
    from models.serie import Serie
    from models.sessao_treino import SessaoTreino
    from models.usuario import Usuario

    ficha = await _criada(logado, csrf, itens=[_item(ex["supino"])])
    itens = _como_entrada(ficha)
    id_meta = uuid.UUID(itens[0]["series"][0]["id_serie_planejada"])

    agora = datetime.now(timezone.utc)
    id_usuario = await db.scalar(select(Usuario.id_usuario))
    sessao = SessaoTreino(id_usuario=id_usuario, nome="A", iniciada_em=agora, finalizada_em=agora)
    db.add(sessao)
    await db.flush()
    feita = Serie(
        id_sessao_treino=sessao.id_sessao_treino, id_exercicio=uuid.UUID(ex["supino"]),
        id_serie_planejada=id_meta, ordem=1, carga=Decimal("60"), repeticoes=12, concluida_em=agora,
    )
    db.add(feita)
    await db.commit()
    id_feita = feita.id_serie

    itens[0]["series"][0]["repeticoes"] = 10
    assert (await _put_itens(logado, csrf, ficha["id_ficha"], itens)).status_code == 200
    db.expire_all()
    assert (await db.get(Serie, id_feita)).id_serie_planejada == id_meta

    itens[0]["series"] = itens[0]["series"][1:]
    assert (await _put_itens(logado, csrf, ficha["id_ficha"], itens)).status_code == 200
    db.expire_all()
    restante = await db.get(Serie, id_feita)
    assert restante is not None and restante.id_serie_planejada is None


async def test_erro_no_meio_da_lista_nao_altera_nada(logado, csrf, ex):
    ficha = await _criada(logado, csrf, itens=[_item(ex["supino"])])
    itens = _como_entrada(ficha)
    itens[0]["descanso_s"] = 30

    resposta = await _put_itens(logado, csrf, ficha["id_ficha"], itens + [_item(ex["prancha"])])  # prancha com repetições

    assert resposta.status_code == 422
    assert "Exercício 2" in resposta.json()["detail"]
    assert (await logado.get(f"/fichas/{ficha['id_ficha']}")).json() == ficha


# --- Validações dos itens ---


@pytest.mark.parametrize(
    "apelido, series",
    [
        ("prancha", [{"duracao_s": 60}]),
        ("prancha", [{"tipo": "ate_falha"}]),
        ("supino", [{"tipo": "ate_falha"}]),
        ("supino", [{"tipo": "dropset", "repeticoes": 10, "extras": 2}]),
        ("supino", [{"tipo": "rest_pause", "repeticoes": 8, "extras": 3}]),
        ("barra", [{"repeticoes": 6, "repeticoes_max": 10}]),
    ],
)
async def test_metas_validas_por_tipo_de_exercicio(logado, csrf, ex, apelido, series):
    assert (await _criar(logado, csrf, itens=[_item(ex[apelido], series)])).status_code == 201


@pytest.mark.parametrize(
    "apelido, series",
    [
        ("prancha", [{"repeticoes": 10}]),  # tempo com repetições
        ("prancha", [{}]),  # tempo sem duração
        ("supino", [{"duracao_s": 30}]),  # carga com duração
        ("supino", [{}]),  # sem meta
        ("supino", [{"repeticoes": 12, "repeticoes_max": 12}]),
        ("supino", [{"repeticoes": 10, "extras": 2}]),  # extras numa série normal
        ("supino", [{"repeticoes": 10, "duracao_s": 30}]),
        ("supino", [{"repeticoes": 0}]),
        ("supino", [{"tipo": "piramide", "repeticoes": 10}]),
        ("supino", []),  # item sem séries
    ],
)
async def test_metas_invalidas_sao_recusadas(logado, csrf, ex, apelido, series):
    corpo = {"id_exercicio": ex[apelido], "series": series}
    assert (await _criar(logado, csrf, itens=[corpo])).status_code == 422


async def test_bi_set(logado, csrf, ex):
    ficha = await _criada(logado, csrf, itens=[_item(ex["supino"], grupo=1), _item(ex["barra"], grupo=1)])
    assert [i["grupo"] for i in ficha["itens"]] == [1, 1]


async def test_bi_set_com_um_exercicio_so_e_recusado(logado, csrf, ex):
    resposta = await _criar(logado, csrf, itens=[_item(ex["supino"], grupo=1), _item(ex["barra"])])
    assert resposta.status_code == 422
    assert "bi-set" in resposta.json()["detail"]


async def test_limites_de_itens_e_series(logado, csrf, ex):
    assert (await _criar(logado, csrf, itens=[_item(ex["supino"])] * 31)).status_code == 422
    assert (await _criar(logado, csrf, itens=[_item(ex["supino"], [{"repeticoes": 10}] * 21)])).status_code == 422
    assert (await _criar(logado, csrf, itens=[_item(ex["supino"])] * 30)).status_code == 201


async def test_ids_de_outra_ficha_sao_recusados(logado, csrf, ex):
    a = await _criada(logado, csrf, nome="A", itens=[_item(ex["supino"])])
    b = await _criada(logado, csrf, nome="B", itens=[_item(ex["supino"])])
    item_de_a = _como_entrada(a)[0]
    item_de_b = _como_entrada(b)[0]

    # Item de outra ficha.
    assert (await _put_itens(logado, csrf, b["id_ficha"], [item_de_a])).status_code == 422
    # Série planejada de outro item.
    item_de_b["series"][0]["id_serie_planejada"] = item_de_a["series"][0]["id_serie_planejada"]
    assert (await _put_itens(logado, csrf, b["id_ficha"], [item_de_b])).status_code == 422


async def test_mesmo_item_duas_vezes_e_recusado(logado, csrf, ex):
    ficha = await _criada(logado, csrf, itens=[_item(ex["supino"])])
    item = _como_entrada(ficha)[0]
    assert (await _put_itens(logado, csrf, ficha["id_ficha"], [item, item])).status_code == 422


async def test_trocar_o_exercicio_de_um_item_e_recusado(logado, csrf, ex):
    ficha = await _criada(logado, csrf, itens=[_item(ex["supino"])])
    item = _como_entrada(ficha)[0]
    item["id_exercicio"] = ex["rosca"]

    resposta = await _put_itens(logado, csrf, ficha["id_ficha"], [item])

    assert resposta.status_code == 422
    assert "remova o item" in resposta.json()["detail"]


async def test_exercicio_de_outra_pessoa_e_recusado(logado, csrf):
    async with criar_cliente() as bia:
        await cadastrar(bia, email="bia@example.com", nome="Bia")
        await login(bia, email="bia@example.com")
        csrf_bia = await obter_csrf(bia)
        dela = await bia.post(
            "/exercicios",
            json={"nome": "Dela", "tipo": "repeticoes", "musculos_principais": ["abdomen"]},
            headers={"X-CSRF-Token": csrf_bia},
        )

    resposta = await _criar(logado, csrf, itens=[_item(dela.json()["id_exercicio"])])
    assert resposta.status_code == 422
    assert "não encontrado" in resposta.json()["detail"]


async def test_exercicio_arquivado_fica_mas_nao_entra(logado, csrf):
    proprio = (
        await logado.post(
            "/exercicios",
            json={"nome": "Meu", "tipo": "repeticoes", "musculos_principais": ["abdomen"]},
            headers={"X-CSRF-Token": csrf},
        )
    ).json()
    ficha = await _criada(logado, csrf, itens=[_item(proprio["id_exercicio"])])
    # Em uso numa ficha: o DELETE arquiva.
    await logado.delete(f"/exercicios/{proprio['id_exercicio']}", headers={"X-CSRF-Token": csrf})

    # Continua na ficha e pode ser editado.
    item = _como_entrada(ficha)[0]
    item["descanso_s"] = 45
    assert (await _put_itens(logado, csrf, ficha["id_ficha"], [item])).status_code == 200
    # Mas não pode ser acrescentado de novo.
    assert (await _criar(logado, csrf, itens=[_item(proprio["id_exercicio"])])).status_code == 422


# --- Ficha de hoje e fuso ---


async def _definir_fuso(client, csrf, fuso):
    resposta = await client.patch("/auth/me", json={"fuso": fuso}, headers={"X-CSRF-Token": csrf})
    assert resposta.status_code == 200, resposta.text
    return resposta.json()


async def test_ficha_de_hoje_segue_o_fuso_da_pessoa(logado, csrf, ex):
    dia_adiantado = datetime.now(ZoneInfo(FUSO_ADIANTADO)).isoweekday()
    await _criada(logado, csrf, nome="Hoje lá", dias_semana=[dia_adiantado], itens=[_item(ex["supino"])])

    await _definir_fuso(logado, csrf, FUSO_ADIANTADO)
    hoje = (await logado.get("/fichas/hoje")).json()
    assert [f["nome"] for f in hoje] == ["Hoje lá"]
    assert hoje[0]["itens"][0]["exercicio"]["nome"] == "Supino reto com barra"

    # 25 horas atrás, o dia da semana é outro.
    await _definir_fuso(logado, csrf, FUSO_ATRASADO)
    assert (await logado.get("/fichas/hoje")).json() == []


async def test_ficha_arquivada_nao_aparece_hoje(logado, csrf):
    dia = datetime.now(ZoneInfo("America/Sao_Paulo")).isoweekday()
    ficha = await _criada(logado, csrf, dias_semana=[dia])
    assert len((await logado.get("/fichas/hoje")).json()) == 1

    await _patch(logado, csrf, ficha["id_ficha"], arquivada=True)
    assert (await logado.get("/fichas/hoje")).json() == []


async def test_varias_fichas_no_mesmo_dia_em_ordem(logado, csrf):
    dia = datetime.now(ZoneInfo("America/Sao_Paulo")).isoweekday()
    await _criada(logado, csrf, nome="Musculação", dias_semana=[dia])
    await _criada(logado, csrf, nome="Cardio", dias_semana=[dia])

    assert [f["nome"] for f in (await logado.get("/fichas/hoje")).json()] == ["Musculação", "Cardio"]


async def test_fuso_padrao_e_alteracao(logado, csrf):
    assert (await logado.get("/auth/me")).json()["fuso"] == "America/Sao_Paulo"
    assert (await _definir_fuso(logado, csrf, "Europe/Lisbon"))["fuso"] == "Europe/Lisbon"


@pytest.mark.parametrize("fuso", ["Marte/Olimpo", "", "x" * 65, "America/Sao_Paulo'; DROP TABLE usuario;--"])
async def test_fuso_invalido_e_recusado(logado, csrf, fuso):
    resposta = await logado.patch("/auth/me", json={"fuso": fuso}, headers={"X-CSRF-Token": csrf})
    assert resposta.status_code == 422


# --- Acesso ---


async def test_rotas_exigem_login(client):
    assert (await client.get("/fichas")).status_code == 401
    assert (await client.get("/fichas/hoje")).status_code == 401


async def test_rotas_que_alteram_exigem_csrf(logado, csrf):
    ficha = await _criada(logado, csrf)
    caminho = f"/fichas/{ficha['id_ficha']}"

    assert (await logado.post("/fichas", json={"nome": "X"})).status_code == 403
    assert (await logado.patch(caminho, json={"nome": "X"})).status_code == 403
    assert (await logado.put(f"{caminho}/itens", json={"itens": []})).status_code == 403
    assert (await logado.delete(caminho)).status_code == 403


async def test_ficha_de_outra_pessoa_responde_404(logado, csrf, ex):
    ficha = await _criada(logado, csrf, itens=[_item(ex["supino"])])
    caminho = f"/fichas/{ficha['id_ficha']}"

    async with criar_cliente() as bia:
        await cadastrar(bia, email="bia@example.com", nome="Bia")
        await login(bia, email="bia@example.com")
        csrf_bia = await obter_csrf(bia)
        cabecalho = {"X-CSRF-Token": csrf_bia}

        assert (await bia.get(caminho)).status_code == 404
        assert (await bia.patch(caminho, json={"nome": "Minha"}, headers=cabecalho)).status_code == 404
        assert (await bia.put(f"{caminho}/itens", json={"itens": []}, headers=cabecalho)).status_code == 404
        assert (await bia.delete(caminho, headers=cabecalho)).status_code == 404
        assert (await bia.get("/fichas")).json() == []

    assert (await logado.get(caminho)).json() == ficha


# --- Descanso ---


async def test_descanso_padrao_da_ficha(logado, csrf, ex):
    itens = [_item(ex["supino"], descanso_s=120), _item(ex["rosca"])]
    ficha = await _criada(logado, csrf, itens=itens)
    assert ficha["descanso_padrao_s"] == 90
    assert [i["descanso_s"] for i in ficha["itens"]] == [120, None]

    # Só o padrão: quem tem tempo próprio continua com ele.
    nova = (await _patch(logado, csrf, ficha["id_ficha"], descanso_padrao_s=60)).json()
    assert nova["descanso_padrao_s"] == 60
    assert [i["descanso_s"] for i in nova["itens"]] == [120, None]

    nova = (await _patch(logado, csrf, ficha["id_ficha"], descanso_padrao_s=45, descanso_em_todos=True)).json()
    assert nova["descanso_padrao_s"] == 45
    assert [i["descanso_s"] for i in nova["itens"]] == [None, None]


@pytest.mark.parametrize(
    "dados", [{"descanso_padrao_s": -1}, {"descanso_padrao_s": 3601}, {"descanso_padrao_s": None}, {"descanso_em_todos": True}]
)
async def test_descanso_invalido_e_recusado(logado, csrf, dados):
    ficha = await _criada(logado, csrf)
    assert (await _patch(logado, csrf, ficha["id_ficha"], **dados)).status_code == 422
