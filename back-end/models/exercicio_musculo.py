import uuid

from sqlalchemy import ForeignKey, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from database import Base
from models.enums import Musculo


class ExercicioMusculo(Base):
    """Músculos que um exercício trabalha. `principal` separa o alvo (o destacado na
    imagem) dos auxiliares; serve para filtros e, depois, volume por músculo."""

    __tablename__ = "exercicio_musculo"

    id_exercicio_musculo: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    id_exercicio: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("exercicio.id_exercicio", ondelete="CASCADE")
    )
    musculo: Mapped[Musculo] = mapped_column()
    principal: Mapped[bool] = mapped_column()

    __table_args__ = (
        # A restrição única também serve de índice para buscar os músculos de um exercício.
        UniqueConstraint("id_exercicio", "musculo", name="uq_exercicio_musculo"),
    )
