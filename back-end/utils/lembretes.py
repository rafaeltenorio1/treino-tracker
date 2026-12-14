"""Lembrete de treino: quem avisar agora, com que texto, e o horário sugerido."""

import asyncio
import logging
import uuid
from collections import defaultdict
from datetime import date, datetime, time, timedelta, timezone

import aiohttp
from sqlalchemy import Date, Time, and_, cast, delete, func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

import database
from models.ficha import Ficha
from models.ficha_dia_semana import FichaDiaSemana
from models.inscricao_push import InscricaoPush
from models.sessao import Sessao
from models.sessao_treino import SessaoTreino
from models.usuario import Usuario
from utils.historico import feitos_por
from utils.programacao import segunda_de
from utils.push import Inscricao, enviar_push, push_disponivel

logger = logging.getLogger(__name__)

INTERVALO_S = 60
# API fora do ar ou celular sem internet: o aviso ainda vale por este tempo, depois perde o sentido.
ATRASO_MAXIMO = timedelta(hours=1)
ENVIOS_SIMULTANEOS = 10
MAXIMO_NOMES = 3

SUGESTAO_PERIODO = timedelta(weeks=8)
SUGESTAO_MINIMO_TREINOS = 3
SUGESTAO_ANTECEDENCIA_MIN = 30
SUGESTAO_PASSO_MIN = 15


# --- Quem avisar ---


async def buscar_lembretes(
    db: AsyncSession, agora: datetime
) -> dict[tuple[uuid.UUID, date], list[str]]:
    """Os nomes das fichas de hoje, por pessoa (e o dia de hoje para ela). Entra quem:
    está dentro do horário, ainda não foi avisado hoje, tem um aparelho inscrito, não treinou
    hoje e ainda não fez a ficha do dia tantas vezes quanto ela está programada na semana."""
    local = func.timezone(Usuario.fuso, agora)
    hoje = cast(local, Date)
    horario = hoje + Usuario.lembrete_hora

    tem_aparelho = (
        select(InscricaoPush.id_inscricao_push)
        .join(Sessao, Sessao.id_sessao == InscricaoPush.id_sessao)
        .where(Sessao.id_usuario == Usuario.id_usuario)
        .correlate(Usuario)
        .exists()
    )
    # Vale também o treino em andamento e o livre.
    treinou_hoje = (
        select(SessaoTreino.id_sessao_treino)
        .where(
            SessaoTreino.id_usuario == Usuario.id_usuario,
            cast(func.timezone(Usuario.fuso, SessaoTreino.iniciada_em), Date) == hoje,
        )
        .correlate(Usuario)
        .exists()
    )
    feitas_na_semana = (
        select(func.count())
        .select_from(SessaoTreino)
        .where(
            feitos_por(Usuario),
            SessaoTreino.id_ficha == Ficha.id_ficha,
            segunda_de(SessaoTreino.iniciada_em, Usuario.fuso) == segunda_de(agora, Usuario.fuso),
        )
        .correlate(Usuario, Ficha)
        .scalar_subquery()
    )
    vezes_na_semana = (
        select(func.count())
        .select_from(FichaDiaSemana)
        .where(FichaDiaSemana.id_ficha == Ficha.id_ficha)
        .correlate(Ficha)
        .scalar_subquery()
    )
    tem_hoje = (
        select(FichaDiaSemana.id_ficha)
        .where(
            FichaDiaSemana.id_ficha == Ficha.id_ficha,
            FichaDiaSemana.dia_semana == func.extract("isodow", local),
        )
        .correlate(Usuario, Ficha)
        .exists()
    )

    linhas = await db.execute(
        select(Usuario.id_usuario, hoje, Ficha.nome)
        .join(Ficha, Ficha.id_usuario == Usuario.id_usuario)
        .where(
            Usuario.lembrete_hora.is_not(None),
            local >= horario,
            local < horario + ATRASO_MAXIMO,
            _nao_avisado(hoje),
            tem_aparelho,
            Ficha.arquivada_em.is_(None),
            tem_hoje,
            feitas_na_semana < vezes_na_semana,
            ~treinou_hoje,
        )
        .order_by(Usuario.id_usuario, Ficha.ordem, Ficha.nome, Ficha.id_ficha)
    )
    lembretes: dict[tuple[uuid.UUID, date], list[str]] = defaultdict(list)
    for id_usuario, dia, nome in linhas:
        lembretes[id_usuario, dia].append(nome)
    return dict(lembretes)


def _nao_avisado(hoje):
    return or_(Usuario.lembrete_enviado_em.is_(None), Usuario.lembrete_enviado_em < hoje)


def montar_conteudo(nomes: list[str]) -> dict:
    """O que o service worker recebe e mostra."""
    if len(nomes) > MAXIMO_NOMES:
        nomes = [*nomes[: MAXIMO_NOMES - 1], f"mais {len(nomes) - MAXIMO_NOMES + 1}"]
    lista = " e ".join([", ".join(nomes[:-1]), nomes[-1]]) if len(nomes) > 1 else nomes[0]
    return {"tipo": "lembrete", "titulo": "Hora do treino", "texto": f"Hoje é dia de {lista}."}


# --- Envio ---


async def _reservar(db: AsyncSession, id_usuario: uuid.UUID, hoje: date) -> bool:
    """Marca o aviso como enviado antes de enviar. O UPDATE ... WHERE é atômico: se duas
    execuções se cruzarem, só uma muda a linha. Se a API cair entre a marca e o envio, o
    aviso se perde, o que é melhor do que chegar duas vezes."""
    reservado = await db.scalar(
        update(Usuario)
        .where(Usuario.id_usuario == id_usuario, _nao_avisado(hoje))
        .values(lembrete_enviado_em=hoje)
        .returning(Usuario.id_usuario)
    )
    await db.commit()
    return reservado is not None


async def enviar_lembretes(db: AsyncSession, agora: datetime) -> int:
    """Avisa quem está na hora. Devolve quantas pessoas."""
    lembretes = await buscar_lembretes(db, agora)
    conteudos = {
        id_usuario: montar_conteudo(nomes)
        for (id_usuario, hoje), nomes in lembretes.items()
        if await _reservar(db, id_usuario, hoje)
    }
    if not conteudos:
        return 0

    inscricoes = (
        await db.execute(
            select(
                Sessao.id_usuario,
                InscricaoPush.id_inscricao_push,
                InscricaoPush.endereco,
                InscricaoPush.chave_p256dh,
                InscricaoPush.chave_auth,
            )
            .join(Sessao, Sessao.id_sessao == InscricaoPush.id_sessao)
            .where(Sessao.id_usuario.in_(conteudos))
        )
    ).all()
    await db.commit()  # nenhuma transação aberta enquanto espera a internet

    vagas = asyncio.Semaphore(ENVIOS_SIMULTANEOS)
    validade_s = int(ATRASO_MAXIMO.total_seconds())

    async with aiohttp.ClientSession() as cliente:

        async def enviar(linha) -> uuid.UUID | None:
            inscricao = Inscricao(linha.endereco, linha.chave_p256dh, linha.chave_auth)
            async with vagas:
                existe = await enviar_push(cliente, inscricao, conteudos[linha.id_usuario], validade_s)
            return None if existe else linha.id_inscricao_push

        mortas = [id_ for id_ in await asyncio.gather(*map(enviar, inscricoes)) if id_]

    if mortas:
        await db.execute(delete(InscricaoPush).where(InscricaoPush.id_inscricao_push.in_(mortas)))
        await db.commit()
    return len(conteudos)


async def executar_lembretes() -> None:
    if not push_disponivel():
        logger.info("Lembrete de treino desligado: falta VAPID_CHAVE_PRIVADA.")
        return
    while True:
        try:
            async with database.SessionLocal() as db:
                await enviar_lembretes(db, datetime.now(timezone.utc))
        except Exception:
            # Uma falha (banco fora do ar, por exemplo) não pode matar o laço.
            logger.exception("Falha ao enviar os lembretes.")
        await asyncio.sleep(INTERVALO_S)


# --- Horário ---


async def mudar_horario(db: AsyncSession, usuario: Usuario, hora: time | None) -> None:
    """Se o horário novo já passou hoje, o primeiro aviso fica para o próximo dia de treino:
    sem isto, escolher 18h às 18h20 avisaria na mesma hora. Não faz commit."""
    if hora == usuario.lembrete_hora:
        return
    usuario.lembrete_hora = hora
    usuario.lembrete_enviado_em = None
    if hora is not None:
        local = await db.scalar(select(func.timezone(usuario.fuso, func.now())))
        if hora <= local.time():
            usuario.lembrete_enviado_em = local.date()


async def sugerir_horario(db: AsyncSession, usuario: Usuario) -> time | None:
    """Meia hora antes do horário habitual: a mediana dos inícios das últimas 8 semanas.
    A mediana ignora o treino fora de hora que puxaria uma média."""
    inicio = cast(func.timezone(usuario.fuso, SessaoTreino.iniciada_em), Time)
    quantos, habitual = (
        await db.execute(
            select(func.count(), func.percentile_disc(0.5).within_group(inicio)).where(
                and_(
                    feitos_por(usuario),
                    SessaoTreino.iniciada_em >= func.now() - SUGESTAO_PERIODO,
                )
            )
        )
    ).one()
    if quantos < SUGESTAO_MINIMO_TREINOS:
        return None
    minutos = habitual.hour * 60 + habitual.minute - SUGESTAO_ANTECEDENCIA_MIN
    minutos = round(minutos / SUGESTAO_PASSO_MIN) * SUGESTAO_PASSO_MIN % (24 * 60)
    return time(minutos // 60, minutos % 60)
