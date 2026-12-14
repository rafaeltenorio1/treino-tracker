"""Web Push: entrega uma notificação ao serviço do navegador (Google, Mozilla, Apple, Microsoft),
que a leva até o aparelho, mesmo com o app fechado."""

import base64
import json
import logging
import re
from dataclasses import dataclass
from functools import lru_cache

import aiohttp
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
from py_vapid import Vapid
from pywebpush import WebPushException, webpush_async

from utils.config import settings

logger = logging.getLogger(__name__)

TEMPO_LIMITE = aiohttp.ClientTimeout(total=10)
# A inscrição não existe mais: o app foi desinstalado ou a permissão, retirada.
INSCRICAO_MORTA = {404, 410}

# O endereço vem do aparelho, e a API faz um pedido para ele. Aceitar qualquer um deixaria uma
# pessoa usar o servidor para alcançar a rede interna (SSRF). A expressão cobre o endereço
# inteiro: sem usuário, sem porta e sem truques de "\" ou "@" antes do domínio.
ENDERECO_PERMITIDO = re.compile(
    r"https://("
    r"fcm\.googleapis\.com"  # Chrome, Edge no Android, Samsung Internet
    r"|[a-z0-9-]+\.push\.services\.mozilla\.com"  # Firefox
    r"|([a-z0-9-]+\.)?push\.apple\.com"  # Safari
    r"|([a-z0-9-]+\.)+notify\.windows\.com"  # Edge no Windows
    r")/[\x21-\x7e]+"
)


@dataclass(frozen=True)
class Inscricao:
    endereco: str
    p256dh: str
    auth: str


def endereco_permitido(endereco: str) -> bool:
    return ENDERECO_PERMITIDO.fullmatch(endereco) is not None


def decodificar(texto: str) -> bytes:
    """base64url sem os "=" do final, como o navegador manda. Levanta ValueError."""
    if not re.fullmatch(r"[A-Za-z0-9_-]+", texto):
        raise ValueError("base64url inválido")
    return base64.urlsafe_b64decode(texto + "=" * (-len(texto) % 4))


def conferir_chaves(p256dh: str, auth: str) -> None:
    """ValueError se a pessoa mandou algo que faria a cifra falhar na hora do envio."""
    ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), decodificar(p256dh))
    if len(decodificar(auth)) != 16:
        raise ValueError("segredo com tamanho errado")


@lru_cache(maxsize=1)
def _vapid(chave_privada: str) -> Vapid:
    return Vapid.from_string(chave_privada)


def push_disponivel() -> bool:
    return bool(settings.VAPID_CHAVE_PRIVADA)


def chave_publica() -> str | None:
    """A que o navegador pede para criar a inscrição. Sai da privada: não há como as duas
    ficarem trocadas na configuração."""
    if not push_disponivel():
        return None
    ponto = _vapid(settings.VAPID_CHAVE_PRIVADA).public_key.public_bytes(
        Encoding.X962, PublicFormat.UncompressedPoint
    )
    return base64.urlsafe_b64encode(ponto).rstrip(b"=").decode()


async def enviar_push(
    cliente: aiohttp.ClientSession, inscricao: Inscricao, conteudo: dict, validade_s: int
) -> bool:
    """Envia e devolve False só quando a inscrição não existe mais e deve ser apagada.
    validade_s: por quanto tempo o serviço guarda o aviso se o aparelho estiver sem internet."""
    try:
        await webpush_async(
            {
                "endpoint": inscricao.endereco,
                "keys": {"p256dh": inscricao.p256dh, "auth": inscricao.auth},
            },
            data=json.dumps(conteudo, ensure_ascii=False),
            vapid_private_key=_vapid(settings.VAPID_CHAVE_PRIVADA),
            # Um dicionário novo a cada envio: a biblioteca escreve nele o serviço de destino.
            vapid_claims={"sub": settings.VAPID_CONTATO},
            ttl=validade_s,
            timeout=TEMPO_LIMITE,
            aiohttp_session=cliente,
        )
    except WebPushException as erro:
        if erro.status_code in INSCRICAO_MORTA:
            return False
        # Nem o endereço nem a resposta vão para o log.
        logger.warning("O serviço de notificação recusou um envio (%s).", erro.status_code)
    except Exception as erro:
        logger.warning("Falha ao enviar uma notificação (%s).", type(erro).__name__)
    return True
