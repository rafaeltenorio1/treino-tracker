import uuid
from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, String, func
from sqlalchemy.orm import Mapped, mapped_column

from database import Base


class InscricaoPush(Base):
    """Um aparelho que recebe o lembrete de treino. Os três dados vêm do navegador
    (PushSubscription): para onde enviar e com que chaves cifrar.

    É ligada à sessão, e não ao usuário: sair da conta, trocar a senha ou a sessão vencer
    apaga a inscrição junto, e o aparelho para de receber."""

    __tablename__ = "inscricao_push"

    id_inscricao_push: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    # Uma por sessão: cada navegador tem uma sessão e uma inscrição.
    id_sessao: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("sessao.id_sessao", ondelete="CASCADE"), unique=True
    )
    # Endereço secreto criado pelo serviço do navegador: quem o tem pode tentar enviar.
    endereco: Mapped[str] = mapped_column(String(2048), unique=True)
    # Chave pública e segredo do aparelho, em base64url: o conteúdo vai cifrado, e o serviço
    # que entrega não consegue lê-lo.
    chave_p256dh: Mapped[str] = mapped_column(String(100))
    chave_auth: Mapped[str] = mapped_column(String(50))
    criada_em: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
