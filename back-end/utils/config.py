import base64
import binascii
from typing import Literal, Self
from urllib.parse import urlparse

from pydantic import model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

TAMANHO_MINIMO_SECRET_KEY = 32
# Nome próprio: cookies não se separam por porta, e o financeiro usa "sessao" no mesmo localhost.
COOKIE_SESSAO = "sessao_treino"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        hide_input_in_errors=True,
    )

    # Ambiente: "desenvolvimento" liga /docs e aceita http; o padrão é o mais restrito.
    AMBIENTE: Literal["desenvolvimento", "producao"] = "producao"
    # IPs ou redes dos proxies reversos cujo X-Forwarded-For é aceito.
    PROXIES_CONFIAVEIS: list[str] = []

    COOKIE_SECURE: bool = True

    # Sessão sem validade total: expira após N dias sem uso; o uso renova o prazo,
    # no máximo uma vez a cada SESSAO_RENOVACAO_HORAS (evita uma gravação por requisição).
    SESSAO_INATIVIDADE_DIAS: int = 90
    SESSAO_RENOVACAO_HORAS: int = 24

    # Bloqueio por tentativas (login e rotas que pedem a senha)
    LOGIN_MAX_FALHAS: int = 5
    LOGIN_JANELA_MIN: int = 15
    LOGIN_MAX_FALHAS_IP: int = 20

    # Limite por IP nas rotas públicas que enviam e-mail (cadastro, esqueci a senha):
    # no máximo N e-mails diferentes por IP na janela, contados por rota. Folgado o
    # bastante para amigos se cadastrando juntos no mesmo Wi-Fi da academia.
    SOLICITACOES_MAX_EMAILS_IP: int = 10
    SOLICITACOES_JANELA_MIN: int = 60

    # Limpeza periódica
    LIMPEZA_INTERVALO_MIN: int = 60
    TENTATIVAS_RETENCAO_DIAS: int = 30
    SOLICITACOES_RETENCAO_DIAS: int = 30
    CADASTRO_NAO_VERIFICADO_DIAS: int = 7

    # Treino sem nenhuma série nova por este tempo é fechado sozinho, com o horário da última.
    TREINO_ABANDONADO_HORAS: int = 6

    # Links enviados por e-mail
    TOKEN_VERIFICACAO_HORAS: int = 24
    TOKEN_REDEFINIR_SENHA_MIN: int = 30
    TOKEN_INTERVALO_ENVIO_MIN: int = 2

    # E-mail (verificação de cadastro e recuperação de senha)
    SMTP_HOST: str = "localhost"
    SMTP_PORTA: int = 587
    SMTP_SEGURANCA: Literal["starttls", "ssl", "nenhuma"] = "starttls"
    SMTP_USUARIO: str = ""
    SMTP_SENHA: str = ""
    SMTP_TIMEOUT_S: int = 10
    EMAIL_REMETENTE: str = "Anilha <nao-responda@localhost>"

    # Web Push (lembrete de treino). A chave identifica a API para os serviços de notificação dos
    # navegadores; sem ela, a API funciona e só o lembrete fica indisponível.
    VAPID_CHAVE_PRIVADA: str = ""
    # Contato que esses serviços recebem em cada envio: "mailto:..." ou "https://...".
    VAPID_CONTATO: str = ""

    # Endereço do front-end, usado nos links enviados por e-mail.
    FRONT_URL: str = "http://localhost:5501"

    # Sem valor padrão: a API não sobe sem SECRET_KEY definida.
    SECRET_KEY: str
    CORS_ORIGINS: list[str] = []

    @model_validator(mode="after")
    def validar_vapid(self) -> Self:
        if not self.VAPID_CHAVE_PRIVADA:
            return self
        try:
            tamanho = len(base64.urlsafe_b64decode(self.VAPID_CHAVE_PRIVADA + "="))
        except (binascii.Error, ValueError):
            tamanho = 0
        if tamanho != 32:
            raise ValueError("VAPID_CHAVE_PRIVADA inválida: gere com python -m scripts.gerar_chave_push")
        if not self.VAPID_CONTATO.startswith(("mailto:", "https://")):
            raise ValueError("VAPID_CONTATO precisa começar com mailto: ou https://")
        return self

    @model_validator(mode="after")
    def validar_producao(self) -> Self:
        if self.AMBIENTE != "producao":
            return self

        problemas = []
        if not self.COOKIE_SECURE:
            problemas.append("COOKIE_SECURE precisa ser true")
        if len(self.SECRET_KEY) < TAMANHO_MINIMO_SECRET_KEY or self.SECRET_KEY.startswith("troque"):
            problemas.append(f"SECRET_KEY precisa ser aleatória e ter ao menos {TAMANHO_MINIMO_SECRET_KEY} caracteres")
        if self.SMTP_SEGURANCA == "nenhuma":
            problemas.append("SMTP_SEGURANCA não pode ser nenhuma")
        if urlparse(self.FRONT_URL).scheme != "https":
            problemas.append("FRONT_URL precisa usar https")
        for origem in self.CORS_ORIGINS:
            endereco = urlparse(origem)
            if origem == "*" or (endereco.scheme != "https" and endereco.hostname != "localhost"):
                problemas.append(f"CORS_ORIGINS não aceita {origem!r} em produção")

        if problemas:
            raise ValueError("Configuração insegura para produção: " + "; ".join(problemas))
        return self


settings = Settings()
