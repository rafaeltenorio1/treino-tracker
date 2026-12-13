// Movimento do exercício e os músculos que ele trabalha.
import { cena } from "../../componentes/figura.js";
import { el } from "../../dom.js";
import { lista } from "../../formatos.js";
import { MUSCULOS } from "../../treino/nomes.js";

export function vistaComoFazer(exercicio) {
  return (folha) => {
    const { elemento, animada, tocar } = cena(exercicio);
    let tocando = animada && !document.documentElement.hasAttribute("data-calmo");
    const pausar = el("button", { type: "button", class: "btn" });
    function atualizar() {
      tocar(tocando);
      pausar.textContent = tocando ? "Pausar" : "Ver movimento";
    }
    pausar.addEventListener("click", () => {
      tocando = !tocando;
      atualizar();
    });
    // Depois de a folha pôr a figura na página: o movimento para quando ela sai.
    queueMicrotask(atualizar);

    const nomes = (principal) => lista(exercicio.musculos.filter((m) => m.principal === principal).map((m) => MUSCULOS[m.musculo]));
    const ajudam = nomes(false);
    return {
      titulo: exercicio.nome,
      centro: true,
      corpo: [
        elemento,
        el("dl", { class: "musculos" }, el("dt", { texto: "Principal" }), el("dd", { texto: nomes(true) }), ajudam && [el("dt", { texto: "Também trabalha" }), el("dd", { texto: ajudam })]),
      ],
      pe: el("div", { class: animada ? "dupla" : "" }, animada && pausar, el("button", { type: "button", class: "btn btn-acao", texto: "Voltar", onclick: () => folha.voltar() })),
      aoSair: () => tocar(false),
    };
  };
}
