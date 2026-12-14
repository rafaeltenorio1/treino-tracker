"""Lembrete de treino: quem é avisado, quando, e para quais aparelhos. Nenhum teste sai para a
internet: o envio é trocado por uma lista, ou vai para um servidor local."""

import asyncio
import base64
import json
import uuid
from datetime import date, datetime, time, timedelta, timezone
from types import SimpleNamespace

import pytest
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
from sqlalchemy import func, select, update

from apoio import SENHA_PADRAO, Api, cadastrar, criar_cliente, login, obter_csrf

# Quarta-feira, 18h05 em São Paulo.
QUARTA = datetime(2026, 12, 9, 21, 5, tzinfo=timezone.utc)


def b64(dados: bytes) -> str:
    return base64.urlsafe_b64encode(dados).rstrip(b"=").decode()


def aparelho(nome="a", endereco=None, privada=None):
    privada = privada or ec.generate_private_key(ec.SECP256R1())
    ponto = privada.public_key().public_bytes(Encoding.X962, PublicFormat.UncompressedPoint)
    return {
        "endpoint": endereco or f"https://fcm.googleapis.com/fcm/send/{nome}",
        "expirationTime": None,  # o navegador manda; é ignorado
        "keys": {"p256dh": b64(ponto), "auth": b64(b"0123456789abcdef")},
    }


@pytest.fixture(autouse=True)
def chave(monkeypatch):
    from scripts.gerar_chave_push import gerar_chave
    from utils.config import settings

    chave = gerar_chave()
    monkeypatch.setattr(settings, "VAPID_CHAVE_PRIVADA", chave)
    monkeypatch.setattr(settings, "VAPID_CONTATO", "mailto:contato@example.com")
    return chave


@pytest.fixture
def envios(monkeypatch):
    """Troca a entrega: guarda (endereço, texto) e responde o que o teste escolher."""
    import utils.push as push

    caixa = SimpleNamespace(feitos=[], respostas={})

    async def entregar(inscricao, data, **kwargs):
        endereco = inscricao["endpoint"]
        caixa.feitos.append((endereco.rsplit("/", 1)[1], json.loads(data)["texto"]))
        status = caixa.respostas.get(endereco.rsplit("/", 1)[1])
        if isinstance(status, Exception):
            raise status
        if status:
            raise push.WebPushException("recusado", response=SimpleNamespace(status=status, headers={}))

    monkeypatch.setattr(push, "webpush_async", entregar)
    return caixa


async def ligar(api, hora="18:00", nome="a"):
    assert (await api.pedir("PUT", "/lembrete", {"hora": hora})).status_code == 200
    assert (await api.pedir("POST", "/lembrete/aparelho", aparelho(nome))).status_code == 204


async def criar_ficha(api, nome="Peito", dias=(3,)):
    r = await api.pedir("POST", "/fichas", {"nome": nome, "dias_semana": list(dias)})
    assert r.status_code == 201, r.text
    return r.json()["id_ficha"]


async def desmarcar(db):
    """Ligar o lembrete depois da hora marca o dia de hoje, que não é o do teste."""
    from models.usuario import Usuario

    await db.execute(update(Usuario).values(lembrete_enviado_em=None))
    await db.commit()


async def treinar(db, ex, quando, id_ficha=None, email="ana@example.com", aberto=False):
    from models.serie import Serie
    from models.sessao_treino import SessaoTreino
    from models.usuario import Usuario

    treino = SessaoTreino(
        id_usuario=await db.scalar(select(Usuario.id_usuario).where(Usuario.email == email)),
        id_ficha=uuid.UUID(id_ficha) if id_ficha else None,
        nome="Treino",
        iniciada_em=quando,
        finalizada_em=None if aberto else quando + timedelta(hours=1),
    )
    db.add(treino)
    await db.flush()
    db.add(
        Serie(
            id_sessao_treino=treino.id_sessao_treino,
            id_exercicio=uuid.UUID(ex["supino"]),
            ordem=0,
            carga=60,
            repeticoes=10,
            concluida_em=quando,
        )
    )
    await db.commit()


async def rodar(db, agora=QUARTA):
    from utils.lembretes import enviar_lembretes

    return await enviar_lembretes(db, agora)


async def contar_inscricoes(db):
    from models.inscricao_push import InscricaoPush

    return await db.scalar(select(func.count()).select_from(InscricaoPush))


# --- Rotas ---


async def test_comeca_desligado(api, chave):
    corpo = (await api.client.get("/lembrete")).json()
    publica = corpo.pop("chave_publica")
    assert corpo == {"disponivel": True, "hora": None, "hora_sugerida": None, "neste_aparelho": False}
    assert len(base64.urlsafe_b64decode(publica + "=")) == 65


async def test_liga_muda_e_desliga(api):
    await ligar(api, "18:30:45")
    corpo = (await api.client.get("/lembrete")).json()
    assert (corpo["hora"], corpo["neste_aparelho"]) == ("18:30:00", True)

    corpo = (await api.pedir("PUT", "/lembrete", {"hora": None})).json()
    assert (corpo["hora"], corpo["neste_aparelho"]) == (None, True)

    assert (await api.pedir("DELETE", "/lembrete/aparelho")).status_code == 204
    assert (await api.pedir("DELETE", "/lembrete/aparelho")).status_code == 204
    assert (await api.client.get("/lembrete")).json()["neste_aparelho"] is False


@pytest.mark.parametrize("corpo", [{}, {"hora": "25:00"}, {"hora": "18:00Z"}, {"hora": "18:00", "x": 1}])
async def test_horario_invalido(api, corpo):
    assert (await api.pedir("PUT", "/lembrete", corpo)).status_code == 422


async def test_exige_login_origem_e_csrf(client, logado):
    async with criar_cliente() as anonimo:
        assert (await anonimo.get("/lembrete")).status_code == 401
    assert (await logado.put("/lembrete", json={"hora": "18:00"})).status_code == 403
    assert (await logado.post("/lembrete/aparelho", json=aparelho())).status_code == 403
    assert (await logado.delete("/lembrete/aparelho")).status_code == 403


async def test_sem_chave_no_servidor(api, monkeypatch):
    from utils.config import settings
    from utils.lembretes import executar_lembretes

    monkeypatch.setattr(settings, "VAPID_CHAVE_PRIVADA", "")
    corpo = (await api.client.get("/lembrete")).json()
    assert (corpo["disponivel"], corpo["chave_publica"]) == (False, None)
    assert (await api.pedir("PUT", "/lembrete", {"hora": "18:00"})).status_code == 503
    assert (await api.pedir("POST", "/lembrete/aparelho", aparelho())).status_code == 503
    await asyncio.wait_for(executar_lembretes(), timeout=1)  # termina em vez de ficar no laço


# --- Aparelhos ---


@pytest.mark.parametrize(
    "endereco",
    [
        "https://fcm.googleapis.com/fcm/send/abc",
        "https://updates.push.services.mozilla.com/wpush/v2/abc",
        "https://web.push.apple.com/abc",
        "https://wns2-par02p.notify.windows.com/w/?token=abc%2f",
    ],
)
async def test_aceita_os_servicos_dos_navegadores(api, endereco):
    r = await api.pedir("POST", "/lembrete/aparelho", aparelho(endereco=endereco))
    assert r.status_code == 204, r.text


@pytest.mark.parametrize(
    "endereco",
    [
        "http://fcm.googleapis.com/x",
        "https://localhost/x",
        "https://169.254.169.254/latest/meta-data",
        "https://db:5432/x",
        "https://fcm.googleapis.com:8000/x",
        "https://fcm.googleapis.com@interno/x",
        "https://interno\\@fcm.googleapis.com/x",
        "https://interno/@fcm.googleapis.com/x",
        "https://fcm.googleapis.com.exemplo.com/x",
        "https://exemplo-push.apple.com/x",
        "https://fcm.googleapis.com/x\nHost: interno",
        "https://fcm.googleapis.com/x\n",
        "",
    ],
)
async def test_recusa_outros_enderecos(api, db, endereco):
    corpo = {**aparelho(), "endpoint": endereco}
    assert (await api.pedir("POST", "/lembrete/aparelho", corpo)).status_code == 422
    assert await contar_inscricoes(db) == 0


@pytest.mark.parametrize("chaves", [{"p256dh": "abc"}, {"p256dh": b64(b"\x04" + b"1" * 64)}, {"auth": "curto"}, {"auth": "ç" * 22}])
async def test_recusa_chaves_invalidas(api, chaves):
    corpo = aparelho()
    corpo["keys"] |= chaves
    assert (await api.pedir("POST", "/lembrete/aparelho", corpo)).status_code == 422


async def test_um_por_navegador(api, outra, db):
    """Repetir atualiza; e, se outra conta entrou no mesmo navegador, ele passa a ser dela."""
    await ligar(api, nome="a")
    await ligar(api, nome="b")
    assert await contar_inscricoes(db) == 1

    await ligar(outra, nome="b")
    assert await contar_inscricoes(db) == 1
    assert (await api.client.get("/lembrete")).json()["neste_aparelho"] is False
    assert (await outra.client.get("/lembrete")).json()["neste_aparelho"] is True


async def test_limite_de_aparelhos_troca_o_mais_antigo(api, db, monkeypatch):
    import routers.lembrete as rota
    from models.inscricao_push import InscricaoPush

    monkeypatch.setattr(rota, "MAXIMO_APARELHOS", 2)
    await ligar(api, nome="um")
    for nome in ("dois", "tres"):
        async with criar_cliente() as c:
            await login(c)
            await ligar(Api(c, await obter_csrf(c)), nome=nome)
    enderecos = set(await db.scalars(select(InscricaoPush.endereco)))
    assert {e.rsplit("/", 1)[1] for e in enderecos} == {"dois", "tres"}


async def test_pedidos_simultaneos_do_mesmo_aparelho(api, db):
    respostas = await asyncio.gather(*(api.pedir("POST", "/lembrete/aparelho", aparelho()) for _ in range(5)))
    assert {r.status_code for r in respostas} == {204}
    assert await contar_inscricoes(db) == 1


async def test_sair_da_conta_desliga_o_aparelho(api, db):
    await ligar(api)
    await api.pedir("POST", "/auth/logout")
    assert await contar_inscricoes(db) == 0


async def test_trocar_a_senha_desliga_so_os_outros(api, db):
    from models.inscricao_push import InscricaoPush

    await ligar(api, nome="este")
    async with criar_cliente() as c:
        await login(c)
        await ligar(Api(c, await obter_csrf(c)), nome="outro")
    assert await contar_inscricoes(db) == 2

    await api.pedir("POST", "/auth/trocar-senha", {"senha_atual": SENHA_PADRAO, "senha_nova": "outra-senha-456"})
    assert (await db.scalar(select(InscricaoPush.endereco))).endswith("/este")
    assert await contar_inscricoes(db) == 1


# --- Quem é avisado ---


async def test_avisa_uma_vez_no_dia(api, db, envios):
    await criar_ficha(api, "Peito e tríceps")
    await ligar(api)
    await desmarcar(db)

    assert await rodar(db, QUARTA - timedelta(minutes=6)) == 0  # 17h59
    assert await rodar(db) == 1
    assert await rodar(db, QUARTA + timedelta(minutes=1)) == 0
    assert envios.feitos == [("a", "Hoje é dia de Peito e tríceps.")]
    assert await rodar(db, QUARTA + timedelta(days=7)) == 1


async def test_execucoes_simultaneas_nao_duplicam(api, db, envios):
    import database

    await criar_ficha(api)
    await ligar(api)
    await desmarcar(db)

    async def uma():
        async with database.SessionLocal() as sessao:
            return await rodar(sessao)

    assert sum(await asyncio.gather(*(uma() for _ in range(5)))) == 1
    assert len(envios.feitos) == 1


async def test_atraso_maximo(api, db, envios):
    await criar_ficha(api)
    await ligar(api)
    await desmarcar(db)
    assert await rodar(db, QUARTA + timedelta(minutes=55)) == 0  # 19h em ponto
    assert await rodar(db, QUARTA + timedelta(minutes=54)) == 1


async def test_sem_motivo_para_avisar(api, db, envios):
    await ligar(api)
    await desmarcar(db)
    assert await rodar(db) == 0  # nenhuma ficha

    id_ficha = await criar_ficha(api, dias=(1, 5))
    assert await rodar(db) == 0  # ficha de outros dias

    await api.pedir("PATCH", f"/fichas/{id_ficha}", {"dias_semana": [3], "arquivada": True})
    assert await rodar(db) == 0  # arquivada

    await api.pedir("PATCH", f"/fichas/{id_ficha}", {"arquivada": False})
    await api.pedir("DELETE", "/lembrete/aparelho")
    assert await rodar(db) == 0  # nenhum aparelho

    await ligar(api)
    await api.pedir("PUT", "/lembrete", {"hora": None})
    assert await rodar(db) == 0  # desligado
    assert envios.feitos == []


@pytest.mark.parametrize("aberto", [False, True])
async def test_quem_ja_treinou_hoje_nao_recebe(api, db, ex, envios, aberto):
    await criar_ficha(api)
    await ligar(api)
    await desmarcar(db)
    await treinar(db, ex, QUARTA - timedelta(hours=3), aberto=aberto)  # treino livre
    assert await rodar(db) == 0


async def test_ficha_ja_feita_na_semana(api, db, ex, envios):
    """Conta como a sequência: adiantar a ficha do dia dispensa o aviso, outra ficha não."""
    id_ficha = await criar_ficha(api)
    outra_ficha = await criar_ficha(api, "Costas", dias=(1,))
    await ligar(api)
    await desmarcar(db)

    await treinar(db, ex, QUARTA - timedelta(days=7), id_ficha)  # semana passada não conta
    await treinar(db, ex, QUARTA - timedelta(days=2), outra_ficha)
    assert await rodar(db) == 1

    await desmarcar(db)
    await treinar(db, ex, QUARTA - timedelta(days=1), id_ficha)
    assert await rodar(db) == 0


async def test_ficha_de_dois_dias_na_semana(api, db, ex, envios):
    id_ficha = await criar_ficha(api, dias=(1, 3))
    await ligar(api)
    await desmarcar(db)
    await treinar(db, ex, QUARTA - timedelta(days=2), id_ficha)
    assert await rodar(db) == 1


async def test_fuso_de_cada_pessoa(api, outra, db, envios):
    """O mesmo instante é quarta à noite em São Paulo e quinta de manhã em Tóquio."""
    await outra.pedir("PATCH", "/auth/me", {"fuso": "Asia/Tokyo"})
    await criar_ficha(api, "Da Ana")
    await criar_ficha(outra, "Da Bia", dias=(4,))  # quinta
    await ligar(api, nome="ana")
    await ligar(outra, "06:00", nome="bia")
    await desmarcar(db)

    assert await rodar(db) == 2
    assert sorted(envios.feitos) == [("ana", "Hoje é dia de Da Ana."), ("bia", "Hoje é dia de Da Bia.")]


async def test_duas_fichas_e_dois_aparelhos(api, db, envios):
    await criar_ficha(api, "Peito")
    await criar_ficha(api, "Abdômen")
    await ligar(api, nome="celular")
    async with criar_cliente() as c:
        await login(c)
        await ligar(Api(c, await obter_csrf(c)), nome="computador")
    await desmarcar(db)

    assert await rodar(db) == 1
    textos = {texto for _, texto in envios.feitos}
    assert {nome for nome, _ in envios.feitos} == {"celular", "computador"}
    assert textos in ({"Hoje é dia de Peito e Abdômen."}, {"Hoje é dia de Abdômen e Peito."})


@pytest.mark.parametrize(
    ("nomes", "texto"),
    [
        (["A"], "Hoje é dia de A."),
        (["A", "B", "C"], "Hoje é dia de A, B e C."),
        (["A", "B", "C", "D"], "Hoje é dia de A, B e mais 2."),
    ],
)
def test_texto(nomes, texto):
    from utils.lembretes import montar_conteudo

    assert montar_conteudo(nomes)["texto"] == texto


# --- Entrega ---


async def test_inscricao_que_nao_existe_mais_e_apagada(api, outra, db, envios):
    for cliente, nome in ((api, "ana"), (outra, "bia")):
        await criar_ficha(cliente)
        await ligar(cliente, nome=nome)
    await desmarcar(db)
    envios.respostas = {"ana": 410, "bia": 500}

    assert await rodar(db) == 2
    assert (await api.client.get("/lembrete")).json()["neste_aparelho"] is False
    assert (await outra.client.get("/lembrete")).json()["neste_aparelho"] is True


async def test_falha_de_um_nao_impede_os_outros(api, outra, db, envios, caplog):
    for cliente, nome in ((api, "ana"), (outra, "bia")):
        await criar_ficha(cliente)
        await ligar(cliente, nome=nome)
    await desmarcar(db)
    envios.respostas = {"ana": TimeoutError("segredo")}

    assert await rodar(db) == 2
    assert len(envios.feitos) == 2
    assert await contar_inscricoes(db) == 2
    assert "fcm.googleapis.com" not in caplog.text and "segredo" not in caplog.text


async def test_envio_de_verdade_para_um_servidor_local(chave):
    """Sem trocar nada da biblioteca: o conteúdo chega cifrado, só o aparelho o abre, e a
    assinatura confere com a chave pública que a API divulga."""
    import http_ece
    from aiohttp import ClientSession, web
    from py_vapid import Vapid02

    from utils.push import Inscricao, chave_publica, enviar_push

    recebidos = []

    async def receber(pedido):
        recebidos.append((pedido.headers, await pedido.read()))
        return web.Response(status=201 if pedido.path == "/ok" else 410)

    app = web.Application()
    app.router.add_post("/{caminho}", receber)
    servidor = web.AppRunner(app)
    await servidor.setup()
    await web.TCPSite(servidor, "localhost", 0).start()
    porta = servidor.addresses[0][1]

    privada = ec.generate_private_key(ec.SECP256R1())
    chaves = aparelho(privada=privada)["keys"]
    conteudo = {"texto": "Hoje é dia de Tríceps."}
    try:
        async with ClientSession() as cliente:
            for caminho, existe in (("ok", True), ("morta", False)):
                inscricao = Inscricao(f"http://localhost:{porta}/{caminho}", **chaves)
                assert await enviar_push(cliente, inscricao, conteudo, 3600) is existe
    finally:
        await servidor.cleanup()

    cabecalhos, corpo = recebidos[0]
    assert cabecalhos["TTL"] == "3600"
    assert "Tríceps".encode() not in corpo
    aberto = http_ece.decrypt(corpo, private_key=privada, auth_secret=b"0123456789abcdef", version="aes128gcm")
    assert json.loads(aberto) == conteudo
    assert Vapid02.verify(cabecalhos["Authorization"])
    assert cabecalhos["Authorization"].endswith(f"k={chave_publica()}")


# --- Horário ---


async def test_horario_que_ja_passou_so_vale_amanha(api, db):
    """Escolher um horário de minutos atrás não dispara o aviso na mesma hora."""
    from models.usuario import Usuario
    from utils.lembretes import mudar_horario

    usuario = await db.scalar(select(Usuario))
    local = await db.scalar(select(func.timezone(usuario.fuso, func.now())))

    await mudar_horario(db, usuario, time(0, 0))
    assert usuario.lembrete_enviado_em == local.date()
    # Mudar para mais tarde, ainda hoje, volta a valer para hoje.
    await mudar_horario(db, usuario, time(23, 59, 59))
    assert usuario.lembrete_enviado_em is None

    # Salvar o mesmo horário não reabre o dia já avisado.
    usuario.lembrete_enviado_em = date(2026, 1, 1)
    await mudar_horario(db, usuario, time(23, 59, 59))
    assert usuario.lembrete_enviado_em == date(2026, 1, 1)


async def test_horario_sugerido(api, db, ex):
    async def sugerida():
        return (await api.client.get("/lembrete")).json()["hora_sugerida"]

    # 18h40 em São Paulo, mais um treino fora de hora e um antigo demais.
    ontem = (datetime.now(timezone.utc) - timedelta(days=1)).replace(hour=21, minute=40, second=0)
    await treinar(db, ex, ontem - timedelta(days=90))
    await treinar(db, ex, ontem)
    await treinar(db, ex, ontem - timedelta(days=2))
    assert await sugerida() is None
    await treinar(db, ex, ontem - timedelta(days=4, hours=12))
    assert await sugerida() == "18:15:00"  # 18h10, no quarto de hora mais próximo


# --- Configuração ---


@pytest.mark.parametrize(
    ("chave", "contato", "erro"),
    [
        ("curta", "mailto:a@example.com", "VAPID_CHAVE_PRIVADA"),
        ("ç", "mailto:a@example.com", "VAPID_CHAVE_PRIVADA"),
        (b64(b"1" * 32), "", "VAPID_CONTATO"),
        (b64(b"1" * 32), "a@example.com", "VAPID_CONTATO"),
        ("", "", None),
        (b64(b"1" * 32), "mailto:a@example.com", None),
    ],
)
def test_configuracao(chave, contato, erro):
    from utils.config import Settings

    def criar():
        return Settings(SECRET_KEY="x", AMBIENTE="desenvolvimento", VAPID_CHAVE_PRIVADA=chave, VAPID_CONTATO=contato)

    if erro is None:
        criar()
    else:
        with pytest.raises(ValueError, match=erro):
            criar()
