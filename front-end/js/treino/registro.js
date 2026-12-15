// O treino em andamento. Tudo vale na hora, no aparelho (IndexedDB), e segue para o servidor pela
// fila: a tela nunca espera a rede. O app inteiro usa este mesmo estado.
import * as banco from "../banco.js";
import { alarmar, manterAcesa } from "./alarme.js";
import { criarFila } from "./fila.js";
import { anterior, ehAquecimento, meta, metaMudou, pesoDaSerie, semGrupoSozinho } from "./resumo.js";

const HORA = 3_600_000;
const ABANDONO = 6 * HORA; // o mesmo de TREINO_ABANDONADO_HORAS no servidor
const PARADO = HORA; // sem série há mais que isto, o treino terminou na última
const ALARME_ATRASADO = 4_000; // voltou para o app bem depois do fim: sem vibrar nem tocar

const chave = (usuario) => `registro:${usuario.id_usuario}`;
const agora = () => new Date().toISOString();

let dono = null; // id da pessoa a quem o estado pertence
let carregamento = null;
let gravadoEm = 0;
let treino = null;
let concluido = null; // o último concluído nesta abertura do app, para o resumo
const ouvintes = new Set();

const fila = criarFila([], { salvar, aoResponder, aoRecusar, aoParar: avisarTela });

/** evento: { recusada: "mensagem" }, { fimDoDescanso: true }, { esquecido: true }, { fichaMudou: id } ou nada. */
function avisarTela(evento = {}) {
  for (const ouvinte of ouvintes) ouvinte(evento);
}

export function ouvir(ouvinte) {
  ouvintes.add(ouvinte);
  return () => ouvintes.delete(ouvinte);
}

// --- No aparelho ---

function salvar() {
  if (!dono) return Promise.resolve();
  gravadoEm = Date.now();
  return banco
    .gravar(chave({ id_usuario: dono }), { treino, fila: fila.itens, em: gravadoEm })
    .catch((erro) => console.warn("O treino não ficou guardado no aparelho.", erro));
}

async function ler(usuario) {
  const guardado = await banco.ler(chave(usuario)).catch(() => null);
  if (guardado && guardado.em > gravadoEm) {
    treino = guardado.treino;
    fila.itens.splice(0, fila.itens.length, ...guardado.fila);
    gravadoEm = guardado.em;
  }
}

/** Traz o que estava no aparelho e retoma o envio. Pode ser chamada várias vezes. */
export function carregar(usuario) {
  if (dono !== usuario.id_usuario) {
    limparMemoria();
    dono = usuario.id_usuario;
    carregamento = ler(usuario).then(retomar);
  }
  return carregamento;
}

function limparMemoria() {
  dono = null;
  treino = null;
  concluido = null;
  gravadoEm = 0;
  fila.itens.length = 0;
  vigiar();
}

/** Ao sair da conta. Quando a sessão só expira, o treino e a fila ficam para o próximo login. */
export async function esquecer(usuario) {
  limparMemoria();
  await banco.apagar(chave(usuario));
}

function retomar() {
  encerrarEsquecido();
  vigiar();
  return void fila.enviar();
}

async function voltar() {
  if (document.visibilityState !== "visible" || !dono) return;
  await carregamento;
  // Outra aba pode ter registrado séries enquanto esta estava escondida.
  if (!fila.enviando()) await ler({ id_usuario: dono });
  retomar();
  avisarTela();
}
document.addEventListener("visibilitychange", voltar);
addEventListener("online", () => dono && fila.enviar());

// --- Respostas do servidor ---

/** Os exercícios da lista e os que saíram dela com séries feitas, que continuam valendo. */
export const todosOsItens = (alvo) => (alvo ? [...alvo.itens, ...(alvo.fora ?? [])] : []);
const series = (alvo) => todosOsItens(alvo).flatMap((item) => item.series);
const serieFeita = (idSerie) => [...series(treino), ...series(concluido)].find((serie) => serie.feita?.id_serie === idSerie);

function aoResponder({ tipo, idTreino, idSerie, corpo }, resposta) {
  if (tipo === "iniciar") ligarItens(idTreino, resposta.itens);
  if (tipo === "itens") {
    // Ao levar um substituto para a ficha, o servidor troca a ligação do item.
    if (treino?.id === idTreino) for (const item of treino.itens) item.id_item_ficha = resposta.itens.find((outro) => outro.id_item_treino === item.id_item_treino)?.id_item_ficha ?? item.id_item_ficha;
    return avisarTela(corpo.salvar_na_ficha ? { fichaMudou: resposta.id_ficha } : {});
  }
  if (tipo !== "serie" && tipo !== "corrigir") return avisarTela();
  const serie = serieFeita(idSerie);
  if (serie) serie.feita.recordes = resposta.recordes;
  avisarTela();
}

/** Os itens do treino ganham o id no servidor: anota nos daqui e nas listas que esperam na fila. */
function ligarItens(idTreino, doServidor) {
  const ids = new Map(doServidor.map((item) => [item.id_item_ficha, item.id_item_treino]));
  const listas = fila.itens.filter((tarefa) => tarefa.tipo === "itens" && tarefa.idTreino === idTreino).map((tarefa) => tarefa.corpo.itens);
  if (treino?.id === idTreino) {
    listas.push(treino.itens);
    treino.ids = Object.fromEntries(ids); // para um item que saiu e pode voltar em "Desfazer"
  }
  for (const item of listas.flat()) item.id_item_treino ??= ids.get(item.id_item_ficha) ?? null;
}

function aoRecusar({ tipo, idTreino, idSerie }, erro) {
  if (tipo === "corrigir" && erro.status === 404) return; // a série já não existe
  // Nenhuma série foi aceita: o treino ficaria aberto e vazio no servidor.
  if (tipo === "concluir" && erro.status === 422) fila.colocar({ tipo: "descartar", idTreino });
  // O treino foi apagado em outro aparelho: o resto dele não tem para onde ir.
  if (erro.status === 404) {
    for (let i = fila.itens.length - 1; i >= 0; i -= 1) if (fila.itens[i].idTreino === idTreino) fila.itens.splice(i, 1);
    if (treino?.id === idTreino) treino = null;
    vigiar();
    return avisarTela({ recusada: "Este treino foi apagado em outro aparelho." });
  }
  const serie = idSerie && serieFeita(idSerie);
  if (serie && tipo === "serie") serie.feita = null; // volta a ficar por fazer, para a pessoa corrigir
  if (tipo === "itens") return avisarTela({ recusada: `A mudança na lista ficou só neste aparelho. ${erro.message}` });
  avisarTela({ recusada: tipo === "serie" ? `Uma série não foi aceita. ${erro.message}` : erro.message });
}

// --- Começar e terminar ---

function linha(item, i, dados) {
  const planejada = item.series[i];
  const deTempo = item.exercicio.tipo === "tempo";
  const feita = metaMudou(item, dados) ? null : anterior(item.series, i, dados.ultima[item.exercicio.id_exercicio]);
  return {
    chave: crypto.randomUUID(),
    id_serie_planejada: planejada.id_serie_planejada,
    tipo: planejada.tipo,
    meta: meta(planejada),
    planejada: { repeticoes: planejada.repeticoes, repeticoes_max: planejada.repeticoes_max, duracao_s: planejada.duracao_s },
    repeticoes: deTempo ? null : (feita?.repeticoes ?? planejada.repeticoes),
    repeticoes_max: null,
    duracao_s: deTempo ? (feita?.duracao_s ?? planejada.duracao_s ?? 30) : null,
    extras: planejada.extras,
    carga: pesoDaSerie(item, i, dados),
    quedas: [],
    feita: null,
  };
}

export function iniciar(ficha, dados) {
  const id = crypto.randomUUID();
  const iniciadaEm = agora();
  treino = {
    id,
    idFicha: ficha.id_ficha,
    nome: ficha.nome,
    iniciadaEm,
    contagem: null,
    fora: [],
    itens: ficha.itens.map((item) => ({
      chave: crypto.randomUUID(),
      id_item_treino: null, // vem na resposta do servidor (ligarItens)
      id_item_ficha: item.id_item_ficha,
      exercicio: item.exercicio,
      descanso_s: item.descanso_s ?? ficha.descanso_padrao_s,
      grupo: item.grupo,
      observacao: item.observacao,
      series: item.series.map((_, i) => linha(item, i, dados)),
    })),
  };
  concluido = null;
  navigator.storage?.persist?.(); // pede para o navegador não apagar os dados por falta de espaço
  fila.colocar({ tipo: "iniciar", idTreino: id, corpo: { id_sessao_treino: id, id_ficha: ficha.id_ficha, nome: ficha.nome, iniciada_em: iniciadaEm } });
  avisarTela();
}

/** Continua aqui um treino aberto que o aparelho não conhecia (começado em outro). */
export function adotar(servidor, dados) {
  if (treino || fila.itens.length) return;
  const sobram = [...servidor.series];
  const pegar = (teste) => {
    const i = sobram.findIndex(teste);
    return i < 0 ? null : sobram.splice(i, 1)[0];
  };
  const preencher = (base, feita) => ({
    ...base,
    chave: base.chave ?? crypto.randomUUID(),
    tipo: feita.tipo,
    repeticoes: feita.repeticoes,
    repeticoes_max: null,
    duracao_s: feita.duracao_s,
    carga: feita.carga,
    quedas: feita.quedas,
    feita: { id_serie: feita.id_serie, concluida_em: feita.concluida_em, recordes: feita.recordes },
  });
  const itens = servidor.itens.map((item) => {
    const planejado = { exercicio: item.exercicio, series: item.series_planejadas };
    const prontas = item.series_planejadas.map((planejada, i) => {
      const feita = pegar((serie) => serie.id_serie_planejada === planejada.id_serie_planejada && serie.id_exercicio === item.exercicio.id_exercicio);
      const base = linha(planejado, i, dados);
      return feita ? preencher(base, feita) : base;
    });
    return { chave: crypto.randomUUID(), id_item_treino: item.id_item_treino, id_item_ficha: item.id_item_ficha, exercicio: item.exercicio, descanso_s: item.descanso_s, grupo: item.grupo, observacao: item.observacao, series: prontas };
  });
  for (const item of itens) {
    let extra;
    while ((extra = pegar((serie) => serie.id_exercicio === item.exercicio.id_exercicio))) item.series.push(preencher({ id_serie_planejada: null, meta: null, extras: null }, extra));
    if (!item.series.length) item.series.push({ ...linha({ exercicio: item.exercicio, series: [{ tipo: "normal", id_serie_planejada: null, repeticoes: 10, extras: null }] }, 0, dados), meta: null });
  }
  // Séries de exercícios que já saíram da lista. A resposta só traz o nome deles.
  const fora = sobram.map((feita) => ({
    chave: crypto.randomUUID(),
    exercicio: { id_exercicio: feita.id_exercicio, nome: feita.nome_exercicio, tipo: feita.duracao_s ? "tempo" : feita.carga === null ? "repeticoes" : "carga_repeticoes" },
    series: [preencher({ id_serie_planejada: null, meta: null, extras: null }, feita)],
  }));
  treino = { fora, id: servidor.id_sessao_treino, idFicha: servidor.id_ficha, nome: servidor.nome, iniciadaEm: servidor.iniciada_em, contagem: null, itens };
  salvar();
  avisarTela();
}

export const feitas = (alvo = treino) => series(alvo).filter((serie) => serie.feita);
export const faltamSeries = () => series(treino).filter((serie) => !serie.feita).length;

function ultimaSerie() {
  return Math.max(0, ...feitas().map((serie) => Date.parse(serie.feita.concluida_em)));
}

/** Fecha o treino e atualiza a "última vez" de cada exercício. Sem nenhuma série, use descartar. */
export function concluir(dados) {
  const ultima = ultimaSerie();
  const fim = Date.now() - ultima > PARADO ? ultima : Date.now();
  concluido = { ...treino, contagem: null, finalizadaEm: new Date(fim).toISOString() };
  treino = null;
  vigiar();
  if (dados) {
    dados.ultima = { ...dados.ultima };
    for (const { exercicio, series: linhas } of todosOsItens(concluido)) {
      const prontas = linhas.filter((serie) => serie.feita);
      if (prontas.length) dados.ultima[exercicio.id_exercicio] = prontas.map(({ tipo, carga, repeticoes, duracao_s, quedas, feita }) => ({ tipo, carga, repeticoes, duracao_s, quedas, concluida_em: feita.concluida_em }));
    }
  }
  fila.colocar({ tipo: "concluir", idTreino: concluido.id, corpo: { finalizada_em: concluido.finalizadaEm } });
  avisarTela();
}

export function descartar() {
  const { id } = treino;
  treino = null;
  vigiar();
  fila.colocar({ tipo: "descartar", idTreino: id });
  avisarTela();
}

/** Como o servidor faz: 6 horas sem série nova fecham o treino no horário da última. */
function encerrarEsquecido() {
  if (!treino || Date.now() - Math.max(Date.parse(treino.iniciadaEm), ultimaSerie()) < ABANDONO) return;
  if (feitas().length) {
    concluir();
    avisarTela({ esquecido: true });
  } else descartar();
}

// --- Séries ---

function corpoDaSerie({ exercicio }, { tipo, carga, repeticoes, duracao_s, quedas }) {
  // Só exercício de carga exige o peso; nos outros, zero é "sem peso extra".
  const peso = (valor) => (Number(valor) ? valor : exercicio.tipo === "carga_repeticoes" ? "0" : null);
  return exercicio.tipo === "tempo"
    ? { tipo, carga: peso(carga), duracao_s }
    : { tipo, carga: peso(carga), repeticoes, quedas: quedas.map((queda) => ({ carga: peso(queda.carga), repeticoes: queda.repeticoes })) };
}

const livre = (item) => item.series.findIndex((serie) => !serie.feita);
const uteisFeitas = (item) => item.series.filter((serie) => serie.feita && !ehAquecimento(serie)).length;

/** A próxima série por fazer, a partir de um exercício: { posicao, indice } ou null. No bi-set, alterna. */
export function proxima(posicao = treino.posicao ?? 0) {
  const { itens } = treino;
  const { grupo } = itens[posicao];
  const abertos = itens.map((_, i) => i).filter((i) => livre(itens[i]) >= 0);
  const doGrupo = grupo ? abertos.filter((i) => itens[i].grupo === grupo).sort((a, b) => uteisFeitas(itens[a]) - uteisFeitas(itens[b]) || a - b) : [];
  const i = doGrupo[0] ?? abertos.find((outro) => outro >= posicao) ?? abertos[0];
  return i === undefined ? null : { posicao: i, indice: livre(itens[i]) };
}

/** Marca como feita e começa o descanso. duracao e quando: série de tempo que acabou de ser contada. */
export function marcar(posicao, indice, { duracao, quando = Date.now() } = {}) {
  const item = treino.itens[posicao];
  const serie = item.series[indice];
  if (serie.feita) return;
  treino.posicao = posicao; // onde a pessoa está, para "Continuar treino"
  if (duracao) serie.duracao_s = duracao;
  if (!["dropset", "rest_pause"].includes(serie.tipo)) serie.quedas = [];
  serie.feita = { id_serie: crypto.randomUUID(), concluida_em: new Date(quando).toISOString(), recordes: [] };
  descansarDepoisDe(posicao, quando);
  fila.colocar({
    tipo: "serie",
    idTreino: treino.id,
    idSerie: serie.feita.id_serie,
    corpo: { id_serie: serie.feita.id_serie, id_exercicio: item.exercicio.id_exercicio, id_serie_planejada: serie.id_serie_planejada, concluida_em: serie.feita.concluida_em, ...corpoDaSerie(item, serie) },
  });
  avisarTela();
}

export function desmarcar(posicao, indice) {
  const serie = treino.itens[posicao].series[indice];
  fila.colocar({ tipo: "apagar", idTreino: treino.id, idSerie: serie.feita.id_serie });
  serie.feita = null;
  serie.quedas = [];
  if (treino.contagem?.tipo === "descanso") treino.contagem = null;
  mudou();
}

function corrigir(item, serie) {
  fila.colocar({ tipo: "corrigir", idTreino: treino.id, idSerie: serie.feita.id_serie, corpo: corpoDaSerie(item, serie) });
}

function mudou() {
  vigiar();
  salvar();
  avisarTela();
}

/** Troca as linhas do exercício e corrige no servidor as já feitas que mudaram. */
function trocarSeries(posicao, novas) {
  const item = treino.itens[posicao];
  const antes = new Map(item.series.map((serie) => [serie.chave, serie]));
  item.series = novas.map((serie) => (["dropset", "rest_pause"].includes(serie.tipo) ? serie : { ...serie, quedas: [] }));
  for (const serie of novas) if (serie.feita && antes.get(serie.chave) !== serie) corrigir(item, item.series.find((outra) => outra.chave === serie.chave));
  mudou();
}

export function adicionarSerie(posicao) {
  const { series: linhas } = treino.itens[posicao];
  trocarSeries(posicao, [...linhas, { ...linhas.at(-1), chave: crypto.randomUUID(), id_serie_planejada: null, meta: null, quedas: [], feita: null }]);
}

/** Queda de drop-set ou pausa, com peso e repetições sugeridos: os da última vez ou uma estimativa. */
export function adicionarQueda(posicao, indice, dados) {
  const item = treino.itens[posicao];
  const serie = item.series[indice];
  const parte = serie.quedas.at(-1) ?? serie;
  const antes = anterior(item.series, indice, dados.ultima[item.exercicio.id_exercicio])?.quedas[serie.quedas.length];
  const queda = serie.tipo === "dropset";
  const sugestao = {
    // De 2,5 em 2,5 kg, sempre exato em texto decimal.
    carga: queda && Number(parte.carga) ? String(Math.max(2.5, Math.round((Number(parte.carga) * 0.75) / 2.5) * 2.5)) : parte.carga,
    repeticoes: Math.max(1, queda ? parte.repeticoes - 2 : Math.ceil(parte.repeticoes / 2)),
  };
  // A da última vez só serve se o peso de hoje ainda diminui a partir do anterior.
  const serve = antes && (!queda || Number(antes.carga) < Number(parte.carga));
  mudarQuedas(posicao, indice, [...serie.quedas, serve ? { carga: antes.carga, repeticoes: antes.repeticoes } : sugestao]);
  descansarDepoisDe(posicao, Date.now());
  mudou();
}

export function mudarQuedas(posicao, indice, quedas) {
  trocarSeries(posicao, treino.itens[posicao].series.map((serie, i) => (i === indice ? { ...serie, quedas } : serie)));
}

// --- A lista do treino ---

/** Só com a ligação de cada item com a ficha: sem ela, o servidor tiraria da ficha o que está nela. */
export const podeMudarAFicha = () => Boolean(treino?.idFicha) && treino.itens.every((item) => "id_item_ficha" in item);

/** Troca a lista do dia e, com nosProximos, a da ficha. */
function trocarItens(novos, nosProximos) {
  const antes = treino.itens;
  const ondeEstava = (posicao) => antes[posicao]?.chave;
  const atual = ondeEstava(treino.posicao ?? 0);
  const contando = treino.contagem && ondeEstava(treino.contagem.posicao);

  // A lista pode ter sido montada antes de algo mudar (o "Desfazer"): as séries e o id valem os de agora.
  const deAgora = new Map(antes.map((item) => [item.chave, item]));
  treino.itens = semGrupoSozinho(novos).map((item) => ({
    ...item,
    series: deAgora.get(item.chave)?.series ?? item.series,
    id_item_treino: item.id_item_treino ?? treino.ids?.[item.id_item_ficha] ?? null,
  }));
  const ficaram = new Set(treino.itens.map((item) => item.chave));
  const conhecidos = new Map(todosOsItens({ itens: antes, fora: treino.fora }).map((item) => [item.chave, item]));
  treino.fora = [...conhecidos.values()]
    .filter((item) => !ficaram.has(item.chave))
    .map((item) => ({ ...item, series: item.series.filter((serie) => serie.feita) }))
    .filter((item) => item.series.length);

  // Posições são índices na lista: acompanham o exercício.
  const posicaoDe = (qual) => treino.itens.findIndex((item) => item.chave === qual);
  treino.posicao = Math.max(0, posicaoDe(atual) >= 0 ? posicaoDe(atual) : Math.min(treino.posicao ?? 0, treino.itens.length - 1));
  if (treino.contagem) {
    const posicao = posicaoDe(contando);
    if (posicao < 0 && treino.contagem.tipo === "serie") treino.contagem = null;
    else treino.contagem = { ...treino.contagem, posicao: posicao < 0 ? treino.posicao : posicao };
  }
  vigiar();
  fila.colocar({
    tipo: "itens",
    idTreino: treino.id,
    corpo: {
      itens: treino.itens.map(({ id_item_treino, id_item_ficha, exercicio, descanso_s, grupo, observacao }) => ({ id_item_treino, id_item_ficha, id_exercicio: exercicio.id_exercicio, descanso_s, grupo, observacao })),
      salvar_na_ficha: Boolean(nosProximos) && podeMudarAFicha(),
    },
  });
  avisarTela();
}

/** O item com outro exercício: mesmas metas, nas séries que faltam. As feitas ficam com o antigo. */
function substituto(item, exercicio, dados) {
  const faltam = item.series.filter((serie) => !serie.feita);
  const planejadas = (faltam.length ? faltam : item.series).map(({ id_serie_planejada, tipo, extras, planejada, repeticoes, duracao_s }) => ({ id_serie_planejada, tipo, extras, repeticoes, duracao_s, ...planejada }));
  const novo = { ...item, chave: crypto.randomUUID(), exercicio, observacao: null };
  return { ...novo, series: planejadas.map((_, i) => linha({ exercicio, series: planejadas }, i, dados)) };
}

function acrescentado(exercicio, planejadas, dados) {
  return {
    chave: crypto.randomUUID(),
    id_item_treino: crypto.randomUUID(),
    id_item_ficha: null,
    exercicio,
    descanso_s: dados.fichas?.find((ficha) => ficha.id_ficha === treino.idFicha)?.descanso_padrao_s ?? 90,
    grupo: null,
    observacao: null,
    series: planejadas.map((_, i) => linha({ exercicio, series: planejadas }, i, dados)),
  };
}

/** As mesmas funções de edicao.js, para reaproveitar as folhas de telas/treino/. */
export function edicaoDoTreino(dados) {
  return {
    dados,
    ficha: () => treino,
    salvarItem(_, posicao, { series: novas, ...mudancas }, nosProximos) {
      if (novas) trocarSeries(posicao, novas);
      else trocarItens(treino.itens.map((item, i) => (i === posicao ? { ...item, ...mudancas } : item)), nosProximos);
    },
    salvarItens: (_, itens, nosProximos) => trocarItens(itens, nosProximos),
    descansoEmTodos: (_, segundos, nosProximos) => trocarItens(treino.itens.map((item) => ({ ...item, descanso_s: segundos })), nosProximos),
    substituto: (item, exercicio) => substituto(item, exercicio, dados),
    acrescentado: (exercicio, planejadas) => acrescentado(exercicio, planejadas, dados),
    escolherPesos: (_, posicao, carga, quais) => trocarSeries(posicao, treino.itens[posicao].series.map((serie, i) => (quais(serie, i) && Number(serie.carga) !== Number(carga) ? { ...serie, carga } : serie))),
    tirarSerie(_, posicao, indice) {
      if (treino.itens[posicao].series[indice].feita) desmarcar(posicao, indice);
      trocarSeries(posicao, treino.itens[posicao].series.filter((__, i) => i !== indice));
    },
  };
}

// --- Contagens: descanso e série de tempo ---
// Guardam o começo e o fim, e não quanto falta: com a tela apagada, o relógio do navegador atrasa.

let vigia = null;

function descansarDepoisDe(posicao, quando) {
  const { itens } = treino;
  const seguinte = proxima(posicao);
  // Bi-set: o descanso só vem depois de fazer uma série de cada.
  const alterna = seguinte && seguinte.posicao !== posicao && itens[posicao].grupo && itens[seguinte.posicao].grupo === itens[posicao].grupo && uteisFeitas(itens[seguinte.posicao]) < uteisFeitas(itens[posicao]);
  const segundos = itens[posicao].descanso_s;
  const fim = quando + segundos * 1000;
  treino.contagem = !seguinte || alterna || fim <= Date.now() ? null : { tipo: "descanso", posicao, inicio: quando, fim };
  vigiar();
}

export function comecarSerie(posicao, indice) {
  const serie = treino.itens[posicao].series[indice];
  treino.contagem = { tipo: "serie", posicao, chave: serie.chave, inicio: Date.now(), fim: Date.now() + serie.duracao_s * 1000 };
  mudou();
}

/** Termina antes: a série de tempo vale pelo que foi feito; o descanso é pulado. */
export function pararContagem() {
  const { contagem } = treino;
  treino.contagem = null;
  if (contagem?.tipo === "serie") terminarSerie(contagem, Date.now());
  mudou();
}

export function cancelarContagem() {
  treino.contagem = null;
  mudou();
}

export function somarAoDescanso(segundos) {
  const { contagem } = treino;
  contagem.fim += segundos * 1000;
  if (contagem.fim <= Date.now()) treino.contagem = null;
  mudou();
}

function terminarSerie({ posicao, chave: qual, inicio }, quando) {
  const indice = treino.itens[posicao]?.series.findIndex((serie) => serie.chave === qual);
  if (indice >= 0) marcar(posicao, indice, { duracao: Math.max(1, Math.round((quando - inicio) / 1000)), quando });
}

function conferir() {
  const contagem = treino?.contagem;
  if (!contagem || Date.now() < contagem.fim) return;
  const naHora = Date.now() - contagem.fim < ALARME_ATRASADO;
  if (naHora) alarmar();
  treino.contagem = null;
  if (contagem.tipo === "serie") terminarSerie(contagem, contagem.fim);
  vigiar();
  salvar();
  avisarTela(contagem.tipo === "descanso" && naHora ? { fimDoDescanso: true } : {});
}

function vigiar() {
  clearInterval(vigia);
  vigia = treino?.contagem ? setInterval(conferir, 250) : null;
  manterAcesa(Boolean(treino?.contagem));
}

// --- Consultas ---

export const treinoAtual = () => treino;
export const treinoConcluido = () => concluido;
export const pendentes = () => fila.itens.length;
/** Séries que ainda não chegaram ao servidor. */
export const seriesPendentes = () => fila.itens.filter((tarefa) => tarefa.tipo === "serie").length;
export const parada = () => fila.parada();
export const enviar = () => fila.enviar();
export const liberarFila = () => fila.liberar();
