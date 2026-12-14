// O que a lista de fichas e a ficha aberta têm em comum: abrir do aparelho e atualizar do servidor.
import { prepararFiguras } from "../../componentes/figura.js";
import { el } from "../../dom.js";
import { atualizarDados, doAparelho } from "../../treino/dados.js";
import { terminarEdicoes } from "../../treino/edicao.js";

/** desenhar(final): final = o servidor já respondeu (ou não dá para falar com ele). */
export async function abrirFichas({ raiz, contexto, edicao, desenhar }) {
  const { usuario, dados } = contexto;
  const mexeu = () => edicao.mexeu() || Boolean(contexto.mudou);
  await prepararFiguras();
  Object.assign(dados, await doAparelho(usuario));
  if (!raiz.isConnected) return;
  if (dados.fichas) desenhar(false);
  else mostrarCarregando(raiz);
  try {
    await terminarEdicoes();
    await atualizarDados(usuario, dados, mexeu);
    if (raiz.isConnected) desenhar(true);
  } catch (erro) {
    if (!("status" in erro)) throw erro;
    if (!raiz.isConnected) return;
    if (dados.fichas) desenhar(true);
    else mostrarErro(raiz, erro, () => abrirFichas({ raiz, contexto, edicao, desenhar }));
  }
}

export function mostrarCarregando(raiz) {
  raiz.replaceChildren(
    el("div", { class: "ficha-topo ficha-espera", role: "status" }, el("h1", { class: "sr", texto: "Fichas" }), el("span", { class: "sr", texto: "Carregando suas fichas…" })),
    el("div", { class: "rolagem", "aria-hidden": "true" }, Array.from({ length: 3 }, () => el("div", { class: "lista-espera" }, el("span", { class: "figura" }), el("span")))),
  );
}

function mostrarErro(raiz, erro, tentar) {
  raiz.replaceChildren(
    el(
      "div",
      { class: "vazio", role: "alert" },
      el("h1", { texto: erro.semConexao ? "Sem internet" : "Não deu para abrir as fichas" }),
      el("p", { texto: erro.semConexao ? "Conecte-se uma vez para baixar suas fichas. Depois elas abrem sem internet." : erro.message }),
      el("button", { type: "button", class: "btn btn-acao", texto: "Tentar de novo", onclick: tentar }),
    ),
  );
}
