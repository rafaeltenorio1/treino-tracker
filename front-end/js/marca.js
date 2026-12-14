// Nome do app desenhado: o "i" e o "l" são anilhas em perspectiva, com a barra passando pelo furo.
// O ícone (img/pwa/icone.svg) usa o mesmo desenho. Medidas e animação ficam em css/auth.css.
import { NOME_DO_APP } from "./config.js";
import { el, svg } from "./dom.js";

const ACO = "var(--aco)";
const BARRA = { luz: "var(--barra-luz)", meio: "var(--barra-meio)", sombra: "var(--barra-sombra)" };
const MENOR = { face: "var(--menor)", borda: "var(--menor-borda)", miolo: "var(--menor-miolo)" };
const MAIOR = { face: "var(--maior)", borda: "var(--maior-borda)", miolo: "var(--maior-miolo)" };

/** rx e ry: raios da face. espessura: quanto o disco aparece atrás dela. */
function anilha(classe, cores, rx, ry, espessura) {
  const elipse = (fracaoX, fracaoY, cor, cx = 0) => svg("ellipse", { cx, rx: rx * fracaoX, ry: ry * fracaoY, fill: cor });
  const inicio = -rx - 9; // a ponta da barra encontra a letra ou a anilha anterior
  return svg(
    "svg",
    { class: `anilha ${classe} calmo-ok`, viewBox: `${-rx} -85 ${rx * 2 + espessura} 170` },
    svg("path", { d: `M0 ${-ry}H${espessura}A${rx} ${ry} 0 0 1 ${espessura} ${ry}H0Z`, fill: cores.borda }),
    elipse(1, 1, cores.face),
    elipse(0.8, 0.82, cores.borda),
    elipse(0.76, 0.79, cores.face, 1.5),
    elipse(0.46, 0.45, cores.miolo),
    svg("ellipse", { rx: rx * 0.36, ry: 20, fill: ACO }),
    svg("path", { d: `M${inicio} -8H0A3.5 8 0 0 1 0 8H${inicio}Z`, fill: BARRA.meio }),
    svg("path", { d: `M${inicio} -8H0v4H${inicio}Z`, fill: BARRA.luz }),
    svg("path", { d: `M${inicio} 4H0v4H${inicio}Z`, fill: BARRA.sombra }),
  );
}

/** O leitor de tela lê só o texto. */
export function marca() {
  return el(
    "p",
    { class: "marca", translate: "no" },
    el("span", { class: "sr", texto: NOME_DO_APP }),
    el("span", { class: "marca-letras", "aria-hidden": "true" }, "An", anilha("anilha-menor", MENOR, 17, 52, 12), anilha("anilha-maior", MAIOR, 22, 84, 15), "ha"),
  );
}
