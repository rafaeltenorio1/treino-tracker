import { el, icone } from "./dom.js";

// Já nasce na página, vazia: o leitor de tela só anuncia mudanças numa região que ele conhece.
const regiao = el("div", { class: "avisos", role: "status" });
document.body.append(regiao);

/** Aviso flutuante. Com duracao null, fica até a pessoa agir ou fechar. */
export function avisar(texto, { acao = null, duracao = 6000 } = {}) {
  const caixa = el(
    "div",
    { class: "aviso" },
    el("span", { texto }),
    acao &&
      el("button", {
        type: "button",
        texto: acao.texto,
        onclick: () => {
          caixa.remove();
          acao.executar();
        },
      }),
    el("button", { type: "button", "aria-label": "Fechar aviso", onclick: () => caixa.remove() }, icone("fechar")),
  );
  regiao.replaceChildren(caixa);
  if (duracao) setTimeout(() => caixa.remove(), duracao);
}
