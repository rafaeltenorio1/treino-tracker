import uuid
from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, SmallInteger, func
from sqlalchemy.orm import Mapped, mapped_column

from database import Base
from models.enums import TipoSerie


class SeriePlanejada(Base):
    """Meta de uma série dentro do item da ficha. O "3 × 12" mostrado na ficha é
    calculado a partir destas linhas. Não guarda carga: o app preenche com a carga
    usada na série de mesma posição da última vez (o que já cobre a pirâmide)."""

    __tablename__ = "serie_planejada"

    id_serie_planejada: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    id_item_ficha: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("item_ficha.id_item_ficha", ondelete="CASCADE")
    )
    ordem: Mapped[int] = mapped_column()
    tipo: Mapped[TipoSerie] = mapped_column(default=TipoSerie.NORMAL, server_default="NORMAL")
    # Meta de repetições; com repeticoes_max vira faixa (8 a 12).
    repeticoes: Mapped[int | None] = mapped_column(SmallInteger)
    repeticoes_max: Mapped[int | None] = mapped_column(SmallInteger)
    # Só em exercícios de tempo (prancha, esteira), no lugar das repetições.
    duracao_s: Mapped[int | None] = mapped_column()
    # Quantas quedas (drop-set) ou pausas (rest-pause) fazer. É a meta; o que foi feito em
    # cada uma fica em serie_queda.
    extras: Mapped[int | None] = mapped_column(SmallInteger)
    atualizado_em: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )

    __table_args__ = (
        CheckConstraint("repeticoes IS NULL OR repeticoes > 0", name="check_serie_planejada_repeticoes"),
        CheckConstraint(
            "repeticoes_max IS NULL OR (repeticoes IS NOT NULL AND repeticoes_max > repeticoes)",
            name="check_serie_planejada_faixa",
        ),
        CheckConstraint("duracao_s IS NULL OR duracao_s > 0", name="check_serie_planejada_duracao"),
        # Repetições ou duração, nunca as duas.
        CheckConstraint(
            "NOT (repeticoes IS NOT NULL AND duracao_s IS NOT NULL)",
            name="check_serie_planejada_repeticoes_ou_duracao",
        ),
        # Toda série tem meta, menos "até a falha", que pode não ter número.
        CheckConstraint(
            "tipo = 'ATE_FALHA' OR repeticoes IS NOT NULL OR duracao_s IS NOT NULL",
            name="check_serie_planejada_tem_meta",
        ),
        CheckConstraint(
            "extras IS NULL OR (tipo IN ('DROPSET', 'REST_PAUSE') AND extras BETWEEN 1 AND 10)",
            name="check_serie_planejada_extras",
        ),
        Index("idx_serie_planejada_id_item_ficha", "id_item_ficha"),
    )
