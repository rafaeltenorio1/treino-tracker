import uuid
from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, String, func, text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from database import Base


class SessaoTreino(Base):
    """Um treino feito (ou em andamento). O id pode vir do aparelho: o registro offline
    reenvia a sessão sem duplicar."""

    __tablename__ = "sessao_treino"

    id_sessao_treino: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    id_usuario: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("usuario.id_usuario", ondelete="CASCADE")
    )
    # Opcional (treino livre). Ficha com treinos é arquivada, não apagada (routers/fichas.py);
    # o SET NULL é só a garantia do banco de que o histórico nunca some com ela.
    id_ficha: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("ficha.id_ficha", ondelete="SET NULL")
    )
    # Cópia do nome da ficha: o histórico continua legível depois de renomear ou apagar.
    nome: Mapped[str] = mapped_column(String(100))
    iniciada_em: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    # Nula = treino em andamento.
    finalizada_em: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    observacao: Mapped[str | None] = mapped_column(String(1000))
    atualizado_em: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )

    # Só no ORM, carregados quando a consulta pede (ver Ficha.itens).
    itens: Mapped[list["ItemTreino"]] = relationship(  # noqa: F821
        lazy="raise",
        cascade="all, delete-orphan",
        passive_deletes=True,
        order_by="ItemTreino.ordem",
    )
    series: Mapped[list["Serie"]] = relationship(  # noqa: F821
        lazy="raise", passive_deletes=True, order_by="Serie.ordem"
    )

    __table_args__ = (
        CheckConstraint(
            "finalizada_em IS NULL OR finalizada_em >= iniciada_em",
            name="check_sessao_treino_finalizada_apos_inicio",
        ),
        # No máximo um treino em andamento por usuário (índice único parcial).
        Index(
            "uq_sessao_treino_em_andamento",
            "id_usuario",
            unique=True,
            postgresql_where=text("finalizada_em IS NULL"),
        ),
        # Histórico do usuário, do mais recente para o mais antigo.
        Index("idx_sessao_treino_usuario_inicio", "id_usuario", "iniciada_em"),
        Index("idx_sessao_treino_id_ficha", "id_ficha"),
    )
