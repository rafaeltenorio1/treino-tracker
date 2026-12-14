// A sequência de semanas: o número e uma chama que queima o tempo todo. São três camadas, cada
// uma mudando de forma no seu ritmo, e faíscas. Com as semanas, vêm mais chamas e outras cores.
// Com animações reduzidas, elas ficam paradas.
import { el, svg } from "../dom.js";

const FORMAS = {
  fora: [
    "M20 46C9 46 4 38 4 30C4 22 10 18 12 10C16 13 17 17 17 20C20 15 21 8 19 2C28 7 36 17 36 29C36 39 30 46 20 46Z",
    "M20 46C9 46 4 38 4 30C4 23 7 20 8 13C13 15 16 18 17 22C22 17 24 11 24 4C31 10 36 18 36 29C36 39 30 46 20 46Z",
    "M20 46C9 46 4 38 4 30C4 21 12 17 15 8C18 12 18 17 17 20C19 14 18 7 14 1C27 5 37 17 36 29C36 39 30 46 20 46Z",
  ],
  meio: [
    "M20 46C12 46 9 40 9 34C9 28 14 25 15 19C18 22 19 25 20 27C23 24 24 20 23 15C29 20 31 28 31 34C31 41 27 46 20 46Z",
    "M20 46C12 46 9 40 9 34C9 29 12 26 12 21C16 23 18 26 20 29C24 25 26 22 26 17C30 22 31 28 31 34C31 41 27 46 20 46Z",
    "M20 46C12 46 9 40 9 34C9 27 15 24 17 17C19 21 19 24 20 27C22 23 22 18 20 13C28 18 31 28 31 34C31 41 27 46 20 46Z",
  ],
  dentro: [
    "M20 46C15 46 13.5 42 13.5 38.5C13.5 34 18 32 19.5 27C23 31 26.5 34 26.5 39C26.5 43 24.5 46 20 46Z",
    "M20 46C15 46 13.5 42 13.5 38.5C13.5 35 16 33 17 29C22 31 26.5 35 26.5 39C26.5 43 24.5 46 20 46Z",
    "M20 46C15 46 13.5 42 13.5 38.5C13.5 33 20 31 22 25C24 30 26.5 34 26.5 39C26.5 43 24.5 46 20 46Z",
  ],
};
// [camada, ordem das formas, duração de uma volta]
const CAMADAS = [
  ["fora", [0, 1, 0, 2, 0], "1.5s"],
  ["meio", [0, 2, 1, 0], "1.05s"],
  ["dentro", [0, 1, 2, 1, 0], "0.95s"],
];
// [posição, raio, duração, em que segundo da volta começa]
const FAISCAS = [
  [13, 1.3, "1.5s", 0],
  [25, 1.6, "1.9s", 0.7],
  [20, 1, "1.3s", 0.4],
];

const animar = (attributeName, valores, dur, extra) => svg("animate", { attributeName, values: valores.join(";"), dur, repeatCount: "indefinite", ...extra });

/** As formas se encaixam com aceleração suave, e não em linha reta. */
function suave(passos) {
  return { calcMode: "spline", keyTimes: Array.from({ length: passos + 1 }, (_, i) => (i / passos).toFixed(3)).join(";"), keySplines: Array(passos).fill(".4 0 .6 1").join(";") };
}

/** adianto: cada chama começa num ponto diferente da volta, para não queimarem iguais. */
function chama(adianto = 0, comFaiscas = true) {
  const parada = document.documentElement.hasAttribute("data-calmo");
  const antes = (segundos) => ({ begin: `${-segundos}s` });
  return svg(
    "svg",
    { class: "chama", viewBox: "0 0 40 48" },
    !parada && comFaiscas && FAISCAS.map(([x, r, dur, comeco]) => svg("circle", { class: "faisca-fogo", cx: x, cy: 14, r, opacity: 0 }, animar("cy", [20, -8], dur, antes(comeco + adianto)), animar("cx", [x, x + 3, x - 2], dur, antes(comeco + adianto)), animar("opacity", [0, 1, 0], dur, antes(comeco + adianto)))),
    CAMADAS.map(([nome, ordem, dur]) => svg("path", { class: `fogo-${nome}`, d: FORMAS[nome][0] }, !parada && animar("d", ordem.map((i) => FORMAS[nome][i]), dur, { ...suave(ordem.length - 1), ...antes(adianto) }))),
  );
}

// A cada volta a chama troca de cor (data-fogo em css/tokens.css) e recomeça sozinha.
const VOLTA = 30;
const CORES = 5;
const MAXIMO_DE_CHAMAS = 5;

/** Quantas chamas e de que cor. 0 a 5 semanas: uma; 24 a 29: cinco; 30: uma, da cor seguinte. */
function nivel(semanas) {
  const naVolta = semanas % VOLTA;
  return { cor: Math.floor(semanas / VOLTA) % CORES, chamas: 1 + Math.floor((naVolta * MAXIMO_DE_CHAMAS) / VOLTA), faltam: VOLTA - naVolta };
}

/** Semanas que faltam para a chama mudar de cor. */
export const paraMudarDeCor = (semanas) => nivel(semanas).faltam;

/** O número com a chama ao lado; com mais de uma, elas sobem por trás dele. Zerada, fica só o contorno. */
export function desenharFogo(semanas) {
  const numero = el("strong", { texto: semanas });
  if (!semanas) return el("span", { class: "fogo-desenho" }, numero, svg("svg", { class: "chama apagada", viewBox: "0 0 40 48" }, svg("path", { d: FORMAS.fora[0] })));
  const { cor, chamas } = nivel(semanas);
  if (chamas === 1) return el("span", { class: "fogo-desenho", "data-fogo": cor }, numero, chama());
  const fileira = Array.from({ length: chamas }, (_, i) => chama(i * 0.47, i % 2 === 0));
  return el("span", { class: "fogo-desenho varias", "data-fogo": cor }, el("span", { class: "fileira" }, fileira), numero);
}

/** Botão com a sequência. */
export const fogo = (semanas, aoTocar) =>
  el("button", { type: "button", class: "fogo", "aria-label": `${semanas} ${semanas === 1 ? "semana seguida" : "semanas seguidas"}: ver detalhes`, onclick: aoTocar }, desenharFogo(semanas));
