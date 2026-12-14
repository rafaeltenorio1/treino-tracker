// As respostas do histórico, guardadas no aparelho pelo caminho do pedido: a aba Progresso abre
// na hora e sem internet com o que já foi visto. Nada é calculado aqui.
import { api } from "../api.js";
import * as banco from "../banco.js";

const MAXIMO = 60; // respostas guardadas; as vistas há mais tempo saem
const POR_PAGINA = 100;

const chave = (id) => `progresso:${id}`;
let dono = null;
let respostas = new Map();

export async function abrirProgresso({ id_usuario: id }) {
  if (dono === id) return;
  const guardadas = await banco.ler(chave(id)).catch(() => null);
  if (dono === id) return;
  respostas = new Map(guardadas ?? []);
  dono = id;
}

export const guardado = (caminho) => respostas.get(caminho);

async function paginas(caminho) {
  const tudo = [];
  for (;;) {
    const pagina = await api.get(`${caminho}?limit=${POR_PAGINA}&offset=${tudo.length}`);
    tudo.push(...pagina);
    if (pagina.length < POR_PAGINA) return tudo;
  }
}

/** Busca e guarda; devolve true se a resposta mudou. O histórico de um exercício vem inteiro. Falha com ErroApi. */
export async function buscar({ id_usuario: id }, caminho) {
  const dados = await (caminho.endsWith("/historico") ? paginas(caminho) : api.get(caminho));
  if (dono !== id) return false; // saiu da conta enquanto a resposta vinha
  const mudou = JSON.stringify(dados) !== JSON.stringify(respostas.get(caminho));
  respostas.delete(caminho); // volta para o fim da fila
  respostas.set(caminho, dados);
  while (respostas.size > MAXIMO) respostas.delete(respostas.keys().next().value);
  if (mudou) await banco.gravar(chave(id), [...respostas]).catch((erro) => console.warn("O progresso não ficou guardado no aparelho.", erro));
  return mudou;
}

/** Depois de excluir um treino: sem isto, ele continuaria abrindo sem internet. */
export const soltar = (caminho) => respostas.delete(caminho);

export function esquecerProgresso({ id_usuario: id }) {
  dono = null;
  respostas = new Map();
  return banco.apagar(chave(id));
}
