import uuid

from sqlalchemy import ForeignKey, LargeBinary, String
from sqlalchemy.orm import Mapped, mapped_column

from database import Base


class Ilustracao(Base):
    """Ilustração de um exercício do catálogo (© Gym visual). Fica fora de `exercicio` para as
    listas não trazerem as imagens junto, e é gravada por scripts/carregar_ilustracoes.py:
    as imagens são de terceiros e não entram no Git, nem em migração."""

    __tablename__ = "ilustracao"

    id_ilustracao: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    # Uma por exercício.
    id_exercicio: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("exercicio.id_exercicio", ondelete="CASCADE"), unique=True
    )
    # Resumo do conteúdo. Faz parte do endereço: imagem trocada ganha endereço novo, e por
    # isso os aparelhos podem guardar cada uma para sempre.
    versao: Mapped[str] = mapped_column(String(12))
    parada: Mapped[bytes] = mapped_column(LargeBinary)  # .jpg
    animada: Mapped[bytes] = mapped_column(LargeBinary)  # .gif
