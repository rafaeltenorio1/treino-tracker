from sqlalchemy import select

from apoio import cadastrar, corpo_html, corpo_texto, criar_cliente, envelhecer_tokens, login


async def _verificar(client, token):
    return await client.post("/auth/verificar-email", json={"token": token})


async def test_cadastro_envia_link_de_verificacao(client, caixa, db):
    from models.token_email import TokenEmail
    from utils.config import settings
    from utils.security import hash_token

    await cadastrar(client, verificar=False)

    mensagens = await caixa.recebidos()
    assert [m["Subject"] for m in mensagens] == ["Confirme seu e-mail"]
    assert mensagens[0]["To"] == "ana@example.com"
    token = await caixa.token_enviado("ana@example.com")
    link = f"{settings.FRONT_URL}/#/verificar-email?token={token}"
    assert link in corpo_texto(mensagens[0])
    assert f'href="{link}"' in corpo_html(mensagens[0])

    guardado = await db.scalar(select(TokenEmail.token_hash))
    assert guardado == hash_token(token)
    assert guardado != token


async def test_verificacao_nao_usa_o_nome_digitado_no_cadastro(client, caixa):
    """O endereço ainda não foi confirmado: o nome pode ser texto de um estranho
    tentando usar o e-mail de cadastro para mandar mensagens a terceiros."""
    await cadastrar(client, nome="Clique aqui: golpe.example", verificar=False)

    [mensagem] = await caixa.recebidos()
    assert "golpe.example" not in corpo_texto(mensagem)
    assert "golpe.example" not in corpo_html(mensagem)
    assert corpo_texto(mensagem).startswith("Olá.")


async def test_link_verifica_o_email_e_libera_o_login(client, caixa):
    await cadastrar(client, verificar=False)
    token = await caixa.token_enviado("ana@example.com")
    assert (await login(client)).status_code == 403

    async with criar_cliente() as outro_navegador:
        resposta = await _verificar(outro_navegador, token)

    assert resposta.status_code == 200
    entrada = await login(client)
    assert entrada.status_code == 200
    assert entrada.json()["email_verificado"] is True


async def test_verificar_nao_abre_sessao(client, caixa):
    from apoio import cookie_sessao

    await cadastrar(client, verificar=False)
    token = await caixa.token_enviado("ana@example.com")

    assert (await _verificar(client, token)).status_code == 200
    assert cookie_sessao(client) is None


async def test_link_so_pode_ser_usado_uma_vez(client, caixa):
    await cadastrar(client, verificar=False)
    token = await caixa.token_enviado("ana@example.com")

    assert (await _verificar(client, token)).status_code == 200
    resposta = await _verificar(client, token)

    assert resposta.status_code == 400
    assert resposta.json()["detail"] == "Link inválido ou expirado."


async def test_link_vencido_nao_vale(client, caixa, db):
    from utils.config import settings

    await cadastrar(client, verificar=False)
    token = await caixa.token_enviado("ana@example.com")
    await envelhecer_tokens(db, settings.TOKEN_VERIFICACAO_HORAS * 60 + 1)

    assert (await _verificar(client, token)).status_code == 400
    assert (await login(client)).status_code == 403


async def test_token_invalido_ou_de_outra_finalidade_nao_vale(client, caixa):
    await cadastrar(client, verificar=False)
    await caixa.esvaziar()
    await client.post("/auth/esqueci-senha", json={"email": "ana@example.com"})
    token_redefinicao = await caixa.token_enviado("ana@example.com")

    assert (await _verificar(client, "token-inventado")).status_code == 400
    assert (await _verificar(client, token_redefinicao)).status_code == 400


async def test_get_nao_verifica(client, caixa):
    """Verificar é POST: robôs que abrem links (antivírus, pré-visualização) não confirmam nada."""
    await cadastrar(client, verificar=False)
    token = await caixa.token_enviado("ana@example.com")

    resposta = await client.get(f"/auth/verificar-email?token={token}")

    assert resposta.status_code == 405


async def test_verificar_exige_origem_permitida(client, caixa):
    await cadastrar(client, verificar=False)
    token = await caixa.token_enviado("ana@example.com")

    async with criar_cliente(origem="http://site-malicioso.example") as atacante:
        resposta = await _verificar(atacante, token)

    assert resposta.status_code == 403
