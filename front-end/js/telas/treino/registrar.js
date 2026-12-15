// A folha do exercício durante o treino: cada série se marca com um toque, e o descanso começa
// sozinho. Tocar no tipo, nas reps ou no peso abre as mesmas rodas de fora do treino.
import { barraDeTempo, relogio } from "../../componentes/contagem.js";
import { miniatura } from "../../componentes/figura.js";
import { abrirFolha } from "../../componentes/folha.js";
import { rodaDeNumeros, rodasDePeso } from "../../componentes/roda.js";
import { el, icone } from "../../dom.js";
import { carga, duracao, tempo } from "../../formatos.js";
import { TIPOS_DE_SERIE } from "../../treino/nomes.js";
import * as registro from "../../treino/registro.js";
import { ehAquecimento, falado, meta, pesoDaSerie } from "../../treino/resumo.js";
import { vistaComoFazer } from "./como-fazer.js";
import { vistaConcluir } from "./concluir.js";
import { sairDoBiSet, vistaBiSet, vistaDescanso, vistaNota, vistaRemover, vistaSubstituir } from "./opcoes.js";
import { vistaMeta, vistaPeso, vistaTipo } from "./serie.js";

const MAXIMO_SERIES = 20;
const MAXIMO_QUEDAS = 10;
const RECORDES = { carga: "Recorde de carga", repeticoes: "Recorde de repetições", duracao: "Recorde de tempo" };
const ESPERA_PARA_AVANCAR = 450; // o tempo de ver a última série ficar marcada
const PARTES = { dropset: "queda", rest_pause: "pausa" };
const FEMININO = { queda: "Queda", pausa: "Pausa" };

const textoDaParte = ({ carga: kg, repeticoes }) => (Number(kg) ? `${carga(kg)} × ${repeticoes}` : String(repeticoes));

/** "Série 2" ou "Aquecimento". A numeração pula o aquecimento. */
function nomeDaSerie(item, indice) {
  if (ehAquecimento(item.series[indice])) return "Aquecimento";
  return `Série ${item.series.slice(0, indice + 1).filter((serie) => !ehAquecimento(serie)).length}`;
}

/** Quanto já foi registrado no exercício: séries e quedas. */
const andamento = ({ series }) => series.reduce((soma, serie) => soma + (serie.feita ? 1 + serie.quedas.length : 0), 0);

/** Num drop-set ou rest-pause recém-marcado, ainda faltam as quedas planejadas? */
function faltamQuedas({ series }) {
  const feitas = series.filter((serie) => serie.feita);
  if (!feitas.length) return false;
  const ultima = feitas.reduce((a, b) => (b.feita.concluida_em >= a.feita.concluida_em ? b : a));
  return Boolean(PARTES[ultima.tipo]) && ultima.quedas.length !== (ultima.extras ?? 1);
}

/** alvo: { posicao, dados }. Quando a próxima série é de outro exercício (este terminou, ou é a vez
 *  do par no bi-set), esta folha fecha e abre a dele. */
export function vistaRegistrar(alvo) {
  const edicao = registro.edicaoDoTreino(alvo.dados);
  let anunciar = "";
  let chaveDoItem = null;
  let anterior = null; // andamento no último desenho; null: a folha acabou de abrir

  return (folha) => {
    const treino = registro.treinoAtual();
    const item = treino?.itens[alvo.posicao];
    if (!item) return { titulo: "Treino encerrado", viva: true, corpo: el("p", { class: "folha-ajuda", texto: "Ele não está mais em andamento." }) };
    if (item.chave !== chaveDoItem) {
      // A lista mudou por baixo (trocou o exercício): recomeça a comparação do andamento.
      chaveDoItem = item.chave;
      anterior = null;
    }
    const { exercicio, grupo, observacao, series } = item;
    const deTempo = exercicio.tipo === "tempo";
    const seguinte = registro.proxima(alvo.posicao);
    const daqui = seguinte?.posicao === alvo.posicao ? seguinte.indice : -1;
    const base = { edicao, posicao: alvo.posicao, emTreino: true };
    const anuncio = el("p", { class: "sr", role: "status" });

    function marcar(indice) {
      const serie = series[indice];
      if (serie.feita) return registro.desmarcar(alvo.posicao, indice);
      if (!deTempo && !serie.repeticoes) return folha.abrir(vistaMeta({ ...base, indice, nome: nomeDaSerie(item, indice) }));
      anunciar = `${nomeDaSerie(item, indice)} feita.`;
      registro.marcar(alvo.posicao, indice);
    }

    const irPara = (posicao) => folha.fechar(() => abrirFolha(vistaRegistrar({ posicao, dados: alvo.dados })));
    const agora = andamento(item);
    // Só depois de registrar algo aqui: abrir um exercício pronto para conferir não manda a pessoa embora.
    if (anterior !== null && agora > anterior && seguinte && daqui < 0 && !faltamQuedas(item)) setTimeout(() => folha.naFrente() && irPara(seguinte.posicao), ESPERA_PARA_AVANCAR);
    anterior = agora;

    const atalho = (chave, nomeDoIcone, texto, acao, atributos) => el("button", { type: "button", class: "atalho", "data-chave": chave, onclick: acao, ...atributos }, icone(nomeDoIcone), texto);

    const celula = (chave, rotulo, vista, ...filhos) => el("button", { type: "button", class: "celula", "data-chave": chave, "aria-label": `${rotulo}: mudar`, onclick: () => folha.abrir(vista) }, ...filhos);

    const linhas = series.map((serie, i) => {
      const { letra } = TIPOS_DE_SERIE[serie.tipo];
      const nome = nomeDaSerie(item, i);
      const alvoDaSerie = { ...base, indice: i, nome };
      const kg = pesoDaSerie(item, i, alvo.dados);
      const feito = meta(serie);
      const parte = PARTES[serie.tipo];
      return el(
        "li",
        { class: ["registro", deTempo && "sem-peso", serie.feita && "feita", i === daqui && "da-vez"].filter(Boolean).join(" ") },
        celula(`tipo-${i}`, nome, vistaTipo(alvoDaSerie), el("span", { class: letra && `letra ${serie.tipo}`, texto: letra || nome.replace("Série ", "") })),
        celula(`meta-${i}`, `${nome}, ${feito}${deTempo ? "" : " repetições"}`, vistaMeta(alvoDaSerie), feito, serie.meta && serie.meta !== feito && el("small", { texto: `meta ${serie.meta}` })),
        !deTempo && celula(`peso-${i}`, `${nome}, ${kg ? `${carga(kg)} quilos` : "sem peso"}`, vistaPeso(alvoDaSerie), kg ? carga(kg) : "–"),
        el("button", { type: "button", class: "visto", "data-chave": `marca-${i}`, "aria-pressed": String(Boolean(serie.feita)), "aria-label": `${nome}, ${falado(feito)}${kg ? `, ${carga(kg)} quilos` : ""}: feita`, onclick: () => marcar(i) }, icone("feito")),
        serie.feita &&
          (parte || serie.feita.recordes.length > 0) &&
          el(
            "div",
            { class: "registro-extra" },
            serie.feita.recordes.map((tipo) => el("span", { class: "recorde", texto: RECORDES[tipo] })),
            parte && serie.quedas.length > 0 && el("span", { class: "partes" }, el("span", { texto: textoDaParte({ ...serie, carga: kg }) }), ...serie.quedas.flatMap((queda, q) => [el("span", { "aria-hidden": "true", texto: "→" }), el("button", { type: "button", "data-chave": `queda-${i}-${q}`, "aria-label": `${FEMININO[parte]} ${q + 1}, ${textoDaParte(queda)}: mudar`, texto: textoDaParte(queda), onclick: () => folha.abrir(vistaQueda(alvo.posicao, i, q)) })])),
            parte && serie.quedas.length < MAXIMO_QUEDAS && el("button", { type: "button", class: "mais-queda", "data-chave": `mais-queda-${i}`, onclick: () => registro.adicionarQueda(alvo.posicao, i, alvo.dados) }, icone("mais"), parte),
          ),
      );
    });

    const principal = (texto, acao) => el("button", { type: "button", class: "btn btn-acao", "data-chave": "principal", onclick: acao }, texto);

    function pe() {
      if (treino.contagem) return painel(treino.contagem);
      if (!seguinte) return principal("Concluir treino", () => folha.abrir(vistaConcluir(alvo.dados)));
      if (daqui < 0) return principal(el("span", { class: "proximo" }, el("small", { texto: "Próximo exercício" }), el("span", { texto: treino.itens[seguinte.posicao].exercicio.nome })), () => irPara(seguinte.posicao));
      const nome = nomeDaSerie(item, daqui);
      if (deTempo) return principal(`Começar ${duracao(series[daqui].duracao_s)}`, () => registro.comecarSerie(alvo.posicao, daqui));
      return principal(`Concluir ${nome.toLowerCase()}`, () => marcar(daqui));
    }

    function painel(contagem) {
      const botao = (texto, rotulo, acao, chave) => el("button", { type: "button", "data-chave": chave, "aria-label": rotulo, texto, onclick: acao });
      if (contagem.tipo === "serie") {
        const emQual = treino.itens[contagem.posicao].exercicio;
        return el("section", { class: "contagem", "aria-label": "Série em andamento" }, barraDeTempo(contagem), el("p", { texto: `Valendo: ${emQual.nome}` }), el("div", {}, botao("Cancelar", null, registro.cancelarContagem, "cancelar"), relogio(contagem), botao("Parar", "Parar e registrar o tempo feito", registro.pararContagem, "principal")));
      }
      const outro = seguinte && seguinte.posicao !== alvo.posicao;
      return el(
        "section",
        { class: "contagem", "aria-label": "Descanso" },
        barraDeTempo(contagem),
        // Só quando a folha não avança sozinha: falta registrar as quedas ou a pessoa voltou a um exercício pronto.
        outro && el("button", { type: "button", class: "contagem-depois", "data-chave": "depois", onclick: () => irPara(seguinte.posicao) }, el("span", { texto: `Próximo: ${treino.itens[seguinte.posicao].exercicio.nome}` }), icone("seta")),
        el(
          "div",
          {},
          botao("−15 s", "Diminuir 15 segundos", () => registro.somarAoDescanso(-15), "menos"),
          relogio(contagem),
          botao("+15 s", "Acrescentar 15 segundos", () => registro.somarAoDescanso(15), "mais"),
          botao("Pular", "Pular o descanso", registro.pararContagem, "principal"),
        ),
      );
    }

    // A região precisa existir antes do texto, senão o leitor de tela não anuncia.
    if (anunciar) {
      const texto = [anunciar, treino.contagem?.tipo === "descanso" && `Descanso de ${tempo(Math.round((treino.contagem.fim - Date.now()) / 1000))}.`].filter(Boolean).join(" ");
      anunciar = "";
      setTimeout(() => (anuncio.textContent = texto), 60);
    }

    return {
      titulo: exercicio.nome,
      sub: `${series.filter((serie) => serie.feita).length} de ${series.length} séries`,
      topo: miniatura(exercicio),
      classe: "alta", // altura fixa: os botões não saem do lugar quando o descanso começa
      viva: true,
      corpo: [
        el(
          "div",
          { class: "atalhos", role: "group", "aria-label": "Opções do exercício" },
          atalho("como", "como", "Como fazer", () => folha.abrir(vistaComoFazer(exercicio))),
          atalho("troca", "troca", "Substituir", () => folha.abrir(vistaSubstituir({ ...base, reabrir: () => abrirFolha(vistaRegistrar(alvo)) }))),
          atalho("descanso", "descanso", item.descanso_s ? tempo(item.descanso_s) : "Sem descanso", () => folha.abrir(vistaDescanso(base)), { "aria-label": item.descanso_s ? `Descanso de ${tempo(item.descanso_s)}: mudar` : "Sem descanso: mudar" }),
          treino.itens.length > 1 && atalho("biset", "biset", grupo ? "Desfazer bi-set" : "Bi-set", () => (grupo ? sairDoBiSet(base, folha) : folha.abrir(vistaBiSet(base)))),
          treino.itens.length > 1 && atalho("remover", "lixo", "Remover", () => folha.abrir(vistaRemover(base)), { class: "atalho perigo", "aria-label": "Remover do treino" }),
        ),
        el("button", { type: "button", class: observacao ? "nota escrita" : "nota", "data-chave": "nota", onclick: () => folha.abrir(vistaNota(base)) }, observacao ?? "Adicionar nota…"),
        el("div", { class: deTempo ? "serie-titulos registro sem-peso" : "serie-titulos registro", "aria-hidden": "true" }, el("span", { texto: "Série" }), el("span", { texto: deTempo ? "Tempo" : "Reps" }), !deTempo && el("span", { texto: exercicio.carga_assistida ? "Ajuda (kg)" : "Peso (kg)" }), el("span", { texto: "Feita" })),
        el("ul", { class: "lista-series" }, linhas),
        series.length < MAXIMO_SERIES && el("button", { type: "button", class: "adicionar", "data-chave": "adicionar", onclick: () => registro.adicionarSerie(alvo.posicao) }, el("span", {}, icone("mais")), "Adicionar série"),
        anuncio,
      ],
      pe: pe(),
    };
  };
}

/** Corrigir ou tirar uma queda (ou pausa) já registrada. */
function vistaQueda(posicao, indice, qual) {
  return (folha) => {
    const { exercicio, series } = registro.treinoAtual().itens[posicao];
    const serie = series[indice];
    const parte = PARTES[serie.tipo];
    const atual = serie.quedas[qual];
    let nova = atual;
    let removida = false;
    return {
      titulo: `${FEMININO[parte]} ${qual + 1}`,
      sub: exercicio.nome,
      centro: true,
      corpo: [
        el(
          "div",
          { class: "rodas" },
          rodaDeNumeros({ de: 1, ate: 50, valor: atual.repeticoes, rotulo: "Repetições", estreita: true, aoMudar: (n) => (nova = { ...nova, repeticoes: n }) }),
          el("span", { texto: "reps" }),
          rodasDePeso({ carga: atual.carga ?? "0", aoMudar: (kg) => (nova = { ...nova, carga: kg }) }),
          el("span", { texto: "kg" }),
        ),
        el("ul", { class: "lista-opcoes" }, el("li", {}, el("button", { type: "button", class: "opcao perigo", onclick: () => ((removida = true), folha.voltar()) }, icone("lixo"), `Remover ${parte}`))),
      ],
      pe: el("button", { type: "button", class: "btn btn-acao", texto: "Pronto", onclick: () => folha.voltar() }),
      aoSair(fica) {
        if (fica || (!removida && nova === atual)) return;
        registro.mudarQuedas(posicao, indice, serie.quedas.flatMap((queda, i) => (i !== qual ? [queda] : removida ? [] : [nova])));
      },
    };
  };
}
