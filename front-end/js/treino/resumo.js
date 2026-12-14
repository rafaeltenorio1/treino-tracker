// Textos e contas sobre uma ficha, separados da tela.
import { carga, duracao } from "../formatos.js";

const SEGUNDOS_POR_SERIE = 40;

export const ehAquecimento = (serie) => serie.tipo === "aquecimento";

/** A meta de uma série planejada: "10", "8~12", "30 s" ou "máx." (até a falha, sem número). */
export function meta(serie) {
  if (serie.duracao_s) return duracao(serie.duracao_s);
  if (!serie.repeticoes) return "máx.";
  return serie.repeticoes_max ? `${serie.repeticoes}~${serie.repeticoes_max}` : String(serie.repeticoes);
}

/** O texto para o leitor de tela, que não diz nada de bom para "~" e "•". */
export const falado = (texto) => texto.replaceAll("~", " a ").replaceAll(" • ", ", ");

/** A série correspondente da última vez: a mesma posição entre as de aquecimento ou entre as de
 *  verdade. Se hoje há mais séries do que antes, repete a última. */
export function anterior(planejadas, indice, ultima = []) {
  const aquece = ehAquecimento(planejadas[indice]);
  const mesmas = ultima.filter((serie) => ehAquecimento(serie) === aquece);
  const posicao = planejadas.slice(0, indice).filter((serie) => ehAquecimento(serie) === aquece).length;
  return mesmas[posicao] ?? mesmas.at(-1) ?? null;
}

/** Peso com unidade, ou "" se a série não teve. Na máquina assistida, o número é ajuda. */
export function peso(exercicio, serie) {
  if (!serie?.carga || Number(serie.carga) === 0) return "";
  return `${carga(serie.carga)}\u00a0kg${exercicio.carga_assistida ? " de ajuda" : ""}`;
}

/** A marca com unidades: "60 kg × 10", "12 reps", "1:30" ou "20 kg × 45 s". */
export function marca(exercicio, serie) {
  const valor = serie.duracao_s ? duracao(serie.duracao_s) : String(serie.repeticoes);
  const kg = peso(exercicio, serie);
  if (kg) return `${kg} × ${valor}`;
  return serie.duracao_s ? valor : `${valor} ${serie.repeticoes === 1 ? "rep" : "reps"}`;
}

/** Uma série na linha do dia: "60×10", com as quedas: "40×10 → 30×8". */
export const curta = ({ carga: kg, repeticoes, duracao_s, quedas = [] }) =>
  [{ carga: kg, repeticoes }, ...quedas].map((parte) => `${Number(parte.carga) ? `${carga(parte.carga)}×` : ""}${parte.repeticoes ?? duracao(duracao_s)}`).join(" → ");

/** Os pesos escolhidos para o próximo treino, um por série, se não houve treino depois da escolha. */
function pesosEscolhidos({ exercicio }, { pesos, ultima }) {
  const escolha = pesos[exercicio.id_exercicio];
  if (!escolha?.cargas) return null;
  const feita = ultima[exercicio.id_exercicio]?.at(-1)?.concluida_em;
  return feita && Date.parse(feita) > escolha.em ? null : escolha.cargas;
}

/** A pessoa mudou as repetições (ou o tempo) na ficha depois da última vez que fez o exercício? */
export function metaMudou({ exercicio: { id_exercicio: id } }, { metas, ultima }) {
  const feita = ultima[id]?.at(-1)?.concluida_em;
  return Boolean(metas[id] && (!feita || metas[id] > Date.parse(feita)));
}

/** O peso de uma série em texto decimal, ou null: o escolhido ou o da última vez. */
export function pesoDaSerie(item, indice, dados) {
  // No treino em andamento, cada série já tem o seu (registro.js).
  if ("carga" in item.series[indice]) return Number(item.series[indice].carga) ? item.series[indice].carga : null;
  const escolhidos = pesosEscolhidos(item, dados);
  // Série criada depois da escolha: repete a última.
  const carga = escolhidos ? (escolhidos[indice] ?? escolhidos.at(-1)) : anterior(item.series, indice, dados.ultima[item.exercicio.id_exercicio])?.carga;
  return Number(carga) ? carga : null;
}

/** "10" ou, com valores diferentes, "8~12". */
function faixa(numeros, formatar = String) {
  const menor = Math.min(...numeros);
  const maior = Math.max(...numeros);
  return menor === maior ? formatar(menor) : `${formatar(menor)}~${formatar(maior)}`;
}

/** "3 séries • 8~12 reps • 60 kg". O aquecimento fica de fora: aparece na etiqueta. */
export function resumoDoItem(item, dados) {
  const { exercicio, series } = item;
  const uteis = series.filter((serie) => !ehAquecimento(serie));
  if (!uteis.length) return "Só aquecimento";
  const duracoes = uteis.map((serie) => serie.duracao_s).filter(Boolean);
  const repeticoes = uteis.flatMap((serie) => [serie.repeticoes, serie.repeticoes_max]).filter(Boolean);
  // Só compara; o texto mostrado é o que veio da API.
  const cargas = uteis
    .map((serie) => pesoDaSerie(item, series.indexOf(serie), dados))
    .filter(Boolean)
    .sort((a, b) => Number(a) - Number(b));
  const maior = peso(exercicio, { carga: cargas.at(-1) });
  return [
    `${uteis.length} ${uteis.length === 1 ? "série" : "séries"}`,
    duracoes.length ? faixa(duracoes, duracao) : repeticoes.length ? `${faixa(repeticoes)} reps` : "até a falha",
    Number(cargas[0]) < Number(cargas.at(-1)) ? `${carga(cargas[0])}~${maior}` : maior,
  ]
    .filter(Boolean)
    .join(" • ");
}

const ETIQUETAS = { aquecimento: "Com aquecimento", dropset: "Drop-set", ate_falha: "Até a falha", rest_pause: "Rest-pause" };

/** O que foge do comum no exercício: [{ tipo, texto }]. */
export function etiquetas({ grupo, series }) {
  const tipos = new Set(series.map((serie) => serie.tipo));
  return [grupo && { tipo: "biset", texto: "Bi-set" }, ...Object.entries(ETIQUETAS).map(([tipo, texto]) => tipos.has(tipo) && { tipo, texto })].filter(Boolean);
}

/** Bi-set que ficou com um exercício só deixa de ser bi-set. */
export function semGrupoSozinho(itens) {
  return itens.map((item) => (item.grupo && itens.filter((outro) => outro.grupo === item.grupo).length < 2 ? { ...item, grupo: null } : item));
}

export const descansoDoItem = (ficha, item) => item.descanso_s ?? ficha.descanso_padrao_s;

/** Estimativa em minutos, arredondada de 5 em 5. */
export function minutos(ficha) {
  const segundos = ficha.itens.reduce(
    (soma, item) => soma + item.series.reduce((s, serie) => s + (serie.duracao_s ?? SEGUNDOS_POR_SERIE) + descansoDoItem(ficha, item), 0),
    0,
  );
  return Math.max(5, Math.round(segundos / 300) * 5);
}

/** Posição da ficha de hoje ou, em dia de descanso, da próxima na semana. Sem dias, a primeira. */
export function fichaDoDia(fichas, hoje) {
  const espera = (ficha) => Math.min(7, ...ficha.dias_semana.map((dia) => (dia - hoje + 7) % 7));
  return fichas.reduce((melhor, ficha, i) => (espera(ficha) < espera(fichas[melhor]) ? i : melhor), 0);
}
