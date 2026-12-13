import uuid
from datetime import datetime
from decimal import Decimal

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Numeric,
    SmallInteger,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from database import Base
from models.enums import TipoSerie


class Serie(Base):
    """Uma série feita. O id pode vir do aparelho (registro offline idempotente).

    O banco garante só "repetições ou duração"; qual dos dois o exercício exige
    (conforme o tipo dele) é conferido na API, porque um CHECK não enxerga outra tabela."""

    __tablename__ = "serie"

    id_serie: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    id_sessao_treino: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("sessao_treino.id_sessao_treino", ondelete="CASCADE")
    )
    # Um exercício com séries não pode ser apagado (é arquivado). Conferido só no commit,
    # pelo mesmo motivo do item_ficha: a exclusão da conta apaga tudo em cascata.
    id_exercicio: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("exercicio.id_exercicio", deferrable=True, initially="DEFERRED")
    )
    # Meta que esta série cumpria; some se a ficha for editada ou apagada.
    id_serie_planejada: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("serie_planejada.id_serie_planejada", ondelete="SET NULL")
    )
    # Posição na sessão; a ordem dos exercícios no treino sai daqui.
    ordem: Mapped[int] = mapped_column()
    tipo: Mapped[TipoSerie] = mapped_column(default=TipoSerie.NORMAL, server_default="NORMAL")
    # Em drop-set e rest-pause, carga e repetições são as da primeira parte (o resto fica
    # em serie_queda).
    # Em kg, com centavos de quilo (anilhas de 1,25 kg). Opcional em peso corporal e tempo.
    carga: Mapped[Decimal | None] = mapped_column(Numeric(6, 2))
    repeticoes: Mapped[int | None] = mapped_column(SmallInteger)
    duracao_s: Mapped[int | None] = mapped_column()
    # Hora do aparelho no momento do toque (no registro offline, chega depois).
    concluida_em: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    atualizado_em: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )

    # Só no ORM. Quedas: poucas e sempre exibidas, carregam junto (selectin).
    quedas: Mapped[list["SerieQueda"]] = relationship(  # noqa: F821
        lazy="selectin",
        cascade="all, delete-orphan",
        passive_deletes=True,
        order_by="SerieQueda.ordem",
    )
    exercicio: Mapped["Exercicio"] = relationship(lazy="raise")  # noqa: F821

    __table_args__ = (
        CheckConstraint("carga IS NULL OR carga >= 0", name="check_serie_carga"),
        CheckConstraint("repeticoes IS NULL OR repeticoes >= 0", name="check_serie_repeticoes"),
        CheckConstraint("duracao_s IS NULL OR duracao_s > 0", name="check_serie_duracao"),
        # Exatamente um dos dois: repetições ou duração.
        CheckConstraint(
            "(repeticoes IS NULL) <> (duracao_s IS NULL)",
            name="check_serie_repeticoes_ou_duracao",
        ),
        Index("idx_serie_id_sessao_treino", "id_sessao_treino"),
        # "Da última vez": as séries mais recentes de um exercício.
        Index("idx_serie_exercicio_concluida", "id_exercicio", "concluida_em"),
        Index("idx_serie_id_serie_planejada", "id_serie_planejada"),
    )

    @property
    def nome_exercicio(self) -> str:
        return self.exercicio.nome
