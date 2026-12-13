"""Catálogo global de exercícios, carregado pela migração de dados.

O banco dos testes recebe todas as migrações, então o catálogo já está lá: estes
testes conferem a qualidade dos dados, não só a contagem.
"""

import re

from sqlalchemy import func, select

MINIMO_DE_EXERCICIOS = 300


async def _globais(db):
    from models.exercicio import Exercicio

    return (await db.scalars(select(Exercicio).where(Exercicio.id_usuario.is_(None)))).all()


async def test_catalogo_tem_centenas_de_exercicios(db):
    assert len(await _globais(db)) >= MINIMO_DE_EXERCICIOS


async def test_slugs_e_nomes_sao_unicos_e_bem_formados(db):
    globais = await _globais(db)

    assert all(re.fullmatch(r"[a-z0-9]+(-[a-z0-9]+)*", e.slug) for e in globais)
    nomes = [e.nome.lower() for e in globais]
    assert len(nomes) == len(set(nomes))


async def test_todo_exercicio_tem_um_musculo_principal(db):
    from models.exercicio import Exercicio
    from models.exercicio_musculo import ExercicioMusculo

    sem_principal = await db.scalars(
        select(Exercicio.slug).where(
            Exercicio.id_usuario.is_(None),
            ~select(ExercicioMusculo.id_exercicio_musculo)
            .where(
                ExercicioMusculo.id_exercicio == Exercicio.id_exercicio,
                ExercicioMusculo.principal.is_(True),
            )
            .exists(),
        )
    )
    assert sem_principal.all() == []


async def test_todo_grupo_muscular_tem_exercicios(db):
    from models.enums import Musculo
    from models.exercicio_musculo import ExercicioMusculo

    cobertos = set(
        await db.scalars(
            select(ExercicioMusculo.musculo).where(ExercicioMusculo.principal.is_(True)).distinct()
        )
    )
    assert cobertos == set(Musculo)


async def test_todos_os_tipos_e_equipamentos_aparecem(db):
    from models.enums import Equipamento, TipoExercicio

    globais = await _globais(db)

    assert {e.tipo for e in globais} == set(TipoExercicio)
    assert {e.equipamento for e in globais} == set(Equipamento)


async def test_catalogo_ainda_sem_imagens_e_videos(db):
    """A compra das imagens foi adiada: o front mostra a imagem padrão."""
    from models.exercicio import Exercicio

    com_midia = await db.scalar(
        select(func.count()).select_from(Exercicio).where(
            Exercicio.id_usuario.is_(None),
            (Exercicio.imagem.is_not(None)) | (Exercicio.video_url.is_not(None)),
        )
    )
    assert com_midia == 0


async def test_apelidos_ajudam_a_achar_nomes_populares(db):
    """Quem digita o nome em inglês ou o apelido da academia precisa achar o exercício."""
    from models.exercicio import Exercicio

    esperados = {
        "puxada-frente-aberta": "pulldown",
        "crucifixo-maquina": "voador",
        "remada-unilateral-halter": "serrote",
        "elevacao-pelvica-barra": "hip thrust",
        "agachamento-parede": "cadeirinha",
    }
    apelidos = dict(
        (await db.execute(select(Exercicio.slug, Exercicio.apelidos).where(Exercicio.slug.in_(esperados)))).all()
    )
    for slug, termo in esperados.items():
        assert termo in apelidos[slug], slug


async def test_exemplos_classificados_corretamente(db):
    from models.enums import Equipamento, Musculo, TipoExercicio
    from models.exercicio import Exercicio
    from models.exercicio_musculo import ExercicioMusculo

    async def ver(slug):
        exercicio = await db.scalar(select(Exercicio).where(Exercicio.slug == slug))
        musculos = dict(
            (
                await db.execute(
                    select(ExercicioMusculo.musculo, ExercicioMusculo.principal).where(
                        ExercicioMusculo.id_exercicio == exercicio.id_exercicio
                    )
                )
            ).all()
        )
        return exercicio, musculos

    rosca, musculos = await ver("rosca-direta-halteres")
    assert (rosca.tipo, rosca.equipamento) == (TipoExercicio.CARGA_REPETICOES, Equipamento.HALTER)
    assert musculos == {Musculo.BICEPS: True, Musculo.ANTEBRACO: False}

    prancha, musculos = await ver("prancha")
    assert prancha.tipo is TipoExercicio.TEMPO
    assert musculos[Musculo.ABDOMEN] is True

    barra, _ = await ver("barra-fixa-pronada")
    assert (barra.tipo, barra.equipamento) == (TipoExercicio.REPETICOES, Equipamento.PESO_CORPORAL)


async def test_limpeza_dos_testes_nao_apaga_o_catalogo(db):
    """A fixture limpar_banco apaga só exercícios com slug 'teste-...'."""
    assert all(not e.slug.startswith("teste-") for e in await _globais(db))


async def test_so_a_barra_fixa_assistida_tem_carga_de_ajuda(db):
    assert [e.slug for e in await _globais(db) if e.carga_assistida] == ["barra-fixa-assistida-maquina"]
