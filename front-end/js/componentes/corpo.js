// Corpo de frente e de costas com os músculos da ficha em destaque. Cada figura é meia
// silhueta, montada pelos próprios músculos e espelhada.
import { svg } from "../dom.js";
import { lista } from "../formatos.js";
import { MUSCULOS } from "../treino/nomes.js";

const OMBRO = "M16 31Q27 31 28 44 24 48 20 45 19 37 12 33z";
const BRACO = "M21 48Q28 46 29 50 31 60 28 68 23 68 22 64z";
const ANTEBRACO = "M23 71H29Q33 80 30 96H26Q22 82 23 71z";
const CANELA = "M7 146H17Q20 160 14 186H8Q5 160 7 146z";

// [músculos que acendem a região, desenho]
const FRENTE = [
  [["deltoide_anterior", "deltoide_lateral"], OMBRO],
  [["peitoral"], "M1 34H13Q19 38 19 46 14 55 1 52z"],
  [["biceps"], BRACO],
  [["antebraco"], ANTEBRACO],
  [["abdomen"], "M1 55H9V88L1 94z"],
  [["obliquos"], "M11 55L18 50Q17 65 17 72L19 85 11 89z"],
  [["quadriceps"], "M1.5 98L19 89Q25 110 17 142H7Q2 120 1.5 98z"],
  [["adutores"], "M1.5 98L8 95Q9 112 6 128 2 114 1.5 98z"],
  [[], CANELA],
];
const COSTAS = [
  [["trapezio"], "M0 24L5 24 15 31 0 55z"],
  [["deltoide_posterior", "deltoide_lateral"], OMBRO],
  [["dorsais"], "M2 57L14 36 19 46Q18 62 14 71L2 79z"],
  [["triceps"], BRACO],
  [["antebraco"], ANTEBRACO],
  [["lombar"], "M1 82L14 74 17 85 1 92z"],
  [["gluteos", "abdutores"], "M1 95L18 88Q24 102 18 111L1 110z"],
  [["posteriores_coxa"], "M2 114L19 114Q20 130 16 143H7Q2 130 2 114z"],
  [["panturrilhas"], CANELA],
];
// Cabeça, pescoço, pés e mãos.
const FIXOS = "M0 20H5V24L15 31 0 32zM0 1.5A7.5 9.5 0 0 1 0 20.5zM7 189H14L18 196H7zM26 98h5l1 8-3 4-3-4z";

// Onde recortar o corpo para mostrar um músculo de perto: [é de costas, altura do topo].
const RECORTE = {
  peitoral: [false, 20],
  deltoide_anterior: [false, 14],
  deltoide_lateral: [false, 14],
  biceps: [false, 28],
  antebraco: [false, 50],
  abdomen: [false, 42],
  obliquos: [false, 42],
  quadriceps: [false, 90],
  adutores: [false, 84],
  trapezio: [true, 10],
  deltoide_posterior: [true, 14],
  dorsais: [true, 26],
  triceps: [true, 28],
  lombar: [true, 50],
  gluteos: [true, 70],
  abdutores: [true, 70],
  posteriores_coxa: [true, 98],
  panturrilhas: [true, 130],
};
const LADO = 66;

function metade(regioes, principais, secundarios) {
  const classe = (musculos) => (musculos.some((m) => principais.has(m)) ? "principal" : musculos.some((m) => secundarios.has(m)) ? "secundario" : null);
  return [svg("path", { d: FIXOS }), ...regioes.map(([musculos, d]) => svg("path", { d, class: classe(musculos) }))];
}

function destaques(musculos) {
  const principais = new Set(musculos.filter((m) => m.principal).map((m) => m.musculo));
  const secundarios = new Set(musculos.filter((m) => !m.principal).map((m) => m.musculo));
  return { principais, secundarios };
}

function figura(regioes, x, { principais, secundarios }) {
  return svg(
    "g",
    { transform: `translate(${x} 2)` },
    svg("g", {}, metade(regioes, principais, secundarios)),
    svg("g", { transform: "scale(-1 1)" }, metade(regioes, principais, secundarios)),
  );
}

export function corpo(itens, rotulo = "Músculos da ficha") {
  const acesos = destaques(itens.flatMap((item) => item.exercicio.musculos));
  return svg(
    "svg",
    { class: "corpo", viewBox: "0 0 140 200", role: "img", "aria-label": `${rotulo}: ${lista([...acesos.principais].map((m) => MUSCULOS[m])) || "nenhum"}` },
    figura(FRENTE, 34, acesos),
    figura(COSTAS, 106, acesos),
  );
}

/** Selo com a parte do corpo que o exercício trabalha, ou null se ele não tem músculo principal. */
export function seloDoMusculo({ musculos }) {
  const principal = musculos.find((m) => m.principal)?.musculo;
  if (!principal) return null;
  const [costas, topo] = RECORTE[principal];
  return svg(
    "svg",
    { class: "selo-musculo", viewBox: `${-LADO / 2} ${topo} ${LADO} ${LADO}`, role: "img", "aria-label": MUSCULOS[principal] },
    figura(costas ? COSTAS : FRENTE, 0, destaques(musculos)),
  );
}
