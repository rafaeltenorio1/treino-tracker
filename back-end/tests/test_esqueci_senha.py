from apoio import cadastrar, corpo_texto, criar_cliente, envelhecer_tokens, login

MENSAGEM_GENERICA = "Se o e-mail estiver cadastrado, enviaremos um link para redefinir a senha."
SENHA_NOVA = "senha-nova-789"


async def _pedir(client, email="ana@example.com"):
    return await client.post("/auth/esqueci-senha", json={"email": email})


async def _redefinir(client, token, senha=SENHA_NOVA):
    return await client.post("/auth/redefinir-senha", json={"token": token, "senha_nova": senha})


async def _token_de_redefinicao(client, caixa, email="ana@example.com"):
    await caixa.esvaziar()
    assert (await _pedir(client, email)).status_code == 202
    return await caixa.token_enviado(email)


async def test_envia_link_para_email_cadastrado(client, caixa):
    from utils.config import settings

    await cadastrar(client)
    await caixa.esvaziar()

    resposta = await _pedir(client)

    assert resposta.status_code == 202
    assert resposta.json() == {"mensagem": MENSAGEM_GENERICA}
    assert await caixa.assuntos() == ["Redefinição de senha"]
    token = await caixa.token_enviado("ana@example.com")
    assert f"{settings.FRONT_URL}/#/redefinir-senha?token={token}" in corpo_texto(caixa.mensagens[0])


async def test_email_inexistente_tem_a_mesma_resposta_e_nao_envia_nada(client, caixa):
    resposta = await _pedir(client, "ninguem@example.com")

    assert resposta.status_code == 202
    assert resposta.json() == {"mensagem": MENSAGEM_GENERICA}
    assert await caixa.recebidos() == []


async def test_pedidos_seguidos_nao_enchem_a_caixa(client, caixa):
    await cadastrar(client)
    await caixa.esvaziar()

    for _ in range(5):
        resposta = await _pedir(client)
        assert resposta.status_code == 202
        assert resposta.json() == {"mensagem": MENSAGEM_GENERICA}

    assert await caixa.assuntos() == ["Redefinição de senha"]


async def test_redefinir_troca_a_senha_e_encerra_todas_as_sessoes(logado, caixa):
    async with criar_cliente() as outro:
        token = await _token_de_redefinicao(outro, caixa)
        resposta = await _redefinir(outro, token)

    assert resposta.status_code == 200
    assert (await logado.get("/auth/me")).status_code == 401
    assert (await login(logado)).status_code == 401
    assert (await login(logado, senha=SENHA_NOVA)).status_code == 200


async def test_redefinir_grava_a_senha_no_banco(client, caixa, db):
    """A senha nova precisa estar gravada de fato (commit explícito na rota)."""
    from sqlalchemy import select

    from models.usuario import Usuario
    from utils.security import verificar_senha

    await cadastrar(client)
    token = await _token_de_redefinicao(client, caixa)
    assert (await _redefinir(client, token)).status_code == 200

    db.expire_all()
    senha_hash = await db.scalar(select(Usuario.senha_hash))
    assert await verificar_senha(SENHA_NOVA, senha_hash)


async def test_redefinir_confirma_o_email_de_conta_nao_confirmada(client, caixa):
    """Quem recebeu o link provou ser dono do e-mail; é também a saída para quem
    perdeu o e-mail de confirmação ou teve o e-mail usado por outra pessoa."""
    await cadastrar(client, verificar=False)
    assert (await login(client)).status_code == 403

    token = await _token_de_redefinicao(client, caixa)
    await caixa.esvaziar()
    assert (await _redefinir(client, token)).status_code == 200

    entrada = await login(client, senha=SENHA_NOVA)
    assert entrada.status_code == 200
    assert entrada.json()["email_verificado"] is True
    assert await caixa.assuntos() == ["Sua senha foi redefinida"]


async def test_link_de_redefinicao_so_vale_uma_vez(client, caixa):
    await cadastrar(client)
    token = await _token_de_redefinicao(client, caixa)

    assert (await _redefinir(client, token)).status_code == 200
    resposta = await _redefinir(client, token, senha="mais-uma-senha-1")

    assert resposta.status_code == 400
    assert (await login(client, senha=SENHA_NOVA)).status_code == 200


async def test_link_de_redefinicao_vencido_nao_vale(client, caixa, db):
    from utils.config import settings

    await cadastrar(client)
    token = await _token_de_redefinicao(client, caixa)
    await envelhecer_tokens(db, settings.TOKEN_REDEFINIR_SENHA_MIN + 1)

    assert (await _redefinir(client, token)).status_code == 400
    assert (await login(client)).status_code == 200


async def test_senha_curta_nao_consome_o_link(client, caixa):
    await cadastrar(client)
    token = await _token_de_redefinicao(client, caixa)

    assert (await _redefinir(client, token, senha="curta")).status_code == 422
    assert (await _redefinir(client, token)).status_code == 200


async def test_token_de_verificacao_nao_redefine_senha(client, caixa):
    await cadastrar(client, verificar=False)
    token_verificacao = await caixa.token_enviado("ana@example.com")

    assert (await _redefinir(client, token_verificacao)).status_code == 400


async def test_redefinir_libera_o_bloqueio_por_tentativas(client, caixa):
    from utils.config import settings

    await cadastrar(client)
    for _ in range(settings.LOGIN_MAX_FALHAS):
        await login(client, senha="senha-errada-1")
    assert (await login(client)).status_code == 429

    token = await _token_de_redefinicao(client, caixa)
    assert (await _redefinir(client, token)).status_code == 200

    assert (await login(client, senha=SENHA_NOVA)).status_code == 200
