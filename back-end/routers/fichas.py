import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import exists, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from database import get_db
from models.ficha import Ficha
from models.ficha_dia_semana import FichaDiaSemana
from models.item_ficha import ItemFicha
from models.programacao_ficha import ProgramacaoFicha
from models.sessao_treino import SessaoTreino
from models.usuario import Usuario
from schemas.exercicio import ExclusaoOut
from schemas.ficha import FichaCreate, FichaOut, FichaResumoOut, FichaUpdate, ItensFichaIn
from utils.auth import get_usuario_atual
from utils.csrf import verificar_csrf, verificar_origem
from utils.itens_ficha import aplicar_itens
from utils.programacao import registrar_programacao, semana_atual

router = APIRouter(
    prefix="/fichas",
    tags=["fichas"],
    dependencies=[Depends(verificar_origem), Depends(verificar_csrf)],
)

NAO_ENCONTRADA = HTTPException(status_code=404, detail="Ficha não encontrada.")

# Itens com o exercício (e os músculos dele, que carregam sozinhos) e as séries planejadas.
# Os relacionamentos são lazy="raise": quem precisa dos itens pede explicitamente.
CARREGAR_ITENS = selectinload(Ficha.itens).options(
    selectinload(ItemFicha.exercicio), selectinload(ItemFicha.series)
)


async def _buscar(
    db: AsyncSession, id_ficha: uuid.UUID, usuario: Usuario, para_alterar: bool = False
) -> Ficha:
    consulta = (
        select(Ficha)
        .where(Ficha.id_ficha == id_ficha, Ficha.id_usuario == usuario.id_usuario)
        .options(CARREGAR_ITENS)
        # Recarrega do banco mesmo se o objeto já estiver na sessão.
        .execution_options(populate_existing=True)
    )
    if para_alterar:
        # Trava a linha da ficha até o commit: duas edições ao mesmo tempo (duas abas)
        # esperam uma pela outra em vez de misturar as listas.
        consulta = consulta.with_for_update(of=Ficha)
    ficha = await db.scalar(consulta)
    if ficha is None:
        raise NAO_ENCONTRADA
    return ficha


def _definir_dias(ficha: Ficha, dias: list[int]) -> None:
    """Mantém os dias que continuam, apaga os que saíram e cria os novos. Trocar a lista
    inteira poderia inserir antes de apagar e esbarrar na restrição única (ficha, dia)."""
    desejados = set(dias)
    ficha.dias = [d for d in ficha.dias if d.dia_semana in desejados] + [
        FichaDiaSemana(dia_semana=dia) for dia in sorted(desejados - set(ficha.dias_semana))
    ]


@router.get("", response_model=list[FichaResumoOut])
async def listar(
    incluir_arquivadas: bool = Query(default=False),
    usuario: Usuario = Depends(get_usuario_atual),
    db: AsyncSession = Depends(get_db),
):
    quantidade = (
        select(func.count())
        .select_from(ItemFicha)
        .where(ItemFicha.id_ficha == Ficha.id_ficha)
        .scalar_subquery()
    )
    consulta = select(Ficha, quantidade).where(Ficha.id_usuario == usuario.id_usuario)
    if not incluir_arquivadas:
        consulta = consulta.where(Ficha.arquivada_em.is_(None))
    consulta = consulta.order_by(Ficha.ordem, Ficha.nome, Ficha.id_ficha)

    return [
        FichaResumoOut(
            id_ficha=ficha.id_ficha,
            nome=ficha.nome,
            ordem=ficha.ordem,
            dias_semana=ficha.dias_semana,
            arquivada=ficha.arquivada,
            quantidade_exercicios=qtd,
        )
        for ficha, qtd in (await db.execute(consulta)).all()
    ]


# Antes de /{id_ficha}: senão "hoje" seria lido como um id (e recusado por não ser UUID).
@router.get("/hoje", response_model=list[FichaOut])
async def fichas_de_hoje(
    usuario: Usuario = Depends(get_usuario_atual),
    db: AsyncSession = Depends(get_db),
):
    """As fichas do dia da semana de hoje no fuso da pessoa (lista vazia em dia de descanso)."""
    # O banco calcula o dia: converte "agora" para o fuso da pessoa e pega o dia ISO.
    hoje = select(func.extract("isodow", func.timezone(usuario.fuso, func.now()))).scalar_subquery()
    consulta = (
        select(Ficha)
        .join(FichaDiaSemana, FichaDiaSemana.id_ficha == Ficha.id_ficha)
        .where(
            Ficha.id_usuario == usuario.id_usuario,
            Ficha.arquivada_em.is_(None),
            FichaDiaSemana.dia_semana == hoje,
        )
        .options(CARREGAR_ITENS)
        .order_by(Ficha.ordem, Ficha.nome, Ficha.id_ficha)
    )
    return (await db.scalars(consulta)).all()


@router.get("/{id_ficha}", response_model=FichaOut)
async def obter(
    id_ficha: uuid.UUID,
    usuario: Usuario = Depends(get_usuario_atual),
    db: AsyncSession = Depends(get_db),
):
    return await _buscar(db, id_ficha, usuario)


@router.post("", status_code=201, response_model=FichaOut)
async def criar(
    dados: FichaCreate,
    usuario: Usuario = Depends(get_usuario_atual),
    db: AsyncSession = Depends(get_db),
):
    # Entra no fim da lista.
    ultima = await db.scalar(select(func.max(Ficha.ordem)).where(Ficha.id_usuario == usuario.id_usuario))
    ficha = Ficha(
        id_usuario=usuario.id_usuario,
        nome=dados.nome,
        ordem=0 if ultima is None else ultima + 1,
        descanso_padrao_s=dados.descanso_padrao_s,
        dias=[FichaDiaSemana(dia_semana=dia) for dia in sorted(dados.dias_semana)],
        itens=[],
    )
    db.add(ficha)
    await aplicar_itens(db, ficha, dados.itens, usuario)
    await db.flush()
    await registrar_programacao(db, ficha, usuario.fuso)
    await db.commit()
    return await _buscar(db, ficha.id_ficha, usuario)


@router.patch("/{id_ficha}", response_model=FichaOut)
async def editar(
    id_ficha: uuid.UUID,
    dados: FichaUpdate,
    usuario: Usuario = Depends(get_usuario_atual),
    db: AsyncSession = Depends(get_db),
):
    ficha = await _buscar(db, id_ficha, usuario, para_alterar=True)
    alteracoes = dados.model_dump(exclude_unset=True)

    for campo in ("nome", "ordem", "descanso_padrao_s"):
        if campo in alteracoes:
            setattr(ficha, campo, alteracoes[campo])
    if dados.descanso_em_todos:
        for item in ficha.itens:
            item.descanso_s = None
    if "dias_semana" in alteracoes:
        _definir_dias(ficha, alteracoes["dias_semana"])
    if "arquivada" in alteracoes:
        ficha.arquivada_em = datetime.now(timezone.utc) if alteracoes["arquivada"] else None
    await registrar_programacao(db, ficha, usuario.fuso)

    await db.commit()
    return await _buscar(db, ficha.id_ficha, usuario)


@router.put("/{id_ficha}/itens", response_model=FichaOut)
async def substituir_itens(
    id_ficha: uuid.UUID,
    dados: ItensFichaIn,
    usuario: Usuario = Depends(get_usuario_atual),
    db: AsyncSession = Depends(get_db),
):
    ficha = await _buscar(db, id_ficha, usuario, para_alterar=True)
    await aplicar_itens(db, ficha, dados.itens, usuario)
    # Mudar só os itens não altera colunas da ficha; marca a edição à mão.
    ficha.atualizado_em = func.now()
    await db.commit()
    return await _buscar(db, ficha.id_ficha, usuario)


@router.delete("/{id_ficha}", response_model=ExclusaoOut)
async def excluir(
    id_ficha: uuid.UUID,
    usuario: Usuario = Depends(get_usuario_atual),
    db: AsyncSession = Depends(get_db),
):
    """Apaga a ficha nunca usada (itens, metas e dias em cascata); arquiva a que tem treinos
    ou já valeu em semanas passadas, porque a sequência depende dela."""
    # Com a ficha travada, um treino sendo iniciado com ela agora termina antes ou espera.
    ficha = await _buscar(db, id_ficha, usuario, para_alterar=True)
    segunda = await semana_atual(db, usuario.fuso)
    em_uso = await db.scalar(
        select(
            exists().where(SessaoTreino.id_ficha == ficha.id_ficha)
            | exists().where(
                ProgramacaoFicha.id_ficha == ficha.id_ficha, ProgramacaoFicha.desde < segunda
            )
        )
    )
    if not em_uso:
        await db.delete(ficha)
        await db.commit()
        return ExclusaoOut(acao="apagado")

    if not ficha.arquivada:
        ficha.arquivada_em = datetime.now(timezone.utc)
        await registrar_programacao(db, ficha, usuario.fuso)
        await db.commit()
    return ExclusaoOut(acao="arquivado")
