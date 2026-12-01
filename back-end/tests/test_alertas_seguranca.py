import pytest

from apoio import SENHA_PADRAO, cadastrar, corpo_texto, criar_cliente, login, obter_csrf


async def _post_csrf(client, url, dados):
    csrf = await obter_csrf(client)
    return await client.post(url, json=dados, headers={"X-CSRF-Token": csrf})


@pytest.fixture
async def logado(logado, caixa):
    # Descarta o e-mail de confirmação do cadastro: cada teste vê só o que provocou.
    await caixa.esvaziar()
    return logado


async def _cadastrar_verificado(client, caixa, email="ana@example.com"):
    await cadastrar(client, email=email)
    await caixa.esvaziar()


async def test_login_nao_envia_email(client, caixa):
    await _cadastrar_verificado(client, caixa)
    assert (await login(client)).status_code == 200

    assert await caixa.recebidos() == []


async def test_trocar_senha_avisa_por_email(logado, caixa):
    resposta = await _post_csrf(
        logado,
        "/auth/trocar-senha",
        {"senha_atual": SENHA_PADRAO, "senha_nova": "outra-senha-456"},
    )
    assert resposta.status_code == 200

    mensagens = await caixa.recebidos()
    assert len(mensagens) == 1
    assert mensagens[0]["To"] == "ana@example.com"
    assert mensagens[0]["Subject"] == "Sua senha foi alterada"
    texto = corpo_texto(mensagens[0])
    assert "Olá, Ana." in texto
    assert "IP 127.0.0.1" in texto


async def test_trocar_senha_com_senha_errada_nao_avisa(logado, caixa):
    resposta = await _post_csrf(
        logado,
        "/auth/trocar-senha",
        {"senha_atual": "senha-errada-1", "senha_nova": "outra-senha-456"},
    )
    assert resposta.status_code == 401
    assert await caixa.recebidos() == []


async def test_excluir_conta_avisa_por_email(logado, caixa):
    resposta = await _post_csrf(logado, "/auth/excluir-conta", {"senha": SENHA_PADRAO})
    assert resposta.status_code == 204

    mensagens = await caixa.recebidos()
    assert [m["Subject"] for m in mensagens] == ["Sua conta foi excluída"]
    assert mensagens[0]["To"] == "ana@example.com"


async def test_senha_redefinida_orienta_a_proteger_o_email(logado, caixa):
    async with criar_cliente() as outro:
        await outro.post("/auth/esqueci-senha", json={"email": "ana@example.com"})
        token = await caixa.token_enviado("ana@example.com")
        await caixa.esvaziar()
        await outro.post(
            "/auth/redefinir-senha", json={"token": token, "senha_nova": "senha-nova-789"}
        )

    [mensagem] = await caixa.recebidos()
    assert mensagem["Subject"] == "Sua senha foi redefinida"
    assert "troque a senha do e-mail" in corpo_texto(mensagem)


async def test_bloqueio_no_login_avisa_uma_vez_so(client, caixa):
    from utils.config import settings

    await _cadastrar_verificado(client, caixa)
    for _ in range(settings.LOGIN_MAX_FALHAS - 1):
        assert (await login(client, senha="senha-errada-1")).status_code == 401
    assert await caixa.recebidos() == []

    assert (await login(client, senha="senha-errada-1")).status_code == 401
    for _ in range(3):
        assert (await login(client, senha="senha-errada-1")).status_code == 429

    assert await caixa.assuntos() == ["Tentativas de acesso bloqueadas"]


async def test_bloqueio_de_conta_nao_confirmada_nao_avisa(client, caixa):
    """O e-mail não confirmado pode ser de outra pessoa: avisos de segurança não vão para ele."""
    from utils.config import settings

    await cadastrar(client, verificar=False)
    await caixa.esvaziar()
    for _ in range(settings.LOGIN_MAX_FALHAS):
        await login(client, senha="senha-errada-1")

    assert await caixa.recebidos() == []


async def test_bloqueio_de_email_inexistente_nao_envia_nada(client, caixa):
    from utils.config import settings

    for _ in range(settings.LOGIN_MAX_FALHAS + 1):
        await login(client, email="ninguem@example.com", senha="senha-errada-1")

    assert await caixa.recebidos() == []


async def test_bloqueio_por_ip_nao_avisa_os_donos_dos_emails(client, caixa, monkeypatch):
    from utils.config import settings

    monkeypatch.setattr(settings, "LOGIN_MAX_FALHAS_IP", 3)
    for i in range(4):
        await _cadastrar_verificado(client, caixa, email=f"pessoa{i}@example.com")
    for i in range(3):
        assert (await login(client, email=f"pessoa{i}@example.com", senha="senha-errada-1")).status_code == 401

    assert (await login(client, email="pessoa3@example.com", senha="senha-errada-1")).status_code == 429
    assert await caixa.recebidos() == []


async def test_bloqueio_por_falhas_em_rota_autenticada_avisa(logado, caixa):
    from utils.config import settings

    for _ in range(settings.LOGIN_MAX_FALHAS):
        resposta = await _post_csrf(
            logado,
            "/auth/trocar-senha",
            {"senha_atual": "senha-errada-1", "senha_nova": "outra-senha-456"},
        )
        assert resposta.status_code == 401

    assert await caixa.assuntos() == ["Tentativas de acesso bloqueadas"]
