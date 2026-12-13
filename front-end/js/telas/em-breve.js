// Ocupa as abas que ainda não foram construídas. Some quando a última tela ficar pronta.
import { el } from "../dom.js";

export function montar(raiz) {
  raiz.append(
    el("div", { class: "vazio" }, el("h1", { texto: document.title.split(" | ")[0] }), el("p", { texto: "Esta tela ainda está sendo construída." })),
  );
}
