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

/** Na tela, a semana começa no domingo. Os números são os da API (ISO: 1 = segunda … 7 = domingo). */
export const SEMANA = [7, 1, 2, 3, 4, 5, 6];
const NOMES = { 1: "segunda", 2: "terça", 3: "quarta", 4: "quinta", 5: "sexta", 6: "sábado", 7: "domingo" };
export const diaCurto = (dia) => DIAS[dia - 1][0].toUpperCase() + DIAS[dia - 1].slice(1);
export const diaInteiro = (dia) => NOMES[dia];

/** "dom, seg e qui". */
export function dias(numeros) {
  if (numeros.length === 7) return "todos os dias";
  return lista(SEMANA.filter((dia) => numeros.includes(dia)).map((dia) => DIAS[dia - 1]));
}

/** O dia da semana de agora (ISO) no fuso da pessoa. */
export function diaDeHoje(fuso) {
  const ingles = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: fuso }).format(new Date());
  return ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(ingles) + 1;
}

/** "10 dez" ou, de outro ano, "10 dez 25". */
export function dia(data, fuso) {
  const deste = new Date(data);
  const ano = new Intl.DateTimeFormat("pt-BR", { year: "numeric", timeZone: fuso });
  const partes = { day: "numeric", month: "short", timeZone: fuso };
  if (ano.format(deste) !== ano.format(new Date())) partes.year = "2-digit";
  return new Intl.DateTimeFormat("pt-BR", partes).format(deste).replaceAll(" de ", " ").replaceAll(".", "");
}

// --- Dias do calendário, em texto ISO ("2026-12-14"), sem horário nem fuso. ---

/** O dia em que algo aconteceu, no fuso da pessoa. */
export const diaIso = (data, fuso) => new Intl.DateTimeFormat("en-CA", { timeZone: fuso }).format(new Date(data));
const emData = (iso) => new Date(`${iso}T00:00:00Z`);
export function somarDias(iso, dias) {
  const data = emData(iso);
  data.setUTCDate(data.getUTCDate() + dias);
  return data.toISOString().slice(0, 10);
}
/** 0 = domingo … 6 = sábado. */
export const diaDaSemana = (iso) => emData(iso).getUTCDay();
/** A semana da sequência vai de segunda a domingo, como na API. */
export const segundaDe = (iso) => somarDias(iso, -((diaDaSemana(iso) + 6) % 7));
/** Data do calendário com as partes pedidas ao Intl. */
export const dataTexto = (iso, partes) => new Intl.DateTimeFormat("pt-BR", { ...partes, timeZone: "UTC" }).format(emData(iso));
