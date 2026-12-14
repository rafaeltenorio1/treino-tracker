import uuid
from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, String, false, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from database import Base
from models.enums import Equipamento, TipoExercicio


class Exercicio(Base):
    """Exercício do catálogo. Sem dono (id_usuario nulo) é global, criado por migração
    de dados e visível para todos; com dono, é personalizado e só a pessoa o vê."""

    __tablename__ = "exercicio"

    id_exercicio: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    id_usuario: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("usuario.id_usuario", ondelete="CASCADE")
    )
    nome: Mapped[str] = mapped_column(String(100))
    # Identificador estável dos globais (ex.: "rosca-direta-halteres"): referência das
    # migrações de dados e dos desenhos no front. Personalizados não têm.
    slug: Mapped[str | None] = mapped_column(String(100), unique=True)
    # Outros nomes do exercício ("pulldown, puxada alta"). Só para a busca: não é exibido,
    # para o nome na tela continuar limpo.
    apelidos: Mapped[str | None] = mapped_column(String(500))
    tipo: Mapped[TipoExercicio] = mapped_column()
    equipamento: Mapped[Equipamento | None] = mapped_column()
    # A carga é ajuda da máquina, não resistência (barra fixa assistida): quanto menos, mais
    # difícil. Inverte a comparação de carga nos recordes.
    carga_assistida: Mapped[bool] = mapped_column(default=False, server_default=false())
    # Endereço da ilustração na API, sem a extensão (ex.: "ilustracoes/3f9a1c20b7de/prancha"):
    # .jpg é a parada e .gif, a animada. Nula = o front mostra o desenho ou o ícone.
    imagem: Mapped[str | None] = mapped_column(String(255))
    video_url: Mapped[str | None] = mapped_column(String(500))
    # Personalizado com séries registradas é arquivado, não apagado: o histórico depende dele.
    arquivado_em: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    criado_em: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    atualizado_em: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )

    # Só no ORM (não muda o banco). selectin: carrega os músculos de todos os exercícios
    # da consulta num segundo SELECT, sem uma consulta por exercício e sem carga
    # preguiçosa (que no modo assíncrono daria erro). Ao apagar o exercício, os músculos
    # já carregados saem junto (cascade) e os demais pelo ON DELETE CASCADE do banco
    # (passive_deletes: o ORM não os carrega só para apagar).
    musculos: Mapped[list["ExercicioMusculo"]] = relationship(  # noqa: F821
        lazy="selectin",
        cascade="all, delete-orphan",
        passive_deletes=True,
        order_by="[ExercicioMusculo.principal.desc(), ExercicioMusculo.musculo]",
    )

    __table_args__ = (
        # Global tem slug; personalizado não.
        CheckConstraint(
            "(id_usuario IS NULL) = (slug IS NOT NULL)", name="check_exercicio_slug_so_no_global"
        ),
        Index("idx_exercicio_id_usuario", "id_usuario"),
    )

    @property
    def personalizado(self) -> bool:
        return self.id_usuario is not None

    @property
    def arquivado(self) -> bool:
        return self.arquivado_em is not None
