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
    DROPSET = "dropset"  # uma série só; as quedas são instrução (serie_planejada.extras)
    ATE_FALHA = "ate_falha"  # meta de repetições opcional
    REST_PAUSE = "rest_pause"  # uma série só; as pausas são instrução (serie_planejada.extras)


class TipoRecorde(enum.Enum):
    CARGA_MAXIMA = "carga_maxima"
    UM_RM_ESTIMADO = "um_rm_estimado"  # fórmula de Epley: carga × (1 + repetições / 30)
    VOLUME_SERIE = "volume_serie"  # carga × repetições numa série
    REPETICOES_MAXIMAS = "repeticoes_maximas"
    DURACAO_MAXIMA = "duracao_maxima"
