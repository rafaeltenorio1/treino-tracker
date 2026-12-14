// A aba que sobe da parte de baixo. Abrir outra de dentro dela põe a nova na frente, e a de trás
// escurece. Cada folha é uma entrada no histórico: o botão voltar do Android fecha a da frente.
import { el } from "../dom.js";

const ARRASTE_PARA_FECHAR = 70;
const DURACAO = 320;
const CURVA = "cubic-bezier(0.32, 0.72, 0, 1)"; // a mesma de --folha em css/treino.css

const pilha = []; // as folhas abertas, a da frente por último
let pedido = null; // { todas, depois }: já pediu para fechar e espera o histórico voltar

function pedirFechamento(todas, depois) {
  if (pedido || !pilha.length) return; // dois toques rápidos voltariam o histórico duas vezes
  pedido = { todas, depois };
  history.go(todas ? -pilha.length : -1);
}

addEventListener("popstate", () => {
  const { todas = false, depois = null } = pedido ?? {};
  pedido = null;
  if (!pilha.length) return;
  const saem = todas ? pilha.splice(0) : [pilha.pop()];
  Promise.all(saem.map((folha) => folha.sair())).then(() => depois?.());
  pilha.at(-1)?.redesenhar(); // o que mudou na da frente aparece na de trás
});

// A tela vai para o login: as folhas não podem ficar por cima.
addEventListener("sessao-expirada", () => {
  for (const folha of pilha.splice(0)) folha.sumir();
  pedido = null;
});

/** Redesenha as folhas que mostram dados que mudam (vista com viva: true). */
export function atualizarFolhas() {
  for (const folha of pilha) folha.atualizar();
}

/** A alça fecha com um toque ou puxando para baixo. alvo: o que desce com o dedo. */
export function puxarParaFechar(alca, alvo, fechar) {
  let arraste = null;
  let puxou = false;
  alca.addEventListener("click", () => !puxou && fechar());
  alca.addEventListener("pointerdown", (evento) => {
    arraste = { y: evento.clientY, d: 0 };
    puxou = false;
    alvo.classList.add("puxando");
    alca.setPointerCapture(evento.pointerId);
  });
  alca.addEventListener("pointermove", (evento) => {
    if (!arraste) return;
    arraste.d = Math.max(0, evento.clientY - arraste.y);
    if (arraste.d > 4) puxou = true;
    alvo.style.transform = `translateY(${arraste.d}px)`;
  });
  function soltar() {
    if (!arraste) return;
    alvo.classList.remove("puxando");
    if (arraste.d > ARRASTE_PARA_FECHAR) fechar();
    else alvo.style.transform = "";
    arraste = null;
  }
  alca.addEventListener("pointerup", soltar);
  alca.addEventListener("pointercancel", soltar);
}

/**
 * vista: função (folha) => { titulo, sub, centro, topo, antes, corpo, pe, classe, viva, aoSair }.
 *   topo: elemento ao lado do título. centro: título no meio. antes: fica parado acima do corpo.
 *   classe: "cheia" (quase a tela toda) ou "alta" (altura fixa, para listas que mudam de tamanho).
 *   aoSair(fica): ao fechar; fica = true quando a folha só vai ser redesenhada.
 * folha: { abrir(vista), voltar(depois), fechar(depois), redesenhar(), naFrente() }. voltar fecha só a da
 *   frente; fechar, todas. depois() roda com elas já fora da tela.
 */
export function abrirFolha(vista) {
  if (pedido) return;
  const origem = document.activeElement;
  const idTitulo = `folha-titulo-${pilha.length}`;
  let atual = {};

  const alca = el("button", { type: "button", class: "folha-alca", "aria-label": "Fechar" });
  const conteudo = el("div", { class: "folha-conteudo" });
  const dialogo = el("dialog", { class: "folha", "aria-labelledby": idTitulo }, alca, conteudo);

  function redesenhar() {
    const rolagem = conteudo.querySelector(".folha-corpo")?.scrollTop ?? 0;
    const foco = conteudo.contains(document.activeElement) ? document.activeElement.dataset.chave : null;
    atual.aoSair?.(true);
    atual = vista(controle);
    const { titulo, sub, centro, topo, antes, corpo, pe, classe } = atual;
    dialogo.className = `folha ${classe ?? ""}`;
    conteudo.replaceChildren(
      ...[
        el(
          "header",
          { class: centro ? "folha-topo centro" : "folha-topo" },
          topo,
          el("div", {}, el("h2", { id: idTitulo, tabindex: "-1", texto: titulo }), sub && el("p", { texto: sub })),
        ),
        antes,
        el("div", { class: "folha-corpo" }, corpo),
        pe && el("div", { class: "folha-pe" }, pe),
      ].filter(Boolean),
    );
    conteudo.querySelector(".folha-corpo").scrollTop = rolagem;
    if (foco) focar(foco);
  }
  const focar = (chave) => conteudo.querySelector(`[data-chave="${chave}"]`)?.focus({ preventScroll: true });

  async function sair() {
    atual.aoSair?.(false);
    dialogo.classList.add("saindo");
    const duration = document.documentElement.hasAttribute("data-calmo") ? 1 : DURACAO;
    await dialogo.animate([{ transform: "translateY(100%)" }], { duration, easing: CURVA, fill: "forwards" }).finished.catch(() => {});
    const avisos = dialogo.querySelector(".avisos");
    if (avisos) document.body.append(avisos);
    dialogo.close();
    dialogo.remove();
    // A folha de trás foi redesenhada: o botão de onde saiu é outro, com a mesma chave.
    if (origem?.isConnected) origem.focus({ preventScroll: true });
    else if (origem?.dataset?.chave) pilha.at(-1)?.focar(origem.dataset.chave);
  }

  const controle = {
    abrir: abrirFolha,
    voltar: (depois) => pedirFechamento(false, depois),
    fechar: (depois) => pedirFechamento(true, depois),
    redesenhar,
    naFrente: () => !pedido && pilha.at(-1) === folha,
  };
  const folha = {
    sair,
    focar,
    redesenhar,
    atualizar: () => atual.viva && redesenhar(),
    sumir() {
      atual.aoSair?.(true); // sem sessão, não há onde salvar
      dialogo.remove();
    },
  };

  dialogo.addEventListener("cancel", (evento) => {
    evento.preventDefault(); // Esc: passa pelo mesmo caminho, com a animação
    controle.voltar();
  });
  dialogo.addEventListener("click", (evento) => evento.target === dialogo && controle.voltar());

  puxarParaFechar(alca, dialogo, () => controle.voltar());

  document.body.append(dialogo);
  redesenhar();
  pilha.push(folha);
  history.pushState({ folha: true }, "");
  dialogo.showModal();
  conteudo.querySelector("h2").focus({ preventScroll: true });
}
