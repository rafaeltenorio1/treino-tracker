"""Limite de e-mails diferentes por IP nas rotas públicas que enviam e-mail.

Contrato:
- Cada rota (cadastro, esqueci a senha) conta separadamente os e-mails distintos
  pedidos por um IP na janela de SOLICITACOES_JANELA_MIN.
- Ao atingir SOLICITACOES_MAX_EMAILS_IP, um e-mail novo recebe 429 com Retry-After,
  sem criar conta nem enviar e-mail; repetir um e-mail já pedido continua passando.
- E-mails existentes e inexistentes contam igual: o 429 não revela quem tem conta.
"""

from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import func, select, update

from apoio import SENHA_PADRAO, cadastrar, criar_cliente

LIMITE = 3


@pytest.fixture(autouse=True)
def limite_pequeno(monkeypatch):
    from utils.config import settings

    monkeypatch.setattr(settings, "SOLICITACOES_MAX_EMAILS_IP", LIMITE)


async def _registrar(client, email):
    return await client.post(
        "/auth/register", json={"nome": "Pessoa", "email": email, "senha": SENHA_PADRAO}
    )


async def _esqueci(client, email):
    return await client.post("/auth/esqueci-senha", json={"email": email})


async def _contar(db, model):
    return await db.scalar(select(func.count()).select_from(model))


# --- Cadastro ---


async def test_cadastro_bloqueia_ip_que_passa_do_limite(client, db, caixa):
    from models.usuario import Usuario
    from utils.config import settings

    for i in range(LIMITE):
        assert (await _registrar(client, f"pessoa{i}@example.com")).status_code == 202
    await caixa.esvaziar()

    resposta = await _registrar(client, "mais-uma@example.com")

    assert resposta.status_code == 429
    assert resposta.headers["retry-after"] == str(settings.SOLICITACOES_JANELA_MIN * 60)
    assert await _contar(db, Usuario) == LIMITE
    assert await caixa.recebidos() == []


async def test_cadastro_repetir_email_ja_pedido_nao_conta(client):
    for _ in range(LIMITE + 2):
        assert (await _registrar(client, "ana@example.com")).status_code == 202

    # Um e-mail só: o IP ainda tem espaço para outros.
    for i in range(LIMITE - 1):
        assert (await _registrar(client, f"pessoa{i}@example.com")).status_code == 202


async def test_cadastro_bloqueado_ainda_aceita_email_ja_pedido(client):
    for i in range(LIMITE):
        await _registrar(client, f"pessoa{i}@example.com")
    assert (await _registrar(client, "nova@example.com")).status_code == 429

    assert (await _registrar(client, "pessoa0@example.com")).status_code == 202


async def test_pedidos_bloqueados_nao_estendem_o_bloqueio(client, db):
    from models.log_solicitacao import LogSolicitacao

    for i in range(LIMITE):
        await _registrar(client, f"pessoa{i}@example.com")
    for i in range(5):
        assert (await _registrar(client, f"extra{i}@example.com")).status_code == 429

    assert await _contar(db, LogSolicitacao) == LIMITE


async def test_outro_ip_nao_e_afetado(client):
    for i in range(LIMITE):
        await _registrar(client, f"pessoa{i}@example.com")
    assert (await _registrar(client, "nova@example.com")).status_code == 429

    async with criar_cliente(ip="198.51.100.20") as outra_rede:
        assert (await _registrar(outra_rede, "nova@example.com")).status_code == 202


async def test_pedidos_fora_da_janela_nao_contam(client, db):
    from models.log_solicitacao import LogSolicitacao
    from utils.config import settings

    for i in range(LIMITE):
        await _registrar(client, f"pessoa{i}@example.com")
    antes = datetime.now(timezone.utc) - timedelta(minutes=settings.SOLICITACOES_JANELA_MIN + 1)
    await db.execute(update(LogSolicitacao).values(ocorrida_em=antes))
    await db.commit()

    assert (await _registrar(client, "nova@example.com")).status_code == 202


async def test_email_existente_conta_igual_ao_novo(client):
    """Se só e-mails novos contassem, o 429 indicaria quais já têm conta."""
    async with criar_cliente(ip="198.51.100.30") as outra_rede:
        await cadastrar(outra_rede, email="existe@example.com")

    for i in range(LIMITE - 1):
        await _registrar(client, f"pessoa{i}@example.com")
    assert (await _registrar(client, "existe@example.com")).status_code == 202

    assert (await _registrar(client, "nova@example.com")).status_code == 429


async def test_cadastro_bloqueado_nao_gasta_hash_de_senha(client, monkeypatch):
    import routers.auth

    for i in range(LIMITE):
        await _registrar(client, f"pessoa{i}@example.com")

    async def hash_proibido(senha):
        raise AssertionError("o Argon2 não deveria rodar para um IP bloqueado")

    monkeypatch.setattr(routers.auth, "gerar_hash", hash_proibido)
    assert (await _registrar(client, "nova@example.com")).status_code == 429


# --- Esqueci a senha ---


async def test_esqueci_senha_bloqueia_ip_que_passa_do_limite(client, caixa):
    for i in range(LIMITE):
        assert (await _esqueci(client, f"pessoa{i}@example.com")).status_code == 202

    async with criar_cliente(ip="198.51.100.40") as outra_rede:
        await cadastrar(outra_rede, email="alvo@example.com")
    await caixa.esvaziar()

    resposta = await _esqueci(client, "alvo@example.com")

    assert resposta.status_code == 429
    assert await caixa.recebidos() == []


async def test_esqueci_senha_conta_emails_inexistentes(client):
    for i in range(LIMITE):
        await _esqueci(client, f"ninguem{i}@example.com")

    assert (await _esqueci(client, "outro@example.com")).status_code == 429


async def test_cada_rota_tem_sua_contagem(client):
    for i in range(LIMITE):
        await _registrar(client, f"pessoa{i}@example.com")
    assert (await _registrar(client, "nova@example.com")).status_code == 429

    # O bloqueio no cadastro não impede quem já tem conta de recuperar a senha.
    assert (await _esqueci(client, "pessoa0@example.com")).status_code == 202


def test_limite_padrao_e_folgado_para_um_grupo_de_amigos():
    """Amigos se cadastrando juntos no Wi-Fi da academia compartilham o IP."""
    from utils.config import Settings

    assert Settings.model_fields["SOLICITACOES_MAX_EMAILS_IP"].default >= 10
