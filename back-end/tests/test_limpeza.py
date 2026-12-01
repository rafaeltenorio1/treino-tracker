import asyncio
import uuid
from datetime import datetime, timedelta, timezone
from ipaddress import ip_address

import pytest
from sqlalchemy import func, select, update

from apoio import cadastrar


@pytest.fixture
async def id_usuario(client, db):
    from models.usuario import Usuario

    await cadastrar(client)
    return await db.scalar(select(Usuario.id_usuario))


async def _criar_sessao(db, id_usuario, ultimo_acesso_em):
    from models.sessao import Sessao

    sessao = Sessao(
        id_usuario=id_usuario,
        token_hash=uuid.uuid4().hex,
        criada_em=ultimo_acesso_em - timedelta(days=1),
        ultimo_acesso_em=ultimo_acesso_em,
    )
    db.add(sessao)
    await db.commit()
    return sessao.id_sessao


async def _criar_tentativa(db, ocorrida_em):
    from models.log_tentativa import LogTentativa

    tentativa = LogTentativa(
        email_tentativa="ana@example.com",
        ip=ip_address("10.0.0.1"),
        ocorrida_em=ocorrida_em,
        sucesso=False,
    )
    db.add(tentativa)
    await db.commit()
    return tentativa.id_log_tentativa


async def _ids(db, coluna):
    db.expire_all()
    return set(await db.scalars(select(coluna)))


async def test_apaga_so_sessoes_inativas_alem_do_prazo(id_usuario, db):
    from models.sessao import Sessao
    from utils.config import settings
    from utils.limpeza import limpar_dados_vencidos

    agora = datetime.now(timezone.utc)
    prazo = timedelta(days=settings.SESSAO_INATIVIDADE_DIAS)

    abandonada = await _criar_sessao(db, id_usuario, agora - prazo - timedelta(seconds=1))
    no_limite = await _criar_sessao(db, id_usuario, agora - prazo)
    em_uso = await _criar_sessao(db, id_usuario, agora - timedelta(days=1))

    resultado = await limpar_dados_vencidos(db, agora)

    assert resultado.sessoes == 1
    restantes = await _ids(db, Sessao.id_sessao)
    assert abandonada not in restantes
    assert no_limite in restantes
    assert em_uso in restantes


async def test_limite_da_limpeza_e_o_mesmo_da_autenticacao(logado, db):
    """Uma sessão que a limpeza mantém precisa ser aceita pelo login, e vice-versa."""
    from models.sessao import Sessao
    from utils.config import settings
    from utils.limpeza import limpar_dados_vencidos

    agora = datetime.now(timezone.utc)
    quase = agora - timedelta(days=settings.SESSAO_INATIVIDADE_DIAS) + timedelta(minutes=1)
    await db.execute(update(Sessao).values(criada_em=quase, ultimo_acesso_em=quase))
    await db.commit()

    assert (await limpar_dados_vencidos(db, agora)).sessoes == 0
    assert (await logado.get("/auth/me")).status_code == 200


async def test_apaga_so_tentativas_mais_antigas_que_a_retencao(db):
    from models.log_tentativa import LogTentativa
    from utils.config import settings
    from utils.limpeza import limpar_dados_vencidos

    agora = datetime.now(timezone.utc)
    retencao = timedelta(days=settings.TENTATIVAS_RETENCAO_DIAS)

    antiga = await _criar_tentativa(db, agora - retencao - timedelta(seconds=1))
    no_limite = await _criar_tentativa(db, agora - retencao)
    recente = await _criar_tentativa(db, agora - timedelta(minutes=1))

    assert (await limpar_dados_vencidos(db, agora)).tentativas == 1
    restantes = await _ids(db, LogTentativa.id_log_tentativa)
    assert antiga not in restantes
    assert no_limite in restantes
    assert recente in restantes


async def test_apaga_so_solicitacoes_mais_antigas_que_a_retencao(db):
    from models.enums import FinalidadeSolicitacao
    from models.log_solicitacao import LogSolicitacao
    from utils.config import settings
    from utils.limpeza import limpar_dados_vencidos

    agora = datetime.now(timezone.utc)
    retencao = timedelta(days=settings.SOLICITACOES_RETENCAO_DIAS)
    for quando in [agora - retencao - timedelta(seconds=1), agora - retencao, agora]:
        db.add(
            LogSolicitacao(
                finalidade=FinalidadeSolicitacao.CADASTRO,
                email="ana@example.com",
                ip=ip_address("10.0.0.1"),
                ocorrida_em=quando,
            )
        )
    await db.commit()

    assert (await limpar_dados_vencidos(db, agora)).solicitacoes == 1
    assert len(await _ids(db, LogSolicitacao.id_log_solicitacao)) == 2


async def test_apaga_tokens_vencidos(client, db):
    from models.token_email import TokenEmail
    from utils.config import settings
    from utils.limpeza import limpar_dados_vencidos

    await cadastrar(client, verificar=False)  # cria o token de verificação
    agora = datetime.now(timezone.utc)

    assert (await limpar_dados_vencidos(db, agora)).tokens == 0
    depois = agora + timedelta(hours=settings.TOKEN_VERIFICACAO_HORAS)
    assert (await limpar_dados_vencidos(db, depois)).tokens == 1
    assert await _ids(db, TokenEmail.id_token_email) == set()


async def test_apaga_contas_nunca_confirmadas_depois_do_prazo(client, db):
    from models.usuario import Usuario
    from utils.config import settings
    from utils.limpeza import limpar_dados_vencidos

    await cadastrar(client, email="confirmada@example.com")
    await cadastrar(client, email="antiga@example.com", verificar=False)
    await cadastrar(client, email="recente@example.com", verificar=False)

    agora = datetime.now(timezone.utc)
    prazo = timedelta(days=settings.CADASTRO_NAO_VERIFICADO_DIAS)
    await db.execute(
        update(Usuario)
        .where(Usuario.email.in_(["confirmada@example.com", "antiga@example.com"]))
        .values(criado_em=agora - prazo - timedelta(minutes=1))
    )
    await db.commit()

    assert (await limpar_dados_vencidos(db, agora)).contas_nao_verificadas == 1
    assert await _ids(db, Usuario.email) == {"confirmada@example.com", "recente@example.com"}


async def test_conta_apagada_libera_o_email_para_novo_cadastro(client, db, caixa):
    from models.usuario import Usuario
    from utils.config import settings
    from utils.limpeza import limpar_dados_vencidos

    await cadastrar(client, verificar=False)
    depois = datetime.now(timezone.utc) + timedelta(days=settings.CADASTRO_NAO_VERIFICADO_DIAS, minutes=1)
    await limpar_dados_vencidos(db, depois)
    await caixa.esvaziar()

    await cadastrar(client, verificar=False)

    assert await caixa.assuntos() == ["Confirme seu e-mail"]
    assert await db.scalar(select(func.count()).select_from(Usuario)) == 1


async def test_nao_apaga_conta_confirmada(logado, db):
    from models.sessao import Sessao
    from models.usuario import Usuario
    from utils.limpeza import limpar_dados_vencidos

    await limpar_dados_vencidos(db, datetime.now(timezone.utc) + timedelta(days=365))

    db.expire_all()
    assert await db.scalar(select(func.count()).select_from(Sessao)) == 0
    assert await db.scalar(select(func.count()).select_from(Usuario)) == 1


async def test_laco_continua_depois_de_uma_falha(monkeypatch):
    import utils.limpeza
    from utils.config import settings

    chamadas = 0
    segunda_chamada = asyncio.Event()

    async def limpeza_falsa(db, agora):
        nonlocal chamadas
        chamadas += 1
        if chamadas == 1:
            raise RuntimeError("banco fora do ar")
        segunda_chamada.set()
        return utils.limpeza.ResultadoLimpeza(0, 0, 0, 0, 0)

    monkeypatch.setattr(utils.limpeza, "limpar_dados_vencidos", limpeza_falsa)
    monkeypatch.setattr(settings, "LIMPEZA_INTERVALO_MIN", 0)

    tarefa = asyncio.create_task(utils.limpeza.executar_limpeza_periodica())
    await asyncio.wait_for(segunda_chamada.wait(), timeout=5)
    tarefa.cancel()

    with pytest.raises(asyncio.CancelledError):
        await tarefa
    assert chamadas >= 2
