import uuid
from collections import defaultdict
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import delete, exists, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from database import get_db
from models.enums import Equipamento, Musculo, TipoExercicio
from models.exercicio import Exercicio
from models.exercicio_musculo import ExercicioMusculo
from models.item_ficha import ItemFicha
from models.item_treino import ItemTreino
from models.serie import Serie
from models.sessao_treino import SessaoTreino
from models.usuario import Usuario
from schemas.exercicio import ExclusaoOut, ExercicioCreate, ExercicioOut, ExercicioUpdate
from schemas.historico import ExercicioNoTreinoOut, MarcaOut
from schemas.treino import SerieFeitaOut
from utils.auth import get_usuario_atual
from utils.busca import montar_busca
from utils.csrf import verificar_csrf, verificar_origem
from utils.historico import VOLUME, estimar_1rm, feitos_por
from utils.recordes import CARGA_COMPARAVEL, CONTA_COMO_MARCA, VALOR, calcular_recordes

router = APIRouter(
    prefix="/exercicios",
    tags=["exercicios"],
    dependencies=[Depends(verificar_origem), Depends(verificar_csrf)],
)

NAO_ENCONTRADO = HTTPException(status_code=404, detail="Exercício não encontrado.")
BUSCA_MAXIMA = 100


def _visivel(usuario: Usuario):
    """Catálogo global + os personalizados da própria pessoa. Os dos outros não existem
    para ela (404, não 403: nem a existência de ids alheios é revelada)."""
    return or_(Exercicio.id_usuario.is_(None), Exercicio.id_usuario == usuario.id_usuario)


async def _buscar_visivel(db: AsyncSession, id_exercicio: uuid.UUID, usuario: Usuario) -> Exercicio:
    exercicio = await db.scalar(
        select(Exercicio).where(Exercicio.id_exercicio == id_exercicio, _visivel(usuario))
    )
    if exercicio is None:
        raise NAO_ENCONTRADO
    return exercicio


async def _buscar_proprio(db: AsyncSession, id_exercicio: uuid.UUID, usuario: Usuario) -> Exercicio:
    exercicio = await _buscar_visivel(db, id_exercicio, usuario)
    if not exercicio.personalizado:
        raise HTTPException(status_code=403, detail="Exercícios do catálogo não podem ser alterados.")
    return exercicio


def _musculos(id_exercicio: uuid.UUID, principais: list[Musculo], secundarios: list[Musculo]):
    return [
        ExercicioMusculo(id_exercicio=id_exercicio, musculo=musculo, principal=principal)
        for musculos, principal in ((principais, True), (secundarios, False))
        for musculo in musculos
    ]


async def _em_uso(db: AsyncSession, id_exercicio: uuid.UUID) -> bool:
    return await db.scalar(
        select(
            exists().where(ItemFicha.id_exercicio == id_exercicio)
            | exists().where(ItemTreino.id_exercicio == id_exercicio)
            | exists().where(Serie.id_exercicio == id_exercicio)
        )
    )


@router.get("", response_model=list[ExercicioOut])
async def listar(
    busca: str | None = Query(default=None, max_length=BUSCA_MAXIMA),
    musculo: Musculo | None = Query(default=None, description="Só exercícios com este músculo principal."),
    equipamento: Equipamento | None = Query(default=None),
    tipo: TipoExercicio | None = Query(default=None),
    personalizados: bool | None = Query(default=None, description="true: só os meus; false: só o catálogo."),
    incluir_arquivados: bool = Query(default=False),
    limit: int = Query(default=50, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    usuario: Usuario = Depends(get_usuario_atual),
    db: AsyncSession = Depends(get_db),
):
    consulta = select(Exercicio).where(_visivel(usuario))
    ordem = []

    if busca and busca.strip():
        condicao, ordem = montar_busca(busca, Exercicio.nome, Exercicio.apelidos)
        consulta = consulta.where(condicao)
    if musculo is not None:
        consulta = consulta.where(
            exists().where(
                ExercicioMusculo.id_exercicio == Exercicio.id_exercicio,
                ExercicioMusculo.musculo == musculo,
                ExercicioMusculo.principal.is_(True),
            )
        )
    if equipamento is not None:
        consulta = consulta.where(Exercicio.equipamento == equipamento)
    if tipo is not None:
        consulta = consulta.where(Exercicio.tipo == tipo)
    if personalizados is not None:
        consulta = consulta.where(
            Exercicio.id_usuario.is_not(None) if personalizados else Exercicio.id_usuario.is_(None)
        )
    if not incluir_arquivados:
        consulta = consulta.where(Exercicio.arquivado_em.is_(None))

    # Desempate estável pelo nome e pelo id: a paginação não repete nem pula itens.
    consulta = consulta.order_by(*ordem, Exercicio.nome, Exercicio.id_exercicio).limit(limit).offset(offset)
    return (await db.scalars(consulta)).all()


@router.get("/{id_exercicio}", response_model=ExercicioOut)
async def obter(
    id_exercicio: uuid.UUID,
    usuario: Usuario = Depends(get_usuario_atual),
    db: AsyncSession = Depends(get_db),
):
    # Arquivados continuam acessíveis por id: o histórico de treino aponta para eles.
    return await _buscar_visivel(db, id_exercicio, usuario)


@router.get("/{id_exercicio}/equivalentes", response_model=list[ExercicioOut])
async def equivalentes(
    id_exercicio: uuid.UUID,
    limit: int = Query(default=20, ge=1, le=100),
    usuario: Usuario = Depends(get_usuario_atual),
    db: AsyncSession = Depends(get_db),
):
    """Opções para substituir o exercício no treino do dia: mesmo tipo de registro (as metas
    continuam valendo) e ao menos um músculo principal em comum. Os mais parecidos primeiro."""
    exercicio = await _buscar_visivel(db, id_exercicio, usuario)
    principais = [m.musculo for m in exercicio.musculos if m.principal]
    todos = [m.musculo for m in exercicio.musculos]

    em_comum = (
        select(
            ExercicioMusculo.id_exercicio,
            func.count()
            .filter(ExercicioMusculo.principal.is_(True), ExercicioMusculo.musculo.in_(principais))
            .label("principais"),
            func.count().label("total"),
        )
        .where(ExercicioMusculo.musculo.in_(todos))
        .group_by(ExercicioMusculo.id_exercicio)
        .subquery()
    )
    consulta = (
        select(Exercicio)
        .join(em_comum, em_comum.c.id_exercicio == Exercicio.id_exercicio)
        .where(
            _visivel(usuario),
            Exercicio.arquivado_em.is_(None),
            Exercicio.tipo == exercicio.tipo,
            Exercicio.id_exercicio != exercicio.id_exercicio,
            em_comum.c.principais > 0,
        )
        .order_by(
            em_comum.c.principais.desc(), em_comum.c.total.desc(), Exercicio.nome, Exercicio.id_exercicio
        )
        .limit(limit)
    )
    return (await db.scalars(consulta)).all()


@router.get("/{id_exercicio}/historico", response_model=list[ExercicioNoTreinoOut])
async def historico(
    id_exercicio: uuid.UUID,
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    usuario: Usuario = Depends(get_usuario_atual),
    db: AsyncSession = Depends(get_db),
):
    """A evolução no exercício, um item por treino finalizado, do mais novo para o mais antigo."""
    exercicio = await _buscar_visivel(db, id_exercicio, usuario)
    treinos = (
        await db.scalars(
            select(SessaoTreino)
            .where(
                feitos_por(usuario),
                exists().where(
                    Serie.id_sessao_treino == SessaoTreino.id_sessao_treino,
                    Serie.id_exercicio == id_exercicio,
                ),
            )
            .order_by(SessaoTreino.iniciada_em.desc(), SessaoTreino.id_sessao_treino)
            .limit(limit)
            .offset(offset)
        )
    ).all()
    linhas = await db.execute(
        select(Serie, VOLUME, CARGA_COMPARAVEL, VALOR, CONTA_COMO_MARCA)
        .join(Exercicio, Exercicio.id_exercicio == Serie.id_exercicio)
        .where(
            Serie.id_exercicio == id_exercicio,
            Serie.id_sessao_treino.in_([t.id_sessao_treino for t in treinos]),
        )
        .order_by(Serie.ordem)
    )
    por_treino = defaultdict(list)
    for linha in linhas:
        por_treino[linha[0].id_sessao_treino].append(linha)
    recordes = await calcular_recordes(db, usuario.id_usuario, {id_exercicio})

    saida = []
    for treino in treinos:
        feitas = por_treino[treino.id_sessao_treino]
        marcas = [(carga, valor, serie) for serie, _, carga, valor, conta in feitas if conta]
        melhor = max(marcas, key=lambda m: m[:2], default=None)
        estimativas = [e for linha in feitas if (e := estimar_1rm(exercicio, linha[0])) is not None]
        tipos = {tipo for linha in feitas for tipo in recordes.get(linha[0].id_serie, [])}
        saida.append(
            ExercicioNoTreinoOut(
                id_sessao_treino=treino.id_sessao_treino,
                nome_treino=treino.nome,
                iniciada_em=treino.iniciada_em,
                melhor_serie=MarcaOut.model_validate(melhor[2]) if melhor else None,
                um_rm_estimado=max(estimativas, default=None),
                volume=sum(linha[1] for linha in feitas),
                recordes=sorted(tipos, key=lambda t: t.value),
                series=[SerieFeitaOut.model_validate(linha[0]) for linha in feitas],
            )
        )
    return saida


@router.post("", status_code=201, response_model=ExercicioOut)
async def criar(
    dados: ExercicioCreate,
    usuario: Usuario = Depends(get_usuario_atual),
    db: AsyncSession = Depends(get_db),
):
    exercicio = Exercicio(
        id_usuario=usuario.id_usuario,
        nome=dados.nome,
        tipo=dados.tipo,
        equipamento=dados.equipamento,
    )
    db.add(exercicio)
    await db.flush()  # gera o id antes de criar os músculos
    db.add_all(_musculos(exercicio.id_exercicio, dados.musculos_principais, dados.musculos_secundarios))
    await db.commit()
    await db.refresh(exercicio, ["musculos"])
    return exercicio


@router.patch("/{id_exercicio}", response_model=ExercicioOut)
async def editar(
    id_exercicio: uuid.UUID,
    dados: ExercicioUpdate,
    usuario: Usuario = Depends(get_usuario_atual),
    db: AsyncSession = Depends(get_db),
):
    exercicio = await _buscar_proprio(db, id_exercicio, usuario)
    alteracoes = dados.model_dump(exclude_unset=True)

    # nome e arquivado com null explícito já são recusados pelo schema (422);
    # equipamento aceita null (remove o equipamento).
    for campo in ("nome", "equipamento"):
        if campo in alteracoes:
            setattr(exercicio, campo, alteracoes[campo])

    if "arquivado" in alteracoes:
        exercicio.arquivado_em = datetime.now(timezone.utc) if alteracoes["arquivado"] else None

    if "musculos_principais" in alteracoes or "musculos_secundarios" in alteracoes:
        # Mudou só uma das listas: a outra continua a que está no banco.
        atuais = {m.musculo: m.principal for m in exercicio.musculos}
        principais = alteracoes.get("musculos_principais") or [m for m, p in atuais.items() if p]
        secundarios = alteracoes.get("musculos_secundarios")
        if secundarios is None:
            secundarios = [m for m, p in atuais.items() if not p and m not in principais]
        if set(principais) & set(secundarios):
            raise HTTPException(
                status_code=422, detail="Um músculo não pode ser principal e secundário ao mesmo tempo."
            )
        # Apaga e recria numa instrução explícita: trocar a lista pelo ORM poderia inserir
        # antes de apagar e esbarrar na restrição única (exercício, músculo).
        await db.execute(delete(ExercicioMusculo).where(ExercicioMusculo.id_exercicio == exercicio.id_exercicio))
        db.add_all(_musculos(exercicio.id_exercicio, principais, secundarios))

    await db.commit()
    await db.refresh(exercicio, ["musculos"])
    return exercicio


@router.delete("/{id_exercicio}", response_model=ExclusaoOut)
async def excluir(
    id_exercicio: uuid.UUID,
    usuario: Usuario = Depends(get_usuario_atual),
    db: AsyncSession = Depends(get_db),
):
    """Apaga o exercício nunca usado; arquiva o que está numa ficha ou tem séries
    (apagar destruiria o histórico)."""
    exercicio = await _buscar_proprio(db, id_exercicio, usuario)

    if not await _em_uso(db, exercicio.id_exercicio):
        await db.delete(exercicio)
        try:
            await db.commit()
            return ExclusaoOut(acao="apagado")
        except IntegrityError:
            # Passou a ser usado entre a conferência e o commit (a chave estrangeira,
            # conferida no commit, barrou): arquiva em vez de apagar.
            await db.rollback()
            # O rollback invalida os objetos carregados; sem isto, ler o id do usuário daria erro.
            await db.refresh(usuario)
            exercicio = await _buscar_proprio(db, id_exercicio, usuario)

    if exercicio.arquivado_em is None:
        exercicio.arquivado_em = datetime.now(timezone.utc)
        await db.commit()
    return ExclusaoOut(acao="arquivado")
