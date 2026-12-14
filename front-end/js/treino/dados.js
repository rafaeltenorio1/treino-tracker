// O que a aba Treino mostra: as fichas e as cargas da última vez. Fica guardado no aparelho,
// para abrir na hora e sem internet, e é atualizado quando dá.
import { api } from "../api.js";
import * as banco from "../banco.js";
import { esquecerCatalogo } from "./catalogo.js";
import { esquecerProgresso } from "./progresso.js";
import { pendentes } from "./registro.js";

// pesos: o peso escolhido fora do treino, por série de cada exercício. A ficha não guarda peso, então ele fica só
// neste aparelho e vale até o próximo treino com o exercício.
// metas: quando as repetições de cada exercício foram mudadas na ficha (ver metaMudou em resumo.js).
const VAZIO = { fichas: null, ultima: {}, pesos: {}, metas: {} };
// Limite de ids por pedido em GET /treinos/ultima-vez.
const IDS_POR_PEDIDO = 30;

const chave = (usuario) => `treino:${usuario.id_usuario}`;

/** O que está no aparelho. fichas null = nunca carregou. */
export async function doAparelho(usuario) {
  return { ...VAZIO, ...(await banco.ler(chave(usuario)).catch(() => null)) };
}

async function ultimaVez(fichas) {
  const ids = [...new Set(fichas.flatMap((ficha) => ficha.itens.map((item) => item.exercicio.id_exercicio)))];
  const pedidos = [];
  for (let i = 0; i < ids.length; i += IDS_POR_PEDIDO) {
    const consulta = new URLSearchParams(ids.slice(i, i + IDS_POR_PEDIDO).map((id) => ["id_exercicio", id]));
    pedidos.push(api.get(`/treinos/ultima-vez?${consulta}`));
  }
  const respostas = (await Promise.all(pedidos)).flat();
  return Object.fromEntries(respostas.map((vez) => [vez.id_exercicio, vez.series]));
}

/** Traz a última vez de um exercício que não está nas fichas, se der tempo: sem ela, ele só vem sem peso. */
export async function completarUltima(dados, id, limite = 2_500) {
  if (id in dados.ultima) return;
  const pedido = api.get(`/treinos/ultima-vez?${new URLSearchParams({ id_exercicio: id })}`).then(
    ([vez]) => {
      if (vez && !(id in dados.ultima)) dados.ultima = { ...dados.ultima, [id]: vez.series };
    },
    () => {},
  );
  await Promise.race([pedido, new Promise((resolver) => setTimeout(resolver, limite))]);
}

/** Busca tudo no servidor. Sem internet, falha com ErroApi. */
export async function doServidor() {
  const resumos = await api.get("/fichas");
  const fichas = await Promise.all(resumos.map((ficha) => api.get(`/fichas/${ficha.id_ficha}`)));
  return { fichas, ultima: await ultimaVez(fichas) };
}

/**
 * Atualiza dados com o que está no servidor, se a pessoa não mexeu em nada enquanto a resposta vinha.
 * Devolve true se algo mudou. Sem internet, falha com ErroApi.
 */
export async function atualizarDados(usuario, dados, mexeu) {
  const novos = await doServidor();
  // Séries ainda na fila não entraram na "última vez" do servidor.
  if (pendentes()) novos.ultima = { ...novos.ultima, ...dados.ultima };
  const igual = JSON.stringify(novos.fichas) === JSON.stringify(dados.fichas) && JSON.stringify(novos.ultima) === JSON.stringify(dados.ultima);
  if (igual || mexeu()) return false;
  Object.assign(dados, novos);
  await guardar(usuario, dados);
  return true;
}

export function guardar(usuario, { fichas, ultima, pesos, metas }) {
  return banco.gravar(chave(usuario), { fichas, ultima, pesos, metas }).catch((erro) => console.warn("As fichas não ficaram guardadas no aparelho.", erro));
}

export const esquecer = (usuario) => Promise.all([banco.apagar(chave(usuario)), esquecerCatalogo(usuario), esquecerProgresso(usuario)]);
