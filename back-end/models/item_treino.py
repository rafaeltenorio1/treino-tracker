import uuid
from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, SmallInteger, String, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from database import Base


class ItemTreino(Base):
    """Um exercício na lista de um treino. Nasce como cópia do item da ficha e pode ser
    reordenado, substituído ou removido só naquele dia: a ficha não muda."""

    __tablename__ = "item_treino"

    # O id pode vir do aparelho (lista montada sem internet).
    id_item_treino: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    id_sessao_treino: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("sessao_treino.id_sessao_treino", ondelete="CASCADE")
    )
    # Conferido só no commit, pelo mesmo motivo do item_ficha (exclusão da conta).
    id_exercicio: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("exercicio.id_exercicio", deferrable=True, initially="DEFERRED")
    )
    # De onde vêm as metas das séries. Nulo = exercício acrescentado no dia, ou item que
    # saiu da ficha depois.
    id_item_ficha: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("item_ficha.id_item_ficha", ondelete="SET NULL")
    )
    ordem: Mapped[int] = mapped_column()
    # Sempre preenchido: na cópia, o padrão da ficha já entra no lugar do nulo.
    descanso_s: Mapped[int] = mapped_column(SmallInteger, default=90, server_default="90")
    grupo: Mapped[int | None] = mapped_column(SmallInteger)
    observacao: Mapped[str | None] = mapped_column(String(500))
    atualizado_em: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )

    # Carregados só quando a consulta pede (ver Ficha.itens).
    exercicio: Mapped["Exercicio"] = relationship(lazy="raise")  # noqa: F821
    item_ficha: Mapped["ItemFicha | None"] = relationship(lazy="raise")  # noqa: F821

    __table_args__ = (
        CheckConstraint("descanso_s BETWEEN 0 AND 3600", name="check_item_treino_descanso"),
        CheckConstraint("grupo IS NULL OR grupo >= 1", name="check_item_treino_grupo"),
        Index("idx_item_treino_id_sessao_treino", "id_sessao_treino"),
        Index("idx_item_treino_id_exercicio", "id_exercicio"),
        Index("idx_item_treino_id_item_ficha", "id_item_ficha"),
    )

    @property
    def series_planejadas(self) -> list["SeriePlanejada"]:  # noqa: F821
        return self.item_ficha.series if self.item_ficha else []

    @property
    def substituido(self) -> bool:
        """True se o exercício do dia não é o que está na ficha."""
        return self.item_ficha is not None and self.item_ficha.id_exercicio != self.id_exercicio
