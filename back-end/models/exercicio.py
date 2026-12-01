import uuid
from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, String, func
from sqlalchemy.orm import Mapped, mapped_column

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
    # migrações de dados e nome do arquivo da imagem. Personalizados não têm.
    slug: Mapped[str | None] = mapped_column(String(100), unique=True)
    # Outros nomes do exercício ("pulldown, puxada alta"). Só para a busca: não é exibido,
    # para o nome na tela continuar limpo.
    apelidos: Mapped[str | None] = mapped_column(String(500))
    tipo: Mapped[TipoExercicio] = mapped_column()
    equipamento: Mapped[Equipamento | None] = mapped_column()
    # Caminho relativo da imagem no front (ex.: "exercicios/rosca-direta-halteres.webp").
    # Nula = o front mostra a imagem padrão.
    imagem: Mapped[str | None] = mapped_column(String(255))
    video_url: Mapped[str | None] = mapped_column(String(500))
    # Personalizado com séries registradas é arquivado, não apagado: o histórico depende dele.
    arquivado_em: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    criado_em: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    atualizado_em: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )

    __table_args__ = (
        # Global tem slug; personalizado não.
        CheckConstraint(
            "(id_usuario IS NULL) = (slug IS NOT NULL)", name="check_exercicio_slug_so_no_global"
        ),
        Index("idx_exercicio_id_usuario", "id_usuario"),
    )
