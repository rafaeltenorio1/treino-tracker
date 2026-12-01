"""Busca textual sem acento e tolerante a erro de digitação (extensões unaccent e pg_trgm)."""

from sqlalchemy import ColumnElement, and_, any_, case, func, literal, or_

# Similaridade mínima por trigramas para aceitar um resultado aproximado. Calibrada no
# catálogo: "supno" → Supino (0,50) e "agachamnto" → Agachamento (0,64) passam; abaixo
# disso entra muito ruído.
LIMIAR_SIMILARIDADE = 0.4
# Termos curtos geram trigramas demais em comum com qualquer coisa: sem busca aproximada.
TAMANHO_MINIMO_APROXIMADA = 3
PALAVRAS_MAXIMAS = 6


def escapar_like(texto: str) -> str:
    """Faz "%" e "_" digitados valerem como texto, não como curinga do LIKE."""
    return texto.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def _normalizar(expressao):
    return func.unaccent(func.lower(expressao))


def montar_busca(
    termo: str, nome: ColumnElement, apelidos: ColumnElement
) -> tuple[ColumnElement, list[ColumnElement]]:
    """Devolve (condição do WHERE, critérios do ORDER BY) para procurar `termo` no nome
    e nos apelidos (lista separada por vírgulas).

    Encontra:
    - exato: cada palavra digitada aparece, em qualquer ordem, sem acento nem maiúsculas
      ("barra supino" acha "Supino reto com barra");
    - aproximado: a similaridade por trigramas passa do limiar ("supno" acha "Supino").

    Ordena, do mais relevante para o menos:
    1. nome ou um apelido inteiro igual ao termo ("voador" → o que tem o apelido "voador",
       antes do que tem "voador invertido");
    2. exatos antes de aproximados;
    3. similaridade com algum trecho; depois com palavras inteiras (strict), o que põe
       "Supino" à frente de "supra" para "supno"; por fim, parecença com o próprio nome.
    """
    termo = " ".join(termo.split())
    palavras = termo.split(" ")[:PALAVRAS_MAXIMAS]
    termo_normalizado = _normalizar(literal(termo))
    alvo = _normalizar(nome + " " + func.coalesce(apelidos, ""))

    exata = and_(*(alvo.like(_normalizar(literal(f"%{escapar_like(p)}%")), escape="\\") for p in palavras))
    inteira = or_(
        _normalizar(nome) == termo_normalizado,
        termo_normalizado == any_(func.regexp_split_to_array(_normalizar(apelidos), r"\s*,\s*")),
    )
    similaridade = func.word_similarity(termo_normalizado, alvo)

    ordem = [
        case((inteira, 0), else_=1),
        case((exata, 0), else_=1),
        similaridade.desc(),
        func.strict_word_similarity(termo_normalizado, alvo).desc(),
        func.similarity(termo_normalizado, _normalizar(nome)).desc(),
    ]
    if len(termo) < TAMANHO_MINIMO_APROXIMADA:
        return exata, ordem
    return or_(exata, similaridade >= LIMIAR_SIMILARIDADE), ordem
