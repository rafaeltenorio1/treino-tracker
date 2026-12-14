// A lista de exercícios de uma ficha, igual na aba Treino e na aba Fichas.
import { tornarArrastavel } from "../../componentes/arrastar.js";
import { seloDoMusculo } from "../../componentes/corpo.js";
import { miniatura } from "../../componentes/figura.js";
import { abrirFolha } from "../../componentes/folha.js";
import { el, icone } from "../../dom.js";
import { etiquetas, falado, resumoDoItem } from "../../treino/resumo.js";
import { vistaDoExercicio } from "./exercicio.js";
import { botaoOpcoes, vistaOpcoesDoExercicio } from "./opcoes.js";

/** Imagem, etiquetas, nome e "3 séries • 8~12 reps • 60 kg". complemento: só para o leitor de tela. */
export function conteudoDaLinha(item, dados, complemento = "") {
  const marcas = etiquetas(item);
  const resumo = resumoDoItem(item, dados);
  return [
    el("span", { class: "retrato" }, miniatura(item.exercicio), seloDoMusculo(item.exercicio)),
    el(
      "span",
      { class: "lista-texto" },
      marcas.length > 0 && el("span", { class: "etiquetas" }, marcas.map(({ tipo, texto }) => el("span", { class: `etiqueta ${tipo}`, texto }))),
      el("strong", { texto: item.exercicio.nome }),
      el("small", { "aria-hidden": "true", texto: resumo }),
      el("span", { class: "sr", texto: falado(resumo) + complemento }),
    ),
  ];
}

/** A alça de arrastar, que também anda com as setas do teclado. mover(de, para) redesenha a lista. */
export function alcaDeOrdem(nome, i, total, mover) {
  const alca = el("button", { type: "button", class: "alca", "aria-label": `Mover ${nome}, posição ${i + 1}. Use as setas para cima e para baixo` }, icone("pega"));
  alca.addEventListener("keydown", (evento) => {
    const para = i + ({ ArrowUp: -1, ArrowDown: 1 }[evento.key] ?? 0);
    if (para === i || para < 0 || para >= total) return;
    evento.preventDefault();
    mover(i, para);
    document.querySelectorAll(".rolagem .alca")[para]?.focus();
  });
  return alca;
}

/**
 * alvo: { edicao, idFicha, iniciar }, como o das folhas do exercício.
 * mover(de, para): a pessoa arrastou. fim(): limite de baixo visível, em px da janela.
 */
export function listaDaFicha({ itens, dados, alvo, ordenando, editarOrdem, mover, fim }) {
  const linhas = itens.map((item, i) => {
    const { nome } = item.exercicio;
    const conteudo = conteudoDaLinha(item, dados);
    if (ordenando) return el("li", {}, el("div", { class: "lista-abre" }, conteudo), alcaDeOrdem(nome, i, itens.length, mover));
    const deste = { ...alvo, posicao: i };
    return el(
      "li",
      {},
      el("button", { type: "button", class: "lista-abre", onclick: () => abrirFolha(vistaDoExercicio(deste)) }, conteudo),
      botaoOpcoes(`Opções de ${nome}`, () => abrirFolha(vistaOpcoesDoExercicio(deste, { editarOrdem }))),
    );
  });
  const lista = el("ul", { class: "lista-exercicios" }, linhas);
  tornarArrastavel(lista, { fim, aoSoltar: mover });
  return lista;
}

/** Botão do fim da lista que abre uma folha. */
export const acrescentar = (nomeDoIcone, texto, vista) => el("button", { type: "button", class: "adicionar", onclick: () => abrirFolha(vista()) }, el("span", {}, icone(nomeDoIcone)), texto);
