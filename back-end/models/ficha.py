import uuid
from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, SmallInteger, String, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from database import Base


class Ficha(Base):
    """Plano de treino (ex.: "Treino A"). Editar ou arquivar uma ficha nunca altera
    o histórico: as sessões guardam o próprio nome e as séries apontam para o exercício."""

    __tablename__ = "ficha"

    id_ficha: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    id_usuario: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("usuario.id_usuario", ondelete="CASCADE")
    )
    nome: Mapped[str] = mapped_column(String(100))
    # Ordem na lista e entre fichas do mesmo dia.
    ordem: Mapped[int] = mapped_column(default=0, server_default="0")
    # Descanso entre séries dos exercícios que não têm um tempo próprio.
    descanso_padrao_s: Mapped[int] = mapped_column(SmallInteger, default=90, server_default="90")
    arquivada_em: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    criado_em: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    atualizado_em: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )

    # Relacionamentos só no ORM (não mudam o banco).
    # Dias: poucos e sempre exibidos, carregam junto (selectin).
    dias: Mapped[list["FichaDiaSemana"]] = relationship(  # noqa: F821
        lazy="selectin",
        cascade="all, delete-orphan",
        passive_deletes=True,
        order_by="FichaDiaSemana.dia_semana",
    )
    # Itens: lazy="raise" obriga cada consulta a dizer se quer os itens (CARREGAR_ITENS em
    # routers/fichas.py). A lista de fichas não precisa deles; carregá-los sem querer
    # (ou de forma preguiçosa, que no modo assíncrono quebra) vira erro na hora.
    itens: Mapped[list["ItemFicha"]] = relationship(  # noqa: F821
        lazy="raise",
        cascade="all, delete-orphan",
        passive_deletes=True,
        order_by="ItemFicha.ordem",
    )

    __table_args__ = (
        CheckConstraint("descanso_padrao_s BETWEEN 0 AND 3600", name="check_ficha_descanso_padrao"),
        Index("idx_ficha_id_usuario", "id_usuario"),
    )

    @property
    def dias_semana(self) -> list[int]:
        return [d.dia_semana for d in self.dias]

    @property
    def arquivada(self) -> bool:
        return self.arquivada_em is not None
