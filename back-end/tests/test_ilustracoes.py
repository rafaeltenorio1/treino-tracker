"""Ilustrações do catálogo: gravar a partir de uma pasta e entregar pela rota pública."""

import pytest

from apoio import ORIGEM_FRONT

JPG = b"\xff\xd8\xff\xe0 parada"
GIF = b"GIF89a animada"


@pytest.fixture
async def exercicio(db):
    """Exercício global só do teste: o catálogo de verdade não muda."""
    from models.enums import TipoExercicio
    from models.exercicio import Exercicio

    novo = Exercicio(slug="teste-ilustrado", nome="Teste ilustrado", tipo=TipoExercicio.REPETICOES)
    db.add(novo)
    await db.commit()
    return novo


def gravar(pasta, slug="teste-ilustrado", jpg=JPG, gif=GIF):
    for extensao, conteudo in (("jpg", jpg), ("gif", gif)):
        if conteudo is not None:
            (pasta / f"{slug}.{extensao}").write_bytes(conteudo)


async def carregar(db, pasta):
    from scripts.carregar_ilustracoes import carregar

    return await carregar(db, pasta)


async def test_carrega_e_entrega_sem_conta(client, db, exercicio, tmp_path):
    gravar(tmp_path)
    resultado = await carregar(db, tmp_path)
    assert (resultado.gravadas, resultado.iguais, resultado.recusadas) == (1, 0, [])

    await db.refresh(exercicio)
    parada = await client.get(f"/{exercicio.imagem}.jpg")
    assert (parada.status_code, parada.content, parada.headers["content-type"]) == (200, JPG, "image/jpeg")
    assert "immutable" in parada.headers["cache-control"]
    assert parada.headers["x-content-type-options"] == "nosniff"
    animada = await client.get(f"/{exercicio.imagem}.gif")
    assert (animada.content, animada.headers["content-type"]) == (GIF, "image/gif")


async def test_rodar_de_novo_so_grava_o_que_mudou(client, db, exercicio, tmp_path):
    gravar(tmp_path)
    await carregar(db, tmp_path)
    antiga = exercicio.imagem
    resultado = await carregar(db, tmp_path)
    assert (resultado.gravadas, resultado.iguais) == (0, 1)
    assert exercicio.imagem == antiga

    gravar(tmp_path, gif=GIF + b" nova")
    assert (await carregar(db, tmp_path)).gravadas == 1
    assert exercicio.imagem != antiga
    assert (await client.get(f"/{antiga}.gif")).status_code == 404
    assert (await client.get(f"/{exercicio.imagem}.gif")).content == GIF + b" nova"


async def test_recusa_o_que_nao_serve(db, exercicio, tmp_path):
    gravar(tmp_path, gif=b"<html>")
    gravar(tmp_path, slug="teste-desconhecido")
    gravar(tmp_path, slug="prancha", gif=None)
    (tmp_path / "lista.json").write_text("[]")
    resultado = await carregar(db, tmp_path)
    assert resultado.gravadas == 0
    assert [linha.split(":")[0] for linha in resultado.recusadas] == ["prancha", "teste-desconhecido", "teste-ilustrado"]
    await db.refresh(exercicio)
    assert exercicio.imagem is None


async def test_endereco_errado(client, db, exercicio, tmp_path):
    gravar(tmp_path)
    await carregar(db, tmp_path)
    for caminho in ("/ilustracoes/000000000000/teste-ilustrado.jpg", "/ilustracoes/000000000000/nao-existe.gif"):
        resposta = await client.get(caminho)
        assert resposta.status_code == 404
        assert resposta.headers["cache-control"] == "no-store"  # o erro não fica guardado
    assert (await client.get(f"/{exercicio.imagem}.png")).status_code == 422


async def test_apagar_o_exercicio_leva_a_ilustracao(db, exercicio, tmp_path):
    from sqlalchemy import func, select

    from models.ilustracao import Ilustracao

    gravar(tmp_path)
    await carregar(db, tmp_path)
    await db.delete(exercicio)
    await db.commit()
    assert await db.scalar(select(func.count()).select_from(Ilustracao)) == 0


async def test_endereco_chega_no_catalogo(api, db, exercicio, tmp_path):
    gravar(tmp_path)
    await carregar(db, tmp_path)
    achados = (await api.pedir("GET", "/exercicios?busca=Teste ilustrado")).json()
    assert next(e for e in achados if e["slug"] == "teste-ilustrado")["imagem"] == exercicio.imagem


async def test_cors_permite_o_front(client, db, exercicio, tmp_path):
    gravar(tmp_path)
    await carregar(db, tmp_path)
    resposta = await client.get(f"/{exercicio.imagem}.jpg", headers={"Origin": ORIGEM_FRONT})
    assert resposta.headers["access-control-allow-origin"] == ORIGEM_FRONT
