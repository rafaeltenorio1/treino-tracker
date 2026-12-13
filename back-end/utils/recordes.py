"""Recordes, calculados a partir das séries feitas (não ficam guardados).

Uma série é recorde quando, comparada com as anteriores do mesmo exercício:
- tem mais carga do que todas (CARGA); ou
- repete um peso já usado e supera as repetições (ou a duração) de tudo o que já foi
  feito com esse peso ou mais. Quem já fez 80×10 não bate recorde com 75×9.

A primeira série de um exercício não é recorde: não havia marca para superar. Aquecimento e
séries sem nenhuma repetição não contam. Sem carga vale como zero, então barra fixa com
10 kg extras supera a barra fixa só com o peso do corpo. Em exercício assistido, em que a
carga é ajuda da máquina, a comparação se inverte: menos carga é mais difícil. Em drop-set e rest-pause vale a
primeira parte da série; as quedas ficam de fora.
"""

import uuid
from collections import defaultdict
from decimal import Decimal

from sqlalchemy import and_, case, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from models.enums import TipoRecorde, TipoSerie
from models.exercicio import Exercicio
from models.serie import Serie
from models.sessao_treino import SessaoTreino


# As mesmas expressões servem à lista de recordes (routers/historico.py). A consulta precisa
# ter Serie e Exercicio.
VALOR = func.coalesce(Serie.repeticoes, Serie.duracao_s)
_CARGA = func.coalesce(Serie.carga, 0)
# Com o sinal trocado, 20 kg de ajuda (-20) supera 30 kg de ajuda (-30).
CARGA_COMPARAVEL = case((Exercicio.carga_assistida, -_CARGA), else_=_CARGA)
CONTA_COMO_MARCA = and_(Serie.tipo != TipoSerie.AQUECIMENTO, VALOR > 0)


def _classificar(
    carga: Decimal, valor: int, tempo: bool, melhores: dict[Decimal, int]
) -> list[TipoRecorde]:
    """`melhores`: para cada carga já usada, o máximo de repetições (ou de segundos). Cargas
    maiores são sempre mais difíceis (as de exercício assistido chegam negativas)."""
    if not melhores:
        return []
    if carga > max(melhores):
        return [TipoRecorde.CARGA]
    if carga in melhores and valor > max(v for c, v in melhores.items() if c >= carga):
        return [TipoRecorde.DURACAO if tempo else TipoRecorde.REPETICOES]
    return []


async def calcular_recordes(
    db: AsyncSession, id_usuario: uuid.UUID, ids_exercicios: set[uuid.UUID]
) -> dict[uuid.UUID, list[TipoRecorde]]:
    """Percorre as séries da pessoa nesses exercícios, da mais antiga para a mais nova, e
    devolve as que foram recorde quando feitas. Corrigir ou apagar uma série se reflete
    sozinho na consulta seguinte: não há nada guardado para atualizar."""
    consulta = (
        select(
            Serie.id_serie,
            Serie.id_exercicio,
            CARGA_COMPARAVEL,
            VALOR,
            Serie.duracao_s.is_not(None),
        )
        .join(SessaoTreino, SessaoTreino.id_sessao_treino == Serie.id_sessao_treino)
        .join(Exercicio, Exercicio.id_exercicio == Serie.id_exercicio)
        .where(
            SessaoTreino.id_usuario == id_usuario,
            Serie.id_exercicio.in_(ids_exercicios),
            CONTA_COMO_MARCA,
        )
        # `ordem` desempata séries do mesmo treino com o mesmo horário.
        .order_by(Serie.concluida_em, Serie.ordem, Serie.id_serie)
    )

    recordes: dict[uuid.UUID, list[TipoRecorde]] = {}
    melhores: dict[uuid.UUID, dict[Decimal, int]] = defaultdict(dict)
    for id_serie, id_exercicio, carga, feito, tempo in (await db.execute(consulta)).all():
        do_exercicio = melhores[id_exercicio]
        if tipos := _classificar(carga, feito, tempo, do_exercicio):
            recordes[id_serie] = tipos
        do_exercicio[carga] = max(feito, do_exercicio.get(carga, 0))
    return recordes
