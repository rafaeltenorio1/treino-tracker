import asyncio
import logging
from datetime import datetime, timedelta, timezone
from typing import NamedTuple

from sqlalchemy import delete
from sqlalchemy.ext.asyncio import AsyncSession

import database
from models.log_solicitacao import LogSolicitacao
from models.log_tentativa import LogTentativa
from models.sessao import Sessao
from models.token_email import TokenEmail
from models.usuario import Usuario
from utils.auth import inatividade_maxima
from utils.config import settings
from utils.treinos import fechar_abandonados

logger = logging.getLogger(__name__)


class ResultadoLimpeza(NamedTuple):
    sessoes: int
    tentativas: int
    tokens: int
    contas_nao_verificadas: int
    solicitacoes: int
    treinos_fechados: int


async def limpar_dados_vencidos(db: AsyncSession, agora: datetime) -> ResultadoLimpeza:
    # Mesmo critério do get_usuario_atual: inativa há mais que o limite.
    sessoes = await db.execute(
        delete(Sessao).where(Sessao.ultimo_acesso_em < agora - inatividade_maxima())
    )
    tentativas = await db.execute(
        delete(LogTentativa).where(
            LogTentativa.ocorrida_em < agora - timedelta(days=settings.TENTATIVAS_RETENCAO_DIAS)
        )
    )
    tokens = await db.execute(delete(TokenEmail).where(TokenEmail.expira_em <= agora))
    # Libera o e-mail de cadastros nunca confirmados (o ON DELETE CASCADE leva sessões e tokens).
    contas = await db.execute(
        delete(Usuario).where(
            Usuario.email_verificado_em.is_(None),
            Usuario.criado_em < agora - timedelta(days=settings.CADASTRO_NAO_VERIFICADO_DIAS),
        )
    )
    solicitacoes = await db.execute(
        delete(LogSolicitacao).where(
            LogSolicitacao.ocorrida_em < agora - timedelta(days=settings.SOLICITACOES_RETENCAO_DIAS)
        )
    )
    treinos = await fechar_abandonados(db, agora)
    await db.commit()

    return ResultadoLimpeza(
        sessoes.rowcount,
        tentativas.rowcount,
        tokens.rowcount,
        contas.rowcount,
        solicitacoes.rowcount,
        treinos,
    )


async def executar_limpeza_periodica() -> None:
    while True:
        try:
            async with database.SessionLocal() as db:
                await limpar_dados_vencidos(db, datetime.now(timezone.utc))
        except Exception:
            # Uma falha (banco fora do ar, por exemplo) não pode matar o laço.
            logger.exception("Falha na limpeza de dados vencidos.")
        await asyncio.sleep(settings.LIMPEZA_INTERVALO_MIN * 60)
