// Barra inferior e, acima dela, o botão principal da tela. Ao rolar para baixo a barra se
// recolhe, e o símbolo da aba vai para o canto esquerdo, ao lado do botão se houver. Ela volta
// no topo da lista (se a tela quiser) ou tocando no símbolo.
import { el, icone } from "../dom.js";

const ROLAGEM_PARA_RECOLHER = 8;

/** Leva uma lista ao começo, deslizando (ou direto, com as animações reduzidas). */
export const subirAoTopo = (lista) => lista.scrollTo({ top: 0, behavior: document.documentElement.hasAttribute("data-calmo") ? "auto" : "smooth" });

export function criarRodape(abas, atual) {
  const nav = el(
    "nav",
    { class: "nav", "aria-label": "Principal" },
    el(
      "ul",
      {},
      abas.map((aba) =>
        el("li", {}, el("a", { href: `#${aba.caminho}`, "aria-current": aba.caminho === atual && "page" }, icone(aba.icone), el("span", { texto: aba.titulo }))),
      ),
    ),
  );
  const simbolo = el("button", { type: "button", class: "simbolo", "aria-label": "Mostrar o menu", onclick: () => aoTocar() }, icone(abas.find((aba) => aba.caminho === atual)?.icone ?? "treino"));
  let aoTocar = () => recolher(false);
  const acao = el("div", { class: "rodape-acao" });
  const elemento = el("div", { class: "rodape" }, nav);

  let fixo = false;
  function recolher(sim) {
    if (sim && fixo) return;
    if (elemento.classList.contains("recolhido") === sim) return;
    elemento.classList.toggle("recolhido", sim);
    nav.inert = sim;
    simbolo.inert = !sim;
    if (!sim && document.activeElement === simbolo) nav.querySelector("[aria-current]").focus({ preventScroll: true });
  }

  /** Mede de onde o símbolo sai (o ícone da aba na barra) e a altura reservada na lista. */
  function medir() {
    if (!elemento.isConnected) return;
    document.documentElement.style.setProperty("--rodape", `${elemento.offsetHeight}px`);
    if (!acao.isConnected) return;
    elemento.style.setProperty("--nav", `${nav.offsetHeight}px`);
    const base = elemento.getBoundingClientRect();
    const destino = nav.querySelector("[aria-current] .ic").getBoundingClientRect();
    // offset*, e não getBoundingClientRect: o símbolo pode estar deslocado pela animação.
    const x = destino.left + destino.width / 2 - base.left - (acao.offsetLeft + simbolo.offsetLeft + simbolo.offsetWidth / 2);
    const deslocado = new DOMMatrix(getComputedStyle(elemento).transform).m42;
    const y = destino.top + destino.height / 2 - base.top - (acao.offsetTop + simbolo.offsetTop + simbolo.offsetHeight / 2);
    if (deslocado || elemento.classList.contains("recolhido")) return; // só mede parado no lugar
    elemento.style.setProperty("--dx", `${x}px`);
    elemento.style.setProperty("--dy", `${y}px`);
  }
  new ResizeObserver(medir).observe(elemento);

  return {
    elemento,
    /** Só o símbolo, sem botão. Tocar nele leva a lista de volta ao topo. */
    soSimbolo(voltarAoTopo) {
      aoTocar = voltarAoTopo;
      simbolo.setAttribute("aria-label", "Voltar ao topo");
      acao.classList.add("so-simbolo");
      this.definirAcao("");
    },
    /** Conteúdo do botão principal, ou null para ficar só a barra. */
    definirAcao(no) {
      if (no !== null) {
        acao.replaceChildren(simbolo, no);
        simbolo.inert = !elemento.classList.contains("recolhido");
        if (!acao.isConnected) elemento.prepend(acao);
      } else {
        acao.remove();
        recolher(false);
      }
      medir();
      // Só depois da primeira medida: senão a tela abriria com o símbolo voando até o lugar.
      requestAnimationFrame(() => requestAnimationFrame(() => elemento.classList.add("viva")));
    },
    /** Liga o recolhimento à rolagem de uma lista. Com `voltaNoTopo` falso, chegar ao topo não traz a barra. */
    acompanhar(rolagem, { voltaNoTopo = true } = {}) {
      let anterior = 0;
      rolagem.addEventListener(
        "scroll",
        () => {
          if (rolagem.inert) return; // o embalo de uma lista que já ficou por baixo de outra
          // O iPhone passa dos limites ao quicar: sem isto, o quique pareceria uma rolagem.
          const y = Math.max(0, Math.min(rolagem.scrollTop, rolagem.scrollHeight - rolagem.clientHeight));
          if (y <= 2) voltaNoTopo && recolher(false);
          else if (acao.isConnected && y - anterior > ROLAGEM_PARA_RECOLHER) recolher(true);
          if (Math.abs(y - anterior) > ROLAGEM_PARA_RECOLHER || y <= 2) anterior = y;
        },
        { passive: true },
      );
    },
    recolher,
    /** Fixa: a barra não se recolhe ao rolar. */
    fixar(sim) {
      fixo = sim;
      if (sim) recolher(false);
    },
  };
}
