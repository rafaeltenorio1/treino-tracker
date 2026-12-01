import uuid
from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, String, func
from sqlalchemy.orm import Mapped, mapped_column

from database import Base


class Sessao(Base):
    """Sessão de login. Não tem validade total: vale enquanto o último acesso
    tiver menos de SESSAO_INATIVIDADE_DIAS (ver utils/auth.py)."""

    __tablename__ = "sessao"

    id_sessao: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    id_usuario: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("usuario.id_usuario", ondelete="CASCADE")
    )
    # SHA-256 do token do cookie; o token em si nunca é guardado.
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    criada_em: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    ultimo_acesso_em: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )

    __table_args__ = (
        CheckConstraint(
            "ultimo_acesso_em >= criada_em", name="check_sessao_ultimo_acesso_apos_criacao"
        ),
        Index("idx_sessao_id_usuario", "id_usuario"),
    )
