import uuid
from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, Index, String, func
from sqlalchemy.orm import Mapped, mapped_column

from database import Base


class Ficha(Base):
    """Plano de treino (ex.: "Treino A"). Editar ou apagar uma ficha nunca altera
    o histórico: as sessões guardam o próprio nome e as séries apontam para o exercício."""

    __tablename__ = "ficha"

    id_ficha: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    id_usuario: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("usuario.id_usuario", ondelete="CASCADE")
    )
    nome: Mapped[str] = mapped_column(String(100))
    # Ordem na lista e entre fichas do mesmo dia.
    ordem: Mapped[int] = mapped_column(default=0, server_default="0")
    arquivada_em: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    criado_em: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    atualizado_em: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )

    __table_args__ = (Index("idx_ficha_id_usuario", "id_usuario"),)
