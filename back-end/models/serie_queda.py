import uuid
from decimal import Decimal

from sqlalchemy import CheckConstraint, ForeignKey, Index, Numeric, SmallInteger
from sqlalchemy.orm import Mapped, mapped_column

from database import Base


class SerieQueda(Base):
    """Uma queda (drop-set) ou um bloco depois da pausa (rest-pause) de uma série feita.

    A linha da `serie` guarda a primeira parte; as seguintes ficam aqui. Assim
    "40×10 → 30×8 → 20×6" continua sendo uma série só, e a primeira parte pode ser
    comparada com as séries normais (nos recordes, as quedas não contam)."""

    __tablename__ = "serie_queda"

    id_serie_queda: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    id_serie: Mapped[uuid.UUID] = mapped_column(ForeignKey("serie.id_serie", ondelete="CASCADE"))
    ordem: Mapped[int] = mapped_column(SmallInteger)
    # Opcional só em exercícios sem carga (flexão com rest-pause).
    carga: Mapped[Decimal | None] = mapped_column(Numeric(6, 2))
    repeticoes: Mapped[int] = mapped_column(SmallInteger)

    __table_args__ = (
        CheckConstraint("carga IS NULL OR carga >= 0", name="check_serie_queda_carga"),
        CheckConstraint("repeticoes >= 0", name="check_serie_queda_repeticoes"),
        Index("idx_serie_queda_id_serie", "id_serie"),
    )
