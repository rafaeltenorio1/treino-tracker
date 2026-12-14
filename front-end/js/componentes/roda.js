// Roda de números: rola com o dedo e para no valor do meio. No teclado, setas.
import { el } from "../dom.js";

/** valores: textos em ordem. indice: o escolhido. aoMudar(indice) roda a cada troca. */
export function roda({ valores, indice, rotulo, estreita = false, aoMudar }) {
  let atual = indice;
  const linhas = valores.map((texto, i) => el("div", { texto, onclick: () => ir(i) }));
  const elemento = el("div", { class: estreita ? "roda estreita" : "roda", role: "spinbutton", tabindex: "0", "aria-label": rotulo }, linhas);

  function mostrar() {
    elemento.querySelector(".escolhido")?.classList.remove("escolhido");
    linhas[atual].classList.add("escolhido");
    elemento.setAttribute("aria-valuenow", atual);
    elemento.setAttribute("aria-valuetext", valores[atual]);
  }
  const altura = () => linhas[0].offsetHeight;
  const ir = (i) => elemento.scrollTo({ top: i * altura(), behavior: document.documentElement.hasAttribute("data-calmo") ? "instant" : "smooth" });

  elemento.setAttribute("aria-valuemin", 0);
  elemento.setAttribute("aria-valuemax", valores.length - 1);
  function escolher(posicao) {
    const i = Math.max(0, Math.min(valores.length - 1, posicao));
    if (i === atual) return;
    atual = i;
    mostrar();
    aoMudar(i);
  }
  elemento.addEventListener("scroll", () => escolher(Math.round(elemento.scrollTop / altura())), { passive: true });
  elemento.addEventListener("keydown", (evento) => {
    const passo = { ArrowUp: -1, ArrowDown: 1, PageUp: -5, PageDown: 5 }[evento.key];
    if (!passo) return;
    evento.preventDefault();
    escolher(atual + passo);
    elemento.scrollTop = atual * altura();
  });
  mostrar();
  // Só dá para posicionar depois de entrar na página.
  queueMicrotask(() => (elemento.scrollTop = atual * altura()));
  return elemento;
}

/** Roda de inteiros de `de` até `ate`. O valor atual entra mesmo fora da faixa. */
export function rodaDeNumeros({ de, ate, valor, rotulo, estreita, doisDigitos = false, aoMudar }) {
  const numeros = Array.from({ length: Math.max(ate, valor) - de + 1 }, (_, i) => de + i);
  return roda({
    valores: numeros.map((n) => (doisDigitos ? String(n).padStart(2, "0") : String(n))),
    indice: Math.max(0, valor - de),
    rotulo,
    estreita,
    aoMudar: (i) => aoMudar(numeros[i]),
  });
}

/** Peso em texto decimal ("62.50"), numa roda de quilos e outra de fração. aoMudar("62.5"). */
export function rodasDePeso({ carga, aoMudar }) {
  let [quilos, fracao = ""] = String(carga ?? "0").split(".");
  fracao = fracao.replace(/0+$/, "");
  const fracoes = [...new Set(["", "25", "5", "75", fracao])].sort((a, b) => Number(`0.${a || 0}`) - Number(`0.${b || 0}`));
  const avisar = () => aoMudar(fracao ? `${quilos}.${fracao}` : quilos);
  return [
    rodaDeNumeros({ de: 0, ate: 500, valor: Number(quilos), rotulo: "Quilos", aoMudar: (n) => ((quilos = String(n)), avisar()) }),
    el("span", { class: "virgula", texto: "," }),
    roda({ valores: fracoes.map((f) => f || "0"), indice: fracoes.indexOf(fracao), rotulo: "Fração do quilo", estreita: true, aoMudar: (i) => ((fracao = fracoes[i]), avisar()) }),
  ];
}

/** Minutos e segundos. aoMudar(total em segundos). */
export function rodasDeTempo(segundos, aoMudar) {
  let minutos = Math.floor(segundos / 60);
  let resto = segundos % 60;
  return [
    rodaDeNumeros({ de: 0, ate: 60, valor: minutos, rotulo: "Minutos", estreita: true, aoMudar: (n) => ((minutos = n), aoMudar(minutos * 60 + resto)) }),
    el("span", { texto: "min" }),
    rodaDeNumeros({ de: 0, ate: 59, valor: resto, rotulo: "Segundos", estreita: true, doisDigitos: true, aoMudar: (n) => ((resto = n), aoMudar(minutos * 60 + resto)) }),
    el("span", { texto: "s" }),
  ];
}

/** Hora do dia, de 5 em 5 minutos. hora: "18:15". aoMudar("18:20"). */
export function rodasDeHorario(hora, aoMudar) {
  let [horas, minutos] = hora.split(":");
  const opcoes = [...new Set([...Array.from({ length: 12 }, (_, i) => String(i * 5).padStart(2, "0")), minutos])].sort();
  const avisar = () => aoMudar(`${horas}:${minutos}`);
  return [
    rodaDeNumeros({ de: 0, ate: 23, valor: Number(horas), rotulo: "Horas", estreita: true, doisDigitos: true, aoMudar: (n) => ((horas = String(n).padStart(2, "0")), avisar()) }),
    el("span", { class: "virgula", texto: ":" }),
    roda({ valores: opcoes, indice: opcoes.indexOf(minutos), rotulo: "Minutos", estreita: true, aoMudar: (i) => ((minutos = opcoes[i]), avisar()) }),
  ];
}
