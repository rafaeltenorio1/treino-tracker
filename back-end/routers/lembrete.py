from fastapi import APIRouter, Cookie, Depends, HTTPException
from sqlalchemy import delete, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from database import get_db
from models.inscricao_push import InscricaoPush
from models.sessao import Sessao
from models.usuario import Usuario
from schemas.lembrete import AparelhoIn, LembreteIn, LembreteOut
from utils.auth import get_usuario_atual
from utils.config import COOKIE_SESSAO
from utils.csrf import verificar_csrf, verificar_origem
from utils.lembretes import mudar_horario, sugerir_horario
from utils.push import chave_publica, push_disponivel
from utils.security import hash_token

router = APIRouter(
    prefix="/lembrete",
    tags=["lembrete"],
    dependencies=[Depends(verificar_origem), Depends(verificar_csrf)],
)

MAXIMO_APARELHOS = 10


def exigir_push() -> None:
    if not push_disponivel():
        raise HTTPException(status_code=503, detail="O lembrete não está disponível agora.")


def _desta_sessao(token: str):
    """A inscrição do aparelho que fez o pedido."""
    return InscricaoPush.id_sessao.in_(
        select(Sessao.id_sessao).where(Sessao.token_hash == hash_token(token))
    )


async def _saida(db: AsyncSession, usuario: Usuario, token: str) -> LembreteOut:
    inscrito = await db.scalar(select(InscricaoPush.id_inscricao_push).where(_desta_sessao(token)))
    return LembreteOut(
        disponivel=push_disponivel(),
        chave_publica=chave_publica(),
        hora=usuario.lembrete_hora,
        hora_sugerida=await sugerir_horario(db, usuario),
        neste_aparelho=inscrito is not None,
    )


@router.get("", response_model=LembreteOut)
async def obter(
    usuario: Usuario = Depends(get_usuario_atual),
    token: str = Cookie(alias=COOKIE_SESSAO),
    db: AsyncSession = Depends(get_db),
):
    return await _saida(db, usuario, token)


@router.put("", response_model=LembreteOut, dependencies=[Depends(exigir_push)])
async def definir_horario(
    dados: LembreteIn,
    usuario: Usuario = Depends(get_usuario_atual),
    token: str = Cookie(alias=COOKIE_SESSAO),
    db: AsyncSession = Depends(get_db),
):
    """O horário é da conta: vale para todos os aparelhos dela. null desliga."""
    await mudar_horario(db, usuario, dados.hora)
    await db.commit()
    return await _saida(db, usuario, token)


@router.post("/aparelho", status_code=204, dependencies=[Depends(exigir_push)])
async def inscrever_aparelho(
    dados: AparelhoIn,
    usuario: Usuario = Depends(get_usuario_atual),
    token: str = Cookie(alias=COOKIE_SESSAO),
    db: AsyncSession = Depends(get_db),
):
    """Este aparelho passa a receber. Repetir o pedido só atualiza a inscrição."""
    # Travada: dois pedidos ao mesmo tempo não tentam criar a mesma inscrição.
    await db.execute(
        select(Usuario.id_usuario).where(Usuario.id_usuario == usuario.id_usuario).with_for_update()
    )
    # O endereço pode estar numa sessão antiga deste navegador (talvez de outra conta, que
    # deixaria de ser a dona do aparelho).
    await db.execute(
        delete(InscricaoPush).where(
            or_(InscricaoPush.endereco == dados.endpoint, _desta_sessao(token))
        )
    )
    # Cheio: os mais antigos dão lugar.
    sobram = (
        select(InscricaoPush.id_inscricao_push)
        .join(Sessao, Sessao.id_sessao == InscricaoPush.id_sessao)
        .where(Sessao.id_usuario == usuario.id_usuario)
        .order_by(InscricaoPush.criada_em.desc())
        .offset(MAXIMO_APARELHOS - 1)
    )
    await db.execute(delete(InscricaoPush).where(InscricaoPush.id_inscricao_push.in_(sobram)))

    id_sessao = await db.scalar(select(Sessao.id_sessao).where(Sessao.token_hash == hash_token(token)))
    db.add(
        InscricaoPush(
            id_sessao=id_sessao,
            endereco=dados.endpoint,
            chave_p256dh=dados.keys.p256dh,
            chave_auth=dados.keys.auth,
        )
    )
    await db.commit()


@router.delete("/aparelho", status_code=204)
async def remover_aparelho(
    usuario: Usuario = Depends(get_usuario_atual),
    token: str = Cookie(alias=COOKIE_SESSAO),
    db: AsyncSession = Depends(get_db),
):
    """Só este aparelho deixa de receber; o horário e os outros continuam."""
    await db.execute(delete(InscricaoPush).where(_desta_sessao(token)))
    await db.commit()
