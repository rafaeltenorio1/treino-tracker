from sqlalchemy import func, select

from apoio import cadastrar, cookie_sessao, envelhecer_tokens, login


async def test_login_cria_sessao_e_cookie_seguro(client, db):
    from models.sessao import Sessao
    from utils.config import COOKIE_SESSAO
    from utils.security import hash_token

    await cadastrar(client)
    resposta = await login(client)

    assert resposta.status_code == 200
    assert resposta.json()["email"] == "ana@example.com"

    set_cookie = resposta.headers["set-cookie"].lower()
    assert set_cookie.startswith(f"{COOKIE_SESSAO}=")
    assert "httponly" in set_cookie
    assert "samesite=lax" in set_cookie
    assert "path=/" in set_cookie

    token = cookie_sessao(client)
    sessoes = (await db.scalars(select(Sessao))).all()
    assert len(sessoes) == 1
    # O banco guarda só o hash do token, nunca o valor do cookie.
    assert sessoes[0].token_hash == hash_token(token)
    assert sessoes[0].token_hash != token


async def test_cookie_tem_nome_proprio_do_treino(client):
    """Cookies não se separam por porta: o nome "sessao" derrubaria a sessão do financeiro."""
    await cadastrar(client)
    await login(client)

    assert "sessao" not in client.cookies
    assert cookie_sessao(client) is not None


async def test_login_nao_expoe_dados_sensiveis(client):
    await cadastrar(client)
    corpo = (await login(client)).json()

    assert set(corpo) == {"id_usuario", "nome", "email", "email_verificado", "fuso"}


async def test_login_aceita_email_com_maiusculas(client):
    await cadastrar(client, email="ana@example.com")
    resposta = await login(client, email="  ANA@example.com")
    assert resposta.status_code == 200


async def test_senha_errada_e_email_inexistente_tem_mesma_resposta(client):
    await cadastrar(client)

    senha_errada = await login(client, senha="senha-errada-1")
    email_inexistente = await login(client, email="ninguem@example.com")

    assert senha_errada.status_code == email_inexistente.status_code == 401
    assert senha_errada.json() == email_inexistente.json()
    assert cookie_sessao(client) is None


async def test_me_retorna_usuario_logado(logado):
    resposta = await logado.get("/auth/me")
    assert resposta.status_code == 200
    assert resposta.json()["email"] == "ana@example.com"


async def test_me_sem_cookie_retorna_401(client):
    resposta = await client.get("/auth/me")
    assert resposta.status_code == 401


async def test_me_com_token_inventado_retorna_401(client):
    from utils.config import COOKIE_SESSAO

    client.cookies.set(COOKIE_SESSAO, "token-que-nao-existe")
    resposta = await client.get("/auth/me")
    assert resposta.status_code == 401


async def test_login_registra_tentativas(client, db):
    from models.log_tentativa import LogTentativa

    await cadastrar(client)
    await login(client, senha="senha-errada-1")
    await login(client)

    tentativas = (
        await db.scalars(select(LogTentativa).order_by(LogTentativa.ocorrida_em))
    ).all()
    assert [t.sucesso for t in tentativas] == [False, True]
    assert all(t.email_tentativa == "ana@example.com" for t in tentativas)


# --- E-mail não confirmado (login bloqueado até confirmar) ---


async def test_email_nao_confirmado_nao_entra(client, db):
    from models.sessao import Sessao

    await cadastrar(client, verificar=False)

    resposta = await login(client)

    assert resposta.status_code == 403
    assert "Confirme seu e-mail" in resposta.json()["detail"]
    assert cookie_sessao(client) is None
    assert await db.scalar(select(func.count()).select_from(Sessao)) == 0


async def test_email_nao_confirmado_com_senha_errada_recebe_o_401_generico(client, caixa):
    """O 403 só aparece para quem acertou a senha: chutar e-mails não revela nada."""
    await cadastrar(client, verificar=False)
    await caixa.esvaziar()

    resposta = await login(client, senha="senha-errada-1")

    assert resposta.status_code == 401
    assert resposta.json() == {"detail": "E-mail ou senha inválidos."}
    assert await caixa.recebidos() == []


async def test_login_sem_confirmar_reenvia_o_link(client, caixa, db):
    from utils.config import settings

    await cadastrar(client, verificar=False)
    antigo = await caixa.token_enviado("ana@example.com")
    await caixa.esvaziar()
    await envelhecer_tokens(db, settings.TOKEN_INTERVALO_ENVIO_MIN)

    assert (await login(client)).status_code == 403

    assert await caixa.assuntos() == ["Confirme seu e-mail"]
    novo = await caixa.token_enviado("ana@example.com")
    assert novo != antigo
    # O link anterior deixou de valer; o novo confirma e libera o login.
    assert (await client.post("/auth/verificar-email", json={"token": antigo})).status_code == 400
    assert (await client.post("/auth/verificar-email", json={"token": novo})).status_code == 200
    assert (await login(client)).status_code == 200


async def test_login_sem_confirmar_respeita_o_intervalo_de_reenvio(client, caixa):
    await cadastrar(client, verificar=False)
    await caixa.esvaziar()

    for _ in range(3):
        assert (await login(client)).status_code == 403

    # O link do cadastro acabou de sair: nenhum outro é enviado ainda.
    assert await caixa.recebidos() == []
