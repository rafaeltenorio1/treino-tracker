// Gráficos do Progresso: a linha grande, em que se desliza o dedo para ler cada treino, e a
// pequena, da lista de exercícios. Uma medida por vez, num eixo só.
import { el, svg } from "../dom.js";

const ALTO = 200;
const TOPO = 12;
const BAIXO = 24;
const DIREITA = 14;
const PASSOS = [0.5, 1, 2, 2.5, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 2500, 5000, 10_000, 20_000, 50_000];
const PASSOS_DE_TEMPO = [5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600];
const LINHAS = 4;

/** Valores redondos que cobrem os dados, em até LINHAS intervalos. */
function escala(valores, tempo) {
  const menor = Math.min(...valores);
  const maior = Math.max(...valores);
  const passos = tempo ? PASSOS_DE_TEMPO : PASSOS;
  const passo = passos.find((p) => Math.ceil(maior / p) - Math.floor(menor / p) <= LINHAS) ?? Math.ceil((maior - menor) / LINHAS);
  let de = Math.floor(menor / passo) * passo;
  let ate = Math.ceil(maior / passo) * passo;
  if (de === ate) [de, ate] = [Math.max(0, de - passo), ate + passo]; // todos iguais: a linha fica no meio
  const marcas = [];
  for (let v = de; v <= ate + passo / 1000; v += passo) marcas.push(v);
  return { de, ate, marcas };
}

/**
 * pontos: [{ em (ms), valor, texto, data, recorde }], do mais antigo para o mais novo.
 * formatar(valor): o texto do eixo. tempo: os valores são segundos. largura: a da tela, para o texto não esticar.
 */
export function graficoDeLinha({ pontos, rotulo, formatar, tempo = false, largura }) {
  const { de, ate, marcas } = escala(pontos.map((ponto) => ponto.valor), tempo);
  const esquerda = 12 + 7 * Math.max(...marcas.map((v) => formatar(v).length));
  const inicio = pontos[0].em;
  const duracao = pontos.at(-1).em - inicio;
  const util = largura - esquerda - DIREITA;
  const x = ({ em }) => esquerda + (duracao ? (em - inicio) / duracao : 0.5) * util;
  const y = (valor) => TOPO + ((ate - valor) / (ate - de)) * (ALTO - TOPO - BAIXO);
  const linha = `M${pontos.map((ponto) => `${x(ponto)} ${y(ponto.valor)}`).join("L")}`;

  const guia = svg("path", { class: "guia" });
  const marcador = svg("circle", { r: 6, class: "marcador" });
  const desenho = svg(
    "svg",
    { viewBox: `0 0 ${largura} ${ALTO}`, "aria-hidden": "true" },
    marcas.flatMap((v) => [svg("path", { class: "grade", d: `M${esquerda} ${y(v)}H${largura}` }), svg("text", { x: esquerda - 8, y: y(v) + 4, "text-anchor": "end" }, formatar(v))]),
    duracao > 0 && svg("path", { class: "area", d: `${linha}V${ALTO - BAIXO}H${x(pontos[0])}Z` }),
    guia,
    svg("path", { class: "linha", d: linha }),
    pontos.filter((ponto) => ponto.recorde).map((ponto) => svg("circle", { cx: x(ponto), cy: y(ponto.valor), r: 4, class: "marcador" })),
    marcador,
    svg("text", { x: duracao ? esquerda : x(pontos[0]), y: ALTO - 5, "text-anchor": duracao ? "start" : "middle" }, pontos[0].data),
    duracao > 0 && svg("text", { x: largura, y: ALTO - 5, "text-anchor": "end" }, pontos.at(-1).data),
  );
  const lido = el("p", { class: "lido" });
  const quadro = el("div", { class: "grafico", role: "slider", tabindex: "0", "aria-label": rotulo, "aria-valuemin": 1, "aria-valuemax": pontos.length }, desenho);

  let escolhido = -1;
  function escolher(i) {
    i = Math.max(0, Math.min(pontos.length - 1, i));
    if (i === escolhido) return;
    escolhido = i;
    const ponto = pontos[i];
    guia.setAttribute("d", `M${x(ponto)} ${TOPO - 6}V${ALTO - BAIXO}`);
    marcador.setAttribute("cx", x(ponto));
    marcador.setAttribute("cy", y(ponto.valor));
    lido.replaceChildren(el("strong", { texto: ponto.texto }), el("span", {}, ponto.data, ponto.recorde && el("em", { class: "recorde", texto: "Recorde" })));
    quadro.setAttribute("aria-valuenow", i + 1);
    quadro.setAttribute("aria-valuetext", `${ponto.data}: ${ponto.texto}${ponto.recorde ? ", recorde" : ""}`);
  }
  function apontar(evento) {
    const { left, width } = desenho.getBoundingClientRect();
    const alvo = ((evento.clientX - left) / width) * largura;
    const distancias = pontos.map((ponto) => Math.abs(x(ponto) - alvo));
    escolher(distancias.indexOf(Math.min(...distancias)));
  }
  quadro.addEventListener("pointerdown", apontar);
  quadro.addEventListener("pointermove", apontar);
  quadro.addEventListener("keydown", (evento) => {
    const destino = { ArrowLeft: escolhido - 1, ArrowDown: escolhido - 1, ArrowRight: escolhido + 1, ArrowUp: escolhido + 1, Home: 0, End: pontos.length - 1 }[evento.key];
    if (destino === undefined) return;
    evento.preventDefault();
    escolher(destino);
  });
  escolher(pontos.length - 1);
  return [lido, quadro];
}

/** Só a forma da linha: os números estão ao lado, em texto. */
export function graficoPequeno(valores) {
  const menor = Math.min(...valores);
  const variacao = Math.max(...valores) - menor;
  const ponto = (valor, i) => [4 + (i * 54) / Math.max(1, valores.length - 1), variacao ? 29 - ((valor - menor) / variacao) * 24 : 17];
  const pontos = valores.map(ponto);
  const [x, y] = pontos.at(-1);
  return svg("svg", { class: "grafico-pequeno", viewBox: "0 0 64 34", "aria-hidden": "true" }, pontos.length > 1 && svg("path", { d: `M${pontos.map((p) => p.join(" ")).join("L")}` }), svg("circle", { cx: x, cy: y, r: 4 }));
}
