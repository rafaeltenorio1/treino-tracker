import uuid
from datetime import datetime
from ipaddress import IPv4Address, IPv6Address

from sqlalchemy import DateTime, Index, String, func
from sqlalchemy.dialects.postgresql import INET
from sqlalchemy.orm import Mapped, mapped_column, validates

from database import Base
from models.enums import FinalidadeSolicitacao


class LogSolicitacao(Base):
    """Pedidos às rotas públicas que enviam e-mail (cadastro, esqueci a senha), para
    limitar quantos endereços diferentes um mesmo IP aciona. Separado do log_tentativa:
    não é tentativa de senha e não pode interferir no bloqueio do login."""

    __tablename__ = "log_solicitacao"

    id_log_solicitacao: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    finalidade: Mapped[FinalidadeSolicitacao] = mapped_column()
    email: Mapped[str] = mapped_column(String(255))
    ip: Mapped[IPv4Address | IPv6Address] = mapped_column(INET)
    ocorrida_em: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    __table_args__ = (
        # Atende a consulta do limite: um IP, uma finalidade, dentro da janela.
        Index("idx_log_solicitacao_ip_finalidade_data", "ip", "finalidade", "ocorrida_em"),
    )

    @validates("email")
    def validate_email(self, key: str, address: str) -> str:
        return address.strip().lower()
