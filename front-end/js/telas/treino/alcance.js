// Mudou a lista no meio do treino: vale só hoje ou também nos próximos (muda a ficha)?
import { el } from "../../dom.js";
import { podeMudarAFicha } from "../../treino/registro.js";

/** aoEscolher(nosProximos). Fechar a folha sem tocar em nenhum dos dois não muda nada. */
export function botoesDeAlcance(aoEscolher) {
  const botao = (texto, classe, nosProximos) => el("button", { type: "button", class: classe, texto, onclick: () => aoEscolher(nosProximos) });
  return el("div", { class: "alcance" }, botao("Só hoje", "btn btn-acao", false), podeMudarAFicha() && botao("Nos próximos também", "btn", true));
}

export function vistaAlcance({ titulo, texto, aoEscolher }) {
  return (folha) => ({
    titulo,
    centro: true,
    corpo: el("p", { class: "folha-ajuda", texto: [texto, podeMudarAFicha() && "“Nos próximos também” muda a sua ficha."].filter(Boolean).join(" ") }),
    pe: botoesDeAlcance((nosProximos) => folha.fechar(() => aoEscolher(nosProximos))),
  });
}
