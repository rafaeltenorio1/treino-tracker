from starlette.datastructures import MutableHeaders
from starlette.types import ASGIApp, Message, Receive, Scope, Send

CABECALHOS_FIXOS = {
    "X-Content-Type-Options": "nosniff",  # o navegador não "adivinha" o tipo do conteúdo
    "X-Frame-Options": "DENY",  # a API não pode ser carregada dentro de um iframe
    "Referrer-Policy": "no-referrer",
    "Cache-Control": "no-store",  # respostas com dados do usuário não ficam em cache
}
# A API só devolve JSON e ilustrações: nenhuma resposta dela carrega script, estilo ou imagem.
POLITICA_DE_CONTEUDO = "default-src 'none'; frame-ancestors 'none'"
HSTS = "max-age=31536000; includeSubDomains"
# O Swagger (/docs) carrega scripts de uma CDN; a CSP restrita o quebraria.
CAMINHOS_DA_DOCUMENTACAO = ("/docs", "/redoc")


class CabecalhosDeSeguranca:
    """Middleware ASGI puro: acrescenta os cabeçalhos de segurança em toda resposta,
    inclusive erros (404, 500) e o preflight do CORS."""

    def __init__(self, app: ASGIApp, hsts: bool) -> None:
        self.app = app
        self.hsts = hsts

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        documentacao = scope["path"].startswith(CAMINHOS_DA_DOCUMENTACAO)

        async def enviar(mensagem: Message) -> None:
            if mensagem["type"] == "http.response.start":
                cabecalhos = MutableHeaders(scope=mensagem)
                # setdefault: uma rota que defina o próprio cabeçalho (ex.: cache) prevalece.
                for nome, valor in CABECALHOS_FIXOS.items():
                    cabecalhos.setdefault(nome, valor)
                if not documentacao:
                    cabecalhos.setdefault("Content-Security-Policy", POLITICA_DE_CONTEUDO)
                if self.hsts:
                    cabecalhos.setdefault("Strict-Transport-Security", HSTS)
            await send(mensagem)

        await self.app(scope, receive, enviar)
