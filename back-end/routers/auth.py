from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Cookie, Depends, HTTPException, Request, Response
from sqlalchemy import delete, or_, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from database import get_db
from models.enums import FinalidadeSolicitacao, FinalidadeToken
from models.sessao import Sessao
from models.usuario import Usuario
from schemas.auth import (
    CSRFTokenOut,
    EsqueciSenhaIn,
    ExcluirContaIn,
    LoginIn,
    MensagemOut,
    RedefinirSenhaIn,
    TokenIn,
    TrocaSenhaIn,
)
from schemas.usuario import UsuarioCreate, UsuarioOut, UsuarioUpdate
from utils import mensagens_email
from utils.auth import apagar_cookie_sessao, get_usuario_atual, gravar_cookie_sessao
from utils.config import COOKIE_SESSAO, settings
from utils.csrf import gerar_csrf, verificar_csrf, verificar_origem
from utils.email import ConteudoEmail, agendar_envio
from utils.fuso import validar_fuso
from utils.security import gerar_hash, gerar_token, hash_token, verificar_senha
from utils.solicitacoes import controlar_solicitacao
from utils.tentativas import esta_bloqueado, registrar_tentativa
from utils.tokens_email import consumir_token, criar_token, montar_link

# verificar_origem em todas as rotas do router: nenhum POST aceita Origin desconhecida.
router = APIRouter(prefix="/auth", tags=["auth"], dependencies=[Depends(verificar_origem)])

LINK_INVALIDO = HTTPException(status_code=400, detail="Link inválido ou expirado.")
EMAIL_NAO_CONFIRMADO = HTTPException(
    status_code=403,
    detail="Confirme seu e-mail para entrar. Enviamos o link de confirmação para o seu endereço.",
)
CADASTRO_RECEBIDO = MensagemOut(
    mensagem="Enviamos um e-mail para você confirmar o cadastro. Confira sua caixa de entrada."
)


# --- Funções de apoio ---


def _erro_bloqueio(detalhe: str) -> HTTPException:
    return HTTPException(
        status_code=429,
        detail=detalhe,
        headers={"Retry-After": str(settings.LOGIN_JANELA_MIN * 60)},
    )


def _notificar(usuario: Usuario, conteudo: ConteudoEmail) -> None:
    # Avisos de segurança só vão para e-mail confirmado: um endereço não confirmado
    # pode ser de outra pessoa.
    if usuario.email_verificado:
        agendar_envio(usuario.email, conteudo)


def _avisar_bloqueio(usuario: Usuario) -> None:
    _notificar(usuario, mensagens_email.bloqueio_por_tentativas(usuario.nome))


async def _confirmar_senha(
    db: AsyncSession, usuario: Usuario, senha: str, request: Request, erro: str
) -> None:
    """Confere a senha em rotas autenticadas. Conta como tentativa de login: sem isso,
    uma sessão roubada serviria para adivinhar a senha sem limite."""
    ip = request.client.host
    agora = datetime.now(timezone.utc)

    if await esta_bloqueado(db, usuario.email, ip, agora):
        raise _erro_bloqueio("Muitas tentativas. Tente novamente mais tarde.")

    valida = await verificar_senha(senha, usuario.senha_hash)
    if await registrar_tentativa(db, usuario.email, ip, valida, agora):
        _avisar_bloqueio(usuario)
    if not valida:
        raise HTTPException(status_code=401, detail=erro)


async def _enviar_verificacao(db: AsyncSession, usuario: Usuario) -> bool:
    finalidade = FinalidadeToken.VERIFICACAO
    token = await criar_token(db, usuario, finalidade, datetime.now(timezone.utc))
    if token is None:
        return False
    agendar_envio(usuario.email, mensagens_email.verificacao_email(montar_link(finalidade, token)))
    return True


async def _criar_sessao(db: AsyncSession, response: Response, usuario: Usuario, agora: datetime) -> None:
    token, token_hash = gerar_token()
    db.add(
        Sessao(
            id_usuario=usuario.id_usuario,
            token_hash=token_hash,
            criada_em=agora,
            ultimo_acesso_em=agora,
        )
    )
    await db.commit()
    gravar_cookie_sessao(response, token)


async def _apagar_outras_sessoes(db: AsyncSession, usuario: Usuario, token: str | None) -> None:
    await db.execute(
        delete(Sessao).where(
            Sessao.id_usuario == usuario.id_usuario,
            Sessao.token_hash != hash_token(token or ""),
        )
    )


async def _avisar_tentativa_de_cadastro(db: AsyncSession, email: str) -> None:
    """Avisa o dono do e-mail, no máximo uma vez por TOKEN_INTERVALO_ENVIO_MIN.
    O UPDATE ... WHERE ... RETURNING reserva o envio de forma atômica: entre pedidos
    simultâneos, só um consegue mudar aviso_cadastro_em e enviar."""
    agora = datetime.now(timezone.utc)
    limite = agora - timedelta(minutes=settings.TOKEN_INTERVALO_ENVIO_MIN)
    reservado = (
        await db.execute(
            update(Usuario)
            .where(
                Usuario.email == email,
                or_(Usuario.aviso_cadastro_em.is_(None), Usuario.aviso_cadastro_em < limite),
            )
            .values(aviso_cadastro_em=agora)
            .returning(Usuario.email, Usuario.nome)
        )
    ).first()
    await db.commit()
    if reservado is not None:
        agendar_envio(reservado.email, mensagens_email.tentativa_de_cadastro(reservado.nome))


# --- Cadastro e confirmação de e-mail ---


@router.post("/register", status_code=202, response_model=MensagemOut)
async def register(dados: UsuarioCreate, request: Request, db: AsyncSession = Depends(get_db)):
    # Antes do hash: um IP bloqueado não gasta Argon2 do servidor.
    await controlar_solicitacao(
        db, request.client.host, dados.email, FinalidadeSolicitacao.CADASTRO, datetime.now(timezone.utc)
    )
    # O hash vem antes da consulta: e-mail novo e existente gastam o mesmo tempo,
    # e a resposta é sempre a mesma. Ninguém descobre quem tem conta pelo cadastro.
    senha_hash = await gerar_hash(dados.senha)
    existente = await db.scalar(select(Usuario.id_usuario).where(Usuario.email == dados.email))
    if existente is not None:
        await _avisar_tentativa_de_cadastro(db, dados.email)
        return CADASTRO_RECEBIDO

    novo = Usuario(nome=dados.nome, email=dados.email, senha_hash=senha_hash)
    db.add(novo)
    try:
        await db.commit()
    except IntegrityError:
        # Outro cadastro com o mesmo e-mail chegou entre a consulta e o commit.
        await db.rollback()
        await _avisar_tentativa_de_cadastro(db, dados.email)
        return CADASTRO_RECEBIDO
    await db.refresh(novo)
    await _enviar_verificacao(db, novo)
    return CADASTRO_RECEBIDO


@router.post("/verificar-email", response_model=MensagemOut)
async def verificar_email(dados: TokenIn, db: AsyncSession = Depends(get_db)):
    agora = datetime.now(timezone.utc)
    id_usuario = await consumir_token(db, dados.token, FinalidadeToken.VERIFICACAO, agora)
    if id_usuario is None:
        raise LINK_INVALIDO

    usuario = await db.get(Usuario, id_usuario)
    if usuario.email_verificado_em is None:
        usuario.email_verificado_em = agora
    await db.commit()
    return MensagemOut(mensagem="E-mail confirmado. Agora é só entrar.")


# --- Login, sessão e logout ---


@router.post("/login", response_model=UsuarioOut)
async def login(
    dados: LoginIn,
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
):
    ip = request.client.host
    agora = datetime.now(timezone.utc)

    if await esta_bloqueado(db, dados.email, ip, agora):
        raise _erro_bloqueio("Muitas tentativas de login. Tente novamente mais tarde.")

    usuario = await db.scalar(select(Usuario).where(Usuario.email == dados.email))
    # Sem usuário, verifica contra um hash falso: o tempo de resposta não revela se o e-mail existe.
    senha_valida = await verificar_senha(dados.senha, usuario.senha_hash if usuario else None)

    if usuario is None or not senha_valida:
        if await registrar_tentativa(db, dados.email, ip, False, agora) and usuario is not None:
            _avisar_bloqueio(usuario)
        raise HTTPException(status_code=401, detail="E-mail ou senha inválidos.")

    await registrar_tentativa(db, dados.email, ip, True, agora)

    # Só chega aqui quem acertou a senha: o 403 não revela nada a quem só chuta e-mails.
    if not usuario.email_verificado:
        await _enviar_verificacao(db, usuario)  # respeita o intervalo entre envios
        raise EMAIL_NAO_CONFIRMADO

    await _criar_sessao(db, response, usuario, agora)
    return usuario


@router.get("/me", response_model=UsuarioOut)
async def me(usuario: Usuario = Depends(get_usuario_atual)):
    return usuario


@router.patch("/me", response_model=UsuarioOut, dependencies=[Depends(verificar_csrf)])
async def editar_me(
    dados: UsuarioUpdate,
    usuario: Usuario = Depends(get_usuario_atual),
    db: AsyncSession = Depends(get_db),
):
    alteracoes = dados.model_dump(exclude_unset=True)
    if "fuso" in alteracoes:
        await validar_fuso(db, alteracoes["fuso"])
    for campo, valor in alteracoes.items():
        setattr(usuario, campo, valor)
    await db.commit()
    await db.refresh(usuario)
    return usuario


@router.get("/csrf", response_model=CSRFTokenOut, dependencies=[Depends(get_usuario_atual)])
async def obter_csrf(response: Response, token: str | None = Cookie(default=None, alias=COOKIE_SESSAO)):
    response.headers["Cache-Control"] = "no-store"
    return CSRFTokenOut(csrf_token=gerar_csrf(token))


@router.post("/logout", status_code=204, dependencies=[Depends(verificar_csrf)])
async def logout(
    response: Response,
    token: str | None = Cookie(default=None, alias=COOKIE_SESSAO),
    db: AsyncSession = Depends(get_db),
):
    if token:
        await db.execute(delete(Sessao).where(Sessao.token_hash == hash_token(token)))
        await db.commit()
    apagar_cookie_sessao(response)


# --- Senha e conta ---


@router.post("/trocar-senha", response_model=MensagemOut, dependencies=[Depends(verificar_csrf)])
async def trocar_senha(
    dados: TrocaSenhaIn,
    request: Request,
    usuario: Usuario = Depends(get_usuario_atual),
    token: str | None = Cookie(default=None, alias=COOKIE_SESSAO),
    db: AsyncSession = Depends(get_db),
):
    await _confirmar_senha(db, usuario, dados.senha_atual, request, "Senha atual incorreta.")

    usuario.senha_hash = await gerar_hash(dados.senha_nova)
    await _apagar_outras_sessoes(db, usuario, token)
    await db.commit()
    _notificar(usuario, mensagens_email.senha_trocada(usuario.nome, request.client.host))
    return MensagemOut(mensagem="Senha alterada com sucesso.")


@router.post("/esqueci-senha", status_code=202, response_model=MensagemOut)
async def esqueci_senha(dados: EsqueciSenhaIn, request: Request, db: AsyncSession = Depends(get_db)):
    await controlar_solicitacao(
        db, request.client.host, dados.email, FinalidadeSolicitacao.ESQUECI_SENHA, datetime.now(timezone.utc)
    )
    usuario =await db.scalar(select(Usuario).where(Usuario.email == dados.email))
    if usuario is not None:
        finalidade = FinalidadeToken.REDEFINIR_SENHA
        token = await criar_token(db, usuario, finalidade, datetime.now(timezone.utc))
        if token is not None:
            agendar_envio(
                usuario.email,
                mensagens_email.redefinir_senha(usuario.nome, montar_link(finalidade, token)),
            )
    # Mesma resposta com ou sem conta: não revela quem está cadastrado.
    return MensagemOut(
        mensagem="Se o e-mail estiver cadastrado, enviaremos um link para redefinir a senha."
    )


@router.post("/redefinir-senha", response_model=MensagemOut)
async def redefinir_senha(
    dados: RedefinirSenhaIn,
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
):
    agora = datetime.now(timezone.utc)
    id_usuario = await consumir_token(db, dados.token, FinalidadeToken.REDEFINIR_SENHA, agora)
    if id_usuario is None:
        raise LINK_INVALIDO

    usuario = await db.get(Usuario, id_usuario)
    usuario.senha_hash = await gerar_hash(dados.senha_nova)
    # Quem recebeu o link no e-mail provou que o endereço é seu.
    if usuario.email_verificado_em is None:
        usuario.email_verificado_em = agora
    await db.execute(delete(Sessao).where(Sessao.id_usuario == usuario.id_usuario))
    # Commit explícito: token consumido, senha nova e sessões encerradas na mesma transação.
    await db.commit()

    # Um sucesso no log libera o bloqueio por tentativas: dá para entrar logo em seguida.
    await registrar_tentativa(db, usuario.email, request.client.host, True, agora)
    apagar_cookie_sessao(response)
    _notificar(usuario, mensagens_email.senha_redefinida(usuario.nome, request.client.host))
    return MensagemOut(mensagem="Senha redefinida. Entre com a nova senha.")


@router.post("/excluir-conta", status_code=204, dependencies=[Depends(verificar_csrf)])
async def excluir_conta(
    dados: ExcluirContaIn,
    request: Request,
    response: Response,
    usuario: Usuario = Depends(get_usuario_atual),
    db: AsyncSession = Depends(get_db),
):
    await _confirmar_senha(db, usuario, dados.senha, request, "Senha incorreta.")

    # Guarda os dados antes de apagar: depois do delete o objeto não serve mais.
    email, nome, verificado = usuario.email, usuario.nome, usuario.email_verificado
    await db.delete(usuario)  # o ON DELETE CASCADE apaga sessões, tokens e, no futuro, os treinos
    await db.commit()
    apagar_cookie_sessao(response)
    if verificado:
        agendar_envio(email, mensagens_email.conta_excluida(nome, request.client.host))
