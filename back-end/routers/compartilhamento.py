import uuid

from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from database import get_db
from models.compartilhamento import Compartilhamento
from models.ficha import Ficha
from models.usuario import Usuario
from routers.fichas import CARREGAR_ITENS
from schemas.compartilhamento import (
    CompartilhamentoOut,
    ExercicioCompartilhadoOut,
    FichaCompartilhadaOut,
    ItemCompartilhadoOut,
    SerieCompartilhadaOut,
)
from schemas.ficha import FichaOut
from utils.auth import get_usuario_atual
from utils.config import settings
from utils.copiar_ficha import copiar_ficha
from utils.csrf import verificar_csrf, verificar_origem
from utils.security import gerar_token

# Sem prefixo: parte das rotas é do dono (/fichas/...) e parte de quem recebe o link.
router = APIRouter(
    tags=["compartilhamento"],
    dependencies=[Depends(verificar_origem), Depends(verificar_csrf)],
)

FICHA_NAO_ENCONTRADA = HTTPException(status_code=404, detail="Ficha não encontrada.")
NAO_COMPARTILHADA = HTTPException(status_code=404, detail="Esta ficha não está compartilhada.")
# A mesma resposta para link errado, cancelado e de ficha arquivada.
LINK_INVALIDO = HTTPException(status_code=404, detail="Este link não existe ou foi cancelado.")


def _saida(link: Compartilhamento) -> CompartilhamentoOut:
    return CompartilhamentoOut(
        url=f"{settings.FRONT_URL.rstrip('/')}/#/compartilhada/{link.token}",
        token=link.token,
        criado_em=link.criado_em,
    )


# --- Dono da ficha ---


@router.post("/fichas/{id_ficha}/compartilhamento", status_code=201, response_model=CompartilhamentoOut)
async def compartilhar(
    id_ficha: uuid.UUID,
    response: Response,
    usuario: Usuario = Depends(get_usuario_atual),
    db: AsyncSession = Depends(get_db),
):
    """Cria o link da ficha, ou devolve o que já existe (200)."""
    # Travada: dois toques seguidos não tentam criar dois links.
    ficha = await db.scalar(
        select(Ficha)
        .where(Ficha.id_ficha == id_ficha, Ficha.id_usuario == usuario.id_usuario)
        .with_for_update(of=Ficha)
    )
    if ficha is None:
        raise FICHA_NAO_ENCONTRADA
    if ficha.arquivada:
        raise HTTPException(status_code=409, detail="Desarquive a ficha para compartilhar.")

    link = await db.scalar(select(Compartilhamento).where(Compartilhamento.id_ficha == id_ficha))
    if link is not None:
        response.status_code = 200
        return _saida(link)

    token, _ = gerar_token()
    link = Compartilhamento(id_ficha=id_ficha, token=token)
    db.add(link)
    await db.commit()
    await db.refresh(link)
    return _saida(link)


@router.get("/fichas/{id_ficha}/compartilhamento", response_model=CompartilhamentoOut)
async def obter_link(
    id_ficha: uuid.UUID,
    usuario: Usuario = Depends(get_usuario_atual),
    db: AsyncSession = Depends(get_db),
):
    link = await db.scalar(
        select(Compartilhamento)
        .join(Ficha, Ficha.id_ficha == Compartilhamento.id_ficha)
        .where(Ficha.id_ficha == id_ficha, Ficha.id_usuario == usuario.id_usuario)
    )
    if link is None:
        raise NAO_COMPARTILHADA
    return _saida(link)


@router.delete("/fichas/{id_ficha}/compartilhamento", status_code=204)
async def cancelar(
    id_ficha: uuid.UUID,
    usuario: Usuario = Depends(get_usuario_atual),
    db: AsyncSession = Depends(get_db),
):
    """O link para de funcionar na hora. As cópias já feitas continuam com quem as fez."""
    resultado = await db.execute(
        delete(Compartilhamento).where(
            Compartilhamento.id_ficha == id_ficha,
            Compartilhamento.id_ficha.in_(
                select(Ficha.id_ficha).where(Ficha.id_usuario == usuario.id_usuario)
            ),
        )
    )
    if resultado.rowcount == 0:
        raise NAO_COMPARTILHADA
    await db.commit()
    return Response(status_code=204)


# --- Quem recebe o link ---
# O parâmetro se chama `codigo`: `token` já é o cookie de sessão nas dependências.


async def _pelo_token(db: AsyncSession, token: str) -> tuple[Ficha, str]:
    """A ficha, com os itens, e o nome do dono."""
    linha = (
        await db.execute(
            select(Ficha, Usuario.nome)
            .join(Compartilhamento, Compartilhamento.id_ficha == Ficha.id_ficha)
            .join(Usuario, Usuario.id_usuario == Ficha.id_usuario)
            .where(Compartilhamento.token == token, Ficha.arquivada_em.is_(None))
            .options(CARREGAR_ITENS)
        )
    ).one_or_none()
    if linha is None:
        raise LINK_INVALIDO
    return linha.Ficha, linha.nome


@router.get("/compartilhadas/{codigo}", response_model=FichaCompartilhadaOut)
async def ver(codigo: str, db: AsyncSession = Depends(get_db)):
    """Pública: quem tem o link vê a ficha sem precisar de conta."""
    ficha, dono = await _pelo_token(db, codigo)
    return FichaCompartilhadaOut(
        nome=ficha.nome,
        compartilhada_por=dono.split()[0],
        itens=[
            ItemCompartilhadoOut(
                exercicio=ExercicioCompartilhadoOut.model_validate(item.exercicio),
                descanso_s=ficha.descanso_padrao_s if item.descanso_s is None else item.descanso_s,
                grupo=item.grupo,
                observacao=item.observacao,
                series=[SerieCompartilhadaOut.model_validate(s) for s in item.series],
            )
            for item in ficha.itens
        ],
    )


@router.post("/compartilhadas/{codigo}/copiar", status_code=201, response_model=FichaOut)
async def copiar(
    codigo: str,
    usuario: Usuario = Depends(get_usuario_atual),
    db: AsyncSession = Depends(get_db),
):
    origem, _ = await _pelo_token(db, codigo)
    copia = await copiar_ficha(db, origem, usuario.id_usuario)
    await db.commit()
    return await db.scalar(
        select(Ficha)
        .where(Ficha.id_ficha == copia.id_ficha)
        .options(CARREGAR_ITENS)
        .execution_options(populate_existing=True)
    )
