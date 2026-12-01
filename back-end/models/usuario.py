import uuid
from datetime import datetime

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
    # Usado pela limpeza para apagar contas que nunca confirmaram o e-mail.
    criado_em: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    @validates("email")
    def validate_email(self, key: str, address: str) -> str:
        return address.strip().lower()

    @property
    def email_verificado(self) -> bool:
        return self.email_verificado_em is not None
