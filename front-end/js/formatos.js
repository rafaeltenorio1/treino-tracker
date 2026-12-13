// Textos de números e dias para a tela. As cargas chegam da API como texto decimal
// ("62.50") e continuam texto: nenhuma conta aqui.

/** "62.50" vira "62,5"; "60.00" vira "60". */
export function carga(texto) {
  const [inteiro, fracao = ""] = String(texto).split(".");
  const resto = fracao.replace(/0+$/, "");
  return resto ? `${inteiro},${resto}` : inteiro;
}

/** 90 vira "1:30". */
export const tempo = (segundos) => `${Math.floor(segundos / 60)}:${String(segundos % 60).padStart(2, "0")}`;

/** Duração falada de uma série de tempo: "45 s", "20 min", "1:30". */
export function duracao(segundos) {
  if (segundos < 60) return `${segundos} s`;
  return segundos % 60 ? tempo(segundos) : `${segundos / 60} min`;
}

/** Em minutos e horas: "45 min", "1 h", "1 h 20 min". */
export function duracaoLonga(segundos) {
  const minutos = Math.round(segundos / 60);
  return [Math.floor(minutos / 60) && `${Math.floor(minutos / 60)}\u00a0h`, minutos % 60 && `${minutos % 60}\u00a0min`].filter(Boolean).join(" ");
}

/** ["a", "b", "c"] vira "a, b e c". */
export const lista = (itens) => new Intl.ListFormat("pt-BR", { type: "conjunction" }).format(itens);

const DIAS = ["seg", "ter", "qua", "qui", "sex", "sáb", "dom"];

/** Dias ISO (1 = segunda) em texto. */
export function dias(numeros) {
  if (numeros.length === 7) return "todos os dias";
  return lista([...numeros].sort((a, b) => a - b).map((dia) => DIAS[dia - 1]));
}

/** O dia da semana de agora (ISO) no fuso da pessoa. */
export function diaDeHoje(fuso) {
  const ingles = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: fuso }).format(new Date());
  return ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(ingles) + 1;
}
