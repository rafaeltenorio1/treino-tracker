import enum


class FinalidadeToken(enum.Enum):
    """Para que serve um link enviado por e-mail. Um token de uma finalidade
    nunca vale para outra."""

    VERIFICACAO = "verificacao"
    REDEFINIR_SENHA = "redefinir_senha"


class FinalidadeSolicitacao(enum.Enum):
    """Rotas públicas que mandam e-mail para o endereço digitado. Cada uma tem
    sua própria contagem no limite por IP."""

    CADASTRO = "cadastro"
    ESQUECI_SENHA = "esqueci_senha"
