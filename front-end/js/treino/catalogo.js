// O catálogo guardado no aparelho, para trocar ou adicionar exercício sem internet no meio do
// treino. Com internet, a busca continua sendo a do servidor, que tolera erros de digitação.
import { api } from "../api.js";
import * as banco from "../banco.js";

const VALIDADE = 24 * 3_600_000;
const LIMITE = 50;

const chave = (usuario) => `catalogo:${usuario.id_usuario}`;
let exercicios = [];

/** Lê do aparelho e, uma vez por dia, busca de novo. Sem internet, fica o que havia. */
export async function prepararCatalogo(usuario) {
  const guardado = await banco.ler(chave(usuario)).catch(() => null);
  exercicios = guardado?.exercicios ?? [];
  if (guardado && Date.now() - guardado.em < VALIDADE) return;
  try {
    exercicios = await api.get("/exercicios?limit=500");
    await banco.gravar(chave(usuario), { exercicios, em: Date.now() });
  } catch (erro) {
    if ("status" in erro) return;
    console.warn("O catálogo não ficou guardado no aparelho.", erro);
  }
}

export const esquecerCatalogo = (usuario) => ((exercicios = []), banco.apagar(chave(usuario)));

const simples = (texto) =>
  texto
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase();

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
    .sort((a, b) => b.pontos[0] - a.pontos[0] || b.pontos[1] - a.pontos[1] || a.outro.nome.localeCompare(b.outro.nome, "pt-BR"))
    .slice(0, LIMITE)
    .map(({ outro }) => outro);
}
