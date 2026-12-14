import uuid
from datetime import date, datetime, time

from sqlalchemy import DateTime, String, func
from sqlalchemy.orm import Mapped, mapped_column, validates

from database import Base


class Usuario(Base):
    __tablename__ = "usuario"

    id_usuario: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    nome: Mapped[str] = mapped_column(String(255))
    email: Mapped[str] = mapped_column(String(255), unique=True)
    senha_hash: Mapped[str] = mapped_column(String(255))
    # Nulo até a pessoa clicar no link de confirmação; sem ele, o login é recusado.
    email_verificado_em: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # Último aviso de "tentativa de cadastro com seu e-mail" (limita a frequência).
    aviso_cadastro_em: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # Fuso IANA: define o "hoje" da pessoa (ficha do dia, treinos da semana, datas dos recordes).
    fuso: Mapped[str] = mapped_column(
        String(64), default="America/Sao_Paulo", server_default="America/Sao_Paulo"
    )
    # Lembrete de treino, no horário da pessoa (fuso acima). Nulo = desligado. Quais aparelhos
    # recebem fica em inscricao_push.
    lembrete_hora: Mapped[time | None] = mapped_column()
    # O dia (no fuso da pessoa) do último lembrete: garante um só por dia.
    lembrete_enviado_em: Mapped[date | None] = mapped_column()
    # Usado pela limpeza para apagar contas que nunca confirmaram o e-mail.
    criado_em: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    @validates("email")
    def validate_email(self, key: str, address: str) -> str:
        return address.strip().lower()

    @property
    def email_verificado(self) -> bool:
        return self.email_verificado_em is not None
