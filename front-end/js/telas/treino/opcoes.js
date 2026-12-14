// Os menus de três pontos: o do exercício (folha) e o da ficha (suspenso), com as vistas que eles abrem.
// Todas recebem o alvo { edicao, idFicha, posicao, emTreino } e leem o item na hora, porque ele muda.
// No treino em andamento (emTreino), cada mudança pergunta se vale só hoje ou também nos próximos.
import { avisar } from "../../avisos.js";
import { miniatura } from "../../componentes/figura.js";
import { abrirFolha } from "../../componentes/folha.js";
import { abrirMenu } from "../../componentes/menu.js";
import { rodaDeNumeros, rodasDePeso, rodasDeTempo } from "../../componentes/roda.js";
import { el, icone } from "../../dom.js";
import { tempo } from "../../formatos.js";
import { buscarNoAparelho, parecidosNoAparelho } from "../../treino/catalogo.js";
import { completarUltima } from "../../treino/dados.js";
import { descansoDoItem, ehAquecimento, pesoDaSerie } from "../../treino/resumo.js";
import { vistaComoFazer } from "./como-fazer.js";
import { musculos, vistaEscolher } from "./escolher.js";
import { botoesDeAlcance, vistaAlcance } from "./alcance.js";
import { caixa, pronto } from "./serie.js";

const DESCANSO_MAXIMO = 3600;
const DESCANSO_COMUM = 90;
const MAXIMO_SERIES = 20;

const fichaDe = ({ edicao, idFicha }) => edicao.ficha(idFicha);
const itemDe = (alvo) => fichaDe(alvo).itens[alvo.posicao];
const textoDoDescanso = (segundos) => (segundos ? tempo(segundos) : "sem");

export function opcao(nomeDoIcone, texto, aoTocar, { detalhe, perigo, simbolo = "seta", ...atributos } = {}) {
  return el(
    "li",
    {},
    el(
      "button",
      { type: "button", class: perigo ? "opcao perigo" : "opcao", "data-chave": nomeDoIcone, onclick: aoTocar, ...atributos },
      el("span", { class: "redondo" }, icone(nomeDoIcone)),
      el("span", { texto }),
      detalhe && el("small", { texto: detalhe }),
      icone(simbolo),
    ),
  );
}

export const botaoOpcoes = (rotulo, aoTocar) => el("button", { type: "button", class: "tres-pontos", "aria-label": rotulo, onclick: aoTocar }, icone("pontos"));

/** editarOrdem(): põe a lista da tela no modo de arrastar. */
export function vistaOpcoesDoExercicio(alvo, { editarOrdem }) {
  let expandido = false;
  return (folha) => {
    const ficha = fichaDe(alvo);
    const item = itemDe(alvo);
    const { exercicio, grupo } = item;
    const noGrupo = ficha.itens.filter((outro) => grupo && outro.grupo === grupo).length;
    const mais = el(
      "ul",
      { class: "lista-opcoes", id: "mais-opcoes" },
      opcao("lapis", exercicio.tipo === "tempo" ? "Editar séries e tempo" : "Editar séries, reps e peso", () => folha.abrir(vistaSeries(alvo))),
      opcao("como", "Como fazer", () => folha.abrir(vistaComoFazer(exercicio))),
      opcao("nota", item.observacao ? "Editar nota" : "Adicionar nota", () => folha.abrir(vistaNota(alvo))),
    );
    mais.hidden = !expandido;
    const expandir = (evento) => {
      expandido = !expandido;
      mais.hidden = !expandido;
      evento.currentTarget.setAttribute("aria-expanded", String(expandido));
      if (expandido) mais.scrollIntoView({ block: "nearest", behavior: document.documentElement.hasAttribute("data-calmo") ? "auto" : "smooth" });
    };
    return {
      titulo: exercicio.nome,
      sub: musculos(exercicio),
      centro: true,
      topo: miniatura(exercicio),
      corpo: [
        el(
          "ul",
          { class: "lista-opcoes" },
          opcao("troca", "Substituir exercício", () => folha.abrir(vistaSubstituir(alvo, { noMenu: true }))),
          grupo
            ? opcao("biset", noGrupo > 2 ? "Remover do bi-set" : "Desfazer bi-set", () => sairDoBiSet(alvo, folha), { simbolo: "fechar" })
            : ficha.itens.length > 1 && opcao("biset", "Adicionar a um bi-set", () => folha.abrir(vistaBiSet(alvo))),
          opcao("descanso", "Editar descanso", () => folha.abrir(vistaDescanso(alvo)), { detalhe: textoDoDescanso(descansoDoItem(ficha, item)) }),
          ficha.itens.length > 1 && opcao("pega", "Reordenar exercício", () => folha.fechar(editarOrdem)),
          opcao("lixo", "Remover da ficha", () => folha.abrir(vistaRemover(alvo)), { perigo: true }),
          opcao("pontos-h", "Mais opções", expandir, { simbolo: "seta-baixo", "aria-expanded": String(expandido), "aria-controls": "mais-opcoes" }),
        ),
        mais,
      ],
    };
  };
}

/** O botão redondo da ficha, que abre o menu suspenso. */
export function botaoDaFicha(alvo, { editarOrdem }) {
  const abrir = (evento) => {
    const { itens, descanso_padrao_s: descanso } = fichaDe(alvo);
    abrirMenu(evento.currentTarget, alvo.emTreino ? "Opções do treino" : "Opções da ficha", [
      { icone: "mais", texto: "Adicionar exercício", acao: () => abrirFolha(vistaAdicionar(alvo)) },
      itens.length > 1 && { icone: "pega", texto: "Reordenar exercícios", acao: editarOrdem },
      { icone: "descanso", texto: "Mesmo descanso para todos", detalhe: alvo.emTreino ? null : textoDoDescanso(descanso), acao: () => abrirFolha(vistaDescanso(alvo)) },
    ]);
  };
  return el("button", { type: "button", class: "redondo", "aria-label": alvo.emTreino ? "Opções do treino" : "Opções da ficha", "aria-haspopup": "menu", "aria-expanded": "false", onclick: abrir }, icone("ficha-opcoes"));
}

/** Escolher com qual exercício da ficha este vai alternar. Os dois ficam um embaixo do outro. */
export function vistaBiSet(alvo) {
  return (folha) => {
    const { itens } = fichaDe(alvo);
    const este = itemDe(alvo);
    function juntar(outro) {
      const usados = new Set(itens.map((item) => item.grupo));
      const grupo = outro.grupo ?? itens.findIndex((_, i) => !usados.has(i + 1)) + 1;
      const marcado = { ...este, grupo };
      let nova;
      if (outro.grupo) {
        // O grupo fica onde está, e este vai para o fim dele.
        nova = itens.filter((item) => item !== este);
        nova.splice(nova.findLastIndex((item) => item.grupo === grupo) + 1, 0, marcado);
      } else {
        nova = itens.filter((item) => item !== outro).flatMap((item) => (item === este ? [marcado, { ...outro, grupo }] : [item]));
      }
      aplicar(alvo, folha, nova, { pergunta: "Fazer bi-set?", explicacao: `${este.exercicio.nome} e ${outro.exercicio.nome}, alternados.`, aviso: `Bi-set com ${outro.exercicio.nome}.` });
    }
    return {
      titulo: "Fazer bi-set com",
      sub: este.exercicio.nome,
      centro: true,
      corpo: el(
        "ul",
        { class: "lista-exercicios separada" },
        itens
          .filter((item) => item !== este)
          .map((outro) =>
            el(
              "li",
              {},
              el(
                "button",
                { type: "button", class: "lista-abre", onclick: () => juntar(outro) },
                miniatura(outro.exercicio),
                el("span", { class: "lista-texto" }, el("strong", { texto: outro.exercicio.nome }), el("small", { texto: outro.grupo ? "Já em um bi-set" : musculos(outro.exercicio) })),
                icone("mais"),
              ),
            ),
          ),
      ),
    };
  };
}

export const sairDoBiSet = (alvo, folha) =>
  aplicar(
    alvo,
    folha,
    fichaDe(alvo).itens.map((item, i) => (i === alvo.posicao ? { ...item, grupo: null } : item)),
    { pergunta: "Desfazer bi-set?", explicacao: "Os exercícios voltam a ser feitos um de cada vez.", aviso: "Bi-set desfeito." },
  );

/** Séries, reps e peso de uma vez: vale para todas as séries, menos o aquecimento. */
function vistaSeries(alvo) {
  return (folha) => {
    const item = itemDe(alvo);
    const { exercicio, series } = item;
    const deTempo = exercicio.tipo === "tempo";
    const uteis = series.filter((serie) => !ehAquecimento(serie));
    const modelo = uteis[0] ?? { tipo: "normal", repeticoes: deTempo ? null : 10, repeticoes_max: null, duracao_s: deTempo ? 30 : null, extras: null };
    const cargaInicial = pesoDaSerie(item, Math.max(0, series.indexOf(uteis[0])), alvo.edicao.dados) ?? "0";
    let quantas = uteis.length || 1;
    let meta = null; // só o que a pessoa mexeu: "8~12" continua se ela mudar só o peso
    let segundos = modelo.duracao_s ?? 30;
    let carga = null;

    const conta = (n) => (n === 1 ? "série" : "séries");
    const unidade = el("span", { texto: conta(quantas) });
    const rodas = [
      rodaDeNumeros({ de: 1, ate: MAXIMO_SERIES - (series.length - uteis.length), valor: quantas, rotulo: "Séries", estreita: true, aoMudar: (n) => ((quantas = n), (unidade.textContent = conta(n))) }),
      unidade,
    ];
    if (deTempo) {
      rodas.push(...rodasDeTempo(segundos, (s) => ((segundos = Math.max(1, s)), (meta = { duracao_s: segundos }))));
    } else {
      rodas.push(
        rodaDeNumeros({ de: 1, ate: 50, valor: modelo.repeticoes ?? 10, rotulo: "Repetições", estreita: true, aoMudar: (n) => (meta = { repeticoes: n, repeticoes_max: null }) }),
        el("span", { texto: "reps" }),
        ...rodasDePeso({ carga: cargaInicial, aoMudar: (nova) => (carga = nova) }),
        el("span", { texto: "kg" }),
      );
    }

    function aplicar() {
      if (quantas !== uteis.length || meta) {
        const ultima = uteis.at(-1) ?? modelo;
        // Ao diminuir, saem as do fim; as novas repetem a última como série normal.
        const novas = Array.from({ length: quantas }, (_, i) => ({ ...(uteis[i] ?? { ...ultima, id_serie_planejada: null, tipo: "normal", extras: null, repeticoes: ultima.repeticoes ?? (deTempo ? null : 10) }), ...meta }));
        const ficam = new Set(uteis.slice(0, quantas));
        const lista = series.filter((serie) => ehAquecimento(serie) || ficam.has(serie)).map((serie) => (ehAquecimento(serie) ? serie : novas[uteis.indexOf(serie)]));
        alvo.edicao.salvarItem(alvo.idFicha, alvo.posicao, { series: [...lista, ...novas.slice(uteis.length)] });
      }
      if (carga !== null && Number(carga) !== Number(cargaInicial)) alvo.edicao.escolherPesos(alvo.idFicha, alvo.posicao, carga, (serie) => !ehAquecimento(serie));
    }

    return {
      titulo: deTempo ? "Séries e tempo" : "Séries, reps e peso",
      sub: exercicio.nome,
      centro: true,
      corpo: [
        el("div", { class: "rodas" }, rodas),
        el("p", { class: "folha-ajuda", texto: `Vale para todas as séries${series.length > uteis.length ? ", menos o aquecimento" : ""}.${deTempo ? "" : " O peso fica neste aparelho, para o próximo treino."}` }),
      ],
      pe: pronto(folha),
      aoSair: (fica) => !fica && aplicar(),
    };
  };
}

/** Com posicao, o descanso do exercício (e a opção de usar em todos). Sem ela, o da ficha toda. */
export function vistaDescanso(alvo) {
  const daFicha = alvo.posicao === undefined;
  return (folha) => {
    const ficha = fichaDe(alvo);
    // No treino não há um padrão: "de todos" parte do tempo do primeiro exercício.
    const inicial = daFicha ? (ficha.descanso_padrao_s ?? ficha.itens[0].descanso_s) : descansoDoItem(ficha, itemDe(alvo));
    // Desligado, as rodas guardam um tempo para quando ligar de novo.
    let segundos = inicial || ficha.descanso_padrao_s || DESCANSO_COMUM;
    const emTodos = caixa("Usar em todos os exercícios");
    const rodas = el("div", { class: "rodas" }, rodasDeTempo(segundos, (s) => (segundos = Math.min(DESCANSO_MAXIMO, s))));
    const chave = el("input", { type: "checkbox", role: "switch", class: "chave", onchange: mostrar });
    chave.checked = inicial > 0;
    function mostrar() {
      rodas.classList.toggle("apagada", !chave.checked);
      rodas.inert = !chave.checked;
    }
    mostrar();
    const escolhido = () => (chave.checked ? segundos : 0);
    function salvarNoTreino(nosProximos) {
      const todos = daFicha || emTodos.campo.checked;
      const mudou = todos || escolhido() !== inicial;
      folha.voltar(() => {
        if (todos) alvo.edicao.descansoEmTodos(null, escolhido(), nosProximos);
        else if (mudou) alvo.edicao.salvarItem(null, alvo.posicao, { descanso_s: escolhido() }, nosProximos);
      });
    }
    return {
      titulo: daFicha ? "Descanso de todos" : itemDe(alvo).exercicio.nome,
      sub: daFicha && ficha.nome,
      centro: true,
      corpo: [el("label", { class: "linha-chave" }, "Descanso", chave), rodas, !daFicha && emTodos.elemento],
      pe: alvo.emTreino ? botoesDeAlcance(salvarNoTreino) : pronto(folha),
      aoSair(fica) {
        if (fica || alvo.emTreino) return;
        const novo = escolhido();
        if (emTodos.campo.checked || (daFicha && (novo !== inicial || ficha.itens.some((item) => item.descanso_s !== null)))) alvo.edicao.descansoEmTodos(alvo.idFicha, novo);
        else if (novo !== inicial) alvo.edicao.salvarItem(alvo.idFicha, alvo.posicao, { descanso_s: novo });
      },
    };
  };
}

export function vistaNota(alvo) {
  return (folha) => {
    const { exercicio, observacao } = itemDe(alvo);
    const campo = el("input", { class: "entrada", id: "nota", name: "nota", maxlength: 500, autocomplete: "off", enterkeyhint: "done", placeholder: "Ex.: banco no furo 3…" });
    campo.value = observacao ?? "";
    campo.addEventListener("keydown", (evento) => evento.key === "Enter" && folha.voltar());
    return {
      titulo: "Nota",
      sub: exercicio.nome,
      centro: true,
      corpo: [el("label", { class: "sr", for: "nota", texto: `Nota de ${exercicio.nome}` }), campo],
      pe: pronto(folha),
      aoSair(fica) {
        const texto = campo.value.trim() || null;
        // A nota (regulagem do banco, pegada) serve para as próximas vezes: no treino, vai sempre para a ficha.
        if (!fica && texto !== observacao) alvo.edicao.salvarItem(alvo.idFicha, alvo.posicao, { observacao: texto }, true);
      },
    };
  };
}

export function vistaRemover(alvo) {
  return (folha) => {
    const { exercicio, series } = itemDe(alvo);
    const { nome } = exercicio;
    const sem = () => fichaDe(alvo).itens.filter((_, i) => i !== alvo.posicao);
    if (alvo.emTreino) {
      const feitas = series.filter((serie) => serie.feita).length;
      return {
        titulo: `Remover ${nome}?`,
        centro: true,
        corpo: el("p", { class: "folha-ajuda", texto: feitas ? `${feitas === 1 ? "A série já feita continua" : `As ${feitas} séries já feitas continuam`} no treino.` : "Você pode adicionar de novo quando quiser." }),
        pe: botoesDeAlcance((nosProximos) => folha.fechar(() => mudarNoTreino(alvo, sem(), `${nome} saiu do treino.`, nosProximos))),
      };
    }
    // Só depois de fechar: a folha do exercício, atrás, ainda mostra este item.
    const remover = () => folha.fechar(() => alvo.edicao.salvarItens(alvo.idFicha, sem()));
    return {
      titulo: `Remover ${nome}?`,
      centro: true,
      corpo: el("p", { class: "folha-ajuda", texto: "O histórico do exercício continua guardado." }),
      pe: el("div", { class: "dupla" }, el("button", { type: "button", class: "btn", texto: "Cancelar", onclick: () => folha.voltar() }), el("button", { type: "button", class: "btn btn-acao", texto: "Remover", onclick: remover })),
    };
  };
}

/** Salva a lista nova e deixa desfazer por alguns segundos. */
export function comDesfazer(alvo, itens, texto) {
  const antes = fichaDe(alvo).itens;
  alvo.edicao.salvarItens(alvo.idFicha, itens);
  return () => {
    // Sem internet, o envio pode falhar antes de a folha fechar: a lista já voltou, e o aviso do erro está na tela.
    if (fichaDe(alvo).itens === antes) return;
    avisar(texto, { acao: { texto: "Desfazer", executar: () => alvo.edicao.salvarItens(alvo.idFicha, antes) } });
  };
}

/** Desfazer só existe para "só hoje": a ficha já teria perdido as metas do que saiu. */
export function mudarNoTreino(alvo, itens, texto, nosProximos) {
  const antes = fichaDe(alvo).itens;
  alvo.edicao.salvarItens(null, itens, nosProximos);
  avisar(nosProximos ? `${texto} Vale nos próximos também.` : texto, { acao: nosProximos ? null : { texto: "Desfazer", executar: () => alvo.edicao.salvarItens(null, antes, false) } });
}

/** Fora do treino, salva e deixa desfazer. No treino, pergunta antes o alcance da mudança. */
function aplicar(alvo, folha, itens, { pergunta, explicacao, aviso, depois }) {
  if (!alvo.emTreino) return folha.fechar(comDesfazer(alvo, itens, aviso));
  folha.abrir(
    vistaAlcance({
      titulo: pergunta,
      texto: explicacao,
      aoEscolher(nosProximos) {
        depois?.();
        mudarNoTreino(alvo, itens, aviso, nosProximos);
      },
    }),
  );
}

/** noMenu: aberta pelos três pontos da lista, que saem junto; senão volta à folha do exercício. */
export function vistaSubstituir(alvo, { noMenu = false } = {}) {
  const item = itemDe(alvo);
  return vistaEscolher({
    titulo: "Substituir exercício",
    trocando: item.exercicio,
    rota: `/exercicios/${item.exercicio.id_exercicio}/equivalentes?limit=50`,
    fora: new Set(fichaDe(alvo).itens.map((outro) => outro.exercicio.id_exercicio)),
    semRede: alvo.emTreino && (() => parecidosNoAparelho(item.exercicio)),
    async aoEscolher(exercicio, folha) {
      if (alvo.emTreino) {
        await completarUltima(alvo.edicao.dados, exercicio.id_exercicio);
        const trocado = alvo.edicao.substituto(item, exercicio);
        const itens = fichaDe(alvo).itens.map((outro, i) => (i === alvo.posicao ? trocado : outro));
        // A folha do exercício novo sobe antes do aviso, que entra nela.
        return aplicar(alvo, folha, itens, { pergunta: "Trocar o exercício?", explicacao: `${exercicio.nome} no lugar de ${item.exercicio.nome}.`, aviso: `${exercicio.nome} entrou no lugar.`, depois: alvo.reabrir });
      }
      // Para a API é outro item, com as mesmas metas: as séries já feitas continuam no exercício antigo.
      const novo = { ...item, id_item_ficha: null, exercicio, observacao: null, series: item.series.map((serie) => ({ ...serie, id_serie_planejada: null })) };
      const mostrarAviso = comDesfazer(alvo, fichaDe(alvo).itens.map((outro, i) => (i === alvo.posicao ? novo : outro)), `${exercicio.nome} entrou no lugar.`);
      if (noMenu) folha.fechar(mostrarAviso);
      else folha.voltar(mostrarAviso);
    },
  });
}

/** Exercício que entra numa ficha: três séries para a pessoa ajustar depois. */
export function itemNovo(exercicio) {
  const deTempo = exercicio.tipo === "tempo";
  const serie = { id_serie_planejada: null, tipo: "normal", repeticoes: deTempo ? null : 10, repeticoes_max: null, duracao_s: deTempo ? 30 : null, extras: null };
  return { id_item_ficha: null, exercicio, descanso_s: null, grupo: null, observacao: null, series: [serie, { ...serie }, { ...serie }] };
}

export function vistaAdicionar(alvo) {
  return vistaEscolher({
    titulo: "Adicionar exercício",
    busca: true,
    fora: new Set(fichaDe(alvo).itens.map((item) => item.exercicio.id_exercicio)),
    semRede: alvo.emTreino && buscarNoAparelho,
    async aoEscolher(exercicio, folha) {
      const novo = itemNovo(exercicio);
      if (alvo.emTreino) {
        await completarUltima(alvo.edicao.dados, exercicio.id_exercicio);
        const itens = [...fichaDe(alvo).itens, alvo.edicao.acrescentado(exercicio, novo.series)];
        return aplicar(alvo, folha, itens, { pergunta: "Adicionar ao treino?", explicacao: `${exercicio.nome} entra no fim da lista.`, aviso: `${exercicio.nome} entrou no fim do treino.` });
      }
      folha.fechar(comDesfazer(alvo, [...fichaDe(alvo).itens, novo], `${exercicio.nome} entrou no fim da ficha.`));
    },
  });
}
