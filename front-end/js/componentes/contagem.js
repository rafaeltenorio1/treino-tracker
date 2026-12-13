// Contagem regressiva: o número e a barra que esvazia. Para sozinha quando sai da página.
import { el } from "../dom.js";
import { tempo } from "../formatos.js";

const falta = ({ fim }) => Math.max(0, Math.ceil((fim - Date.now()) / 1000));

/** Só o número, que se atualiza. */
export function relogio(contagem) {
  const no = el("span", { class: "relogio", role: "timer", "aria-live": "off", texto: tempo(falta(contagem)) });
  acompanhar(no, () => (no.textContent = tempo(falta(contagem))));
  return no;
}

export function barraDeTempo(contagem) {
  const cheia = el("span");
  const mostrar = () => (cheia.style.transform = `scaleX(${Math.max(0, Math.min(1, (contagem.fim - Date.now()) / (contagem.fim - contagem.inicio)))})`);
  mostrar();
  const no = el("div", { class: "barra-tempo", "aria-hidden": "true" }, cheia);
  acompanhar(no, mostrar);
  return no;
}

/** Tempo desde o começo do treino: "12:05" ou "1:02:05". */
export function decorrido(inicio) {
  const texto = () => {
    const segundos = Math.max(0, Math.floor((Date.now() - Date.parse(inicio)) / 1000));
    const horas = Math.floor(segundos / 3600);
    return horas ? `${horas}:${tempo(segundos % 3600).padStart(5, "0")}` : tempo(segundos);
  };
  const no = el("strong", { texto: texto() });
  acompanhar(no, () => (no.textContent = texto()));
  return no;
}

function acompanhar(no, atualizar) {
  const relogio = setInterval(() => (no.isConnected ? atualizar() : clearInterval(relogio)), 250);
}
