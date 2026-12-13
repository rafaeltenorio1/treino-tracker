// Menu suspenso: um cartão que desce do botão. Como nas folhas, o botão voltar do Android fecha.
import { el, icone } from "../dom.js";

const DURACAO = 220;
const CURVA = "cubic-bezier(0.22, 0.9, 0.3, 1)"; // a mesma de --suave
const FECHADO = { opacity: 0, transform: "scale(0.86) translateY(-10px)" };
const MARGEM = 8;

let aberto = null; // { sair, depois }

addEventListener("popstate", () => aberto?.sair());
addEventListener("sessao-expirada", () => aberto?.sumir());

/** opcoes: [{ icone, texto, detalhe, acao }]. acao() roda com o menu já fora da tela. */
export function abrirMenu(botao, rotulo, opcoes) {
  if (aberto) return;
  let escolha = null;
  let saindo = false;

  const menu = el(
    "dialog",
    { class: "menu", "aria-label": rotulo },
    el(
      "div",
      { role: "menu", "aria-label": rotulo },
      opcoes.filter(Boolean).map((opcao) =>
        el("button", { type: "button", role: "menuitem", onclick: () => fechar(opcao.acao) }, icone(opcao.icone), opcao.texto, opcao.detalhe && el("small", { texto: opcao.detalhe })),
      ),
    ),
  );
  const animar = (quadros, opcoes) =>
    menu.animate(quadros, { duration: document.documentElement.hasAttribute("data-calmo") ? 1 : DURACAO, easing: CURVA, ...opcoes }).finished.catch(() => {});

  function fechar(acao = null) {
    if (saindo) return; // dois toques rápidos voltariam o histórico duas vezes
    saindo = true;
    escolha = acao;
    history.back();
  }

  function sumir() {
    aberto = null;
    menu.close();
    menu.remove();
    botao.setAttribute("aria-expanded", "false");
  }

  async function sair() {
    menu.classList.add("saindo");
    saindo = true;
    await animar([FECHADO], { duration: 130, fill: "forwards" });
    if (!menu.isConnected) return;
    sumir();
    botao.focus({ preventScroll: true });
    escolha?.();
  }

  menu.addEventListener("cancel", (evento) => {
    evento.preventDefault();
    fechar();
  });
  menu.addEventListener("click", (evento) => evento.target === menu && fechar());
  menu.addEventListener("keydown", (evento) => {
    const itens = [...menu.querySelectorAll("button")];
    const atual = itens.indexOf(document.activeElement);
    const destino = { ArrowDown: atual + 1, ArrowUp: atual - 1, Home: 0, End: -1 }[evento.key];
    if (evento.key === "Tab") fechar();
    else if (destino !== undefined) itens.at(destino % itens.length).focus();
    else return;
    evento.preventDefault();
  });

  const { bottom, right } = botao.getBoundingClientRect();
  menu.style.top = `${bottom + MARGEM}px`;
  menu.style.right = `${document.documentElement.clientWidth - right}px`;
  document.body.append(menu);
  aberto = { sair, sumir };
  history.pushState({ menu: true }, "");
  botao.setAttribute("aria-expanded", "true");
  menu.showModal();
  animar([FECHADO, {}]);
}
