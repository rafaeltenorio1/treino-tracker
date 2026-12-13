"""Copia uma ficha compartilhada para a conta de quem recebeu o link."""

import uuid

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from models.exercicio import Exercicio
from models.exercicio_musculo import ExercicioMusculo
from models.ficha import Ficha
from models.item_ficha import ItemFicha
from models.serie_planejada import SeriePlanejada


async def _exercicios_da_copia(
    db: AsyncSession, origem: Ficha, id_usuario: uuid.UUID
) -> dict[uuid.UUID, uuid.UUID]:
    """Para cada exercício da ficha, qual usar na cópia. Os do catálogo são de todos; um
    personalizado do dono vira um personalizado de quem copia, ou aproveita um igual (nome e
    tipo) que a pessoa já tenha, para copiar duas fichas não encher a lista de repetidos."""
    destino = {}
    for exercicio in {i.id_exercicio: i.exercicio for i in origem.itens}.values():
        if exercicio.id_usuario in (None, id_usuario):
            destino[exercicio.id_exercicio] = exercicio.id_exercicio
            continue

        proprio = await db.scalar(
            select(Exercicio.id_exercicio)
            .where(
                Exercicio.id_usuario == id_usuario,
                Exercicio.arquivado_em.is_(None),
                func.lower(Exercicio.nome) == exercicio.nome.lower(),
                Exercicio.tipo == exercicio.tipo,
            )
            .limit(1)
        )
        if proprio is None:
            proprio = uuid.uuid4()
            db.add(
                Exercicio(
                    id_exercicio=proprio,
                    id_usuario=id_usuario,
                    nome=exercicio.nome,
                    tipo=exercicio.tipo,
                    equipamento=exercicio.equipamento,
                    carga_assistida=exercicio.carga_assistida,
                    musculos=[
                        ExercicioMusculo(musculo=m.musculo, principal=m.principal)
                        for m in exercicio.musculos
                    ],
                )
            )
        destino[exercicio.id_exercicio] = proprio
    return destino


async def copiar_ficha(db: AsyncSession, origem: Ficha, id_usuario: uuid.UUID) -> Ficha:
    """A cópia é independente da original e vem sem dias da semana: não entra na sequência
    até a pessoa escolher quando treinar. `origem` precisa vir com os itens carregados. Não
    faz commit."""
    exercicios = await _exercicios_da_copia(db, origem, id_usuario)
    ultima = await db.scalar(select(func.max(Ficha.ordem)).where(Ficha.id_usuario == id_usuario))
    copia = Ficha(
        id_ficha=uuid.uuid4(),
        id_usuario=id_usuario,
        nome=origem.nome,
        ordem=0 if ultima is None else ultima + 1,
        descanso_padrao_s=origem.descanso_padrao_s,
        itens=[
            ItemFicha(
                id_exercicio=exercicios[item.id_exercicio],
                ordem=item.ordem,
                descanso_s=item.descanso_s,
                grupo=item.grupo,
                observacao=item.observacao,
                series=[
                    SeriePlanejada(
                        ordem=s.ordem,
                        tipo=s.tipo,
                        repeticoes=s.repeticoes,
                        repeticoes_max=s.repeticoes_max,
                        duracao_s=s.duracao_s,
                        extras=s.extras,
                    )
                    for s in item.series
                ],
            )
            for item in origem.itens
        ],
    )
    db.add(copia)
    return copia
