// Criar, copiar, ordenar e excluir fichas. Diferente da edição (edicao.js), aqui a tela espera o
// servidor: quem chama mostra o "Criando…" e o erro. Todas falham com ErroApi.
import { api } from "../api.js";
import { guardar } from "./dados.js";
import { corpo, terminarEdicoes } from "./edicao.js";

const TAMANHO_DO_NOME = 100; // o mesmo do servidor

/** contexto: { usuario, dados }. mudou: uma resposta pedida antes disto já não vale. */
function aplicar(contexto, fichas) {
  contexto.mudou = true;
  contexto.dados.fichas = fichas;
  return guardar(contexto.usuario, contexto.dados);
}

export async function criar(contexto, { nome, dias_semana }) {
  const nova = await api.post("/fichas", { nome, dias_semana });
  await aplicar(contexto, [...(contexto.dados.fichas ?? []), nova]);
  return nova;
}

/** Cópia sem dias da semana: os mesmos dias deixariam duas fichas para o mesmo treino. */
export async function duplicar(contexto, { nome, descanso_padrao_s, itens }) {
  const fim = " (cópia)";
  const nova = await api.post("/fichas", { nome: nome.slice(0, TAMANHO_DO_NOME - fim.length) + fim, descanso_padrao_s, ...corpo(itens) });
  await aplicar(contexto, [...contexto.dados.fichas, nova]);
  return nova;
}

/** Devolve "apagado" ou "arquivado" (ficha já usada: o histórico precisa dela). */
export async function excluir(contexto, id) {
  await terminarEdicoes();
  const { acao } = await api.apagar(`/fichas/${id}`);
  await aplicar(contexto, contexto.dados.fichas.filter((ficha) => ficha.id_ficha !== id));
  return acao;
}

export const buscarArquivadas = async () => (await api.get("/fichas?incluir_arquivadas=true")).filter((ficha) => ficha.arquivada);

export async function restaurar(contexto, id) {
  const volta = await api.patch(`/fichas/${id}`, { arquivada: false });
  const outras = (contexto.dados.fichas ?? []).filter((ficha) => ficha.id_ficha !== id);
  await aplicar(contexto, [...outras, volta].sort((a, b) => a.ordem - b.ordem));
  return volta;
}

/** fichas: a lista na ordem nova. Só envia as que mudaram de número. */
export async function ordenar(contexto, fichas) {
  await terminarEdicoes();
  const numeradas = fichas.map((ficha, ordem) => ({ ...ficha, ordem }));
  for (const [i, { id_ficha, ordem }] of numeradas.entries()) if (fichas[i].ordem !== ordem) await api.patch(`/fichas/${id_ficha}`, { ordem });
  await aplicar(contexto, numeradas);
}
