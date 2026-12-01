"""Restrições do banco no domínio de treino.

Os dados entram direto pelo ORM (sem API): o objetivo é provar que o próprio banco
recusa o que é inválido, mesmo que um dia alguma rota esqueça de validar.
"""

import uuid
from datetime import datetime, timedelta, timezone
from decimal import Decimal

import pytest
from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError

AGORA = datetime.now(timezone.utc)


# --- Apoio ---


async def _salvar(db, *objetos):
    db.add_all(objetos)
    await db.commit()
    return objetos[0] if len(objetos) == 1 else objetos


async def _recusado(db, *objetos):
    """Confere que o banco recusa os objetos e deixa a sessão pronta para seguir."""
    db.add_all(objetos)
    with pytest.raises(IntegrityError):
        await db.commit()
    await db.rollback()


@pytest.fixture
async def usuario(db):
    from models.usuario import Usuario

    return await _salvar(
        db, Usuario(nome="Ana", email=f"ana-{uuid.uuid4().hex[:8]}@example.com", senha_hash="x")
    )


@pytest.fixture
async def exercicio(db):
    """Exercício global (sem dono), como os do catálogo."""
    from models.enums import Equipamento, TipoExercicio
    from models.exercicio import Exercicio

    return await _salvar(
        db,
        Exercicio(
            nome="Rosca direta",
            slug=f"teste-{uuid.uuid4().hex[:8]}",
            tipo=TipoExercicio.CARGA_REPETICOES,
            equipamento=Equipamento.BARRA,
        ),
    )


@pytest.fixture
async def ficha(db, usuario):
    from models.ficha import Ficha

    return await _salvar(db, Ficha(id_usuario=usuario.id_usuario, nome="Treino A"))


@pytest.fixture
async def item(db, ficha, exercicio):
    from models.item_ficha import ItemFicha

    return await _salvar(
        db, ItemFicha(id_ficha=ficha.id_ficha, id_exercicio=exercicio.id_exercicio, ordem=1)
    )


@pytest.fixture
async def sessao(db, usuario, ficha):
    from models.sessao_treino import SessaoTreino

    return await _salvar(
        db,
        SessaoTreino(
            id_usuario=usuario.id_usuario,
            id_ficha=ficha.id_ficha,
            nome="Treino A",
            iniciada_em=AGORA - timedelta(hours=1),
            finalizada_em=AGORA,
        ),
    )


def _planejada(item, **campos):
    from models.serie_planejada import SeriePlanejada

    return SeriePlanejada(id_item_ficha=item.id_item_ficha, ordem=1, **campos)


def _serie(sessao, exercicio, **campos):
    from models.serie import Serie

    padrao = {"ordem": 1, "carga": Decimal("20.00"), "repeticoes": 10, "concluida_em": AGORA}
    return Serie(
        id_sessao_treino=sessao.id_sessao_treino,
        id_exercicio=exercicio.id_exercicio,
        **{**padrao, **campos},
    )


async def _contar(db, model, *filtros):
    db.expire_all()
    return await db.scalar(select(func.count()).select_from(model).where(*filtros))


# --- Usuário ---


async def test_fuso_padrao_e_sao_paulo(usuario):
    assert usuario.fuso == "America/Sao_Paulo"


# --- Exercício ---


async def test_exercicio_personalizado_tem_dono_e_nao_tem_slug(db, usuario):
    from models.enums import TipoExercicio
    from models.exercicio import Exercicio

    proprio = await _salvar(
        db, Exercicio(id_usuario=usuario.id_usuario, nome="Meu exercício", tipo=TipoExercicio.REPETICOES)
    )
    assert proprio.slug is None
    assert proprio.imagem is None and proprio.video_url is None


async def test_exercicio_global_sem_slug_e_recusado(db):
    from models.enums import TipoExercicio
    from models.exercicio import Exercicio

    await _recusado(db, Exercicio(nome="Sem slug", tipo=TipoExercicio.TEMPO))


async def test_exercicio_personalizado_com_slug_e_recusado(db, usuario):
    from models.enums import TipoExercicio
    from models.exercicio import Exercicio

    await _recusado(
        db,
        Exercicio(
            id_usuario=usuario.id_usuario, nome="X", slug="teste-x", tipo=TipoExercicio.TEMPO
        ),
    )


async def test_slug_e_unico(db, exercicio):
    from models.enums import TipoExercicio
    from models.exercicio import Exercicio

    await _recusado(db, Exercicio(nome="Outro", slug=exercicio.slug, tipo=TipoExercicio.TEMPO))


async def test_musculo_repetido_no_exercicio_e_recusado(db, exercicio):
    from models.enums import Musculo
    from models.exercicio_musculo import ExercicioMusculo

    await _salvar(
        db, ExercicioMusculo(id_exercicio=exercicio.id_exercicio, musculo=Musculo.BICEPS, principal=True)
    )
    await _recusado(
        db, ExercicioMusculo(id_exercicio=exercicio.id_exercicio, musculo=Musculo.BICEPS, principal=False)
    )


async def test_apagar_exercicio_apaga_seus_musculos(db, exercicio):
    from models.enums import Musculo
    from models.exercicio import Exercicio
    from models.exercicio_musculo import ExercicioMusculo

    id_exercicio = exercicio.id_exercicio
    await _salvar(db, ExercicioMusculo(id_exercicio=id_exercicio, musculo=Musculo.BICEPS, principal=True))
    await db.execute(delete(Exercicio).where(Exercicio.id_exercicio == id_exercicio))
    await db.commit()

    # Só os deste exercício: os do catálogo (migração de dados) continuam no banco.
    assert await _contar(db, ExercicioMusculo, ExercicioMusculo.id_exercicio == id_exercicio) == 0


async def test_exercicio_usado_na_ficha_nao_pode_ser_apagado(db, item, exercicio):
    from models.exercicio import Exercicio

    with pytest.raises(IntegrityError):
        await db.execute(delete(Exercicio).where(Exercicio.id_exercicio == exercicio.id_exercicio))
        await db.commit()
    await db.rollback()


async def test_exercicio_com_series_nao_pode_ser_apagado(db, sessao, exercicio):
    from models.exercicio import Exercicio

    await _salvar(db, _serie(sessao, exercicio))
    with pytest.raises(IntegrityError):
        await db.execute(delete(Exercicio).where(Exercicio.id_exercicio == exercicio.id_exercicio))
        await db.commit()
    await db.rollback()


# --- Ficha e dias da semana ---


@pytest.mark.parametrize("dia", [0, 8])
async def test_dia_da_semana_fora_de_1_a_7_e_recusado(db, ficha, dia):
    from models.ficha_dia_semana import FichaDiaSemana

    await _recusado(db, FichaDiaSemana(id_ficha=ficha.id_ficha, dia_semana=dia))


async def test_ficha_em_varios_dias_e_dia_com_varias_fichas(db, usuario, ficha):
    from models.ficha import Ficha
    from models.ficha_dia_semana import FichaDiaSemana

    cardio = await _salvar(db, Ficha(id_usuario=usuario.id_usuario, nome="Cardio"))
    await _salvar(
        db,
        FichaDiaSemana(id_ficha=ficha.id_ficha, dia_semana=1),
        FichaDiaSemana(id_ficha=ficha.id_ficha, dia_semana=4),
        FichaDiaSemana(id_ficha=cardio.id_ficha, dia_semana=1),
        FichaDiaSemana(id_ficha=cardio.id_ficha, dia_semana=7),
    )

    assert await _contar(db, FichaDiaSemana, FichaDiaSemana.dia_semana == 1) == 2


async def test_mesmo_dia_duas_vezes_na_ficha_e_recusado(db, ficha):
    from models.ficha_dia_semana import FichaDiaSemana

    await _salvar(db, FichaDiaSemana(id_ficha=ficha.id_ficha, dia_semana=3))
    await _recusado(db, FichaDiaSemana(id_ficha=ficha.id_ficha, dia_semana=3))


async def test_apagar_ficha_apaga_itens_dias_e_metas(db, ficha, item):
    from models.ficha import Ficha
    from models.ficha_dia_semana import FichaDiaSemana
    from models.item_ficha import ItemFicha
    from models.serie_planejada import SeriePlanejada

    await _salvar(
        db, FichaDiaSemana(id_ficha=ficha.id_ficha, dia_semana=2), _planejada(item, repeticoes=12)
    )
    await db.execute(delete(Ficha).where(Ficha.id_ficha == ficha.id_ficha))
    await db.commit()

    assert await _contar(db, ItemFicha) == 0
    assert await _contar(db, FichaDiaSemana) == 0
    assert await _contar(db, SeriePlanejada) == 0


# --- Item da ficha ---


async def test_item_tem_descanso_padrao_de_90_segundos(item):
    assert item.descanso_s == 90


@pytest.mark.parametrize("campos", [{"descanso_s": -1}, {"descanso_s": 3601}, {"grupo": 0}])
async def test_item_com_valores_invalidos_e_recusado(db, ficha, exercicio, campos):
    from models.item_ficha import ItemFicha

    await _recusado(
        db, ItemFicha(id_ficha=ficha.id_ficha, id_exercicio=exercicio.id_exercicio, ordem=1, **campos)
    )


# --- Série planejada ---


@pytest.mark.parametrize(
    "campos",
    [
        {"repeticoes": 12},
        {"repeticoes": 8, "repeticoes_max": 12},
        {"duracao_s": 45},
        {"tipo": "ATE_FALHA"},
        {"tipo": "ATE_FALHA", "repeticoes": 10},
        {"tipo": "DROPSET", "repeticoes": 10, "extras": 2},
        {"tipo": "REST_PAUSE", "repeticoes": 8, "extras": 3},
        {"tipo": "AQUECIMENTO", "repeticoes": 15},
    ],
)
async def test_series_planejadas_validas(db, item, campos):
    from models.enums import TipoSerie

    if "tipo" in campos:
        campos = {**campos, "tipo": TipoSerie[campos["tipo"]]}
    await _salvar(db, _planejada(item, **campos))


@pytest.mark.parametrize(
    "campos",
    [
        {},  # sem meta (só "até a falha" pode)
        {"repeticoes": 10, "duracao_s": 30},  # as duas metas
        {"repeticoes": 0},
        {"duracao_s": 0},
        {"repeticoes": 12, "repeticoes_max": 12},  # faixa vazia
        {"repeticoes": 12, "repeticoes_max": 8},  # faixa invertida
        {"duracao_s": 30, "repeticoes_max": 12},  # faixa sem mínimo
        {"repeticoes": 10, "extras": 2},  # extras numa série normal
        {"tipo": "ATE_FALHA", "extras": 1},
        {"tipo": "DROPSET", "repeticoes": 10, "extras": 0},
        {"tipo": "DROPSET", "repeticoes": 10, "extras": 11},
    ],
)
async def test_series_planejadas_invalidas_sao_recusadas(db, item, campos):
    from models.enums import TipoSerie

    if "tipo" in campos:
        campos = {**campos, "tipo": TipoSerie[campos["tipo"]]}
    await _recusado(db, _planejada(item, **campos))


async def test_tipo_padrao_da_serie_planejada_e_normal(db, item):
    from models.enums import TipoSerie

    planejada = await _salvar(db, _planejada(item, repeticoes=10))
    assert planejada.tipo is TipoSerie.NORMAL


# --- Sessão de treino ---


async def test_so_uma_sessao_em_andamento_por_usuario(db, usuario):
    from models.sessao_treino import SessaoTreino

    def em_andamento():
        return SessaoTreino(id_usuario=usuario.id_usuario, nome="Livre", iniciada_em=AGORA)

    await _salvar(db, em_andamento())
    await _recusado(db, em_andamento())


async def test_varias_sessoes_finalizadas_e_uma_em_andamento(db, usuario, sessao):
    from models.sessao_treino import SessaoTreino

    await _salvar(
        db,
        SessaoTreino(
            id_usuario=usuario.id_usuario,
            nome="Treino B",
            iniciada_em=AGORA - timedelta(days=1),
            finalizada_em=AGORA - timedelta(days=1) + timedelta(hours=1),
        ),
        SessaoTreino(id_usuario=usuario.id_usuario, nome="Treino C", iniciada_em=AGORA),
    )

    assert await _contar(db, SessaoTreino) == 3


async def test_usuarios_diferentes_podem_treinar_ao_mesmo_tempo(db, usuario):
    from models.sessao_treino import SessaoTreino
    from models.usuario import Usuario

    bia = await _salvar(db, Usuario(nome="Bia", email="bia@example.com", senha_hash="x"))
    await _salvar(
        db,
        SessaoTreino(id_usuario=usuario.id_usuario, nome="A", iniciada_em=AGORA),
        SessaoTreino(id_usuario=bia.id_usuario, nome="B", iniciada_em=AGORA),
    )


async def test_sessao_finalizada_antes_de_iniciar_e_recusada(db, usuario):
    from models.sessao_treino import SessaoTreino

    await _recusado(
        db,
        SessaoTreino(
            id_usuario=usuario.id_usuario,
            nome="A",
            iniciada_em=AGORA,
            finalizada_em=AGORA - timedelta(minutes=1),
        ),
    )


async def test_sessao_aceita_id_gerado_no_aparelho(db, usuario):
    """Registro offline: o celular gera o UUID e reenviar não duplica."""
    from models.sessao_treino import SessaoTreino

    id_do_aparelho = uuid.uuid4()
    await _salvar(
        db, SessaoTreino(id_sessao_treino=id_do_aparelho, id_usuario=usuario.id_usuario, nome="A", iniciada_em=AGORA)
    )
    await _recusado(
        db, SessaoTreino(id_sessao_treino=id_do_aparelho, id_usuario=usuario.id_usuario, nome="A", iniciada_em=AGORA)
    )


async def test_apagar_ficha_mantem_o_historico(db, ficha, sessao, exercicio):
    from models.ficha import Ficha
    from models.serie import Serie
    from models.sessao_treino import SessaoTreino

    id_sessao = sessao.id_sessao_treino
    await _salvar(db, _serie(sessao, exercicio))
    await db.execute(delete(Ficha).where(Ficha.id_ficha == ficha.id_ficha))
    await db.commit()

    db.expire_all()
    restante = await db.get(SessaoTreino, id_sessao)
    assert restante.id_ficha is None
    assert restante.nome == "Treino A"
    assert await _contar(db, Serie) == 1


# --- Série ---


@pytest.mark.parametrize(
    "campos",
    [
        {"repeticoes": None},  # sem repetições nem duração
        {"duracao_s": 30},  # as duas
        {"carga": Decimal("-1")},
        {"repeticoes": -1},
        {"repeticoes": None, "duracao_s": 0},
    ],
)
async def test_series_invalidas_sao_recusadas(db, sessao, exercicio, campos):
    await _recusado(db, _serie(sessao, exercicio, **campos))


@pytest.mark.parametrize(
    "campos",
    [
        {},  # carga e repetições
        {"carga": None, "repeticoes": 12},  # peso corporal
        {"carga": None, "repeticoes": None, "duracao_s": 45},  # prancha
        {"carga": Decimal("10"), "repeticoes": None, "duracao_s": 60},  # prancha com anilha
        {"carga": Decimal("1.25")},  # anilha fracionada, sem arredondar
        {"repeticoes": 0},  # tentativa sem completar repetição
    ],
)
async def test_series_validas(db, sessao, exercicio, campos):
    from models.serie import Serie

    id_serie = (await _salvar(db, _serie(sessao, exercicio, **campos))).id_serie
    db.expire_all()
    salva = await db.get(Serie, id_serie)
    assert salva.carga == campos.get("carga", Decimal("20.00"))


async def test_apagar_sessao_apaga_as_series(db, sessao, exercicio):
    from models.serie import Serie
    from models.sessao_treino import SessaoTreino

    await _salvar(db, _serie(sessao, exercicio), _serie(sessao, exercicio, ordem=2))
    await db.execute(delete(SessaoTreino).where(SessaoTreino.id_sessao_treino == sessao.id_sessao_treino))
    await db.commit()

    assert await _contar(db, Serie) == 0


async def test_apagar_meta_da_ficha_mantem_a_serie_feita(db, sessao, exercicio, item):
    from models.serie import Serie
    from models.serie_planejada import SeriePlanejada

    planejada = await _salvar(db, _planejada(item, repeticoes=10))
    serie = await _salvar(db, _serie(sessao, exercicio, id_serie_planejada=planejada.id_serie_planejada))
    id_serie = serie.id_serie

    await db.execute(delete(SeriePlanejada))
    await db.commit()

    db.expire_all()
    restante = await db.get(Serie, id_serie)
    assert restante.id_serie_planejada is None


# --- Recorde pessoal ---


def _recorde(usuario, exercicio, serie, **campos):
    from models.enums import TipoRecorde
    from models.recorde_pessoal import RecordePessoal

    padrao = {"tipo": TipoRecorde.CARGA_MAXIMA, "valor": Decimal("100"), "alcancado_em": AGORA}
    return RecordePessoal(
        id_usuario=usuario.id_usuario,
        id_exercicio=exercicio.id_exercicio,
        id_serie=serie.id_serie,
        **{**padrao, **campos},
    )


async def test_um_recorde_por_usuario_exercicio_e_tipo(db, usuario, sessao, exercicio):
    from models.enums import TipoRecorde

    serie = await _salvar(db, _serie(sessao, exercicio))
    await _salvar(
        db,
        _recorde(usuario, exercicio, serie),
        _recorde(usuario, exercicio, serie, tipo=TipoRecorde.VOLUME_SERIE),
    )
    await _recusado(db, _recorde(usuario, exercicio, serie, valor=Decimal("110")))


async def test_recorde_com_valor_zero_e_recusado(db, usuario, sessao, exercicio):
    serie = await _salvar(db, _serie(sessao, exercicio))
    await _recusado(db, _recorde(usuario, exercicio, serie, valor=Decimal("0")))


async def test_apagar_serie_apaga_o_recorde_dela(db, usuario, sessao, exercicio):
    from models.recorde_pessoal import RecordePessoal
    from models.serie import Serie

    serie = await _salvar(db, _serie(sessao, exercicio))
    await _salvar(db, _recorde(usuario, exercicio, serie))
    await db.execute(delete(Serie))
    await db.commit()

    assert await _contar(db, RecordePessoal) == 0


# --- Exclusão da conta ---


async def test_excluir_usuario_apaga_todo_o_treino_e_mantem_o_catalogo(db, usuario, ficha, item, sessao, exercicio):
    """Inclui um exercício personalizado usado em ficha e em série: a exclusão em
    cascata precisa passar mesmo com as ligações que bloqueiam apagar exercício."""
    from models.enums import TipoExercicio
    from models.exercicio import Exercicio
    from models.ficha import Ficha
    from models.item_ficha import ItemFicha
    from models.recorde_pessoal import RecordePessoal
    from models.serie import Serie
    from models.sessao_treino import SessaoTreino
    from models.usuario import Usuario

    proprio = await _salvar(
        db, Exercicio(id_usuario=usuario.id_usuario, nome="Meu", tipo=TipoExercicio.CARGA_REPETICOES)
    )
    await _salvar(db, ItemFicha(id_ficha=ficha.id_ficha, id_exercicio=proprio.id_exercicio, ordem=2))
    serie_propria = await _salvar(db, _serie(sessao, proprio))
    serie_global = await _salvar(db, _serie(sessao, exercicio, ordem=2))
    await _salvar(db, _recorde(usuario, proprio, serie_propria), _recorde(usuario, exercicio, serie_global))

    id_usuario, id_global = usuario.id_usuario, exercicio.id_exercicio
    await db.execute(delete(Usuario).where(Usuario.id_usuario == id_usuario))
    await db.commit()

    for model in (Ficha, ItemFicha, SessaoTreino, Serie, RecordePessoal):
        assert await _contar(db, model) == 0, model.__name__
    assert await _contar(db, Exercicio, Exercicio.id_usuario.is_not(None)) == 0
    # O exercício global continua no catálogo.
    assert await _contar(db, Exercicio, Exercicio.id_exercicio == id_global) == 1
