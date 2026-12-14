export const MUSCULOS = {
  peitoral: "peitoral",
  dorsais: "dorsais",
  trapezio: "trapézio",
  lombar: "lombar",
  deltoide_anterior: "ombro (frente)",
  deltoide_lateral: "ombro (lado)",
  deltoide_posterior: "ombro (trás)",
  biceps: "bíceps",
  triceps: "tríceps",
  antebraco: "antebraço",
  abdomen: "abdômen",
  obliquos: "oblíquos",
  gluteos: "glúteos",
  quadriceps: "quadríceps",
  posteriores_coxa: "posteriores da coxa",
  adutores: "adutores",
  abdutores: "abdutores",
  panturrilhas: "panturrilhas",
};

/** Como a pessoa procura: alguns grupos juntam mais de um músculo. O primeiro é o mais comum. */
export const GRUPOS = [
  { nome: "Peito", musculos: ["peitoral"] },
  { nome: "Costas", musculos: ["dorsais", "trapezio", "lombar"] },
  { nome: "Ombros", musculos: ["deltoide_lateral", "deltoide_anterior", "deltoide_posterior"] },
  { nome: "Bíceps", musculos: ["biceps"] },
  { nome: "Tríceps", musculos: ["triceps"] },
  { nome: "Antebraço", musculos: ["antebraco"] },
  { nome: "Abdômen", musculos: ["abdomen", "obliquos"] },
  { nome: "Quadríceps", musculos: ["quadriceps"] },
  { nome: "Posteriores", musculos: ["posteriores_coxa"] },
  { nome: "Glúteos", musculos: ["gluteos", "abdutores"] },
  { nome: "Adutores", musculos: ["adutores"] },
  { nome: "Panturrilhas", musculos: ["panturrilhas"] },
];

export const EQUIPAMENTOS = {
  barra: "Barra",
  halter: "Halter",
  maquina: "Máquina",
  polia: "Polia",
  peso_corporal: "Peso do corpo",
  kettlebell: "Kettlebell",
  elastico: "Elástico",
  outro: "Outro",
};

/** A série normal não leva marca na tela; as outras, uma letra. */
export const TIPOS_DE_SERIE = {
  normal: { letra: "", nome: "Série normal" },
  aquecimento: { letra: "A", nome: "Aquecimento" },
  dropset: { letra: "D", nome: "Drop-set" },
  ate_falha: { letra: "F", nome: "Até a falha" },
  rest_pause: { letra: "P", nome: "Rest-pause" },
};
