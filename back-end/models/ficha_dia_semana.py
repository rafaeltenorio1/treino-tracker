import uuid

from sqlalchemy import CheckConstraint, ForeignKey, SmallInteger, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from database import Base


class FichaDiaSemana(Base):
    """Dias da semana em que a ficha é aplicada. Uma ficha pode ter vários dias e um
    dia pode ter várias fichas (ex.: treino + cardio)."""

    __tablename__ = "ficha_dia_semana"

    id_ficha_dia_semana: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    id_ficha: Mapped[uuid.UUID] = mapped_column(ForeignKey("ficha.id_ficha", ondelete="CASCADE"))
    # Numeração ISO, a mesma do EXTRACT(ISODOW) do Postgres: 1 = segunda ... 7 = domingo.
    dia_semana: Mapped[int] = mapped_column(SmallInteger)

    __table_args__ = (
        CheckConstraint("dia_semana BETWEEN 1 AND 7", name="check_ficha_dia_semana_iso"),
        UniqueConstraint("id_ficha", "dia_semana", name="uq_ficha_dia_semana"),
    )
