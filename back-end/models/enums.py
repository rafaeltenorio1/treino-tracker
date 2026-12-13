import enum

# O Postgres guarda o NOME do membro (ex.: 'DROPSET'), não o valor: é o padrão do
# SQLAlchemy. Por isso as restrições CHECK dos models usam os nomes em maiúsculas.


class FinalidadeToken(enum.Enum):
    """Para que serve um link enviado por e-mail. Um token de uma finalidade
    nunca vale para outra."""

    VERIFICACAO = "verificacao"
    REDEFINIR_SENHA = "redefinir_senha"


class FinalidadeSolicitacao(enum.Enum):
    """Rotas públicas que mandam e-mail para o endereço digitado. Cada uma tem
    sua própria contagem no limite por IP."""

    CADASTRO = "cadastro"
    ESQUECI_SENHA = "esqueci_senha"


class TipoExercicio(enum.Enum):
    """O que se registra em cada série do exercício."""

    CARGA_REPETICOES = "carga_repeticoes"  # supino, agachamento: carga e repetições
    REPETICOES = "repeticoes"  # barra fixa, flexão: repetições (carga extra opcional)
    TEMPO = "tempo"  # prancha, esteira: duração (carga extra opcional)


class Equipamento(enum.Enum):
    BARRA = "barra"
    HALTER = "halter"
    MAQUINA = "maquina"
    POLIA = "polia"
    PESO_CORPORAL = "peso_corporal"
    KETTLEBELL = "kettlebell"
    ELASTICO = "elastico"
    OUTRO = "outro"


class Musculo(enum.Enum):
    PEITORAL = "peitoral"
    DORSAIS = "dorsais"
    TRAPEZIO = "trapezio"
    LOMBAR = "lombar"
    DELTOIDE_ANTERIOR = "deltoide_anterior"
    DELTOIDE_LATERAL = "deltoide_lateral"
    DELTOIDE_POSTERIOR = "deltoide_posterior"
    BICEPS = "biceps"
    TRICEPS = "triceps"
    ANTEBRACO = "antebraco"
    ABDOMEN = "abdomen"
    OBLIQUOS = "obliquos"
    GLUTEOS = "gluteos"
    QUADRICEPS = "quadriceps"
    POSTERIORES_COXA = "posteriores_coxa"
    ADUTORES = "adutores"
    ABDUTORES = "abdutores"
    PANTURRILHAS = "panturrilhas"


class TipoSerie(enum.Enum):
    NORMAL = "normal"
    AQUECIMENTO = "aquecimento"  # não conta para recordes
    DROPSET = "dropset"  # uma série só; as quedas feitas ficam em serie_queda
    ATE_FALHA = "ate_falha"  # meta de repetições opcional
    REST_PAUSE = "rest_pause"  # uma série só; os blocos após cada pausa ficam em serie_queda


class TipoRecorde(enum.Enum):
    """O que a série superou. Não fica no banco: é calculado a partir das séries
    (utils/recordes.py)."""

    CARGA = "carga"  # mais peso (ou menos ajuda) do que em qualquer série anterior
    REPETICOES = "repeticoes"  # mais repetições com um peso já usado
    DURACAO = "duracao"  # mais tempo com um peso já usado (exercícios de tempo)


class SituacaoSemana(enum.Enum):
    """Também só calculada, para a sequência (utils/historico.py)."""

    CUMPRIDA = "cumprida"  # todas as fichas programadas foram feitas
    NAO_CUMPRIDA = "nao_cumprida"
    EM_ANDAMENTO = "em_andamento"  # a semana atual, ainda incompleta
    SEM_PROGRAMACAO = "sem_programacao"  # férias: não soma nem quebra a sequência
