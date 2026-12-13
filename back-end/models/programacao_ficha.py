import uuid
from datetime import date

from sqlalchemy import CheckConstraint, ForeignKey, SmallInteger, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from database import Base


class ProgramacaoFicha(Base):
    """Quantas vezes por semana a ficha estava programada, e em que semanas.

    `ficha_dia_semana` só sabe a programação de hoje. Esta tabela guarda a de cada época,
    para uma mudança de rotina não reescrever as semanas passadas (a sequência). Só é
    gravada quando a programação muda (utils/programacao.py)."""

    __tablename__ = "programacao_ficha"

    id_programacao_ficha: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    id_ficha: Mapped[uuid.UUID] = mapped_column(ForeignKey("ficha.id_ficha", ondelete="CASCADE"))
    vezes: Mapped[int] = mapped_column(SmallInteger)
    # Segundas-feiras no fuso da pessoa. Vale de `desde` até a semana anterior a `ate`.
    desde: Mapped[date] = mapped_column()
    # Nula = continua valendo.
    ate: Mapped[date | None] = mapped_column()

    __table_args__ = (
        CheckConstraint("vezes BETWEEN 1 AND 7", name="check_programacao_ficha_vezes"),
        CheckConstraint("extract(isodow FROM desde) = 1", name="check_programacao_ficha_desde_segunda"),
        CheckConstraint("ate IS NULL OR ate > desde", name="check_programacao_ficha_periodo"),
        # Também serve de índice para as buscas por ficha.
        UniqueConstraint("id_ficha", "desde", name="uq_programacao_ficha_desde"),
    )
