from datetime import datetime, timedelta

from fastapi import HTTPException
from sqlalchemy import distinct, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from models.enums import FinalidadeSolicitacao
from models.log_solicitacao import LogSolicitacao
from utils.config import settings


def _erro_limite() -> HTTPException:
    return HTTPException(
        status_code=429,
        detail="Muitas solicitações deste endereço. Tente novamente mais tarde.",
        headers={"Retry-After": str(settings.SOLICITACOES_JANELA_MIN * 60)},
    )


async def controlar_solicitacao(
    db: AsyncSession, ip: str, email: str, finalidade: FinalidadeSolicitacao, agora: datetime
) -> None:
    """Limita quantos e-mails diferentes um IP aciona numa rota pública que envia e-mail.

    - E-mail já pedido por este IP na janela: passa (repetir não amplia o alcance, e o
      intervalo entre envios por conta já segura a repetição).
    - E-mail novo com o IP no limite: 429, sem registrar (insistir não estende o bloqueio).
    - Senão: registra e passa.

    Conta e-mails existentes e inexistentes do mesmo jeito: o 429 não revela quem tem conta.
    Pedidos simultâneos podem passar alguns a mais do limite; para conter abuso, basta.
    """
    filtros = (
        LogSolicitacao.ip == ip,
        LogSolicitacao.finalidade == finalidade,
        LogSolicitacao.ocorrida_em > agora - timedelta(minutes=settings.SOLICITACOES_JANELA_MIN),
    )

    ja_pedido = await db.scalar(
        select(LogSolicitacao.id_log_solicitacao).where(*filtros, LogSolicitacao.email == email).limit(1)
    )
    if ja_pedido is None:
        distintos = await db.scalar(select(func.count(distinct(LogSolicitacao.email))).where(*filtros))
        if distintos >= settings.SOLICITACOES_MAX_EMAILS_IP:
            raise _erro_limite()

    db.add(LogSolicitacao(finalidade=finalidade, email=email, ip=ip, ocorrida_em=agora))
    await db.commit()
