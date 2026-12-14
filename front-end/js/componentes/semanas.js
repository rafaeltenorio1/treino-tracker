// As últimas semanas no alto do Progresso, em dois desenhos à escolha da pessoa: anilhas numa
// barra ou anéis soltos. Cada pedaço é um treino programado.
import { el, svg } from "../dom.js";

const CHAVE = "semanas"; // preferência do aparelho: "barra" ou "anilhas"
export const QUANTAS = 6; // com mais, as datas encostam no celular

export function desenhoDasSemanas() {
  try {
    return localStorage.getItem(CHAVE) === "anilhas" ? "anilhas" : "barra";
  } catch {
    return "barra";
  }
}

export function escolherDesenho(opcao) {
  try {
    localStorage.setItem(CHAVE, opcao);
  } catch {
    // Navegação privada: a escolha não é lembrada.
  }
}

/** "2026-12-07" vira "7/12". */
const data = ({ inicio }) => inicio.slice(5).split("-").reverse().map(Number).join("/");
const atual = (semanas, i) => i === semanas.length - 1;
const legenda = (semanas, i) => (atual(semanas, i) ? "agora" : data(semanas[i]));

function falada(semana, i, semanas) {
  const quando = atual(semanas, i) ? "Esta semana" : `Semana de ${data(semana)}`;
  if (!semana.programados) return `${quando}: nada programado`;
  return `${quando}: ${semana.cumpridos} de ${semana.programados} treinos`;
}

// A ponta direita de uma barra: a pegada entra pela esquerda da tela, depois a trava e a manga
// com as anilhas.
const LARGURA = 375;
const ALTURA = 92;
const EIXO = 37;
const INICIO = 66;
const FIM = 357;
const SOBRA = 2000; // em tela larga, a pegada continua até a borda (o CSS deixa aparecer)
const ANILHA = { largura: 24, altura: 68 };

function anilhaNaBarra({ cumpridos, programados }, meio) {
  const x = meio - ANILHA.largura / 2;
  const topo = EIXO - ANILHA.altura / 2;
  if (!programados) return [];
  if (cumpridos === programados) return [svg("rect", { x, y: topo, width: ANILHA.largura, height: ANILHA.altura, rx: 6, class: "placa" })];
  const vao = programados > 7 ? 1.5 : 3;
  const pedaco = (ANILHA.altura - (programados - 1) * vao) / programados;
  // Enche de baixo para cima.
  return Array.from({ length: programados }, (_, k) => svg("rect", { x, y: topo + k * (pedaco + vao), width: ANILHA.largura, height: pedaco, rx: Math.min(4.5, pedaco / 2), class: programados - k <= cumpridos ? "placa" : "placa vazia" }));
}

function barra(semanas, comDatas) {
  const passo = (FIM - 12 - INICIO) / semanas.length;
  const meio = (i) => INICIO + passo * (i + 0.5);
  return svg(
    "svg",
    { class: "barra-semanas", viewBox: `0 0 ${LARGURA} ${comDatas ? ALTURA : EIXO * 2}`, "aria-hidden": "true" },
    svg("rect", { x: -SOBRA, y: EIXO - 3, width: SOBRA + INICIO - 12, height: 6, class: "aco" }),
    svg("path", { class: "recartilha", d: [6, 14, 22, 30, 38].map((x) => `M${x} ${EIXO - 3}v6`).join("") }),
    svg("rect", { x: INICIO - 14, y: EIXO - 6.5, width: FIM - INICIO + 14, height: 13, rx: 3, class: "aco" }),
    svg("rect", { x: INICIO - 18, y: EIXO - 14, width: 10, height: 28, rx: 3.5, class: "trava" }),
    svg("rect", { x: FIM - 4, y: EIXO - 8, width: 6, height: 16, rx: 2.5, class: "trava" }),
    semanas.flatMap((semana, i) => anilhaNaBarra(semana, meio(i))),
    comDatas && semanas.map((_, i) => svg("text", { x: meio(i), y: ALTURA - 3, "text-anchor": "middle", class: atual(semanas, i) && "agora" }, legenda(semanas, i))),
  );
}

const RAIO = 15;
const LADO = 38;

function anel({ cumpridos, programados }) {
  const meio = LADO / 2;
  const volta = 2 * Math.PI * RAIO;
  const pedaco = volta / (programados || 1);
  const folga = programados < 2 ? 0 : programados > 7 ? 2 : 4;
  const arco = (_, i) =>
    svg("circle", { cx: meio, cy: meio, r: RAIO, class: i < cumpridos ? "arco" : "arco vazio", "stroke-dasharray": `${pedaco - folga} ${volta - pedaco + folga}`, transform: `rotate(${-90 + ((i * pedaco + folga / 2) / volta) * 360} ${meio} ${meio})` });
  return svg("svg", { viewBox: `0 0 ${LADO} ${LADO}` }, programados ? Array.from({ length: programados }, arco) : svg("path", { d: `M${meio - 5} ${meio}h10`, class: "traco" }));
}

const aneis = (semanas, comDatas) => el("div", { class: "aneis-semanas", "aria-hidden": "true" }, semanas.map((semana, i) => el("div", { class: atual(semanas, i) && "agora" }, anel(semana), comDatas && el("small", { texto: legenda(semanas, i) }))));

/** semanas: as de GET /historico/semanas, da mais antiga até a atual. */
export function desenharSemanas(semanas) {
  return el("div", { class: "semanas", role: "img", "aria-label": semanas.map(falada).join("; ") }, (desenhoDasSemanas() === "barra" ? barra : aneis)(semanas, true));
}

const EXEMPLO = [4, 2, 4, 4, 4, 2].map((cumpridos) => ({ cumpridos, programados: 4 }));
/** Para a escolha em Perfil. */
export const amostraDeSemanas = (desenho) => el("span", { class: "amostra-semanas" }, (desenho === "barra" ? barra : aneis)(EXEMPLO, false));
