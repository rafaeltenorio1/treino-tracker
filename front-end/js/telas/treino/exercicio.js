// Folha do exercício: atalhos, nota e as séries com a meta e o peso. Cada toque abre outra folha
// na frente (./serie.js e ./opcoes.js), e as mudanças aparecem aqui quando ela fecha.
import { miniatura } from "../../componentes/figura.js";
import { el, icone } from "../../dom.js";
import { carga, tempo } from "../../formatos.js";
import { TIPOS_DE_SERIE } from "../../treino/nomes.js";
import { treinoAtual } from "../../treino/registro.js";
import { descansoDoItem, ehAquecimento, falado, meta, pesoDaSerie } from "../../treino/resumo.js";
import { vistaComoFazer } from "./como-fazer.js";
import { vistaDescanso, vistaNota, vistaRemover, vistaSubstituir } from "./opcoes.js";
import { vistaRegistrar } from "./registrar.js";
import { textoExtras, vistaMeta, vistaPeso, vistaTipo } from "./serie.js";

const MAXIMO_SERIES = 20;

/** alvo: { edicao, idFicha, posicao, iniciar }. iniciar: ação do botão principal. Sem ela (aba Fichas), a
 *  folha só edita, mesmo com um treino em andamento. */
export function vistaDoExercicio(alvo) {
  const registrar = vistaRegistrar({ posicao: alvo.posicao, dados: alvo.edicao.dados });
  return (folha) => {
    // "Iniciar treino" transforma esta mesma folha na de registrar as séries.
    if (alvo.iniciar && treinoAtual()) return registrar(folha);
    const { edicao, idFicha, posicao, iniciar } = alvo;
    const ficha = edicao.ficha(idFicha);
    const item = ficha.itens[posicao];
    const { exercicio, observacao, series } = item;
    const deTempo = exercicio.tipo === "tempo";
    const descanso = descansoDoItem(ficha, item);
    const abrir = (vista) => () => folha.abrir(vista);

    const atalho = (chave, nomeDoIcone, texto, vista, { perigo, rotulo } = {}) =>
      el("button", { type: "button", class: perigo ? "atalho perigo" : "atalho", "data-chave": chave, "aria-label": rotulo, onclick: abrir(vista) }, icone(nomeDoIcone), texto);

    const celula = (chave, rotulo, vista, ...filhos) => el("button", { type: "button", class: "celula", "data-chave": chave, "aria-label": `${rotulo}: mudar`, onclick: abrir(vista) }, ...filhos);

    // A numeração pula o aquecimento, que leva a letra A.
    let numero = 0;
    const linhas = series.map((serie, i) => {
      const { letra, nome } = TIPOS_DE_SERIE[serie.tipo];
      if (!ehAquecimento(serie)) numero += 1;
      const qual = letra ? `${nome}, ${i + 1}ª linha` : `Série ${numero}`;
      const alvoDaSerie = { ...alvo, indice: i, nome: letra ? nome : `Série ${numero}` };
      const kg = pesoDaSerie(item, i, edicao.dados);
      return el(
        "li",
        { class: deTempo ? "serie sem-peso" : "serie" },
        celula(`tipo-${i}`, qual, vistaTipo(alvoDaSerie), el("span", { class: letra && `letra ${serie.tipo}`, texto: letra || numero })),
        celula(`meta-${i}`, `${qual}, ${falado(meta(serie))}${deTempo ? "" : " repetições"}`, vistaMeta(alvoDaSerie), meta(serie), serie.extras && el("small", { texto: textoExtras(serie) })),
        !deTempo && celula(`peso-${i}`, `${qual}, ${kg ? `${carga(kg)} quilos` : "sem peso"}`, vistaPeso(alvoDaSerie), kg ? carga(kg) : "–"),
      );
    });

    function adicionar() {
      const ultima = series.at(-1);
      edicao.salvarItem(idFicha, posicao, { series: [...series, { ...ultima, id_serie_planejada: null }] });
    }

    return {
      titulo: exercicio.nome,
      topo: miniatura(exercicio),
      classe: "cheia",
      viva: true,
      corpo: [
        el(
          "div",
          { class: "atalhos", role: "group", "aria-label": "Opções do exercício" },
          atalho("como", "como", "Como fazer", vistaComoFazer(exercicio)),
          atalho("troca", "troca", "Substituir", vistaSubstituir(alvo)),
          atalho("descanso", "descanso", descanso ? tempo(descanso) : "Sem descanso", vistaDescanso(alvo), { rotulo: descanso ? `Descanso de ${tempo(descanso)}: mudar` : "Sem descanso: mudar" }),
          atalho("remover", "lixo", "Remover", vistaRemover(alvo), { perigo: true, rotulo: "Remover da ficha" }),
        ),
        el("button", { type: "button", class: observacao ? "nota escrita" : "nota", "data-chave": "nota", onclick: abrir(vistaNota(alvo)) }, observacao ?? "Adicionar nota…"),
        el("div", { class: deTempo ? "serie-titulos sem-peso" : "serie-titulos", "aria-hidden": "true" }, el("span", { texto: "Série" }), el("span", { texto: deTempo ? "Tempo" : "Reps" }), !deTempo && el("span", { texto: exercicio.carga_assistida ? "Ajuda (kg)" : "Peso (kg)" })),
        el("ul", { class: "lista-series" }, linhas),
        series.length < MAXIMO_SERIES && el("button", { type: "button", class: "adicionar", "data-chave": "adicionar", onclick: adicionar }, el("span", {}, icone("mais")), "Adicionar série"),
      ],
      pe: iniciar && el("button", { type: "button", class: "btn btn-acao", texto: "Iniciar treino", onclick: iniciar }),
    };
  };
}
