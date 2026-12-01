import enum


class FinalidadeToken(enum.Enum):
    """Para que serve um link enviado por e-mail. Um token de uma finalidade
    nunca vale para outra."""

    VERIFICACAO = "verificacao"
    REDEFINIR_SENHA = "redefinir_senha"
