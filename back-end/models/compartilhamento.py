import uuid
from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, String, func
from sqlalchemy.orm import Mapped, mapped_column

from database import Base


class Compartilhamento(Base):
    """Link de uma ficha: quem o tem vê a ficha (sempre a versão atual) e pode copiá-la.
    Cancelar apaga a linha; compartilhar de novo gera outro link."""

    __tablename__ = "compartilhamento"

    id_compartilhamento: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    # Um link por ficha.
    id_ficha: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("ficha.id_ficha", ondelete="CASCADE"), unique=True
    )
    # Legível, ao contrário dos tokens de sessão e de e-mail: a pessoa precisa rever e
    # reenviar o mesmo link, e ele só dá leitura a uma ficha.
    token: Mapped[str] = mapped_column(String(64), unique=True)
    criado_em: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
