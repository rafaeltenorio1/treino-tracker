"""Rotas de exercícios: catálogo (busca e filtros) e exercícios personalizados."""

import uuid
from datetime import datetime, timezone

import pytest
from sqlalchemy import select

from apoio import cadastrar, criar_cliente, login, obter_csrf


@pytest.fixture
async def csrf(logado):
    return await obter_csrf(logado)


async def _listar(client, **params):
    resposta = await client.get("/exercicios", params=params)
    assert resposta.status_code == 200, resposta.text
    return resposta.json()


async def _nomes(client, **params):
    return [e["nome"] for e in await _listar(client, **params)]


async def _criar(client, csrf, **dados):
    corpo = {
        "nome": "Remada no TRX",
        "tipo": "repeticoes",
        "equipamento": "outro",
        "musculos_principais": ["dorsais"],
        "musculos_secundarios": ["biceps"],
        **dados,
    }
    return await client.post("/exercicios", json=corpo, headers={"X-CSRF-Token": csrf})


async def _criado(client, csrf, **dados):
    resposta = await _criar(client, csrf, **dados)
    assert resposta.status_code == 201, resposta.text
    return resposta.json()


async def _editar(client, csrf, id_exercicio, **dados):
    return await client.patch(f"/exercicios/{id_exercicio}", json=dados, headers={"X-CSRF-Token": csrf})


async def _excluir(client, csrf, id_exercicio):
    return await client.delete(f"/exercicios/{id_exercicio}", headers={"X-CSRF-Token": csrf})


async def _global(db, slug):
    from models.exercicio import Exercicio

    return await db.scalar(select(Exercicio.id_exercicio).where(Exercicio.slug == slug))


# --- Catálogo ---


async def test_lista_exige_login(client):
    assert (await client.get("/exercicios")).status_code == 401


async def test_lista_o_catalogo_em_ordem_alfabetica(logado):
    exercicios = await _listar(logado, limit=500)

    assert len(exercicios) >= 300
    nomes = [e["nome"] for e in exercicios]
    # A ordem vem da collation do banco; confere com nomes de pontas opostas do alfabeto.
    assert nomes[0].startswith("A")
    assert nomes.index("Abdominal supra") < nomes.index("Leg press 45°") < nomes.index("Supino reto com barra")
    assert all(not e["personalizado"] for e in exercicios)


async def test_saida_tem_os_campos_do_front_e_nada_interno(logado):
    [rosca] = await _listar(logado, busca="rosca direta com halteres", limit=1)

    assert set(rosca) == {
        "id_exercicio", "slug", "nome", "tipo", "equipamento", "imagem", "video_url",
        "carga_assistida", "personalizado", "arquivado", "musculos",
    }
    assert rosca["tipo"] == "carga_repeticoes"
    assert rosca["equipamento"] == "halter"
    assert rosca["imagem"] is None
    # Principais primeiro.
    assert rosca["musculos"] == [
        {"musculo": "biceps", "principal": True},
        {"musculo": "antebraco", "principal": False},
    ]


async def test_paginacao_nao_repete_nem_pula(logado):
    primeira = await _listar(logado, limit=20, offset=0)
    segunda = await _listar(logado, limit=20, offset=20)
    juntas = await _listar(logado, limit=40, offset=0)

    assert [e["id_exercicio"] for e in primeira + segunda] == [e["id_exercicio"] for e in juntas]


async def test_obter_por_id(logado, db):
    id_supino = await _global(db, "supino-reto-barra")

    resposta = await logado.get(f"/exercicios/{id_supino}")

    assert resposta.status_code == 200
    assert resposta.json()["nome"] == "Supino reto com barra"


async def test_id_inexistente_responde_404(logado):
    resposta = await logado.get("/exercicios/00000000-0000-0000-0000-000000000000")
    assert resposta.status_code == 404


async def test_catalogo_devolve_o_slug_e_o_personalizado_nao_tem(logado, csrf):
    """O front acha o desenho do exercício pelo slug."""
    (prancha,) = [e for e in await _listar(logado, busca="prancha") if e["nome"] == "Prancha"]
    assert prancha["slug"] == "prancha"
    assert (await _criado(logado, csrf))["slug"] is None


# --- Busca ---


async def test_busca_ignora_acentos_e_maiusculas(logado):
    nomes = await _nomes(logado, busca="TRICEPS CORDA")
    assert nomes[0] == "Tríceps na polia com corda"


async def test_busca_aceita_palavras_em_qualquer_ordem(logado):
    nomes = await _nomes(logado, busca="barra supino reto")
    assert nomes[0] == "Supino reto com barra"


async def test_busca_encontra_pelo_apelido(logado):
    assert "Puxada frente pegada aberta" in await _nomes(logado, busca="pulldown")
    assert "Crucifixo na máquina" in await _nomes(logado, busca="voador")
    assert "Agachamento isométrico na parede" in await _nomes(logado, busca="cadeirinha")


async def test_apelido_inteiro_vem_antes_de_apelido_parecido(logado):
    # "voador" é apelido do crucifixo na máquina; os inversos têm "voador invertido".
    assert (await _nomes(logado, busca="voador"))[0] == "Crucifixo na máquina"
    # "pulldown" é apelido da puxada frente; outro exercício só tem a palavra no nome.
    assert (await _nomes(logado, busca="pulldown"))[0] == "Puxada frente pegada aberta"


async def test_aproximado_prefere_a_palavra_mais_parecida(logado):
    # "supno" empata com "supino" e "supra" por trechos; a palavra inteira desempata.
    primeiros = await _nomes(logado, busca="supno", limit=5)
    assert all(n.startswith("Supino") for n in primeiros)


async def test_busca_tolera_erro_de_digitacao(logado):
    assert any(n.startswith("Supino") for n in await _nomes(logado, busca="supno"))
    assert any(n.startswith("Agachamento") for n in await _nomes(logado, busca="agachamnto"))
    assert "Rosca martelo" in await _nomes(logado, busca="rosca marteo")


async def test_resultado_exato_vem_antes_do_aproximado(logado):
    nomes = await _nomes(logado, busca="cadeira extensor")

    assert nomes[:2] == ["Cadeira extensora", "Cadeira extensora unilateral"]
    # Os aproximados (flexora, abdutora...) aparecem depois, se aparecerem.
    assert all("extensora" in n.lower() for n in nomes[:2])


async def test_busca_sem_resultado(logado):
    assert await _listar(logado, busca="xyzw") == []


@pytest.mark.parametrize("termo", ["%", "_", "%%", "\\"])
async def test_curingas_do_like_valem_como_texto(logado, termo):
    assert await _listar(logado, busca=termo) == []


async def test_busca_longa_demais_e_recusada(logado):
    resposta = await logado.get("/exercicios", params={"busca": "a" * 101})
    assert resposta.status_code == 422


# --- Filtros ---


async def test_filtra_por_musculo_principal(logado):
    exercicios = await _listar(logado, musculo="biceps", limit=500)

    assert len(exercicios) >= 20
    for e in exercicios:
        assert {"musculo": "biceps", "principal": True} in e["musculos"]


async def test_filtra_por_equipamento_e_tipo(logado):
    kettlebell = await _listar(logado, equipamento="kettlebell", limit=500)
    tempo = await _listar(logado, tipo="tempo", limit=500)

    assert kettlebell and all(e["equipamento"] == "kettlebell" for e in kettlebell)
    assert tempo and all(e["tipo"] == "tempo" for e in tempo)
    assert "Prancha" in [e["nome"] for e in tempo]


async def test_filtros_combinam_com_a_busca(logado):
    exercicios = await _listar(logado, busca="supino", equipamento="halter")

    # O filtro vale para todos, inclusive os resultados aproximados.
    assert exercicios and all(e["equipamento"] == "halter" for e in exercicios)
    # Os exatos vêm primeiro; depois podem vir aproximados (ex.: "pronação e supinação").
    nomes = [e["nome"] for e in exercicios]
    exatos = [n for n in nomes if "supino" in n.lower()]
    assert len(exatos) >= 5
    assert nomes[: len(exatos)] == exatos


async def test_filtro_com_valor_invalido_e_recusado(logado):
    assert (await logado.get("/exercicios", params={"musculo": "pescoco"})).status_code == 422


# --- Personalizados ---


async def test_cria_exercicio_personalizado(logado, csrf):
    criado = await _criado(logado, csrf)

    assert criado["personalizado"] is True
    assert criado["arquivado"] is False
    assert criado["imagem"] is None and criado["video_url"] is None
    assert criado["musculos"] == [
        {"musculo": "dorsais", "principal": True},
        {"musculo": "biceps", "principal": False},
    ]
    assert "Remada no TRX" in await _nomes(logado, busca="trx")


async def test_filtro_personalizados(logado, csrf):
    await _criado(logado, csrf)

    meus = await _listar(logado, personalizados="true")
    catalogo = await _listar(logado, personalizados="false", limit=500)

    assert [e["nome"] for e in meus] == ["Remada no TRX"]
    assert "Remada no TRX" not in [e["nome"] for e in catalogo]


@pytest.mark.parametrize(
    "dados",
    [
        {"nome": "   "},
        {"nome": "x" * 101},
        {"musculos_principais": []},
        {"musculos_principais": ["biceps", "biceps"]},
        {"musculos_principais": ["biceps"], "musculos_secundarios": ["biceps"]},
        {"tipo": "outro"},
        {"imagem": "/etc/passwd"},  # campo que não existe na entrada
        {"id_usuario": "00000000-0000-0000-0000-000000000000"},
    ],
)
async def test_criacao_com_dados_invalidos_e_recusada(logado, csrf, dados):
    assert (await _criar(logado, csrf, **dados)).status_code == 422


async def test_criar_exige_csrf(logado):
    resposta = await logado.post(
        "/exercicios",
        json={"nome": "X", "tipo": "tempo", "musculos_principais": ["abdomen"]},
    )
    assert resposta.status_code == 403


async def test_personalizado_de_outra_pessoa_e_invisivel(logado, csrf):
    criado = await _criado(logado, csrf)

    async with criar_cliente() as bia:
        await cadastrar(bia, email="bia@example.com", nome="Bia")
        await login(bia, email="bia@example.com")
        csrf_bia = await obter_csrf(bia)

        assert "Remada no TRX" not in await _nomes(bia, busca="trx")
        assert (await bia.get(f"/exercicios/{criado['id_exercicio']}")).status_code == 404
        assert (await _editar(bia, csrf_bia, criado["id_exercicio"], nome="Meu")).status_code == 404
        assert (await _excluir(bia, csrf_bia, criado["id_exercicio"])).status_code == 404


async def test_edita_nome_equipamento_e_musculos(logado, csrf):
    criado = await _criado(logado, csrf)

    resposta = await _editar(
        logado, csrf, criado["id_exercicio"],
        nome="Remada suspensa", equipamento=None, musculos_principais=["dorsais", "biceps"],
    )

    assert resposta.status_code == 200, resposta.text
    editado = resposta.json()
    assert editado["nome"] == "Remada suspensa"
    assert editado["equipamento"] is None
    # Bíceps virou principal; a lista de secundários (que tinha bíceps) foi ajustada.
    assert editado["musculos"] == [
        {"musculo": "dorsais", "principal": True},
        {"musculo": "biceps", "principal": True},
    ]


async def test_editar_so_secundarios_mantem_os_principais(logado, csrf):
    criado = await _criado(logado, csrf)

    editado = (await _editar(logado, csrf, criado["id_exercicio"], musculos_secundarios=["deltoide_posterior"])).json()

    assert editado["musculos"] == [
        {"musculo": "dorsais", "principal": True},
        {"musculo": "deltoide_posterior", "principal": False},
    ]


async def test_editar_secundario_igual_ao_principal_atual_e_recusado(logado, csrf):
    criado = await _criado(logado, csrf)

    resposta = await _editar(logado, csrf, criado["id_exercicio"], musculos_secundarios=["dorsais"])
    assert resposta.status_code == 422


@pytest.mark.parametrize("dados", [{"nome": None}, {"arquivado": None}, {"tipo": "tempo"}, {"musculos_principais": []}])
async def test_edicao_invalida_e_recusada(logado, csrf, dados):
    criado = await _criado(logado, csrf)
    assert (await _editar(logado, csrf, criado["id_exercicio"], **dados)).status_code == 422


async def test_exercicio_do_catalogo_nao_pode_ser_alterado(logado, csrf, db):
    id_supino = await _global(db, "supino-reto-barra")

    assert (await _editar(logado, csrf, id_supino, nome="Meu supino")).status_code == 403
    assert (await _excluir(logado, csrf, id_supino)).status_code == 403
    assert (await logado.get(f"/exercicios/{id_supino}")).json()["nome"] == "Supino reto com barra"


# --- Excluir e arquivar ---


async def test_excluir_exercicio_nunca_usado_apaga(logado, csrf):
    criado = await _criado(logado, csrf)

    resposta = await _excluir(logado, csrf, criado["id_exercicio"])

    assert resposta.json() == {"acao": "apagado"}
    assert (await logado.get(f"/exercicios/{criado['id_exercicio']}")).status_code == 404


async def _usar_em_ficha(db, id_exercicio):
    """Põe o exercício numa ficha direto no banco (as rotas de ficha vêm na etapa 4b)."""
    from models.ficha import Ficha
    from models.item_ficha import ItemFicha
    from models.usuario import Usuario

    id_usuario = await db.scalar(select(Usuario.id_usuario).where(Usuario.email == "ana@example.com"))
    ficha = Ficha(id_usuario=id_usuario, nome="Treino A")
    db.add(ficha)
    await db.flush()
    db.add(ItemFicha(id_ficha=ficha.id_ficha, id_exercicio=id_exercicio, ordem=1))
    await db.commit()


async def _usar_em_serie(db, id_exercicio):
    from decimal import Decimal

    from models.serie import Serie
    from models.sessao_treino import SessaoTreino
    from models.usuario import Usuario

    agora = datetime.now(timezone.utc)
    id_usuario = await db.scalar(select(Usuario.id_usuario).where(Usuario.email == "ana@example.com"))
    sessao = SessaoTreino(id_usuario=id_usuario, nome="Livre", iniciada_em=agora, finalizada_em=agora)
    db.add(sessao)
    await db.flush()
    db.add(
        Serie(
            id_sessao_treino=sessao.id_sessao_treino, id_exercicio=id_exercicio, ordem=1,
            carga=Decimal("10"), repeticoes=10, concluida_em=agora,
        )
    )
    await db.commit()


@pytest.mark.parametrize("usar", [_usar_em_ficha, _usar_em_serie])
async def test_excluir_exercicio_em_uso_arquiva(logado, csrf, db, usar):
    import uuid

    criado = await _criado(logado, csrf)
    await usar(db, uuid.UUID(criado["id_exercicio"]))

    resposta = await _excluir(logado, csrf, criado["id_exercicio"])

    assert resposta.json() == {"acao": "arquivado"}
    # Some da lista, mas continua acessível (o histórico aponta para ele).
    assert "Remada no TRX" not in await _nomes(logado, busca="trx")
    assert "Remada no TRX" in await _nomes(logado, busca="trx", incluir_arquivados="true")
    obtido = (await logado.get(f"/exercicios/{criado['id_exercicio']}")).json()
    assert obtido["arquivado"] is True


async def test_excluir_de_novo_um_arquivado_continua_arquivado(logado, csrf, db):
    import uuid

    criado = await _criado(logado, csrf)
    await _usar_em_ficha(db, uuid.UUID(criado["id_exercicio"]))

    assert (await _excluir(logado, csrf, criado["id_exercicio"])).json() == {"acao": "arquivado"}
    assert (await _excluir(logado, csrf, criado["id_exercicio"])).json() == {"acao": "arquivado"}


async def test_desarquivar(logado, csrf):
    criado = await _criado(logado, csrf)
    await _editar(logado, csrf, criado["id_exercicio"], arquivado=True)
    assert "Remada no TRX" not in await _nomes(logado, busca="trx")

    resposta = await _editar(logado, csrf, criado["id_exercicio"], arquivado=False)

    assert resposta.json()["arquivado"] is False
    assert "Remada no TRX" in await _nomes(logado, busca="trx")


async def test_excluir_exige_csrf(logado, csrf):
    criado = await _criado(logado, csrf)
    resposta = await logado.delete(f"/exercicios/{criado['id_exercicio']}")
    assert resposta.status_code == 403


# --- Equivalentes ---


async def test_equivalentes_tem_o_mesmo_tipo_e_musculo_principal(logado, csrf):
    (supino,) = (await logado.get("/exercicios", params={"busca": "supino reto com barra", "limit": 1})).json()
    resposta = await logado.get(f"/exercicios/{supino['id_exercicio']}/equivalentes", params={"limit": 100})
    assert resposta.status_code == 200, resposta.text
    opcoes = resposta.json()

    assert opcoes
    assert supino["id_exercicio"] not in [o["id_exercicio"] for o in opcoes]
    principais = {m["musculo"] for m in supino["musculos"] if m["principal"]}
    for opcao in opcoes:
        assert opcao["tipo"] == supino["tipo"]
        assert principais & {m["musculo"] for m in opcao["musculos"] if m["principal"]}
    # Os que têm mais músculos em comum vêm primeiro.
    todos = {m["musculo"] for m in supino["musculos"]}
    em_comum = [len(todos & {m["musculo"] for m in o["musculos"]}) for o in opcoes]
    assert em_comum[0] == max(em_comum)


async def test_equivalentes_de_exercicio_inexistente(logado):
    assert (await logado.get(f"/exercicios/{uuid.uuid4()}/equivalentes")).status_code == 404


async def test_exercicio_que_passou_a_ser_usado_durante_a_exclusao_e_arquivado(logado, csrf, monkeypatch):
    """Corrida: a conferência diz que está livre, mas o commit esbarra na chave estrangeira."""
    import routers.exercicios as rotas

    headers = {"X-CSRF-Token": csrf}
    exercicio = (
        await logado.post(
            "/exercicios",
            json={"nome": "Meu", "tipo": "repeticoes", "musculos_principais": ["abdomen"]},
            headers=headers,
        )
    ).json()
    item = {"id_exercicio": exercicio["id_exercicio"], "series": [{"repeticoes": 10}]}
    await logado.post("/fichas", json={"nome": "A", "itens": [item]}, headers=headers)

    async def livre(*_):
        return False

    monkeypatch.setattr(rotas, "_em_uso", livre)
    resposta = await logado.delete(f"/exercicios/{exercicio['id_exercicio']}", headers=headers)
    assert resposta.status_code == 200 and resposta.json() == {"acao": "arquivado"}
