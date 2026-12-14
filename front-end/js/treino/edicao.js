// Mudanças na ficha fora do treino. Valem na hora na tela e seguem para o servidor; se ele
// recusar (ou sem internet), a ficha volta ao que estava salvo e a pessoa é avisada.
import { api } from "../api.js";
import { avisar } from "../avisos.js";
import { guardar } from "./dados.js";
import { pesoDaSerie, semGrupoSozinho } from "./resumo.js";

const COM_EXTRAS = new Set(["dropset", "rest_pause"]);

/** A lista no formato da API. Id que o servidor não conhece (item apagado e trazido de volta) vira item novo. */
export function corpo(itens, salvos = []) {
  const conhecidos = new Map(salvos.map((item) => [item.id_item_ficha, new Set(item.series.map((serie) => serie.id_serie_planejada))]));
  return {
    itens: itens.map((item) => {
      const series = conhecidos.get(item.id_item_ficha);
      return {
        id_item_ficha: series ? item.id_item_ficha : null,
        id_exercicio: item.exercicio.id_exercicio,
        descanso_s: item.descanso_s,
        grupo: item.grupo,
        observacao: item.observacao,
        series: item.series.map((serie) => ({
          id_serie_planejada: series?.has(serie.id_serie_planejada) ? serie.id_serie_planejada : null,
          tipo: serie.tipo,
          repeticoes: serie.repeticoes,
          repeticoes_max: serie.repeticoes_max,
          duracao_s: serie.duracao_s,
          extras: COM_EXTRAS.has(serie.tipo) ? serie.extras : null,
        })),
      };
    }),
  };
}

const mesmaMeta = (a, b) => a?.repeticoes === b?.repeticoes && a?.repeticoes_max === b?.repeticoes_max && a?.duracao_s === b?.duracao_s;

// Envios em andamento, de qualquer tela: quem for buscar as fichas no servidor espera por eles.
const envios = new Set();
export const terminarEdicoes = () => Promise.all(envios);

/**
 * dados: { fichas, ultima, pesos, metas }, alterado no lugar.
 * aoMudar(): redesenha a tela.
 */
export function criarEdicao({ usuario, dados, aoMudar }) {
  const salvas = new Map(); // id → a ficha como está no servidor
  const pendentes = new Map(); // id → { itens: true, descanso: segundos, campos: Set }, o que falta enviar
  let envio = null;

  const ficha = (id) => dados.fichas.find((outra) => outra.id_ficha === id);

  function trocar(id, mudancas) {
    dados.fichas = dados.fichas.map((outra) => (outra.id_ficha === id ? { ...outra, ...mudancas } : outra));
  }

  function marcar(id, mudancas, tarefa) {
    if (!salvas.has(id)) salvas.set(id, ficha(id));
    trocar(id, mudancas);
    const espera = pendentes.get(id);
    pendentes.set(id, { ...espera, ...tarefa, campos: new Set([...(espera?.campos ?? []), ...(tarefa.campos ?? [])]) });
    aoMudar();
    guardar(usuario, dados); // se a pessoa trocar de aba agora, a outra tela já abre com a mudança
    if (!envio) {
      const este = enviar().finally(() => (envios.delete(este), (envio = null)));
      envio = este;
      envios.add(este);
    }
    return envio;
  }

  /** Um pedido por vez. Mudanças feitas enquanto ele anda se juntam no seguinte. */
  async function enviar() {
    while (pendentes.size) {
      await enviarProxima();
      // Guardar também demora: o que a pessoa mudar enquanto isso ainda entra nesta volta.
      if (!pendentes.size) await guardar(usuario, dados);
    }
  }

  async function enviarProxima() {
    const [id, tarefa] = pendentes.entries().next().value;
    pendentes.delete(id);
    try {
      if (tarefa.campos.size) {
        // Os valores de agora: dois toques seguidos nos dias viram um pedido só.
        const atual = ficha(id);
        salvas.set(id, await api.patch(`/fichas/${id}`, Object.fromEntries([...tarefa.campos].map((campo) => [campo, atual[campo]]))));
      }
      if (tarefa.descanso !== undefined) {
        salvas.set(id, await api.patch(`/fichas/${id}`, { descanso_padrao_s: tarefa.descanso, descanso_em_todos: true }));
      }
      if (tarefa.itens) {
        // A lista de agora, e não a da tarefa: o descanso de todos pode ter mudado depois dela.
        salvas.set(id, await api.put(`/fichas/${id}/itens`, corpo(ficha(id).itens, salvas.get(id).itens)));
      }
      // Sem redesenhar: só os ids são novos.
      if (!pendentes.has(id)) trocar(id, salvas.get(id));
    } catch (erro) {
      if (!("status" in erro)) throw erro;
      pendentes.delete(id);
      trocar(id, salvas.get(id));
      aoMudar();
      if (erro.status !== 401) avisar(erro.semConexao ? "A ficha não mudou: editar precisa de internet." : `A ficha não mudou. ${erro.message}`);
    }
  }

  function guardarPesos({ exercicio }, cargas) {
    dados.pesos = { ...dados.pesos, [exercicio.id_exercicio]: { cargas, em: Date.now() } };
    guardar(usuario, dados);
  }

  const salvarItens = (id, itens) => {
    const lista = semGrupoSozinho(itens);
    return marcar(id, { itens: lista }, { itens: true });
  };

  return {
    dados,
    ficha,
    mexeu: () => salvas.size > 0,
    salvarItens,
    /** mudancas: { nome, dias_semana }. */
    salvarFicha: (id, mudancas) => marcar(id, mudancas, { campos: Object.keys(mudancas) }),
    salvarItem(id, posicao, mudancas) {
      const { exercicio, series } = ficha(id).itens[posicao];
      if (mudancas.series?.some((serie, i) => series[i] && !mesmaMeta(serie, series[i]))) dados.metas = { ...dados.metas, [exercicio.id_exercicio]: Date.now() };
      return salvarItens(id, ficha(id).itens.map((item, i) => (i === posicao ? { ...item, ...mudancas } : item)));
    },
    /** Espera o envio em andamento, se houver. */
    terminar: () => envio,
    descansoEmTodos: (id, segundos) =>
      marcar(id, { descanso_padrao_s: segundos, itens: ficha(id).itens.map((item) => ({ ...item, descanso_s: null })) }, { descanso: segundos }),
    escolherPesos(id, posicao, carga, quais) {
      const item = ficha(id).itens[posicao];
      guardarPesos(item, item.series.map((serie, i) => (quais(serie, i) ? carga : (pesoDaSerie(item, i, dados) ?? "0"))));
      aoMudar();
    },
    tirarSerie(id, posicao, indice) {
      const item = ficha(id).itens[posicao];
      const fica = (_, i) => i !== indice;
      // Os pesos são por posição: sem isto, os das séries seguintes andariam uma casa.
      if (dados.pesos[item.exercicio.id_exercicio]) guardarPesos(item, item.series.map((_, i) => pesoDaSerie(item, i, dados) ?? "0").filter(fica));
      salvarItens(id, ficha(id).itens.map((outro, i) => (i === posicao ? { ...outro, series: outro.series.filter(fica) } : outro)));
    },
  };
}
