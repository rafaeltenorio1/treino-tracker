import uuid
from datetime import datetime
from decimal import Decimal

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, Numeric, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column

from database import Base
from models.enums import TipoRecorde


class RecordePessoal(Base):
    """Melhor marca atual de um usuário num exercício, por tipo de recorde.

    Mantido pela API na mesma transação que grava a série (assim o app mostra
    "Novo recorde!" na hora). Editar ou apagar uma série recalcula os recordes daquele
    exercício. Séries de aquecimento não contam."""

    __tablename__ = "recorde_pessoal"

    id_recorde_pessoal: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    id_usuario: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("usuario.id_usuario", ondelete="CASCADE")
    )
    id_exercicio: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("exercicio.id_exercicio", ondelete="CASCADE")
    )
    tipo: Mapped[TipoRecorde] = mapped_column()
    # Kg, kg estimado, kg × repetições, repetições ou segundos, conforme o tipo.
    valor: Mapped[Decimal] = mapped_column(Numeric(10, 2))
    # A série que bateu a marca. Se for apagada, o recorde some junto e a API recalcula.
    id_serie: Mapped[uuid.UUID] = mapped_column(ForeignKey("serie.id_serie", ondelete="CASCADE"))
    alcancado_em: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    atualizado_em: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )

    __table_args__ = (
        CheckConstraint("valor > 0", name="check_recorde_pessoal_valor"),
        UniqueConstraint(
            "id_usuario", "id_exercicio", "tipo", name="uq_recorde_pessoal_usuario_exercicio_tipo"
        ),
        Index("idx_recorde_pessoal_id_serie", "id_serie"),
    )
