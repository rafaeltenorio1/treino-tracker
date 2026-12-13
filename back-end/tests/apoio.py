"""Funções de apoio compartilhadas pelos testes."""

from contextlib import asynccontextmanager

# Mesma origem do CORS_ORIGINS de desenvolvimento (porta própria do treino).
ORIGEM_FRONT = "http://localhost:5501"
SENHA_PADRAO = "senha-forte-123"


@asynccontextmanager
async def criar_cliente(origem: str | None = ORIGEM_FRONT, ip: str = "127.0.0.1"):
    """Cliente HTTP que chama a API em memória. Cada cliente tem seus próprios cookies,
    então dois clientes simulam dois navegadores (duas sessões); `ip` simula outra rede."""
    from httpx import ASGITransport, AsyncClient

    from main import app

    headers = {"Origin": origem} if origem else {}
    async with AsyncClient(
        transport=ASGITransport(app=app, client=(ip, 50000)), base_url="http://testserver", headers=headers
    ) as c:
        yield c


def cookie_sessao(client) -> str | None:
    from utils.config import COOKIE_SESSAO

    return client.cookies.get(COOKIE_SESSAO)


async def cadastrar(
    client, email="ana@example.com", senha=SENHA_PADRAO, nome="Ana", verificar=True
):
    """Cadastra pela API. Por padrão já marca o e-mail como confirmado, porque sem
    isso o login é recusado; use verificar=False para testar a conta não confirmada."""
    resposta = await client.post(
        "/auth/register", json={"nome": nome, "email": email, "senha": senha}
    )
    assert resposta.status_code == 202, resposta.text
    if verificar:
        await marcar_verificado(email)
    return resposta.json()


async def login(client, email="ana@example.com", senha=SENHA_PADRAO):
    return await client.post("/auth/login", json={"email": email, "senha": senha})


async def obter_csrf(client) -> str:
    resposta = await client.get("/auth/csrf")
    assert resposta.status_code == 200, resposta.text
    return resposta.json()["csrf_token"]


async def marcar_verificado(email="ana@example.com"):
    import database
    from sqlalchemy import func, update

    from models.usuario import Usuario

    async with database.SessionLocal() as db:
        await db.execute(
            update(Usuario).where(Usuario.email == email).values(email_verificado_em=func.now())
        )
        await db.commit()


async def envelhecer_tokens(db, minutos):
    """Empurra os tokens de e-mail para o passado (para testar validade e intervalo)."""
    from datetime import timedelta

    from sqlalchemy import update

    from models.token_email import TokenEmail

    atras = timedelta(minutes=minutos)
    await db.execute(
        update(TokenEmail).values(
            criado_em=TokenEmail.criado_em - atras, expira_em=TokenEmail.expira_em - atras
        )
    )
    await db.commit()


# --- Treino ---


class Api:
    """Atalhos para as rotas, com o CSRF."""

    def __init__(self, client, csrf):
        self.client = client
        self.headers = {"X-CSRF-Token": csrf}

    async def pedir(self, metodo, caminho, corpo=None):
        return await self.client.request(metodo, caminho, json=corpo, headers=self.headers)

    async def ficha(self, *exercicios, nome="Treino A", series=None):
        itens = [{"id_exercicio": e, "series": series or [{"repeticoes": 10}] * 2} for e in exercicios]
        r = await self.pedir("POST", "/fichas", {"nome": nome, "itens": itens})
        assert r.status_code == 201, r.text
        return r.json()

    async def iniciar(self, **dados):
        r = await self.pedir("POST", "/treinos", dados)
        assert r.status_code == 201, r.text
        return r.json()

    async def serie(self, treino, id_exercicio, **dados):
        corpo = {"id_exercicio": id_exercicio, "carga": "60", "repeticoes": 10, **dados}
        return await self.pedir("POST", f"/treinos/{treino['id_sessao_treino']}/series", corpo)

    async def obter(self, treino):
        r = await self.client.get(f"/treinos/{treino['id_sessao_treino']}")
        assert r.status_code == 200, r.text
        return r.json()

    async def editar(self, treino, **dados):
        return await self.pedir("PATCH", f"/treinos/{treino['id_sessao_treino']}", dados)

    async def itens(self, treino, itens):
        return await self.pedir("PUT", f"/treinos/{treino['id_sessao_treino']}/itens", {"itens": itens})


# --- SMTP falso: captura os e-mails em vez de enviar ---


class ConexaoSMTPFalsa:
    def __init__(self, caixa, host, porta, ssl=False, **kwargs):
        self.caixa = caixa
        self.host = host
        self.porta = porta
        self.ssl = ssl
        self.starttls_usado = False
        self.login_usado = None

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def starttls(self, context=None):
        self.starttls_usado = True

    def login(self, usuario, senha):
        self.login_usado = (usuario, senha)

    def send_message(self, mensagem):
        if self.caixa.falhar:
            import smtplib

            raise smtplib.SMTPServerDisconnected("conexão perdida")
        self.caixa.mensagens.append(mensagem)


class CaixaDeSaida:
    def __init__(self):
        self.mensagens = []
        self.conexoes = []
        self.falhar = False

    def _conectar(self, host, porta, ssl=False, **kwargs):
        conexao = ConexaoSMTPFalsa(self, host, porta, ssl=ssl, **kwargs)
        self.conexoes.append(conexao)
        return conexao

    def smtp(self, host, porta, **kwargs):
        return self._conectar(host, porta, **kwargs)

    def smtp_ssl(self, host, porta, **kwargs):
        return self._conectar(host, porta, ssl=True, **kwargs)

    async def recebidos(self):
        # Os envios rodam em segundo plano: espera terminarem antes de conferir.
        from utils.email import aguardar_envios

        await aguardar_envios()
        return self.mensagens

    async def assuntos(self):
        return [m["Subject"] for m in await self.recebidos()]

    async def esvaziar(self):
        await self.recebidos()
        self.mensagens.clear()
        self.conexoes.clear()

    async def token_enviado(self, para: str) -> str:
        import re

        for mensagem in reversed(await self.recebidos()):
            if mensagem["To"] == para:
                encontrado = re.search(r"[?&]token=([A-Za-z0-9_-]+)", corpo_texto(mensagem))
                if encontrado:
                    return encontrado.group(1)
        raise AssertionError(f"nenhum link com token enviado para {para}")


def corpo_texto(mensagem) -> str:
    return mensagem.get_body(preferencelist=("plain",)).get_content()


def corpo_html(mensagem) -> str:
    return mensagem.get_body(preferencelist=("html",)).get_content()
