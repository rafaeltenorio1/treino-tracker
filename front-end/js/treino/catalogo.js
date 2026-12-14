// O catálogo guardado no aparelho, para trocar ou adicionar exercício sem internet no meio do
// treino. Com internet, a busca continua sendo a do servidor, que tolera erros de digitação.
import { api } from "../api.js";
import * as banco from "../banco.js";

const VALIDADE = 24 * 3_600_000;
const LIMITE = 50;

const chave = (usuario) => `catalogo:${usuario.id_usuario}`;
let exercicios = []; // sem os arquivados
let baixadoEm = 0;

const guardar = (usuario) => banco.gravar(chave(usuario), { exercicios, em: baixadoEm }).catch((erro) => console.warn("O catálogo não ficou guardado no aparelho.", erro));

/** Lê do aparelho e, uma vez por dia, busca de novo. Sem internet, fica o que havia. Devolve o ErroApi, se houve. */
export async function prepararCatalogo(usuario) {
  const guardado = await banco.ler(chave(usuario)).catch(() => null);
  exercicios = guardado?.exercicios ?? [];
  baixadoEm = guardado?.em ?? 0;
  // Guardado antes de o servidor ter as ilustrações: não espera o dia seguinte para mostrá-las.
  const semIlustracoes = !exercicios.some((exercicio) => exercicio.imagem);
  if (Date.now() - baixadoEm < VALIDADE && !semIlustracoes) return null;
  try {
    exercicios = await api.get("/exercicios?limit=500");
  } catch (erro) {
    if (!("status" in erro)) throw erro;
    return erro;
  }
  baixadoEm = Date.now();
  await guardar(usuario);
  return null;
}

export const esquecerCatalogo = (usuario) => ((exercicios = []), banco.apagar(chave(usuario)));

const simples = (texto) =>
  texto
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase();

const porNome = (a, b) => a.nome.localeCompare(b.nome, "pt-BR");

export const doCatalogo = (id) => exercicios.find((exercicio) => exercicio.id_exercicio === id);
export const catalogoVazio = () => !exercicios.length;
export const temPersonalizados = () => exercicios.some((exercicio) => exercicio.personalizado);

/** Passa pelos filtros da aba Exercícios? musculos: os de um grupo (basta um ser principal). */
export const combina = (exercicio, { musculos, equipamento, meus }) =>
  (!musculos || exercicio.musculos.some((m) => m.principal && musculos.includes(m.musculo))) && (!equipamento || exercicio.equipamento === equipamento) && (!meus || exercicio.personalizado);

/** Todos os que têm as palavras no nome; com busca, primeiro os que começam com ela. */
export function procurar(busca, filtros) {
  const termo = simples(busca).trim();
  const palavras = termo.split(/\s+/);
  const comeca = (exercicio) => Number(simples(exercicio.nome).startsWith(termo));
  return exercicios
    .filter((exercicio) => combina(exercicio, filtros) && palavras.every((palavra) => simples(exercicio.nome).includes(palavra)))
    .sort((a, b) => comeca(b) - comeca(a) || porNome(a, b));
}

// --- Exercícios da própria pessoa. Todas falham com ErroApi. ---

/** Os que mudaram em outro aparelho entram sem esperar a validade do catálogo. Devolve os arquivados. */
export async function atualizarPersonalizados(usuario) {
  const meus = await api.get("/exercicios?personalizados=true&incluir_arquivados=true&limit=500");
  exercicios = [...exercicios.filter((exercicio) => !exercicio.personalizado), ...meus.filter((exercicio) => !exercicio.arquivado)];
  await guardar(usuario);
  return meus.filter((exercicio) => exercicio.arquivado);
}

async function trocar(usuario, novo) {
  exercicios = [...exercicios.filter((exercicio) => exercicio.id_exercicio !== novo.id_exercicio), novo];
  await guardar(usuario);
  return novo;
}

export const criarExercicio = async (usuario, dados) => trocar(usuario, await api.post("/exercicios", dados));
export const editarExercicio = async (usuario, id, mudancas) => trocar(usuario, await api.patch(`/exercicios/${id}`, mudancas));
export const restaurarExercicio = (usuario, id) => editarExercicio(usuario, id, { arquivado: false });

/** Devolve "apagado" ou "arquivado" (está numa ficha ou tem séries: o histórico precisa dele). */
export async function excluirExercicio(usuario, id) {
  const { acao } = await api.apagar(`/exercicios/${id}`);
  exercicios = exercicios.filter((exercicio) => exercicio.id_exercicio !== id);
  await guardar(usuario);
  return acao;
}

export function buscarNoAparelho({ busca = "", musculo = "" }) {
  const palavras = simples(busca).split(/\s+/).filter(Boolean);
  return exercicios
    .filter((exercicio) => {
      const nome = simples(exercicio.nome);
      return palavras.every((palavra) => nome.includes(palavra)) && (!musculo || exercicio.musculos.some((m) => m.principal && m.musculo === musculo));
    })
    .slice(0, LIMITE);
}

/** A mesma regra de GET /exercicios/{id}/equivalentes: mesmo tipo e um músculo principal em comum. */
export function parecidosNoAparelho({ id_exercicio, tipo, musculos }) {
  const principais = new Set(musculos.filter((m) => m.principal).map((m) => m.musculo));
  const todos = new Set(musculos.map((m) => m.musculo));
  const pontos = (outro) => {
    const emComum = outro.musculos.filter((m) => todos.has(m.musculo));
    return [emComum.filter((m) => m.principal && principais.has(m.musculo)).length, emComum.length];
  };
  return exercicios
    .filter((outro) => outro.tipo === tipo && outro.id_exercicio !== id_exercicio)
    .map((outro) => ({ outro, pontos: pontos(outro) }))
    .filter(({ pontos: [principal] }) => principal > 0)
    .sort((a, b) => b.pontos[0] - a.pontos[0] || b.pontos[1] - a.pontos[1] || porNome(a.outro, b.outro))
    .slice(0, LIMITE)
    .map(({ outro }) => outro);
}
