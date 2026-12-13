// A imagem de um exercício, pela ordem: ilustração, desenho próprio, ícone do equipamento.
import { DESENVOLVIMENTO } from "../config.js";
import { el, icone } from "../dom.js";
import { desenho, FIG } from "../figuras.js";

const CHAVE = "imagens"; // preferência do aparelho: "ilustracoes" ou "desenhos"
const VOLTA_MS = 2300; // ida e volta de um movimento
const PEDALADA_MS = 1400;

const ICONES = {
  barra: "eq-barra",
  halter: "eq-halter",
  maquina: "eq-maquina",
  polia: "eq-polia",
  kettlebell: "eq-kettlebell",
  elastico: "eq-elastico",
  peso_corporal: "eq-corpo",
  outro: "treino",
};

// Ilustrações só deste computador (pasta fora do Git, sem licença para publicar).
// Em produção, o caminho vem no campo `imagem` do exercício.
let locais = new Set();

export async function prepararFiguras() {
  if (!DESENVOLVIMENTO) return;
  try {
    const resposta = await fetch("img/exercicios/lista.json");
    if (resposta.ok) locais = new Set(await resposta.json());
  } catch {
    // Sem a pasta ou sem conexão: valem os desenhos.
  }
}

export const haIlustracoes = () => locais.size > 0;

export function imagens() {
  try {
    return localStorage.getItem(CHAVE) === "desenhos" ? "desenhos" : "ilustracoes";
  } catch {
    return "ilustracoes";
  }
}

export function escolherImagens(opcao) {
  try {
    localStorage.setItem(CHAVE, opcao);
  } catch {
    // Navegação privada: a escolha não é lembrada.
  }
}

/** Caminho sem a extensão: .jpg é a imagem parada e .gif, a animada. */
function ilustracao(exercicio) {
  if (imagens() === "desenhos") return null;
  if (exercicio.imagem) return `img/${exercicio.imagem.replace(/\.\w+$/, "")}`;
  return locais.has(exercicio.slug) ? `img/exercicios/${exercicio.slug}` : null;
}

const temDesenho = (exercicio) => Object.hasOwn(FIG, exercicio.slug ?? "");

/** O desenho vem de js/figuras.js, texto fixo do app: nada aqui vem da API. */
function porDesenho(alvo, exercicio, instante) {
  alvo.innerHTML = desenho(exercicio.slug, instante);
}

function semIlustracao(alvo, exercicio) {
  alvo.classList.remove("ilustrada");
  if (temDesenho(exercicio)) porDesenho(alvo, exercicio);
  else alvo.replaceChildren(icone(ICONES[exercicio.equipamento] ?? "treino"));
}

/** Miniatura. Enfeite: o nome do exercício está sempre ao lado. */
export function miniatura(exercicio) {
  const alvo = el("span", { class: "figura", "aria-hidden": "true" });
  const caminho = ilustracao(exercicio);
  if (!caminho) {
    semIlustracao(alvo, exercicio);
    return alvo;
  }
  alvo.classList.add("ilustrada");
  // Sem internet a ilustração não carrega: entra o desenho.
  alvo.append(el("img", { src: `${caminho}.jpg`, alt: "", width: 56, height: 56, loading: "lazy", onerror: () => semIlustracao(alvo, exercicio) }));
  return alvo;
}

/** O desenho em movimento. Devolve a função que liga e desliga. */
function animarDesenho(alvo, exercicio) {
  const { giro } = FIG[exercicio.slug];
  let tocando = false;
  let decorrido = 0;
  let ultimo = 0;
  function quadro(agora) {
    if (!tocando || !alvo.isConnected) return;
    decorrido += Math.min(50, Math.max(0, agora - ultimo)); // aba em segundo plano: não dá um salto na volta
    ultimo = agora;
    porDesenho(alvo, exercicio, giro ? (decorrido / PEDALADA_MS) % 1 : (1 - Math.cos((decorrido / VOLTA_MS) * 2 * Math.PI)) / 2);
    requestAnimationFrame(quadro);
  }
  return (sim) => {
    if (sim === tocando) return;
    tocando = sim;
    ultimo = performance.now();
    if (sim) requestAnimationFrame(quadro);
  };
}

/** Figura grande em movimento. Devolve { elemento, animada, tocar(sim) }. */
export function cena(exercicio) {
  const alvo = el("div", { class: "figura cena", role: "img", "aria-label": `Movimento: ${exercicio.nome}` });
  const caminho = ilustracao(exercicio);
  if (!caminho) {
    semIlustracao(alvo, exercicio);
    return temDesenho(exercicio) ? { elemento: alvo, animada: true, tocar: animarDesenho(alvo, exercicio) } : { elemento: alvo, animada: false, tocar() {} };
  }

  alvo.classList.add("ilustrada");
  const imagem = el("img", { src: `${caminho}.jpg`, alt: "", width: 250, height: 250 });
  const credito = el("p", { class: "credito", texto: "© Gym visual, gymvisual.com" });
  let tocando = false;
  let tocar = (sim) => (imagem.src = `${caminho}.${sim ? "gif" : "jpg"}`);
  // Sem internet a ilustração pode não carregar: o desenho assume o movimento.
  imagem.addEventListener("error", () => {
    if (!temDesenho(exercicio) && imagem.src.endsWith(".gif")) return void (imagem.src = `${caminho}.jpg`);
    credito.remove();
    semIlustracao(alvo, exercicio);
    tocar = temDesenho(exercicio) ? animarDesenho(alvo, exercicio) : () => {};
    tocar(tocando);
  });
  alvo.append(imagem);
  return {
    elemento: el("div", {}, alvo, credito),
    animada: true,
    tocar(sim) {
      tocando = sim;
      tocar(sim);
    },
  };
}
