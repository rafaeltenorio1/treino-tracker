import uuid
from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, SmallInteger, String, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from database import Base


class ItemFicha(Base):
    """Um exercício dentro da ficha. As metas de cada série ficam em serie_planejada."""

    __tablename__ = "item_ficha"

    id_item_ficha: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    id_ficha: Mapped[uuid.UUID] = mapped_column(ForeignKey("ficha.id_ficha", ondelete="CASCADE"))
    # Um exercício usado numa ficha não pode ser apagado (é arquivado). A conferência fica
    # para o commit (DEFERRABLE INITIALLY DEFERRED): na exclusão da conta, a cascata apaga
    # exercícios e itens em comandos internos separados, e conferir antes do fim a quebraria.
    id_exercicio: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("exercicio.id_exercicio", deferrable=True, initially="DEFERRED")
    )
    ordem: Mapped[int] = mapped_column()
    # Descanso entre as séries deste exercício (cronômetro do treino).
    descanso_s: Mapped[int] = mapped_column(SmallInteger, default=90, server_default="90")
    # Bi-set: itens da mesma ficha com o mesmo número são feitos alternados, sem descanso
    # entre eles. Nulo = exercício feito sozinho.
    grupo: Mapped[int | None] = mapped_column(SmallInteger)
    observacao: Mapped[str | None] = mapped_column(String(500))
    atualizado_em: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )

    # Carregados só quando a consulta pede (ver Ficha.itens).
    exercicio: Mapped["Exercicio"] = relationship(lazy="raise")  # noqa: F821
    series: Mapped[list["SeriePlanejada"]] = relationship(  # noqa: F821
        lazy="raise",
        cascade="all, delete-orphan",
        passive_deletes=True,
        order_by="SeriePlanejada.ordem",
    )

    __table_args__ = (
        CheckConstraint("descanso_s BETWEEN 0 AND 3600", name="check_item_ficha_descanso"),
        CheckConstraint("grupo IS NULL OR grupo >= 1", name="check_item_ficha_grupo"),
        Index("idx_item_ficha_id_ficha", "id_ficha"),
        Index("idx_item_ficha_id_exercicio", "id_exercicio"),
    )
