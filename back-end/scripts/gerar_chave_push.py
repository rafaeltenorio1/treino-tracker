"""Gera a chave do Web Push (VAPID), já no formato do .env. Não grava nada.

Uso: python -m scripts.gerar_chave_push
"""

import base64

from cryptography.hazmat.primitives.asymmetric import ec


def gerar_chave() -> str:
    numero = ec.generate_private_key(ec.SECP256R1()).private_numbers().private_value
    return base64.urlsafe_b64encode(numero.to_bytes(32)).rstrip(b"=").decode()


if __name__ == "__main__":
    print(f"VAPID_CHAVE_PRIVADA={gerar_chave()}")
