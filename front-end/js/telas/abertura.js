// Abertura do login: o nome se monta no meio da tela, vai para o lugar dele e só então a folha de entrada aparece.
import { focar } from "../rotas.js";

const DURACAO = 700;
const PAUSA = 180; // o nome completo, parado, antes de subir
const ESPERA_DA_FONTE = 400;
const CURVA = "cubic-bezier(0.32, 0.72, 0, 1)"; // a mesma de --folha em css/treino.css
const ZOOM = 1.25; // no meio da tela o nome é maior, se couber
const MARGEM = 20;

let jaAbriu = false;

const esperar = (ms) => new Promise((pronto) => setTimeout(pronto, ms));
const terminar = (animacoes) => Promise.all(animacoes.map((animacao) => animacao.finished.catch(() => {})));

/** Quanto a marca precisa andar (e crescer) para ficar no meio da tela. */
function noMeio(marca) {
  const { left, top, width, height } = marca.getBoundingClientRect();
  const { clientWidth: largura, clientHeight: altura } = document.documentElement;
  const zoom = Math.min(ZOOM, Math.max(1, (largura - MARGEM * 2) / width));
  return `translate(${largura / 2 - left - width / 2}px, ${altura / 2 - top - height / 2}px) scale(${zoom})`;
}

/**
 * Os campos saem da página e deixam no lugar uma caixa igual. O navegador só oferece a senha salva quando encontra os
 * campos: assim, isso fica para o fim da abertura. Devolve a função que os põe de volta.
 */
function guardarCampos(folha) {
  const trocas = [...folha.querySelectorAll("input")].map((campo) => {
    const lugar = document.createElement("div");
    lugar.className = campo.className;
    campo.replaceWith(lugar);
    return [lugar, campo];
  });
  return () => trocas.forEach(([lugar, campo]) => lugar.replaceWith(campo));
}

/** tela: o .auth já na página. Toca uma vez por abertura do app; com animações reduzidas, não toca. */
export async function abrir(tela) {
  if (jaAbriu || document.documentElement.hasAttribute("data-calmo")) return;
  jaAbriu = true;

  const marca = tela.querySelector(".marca");
  const folha = tela.querySelector(".auth-folha");
  const devolverCampos = guardarCampos(folha);
  folha.inert = true;
  tela.dataset.abertura = "espera";

  // Tocar na tela ou usar o teclado pula para o fim.
  const ouvintes = new AbortController();
  let pulou = false;
  const pulo = new Promise((pular) => {
    for (const evento of ["pointerdown", "keydown"]) addEventListener(evento, () => pular((pulou = true)), { signal: ouvintes.signal });
  });

  // Sem a fonte certa, a largura do nome mudaria no meio do caminho.
  await Promise.race([document.fonts.ready, esperar(ESPERA_DA_FONTE), pulo]);
  const meio = noMeio(marca);
  marca.style.transform = meio;
  tela.dataset.abertura = "nome";
  const anilhas = [...marca.querySelectorAll(".anilha")].flatMap((anilha) => anilha.getAnimations());
  await Promise.race([terminar(anilhas).then(() => esperar(PAUSA)), pulo]);

  marca.style.transform = "";
  tela.dataset.abertura = "sobe";
  if (pulou) anilhas.forEach((anilha) => anilha.finish());
  else {
    const opcoes = { duration: DURACAO, easing: CURVA };
    // No computador a folha fica à direita; no celular, embaixo.
    const fora = getComputedStyle(tela).flexDirection === "row" ? "translateX(100%)" : "translateY(100%)";
    const subida = [marca.animate([{ transform: meio }, { transform: "none" }], opcoes), folha.animate([{ transform: fora }, { transform: "none" }], opcoes)];
    await Promise.race([terminar(subida), pulo]);
    subida.forEach((animacao) => animacao.cancel()); // o estado sem animação é o final
  }

  ouvintes.abort();
  delete tela.dataset.abertura;
  folha.inert = false;
  devolverCampos();
  if (tela.isConnected) focar(tela);
}
