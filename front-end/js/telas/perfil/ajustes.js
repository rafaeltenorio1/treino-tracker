// As preferências do Perfil. São só deste aparelho (localStorage) e valem na hora, sem internet.
import { escolherImagens, imagens } from "../../componentes/figura.js";
import { amostraDeSemanas, desenhoDasSemanas, escolherDesenho } from "../../componentes/semanas.js";
import { el, icone } from "../../dom.js";
import { escolherSom, somLigado } from "../../treino/alarme.js";

/** Um pedaço do app em cada tema. As cores vêm de css/tokens.css, pelo data-tema. */
const pedaco = (tema) => el("span", { "data-tema": tema }, el("i"));
const amostraDeTema = (tema) => el("span", { class: "amostra-tema", "aria-hidden": "true" }, tema === "auto" ? [pedaco("claro"), pedaco("escuro")] : pedaco(tema));

/** opcoes: { valor: texto }. detalhes: uma explicação por valor. amostra(valor): um desenho da opção. */
export const AJUSTES = [
  {
    titulo: "Aparência",
    opcoes: { escuro: "Escuro", claro: "Claro", azul: "Azul", auto: "Automático" },
    detalhes: { auto: "Claro ou escuro, como o aparelho" },
    atual: window.tema.escolhido,
    escolher: window.tema.escolher,
    amostra: amostraDeTema,
  },
  {
    titulo: "Animações",
    opcoes: { completas: "Completas", reduzidas: "Reduzidas" },
    detalhes: { reduzidas: "Quase nada se move na tela" },
    atual: window.tema.animacoes,
    escolher: window.tema.escolherAnimacoes,
  },
  {
    titulo: "Aviso sonoro",
    opcoes: { desligado: "Desligado", ligado: "Ligado" },
    detalhes: { ligado: "Bipe no fim do descanso, com o app aberto. Sem fone, sai no alto-falante" },
    atual: somLigado,
    escolher: escolherSom,
  },
  {
    titulo: "Imagens dos exercícios",
    opcoes: { ilustracoes: "Ilustrações", desenhos: "Desenhos" },
    detalhes: { desenhos: "Mais simples, e só em parte dos exercícios" },
    atual: imagens,
    escolher: escolherImagens,
  },
  {
    titulo: "Semanas no Progresso",
    opcoes: { barra: "Barra", anilhas: "Anilhas" },
    atual: desenhoDasSemanas,
    escolher: escolherDesenho,
    amostra: amostraDeSemanas,
    larga: true, // o desenho ocupa a linha toda, com o nome embaixo
  },
];

/** Tocar já aplica e fecha. aoEscolher() atualiza a linha da tela. */
export function vistaAjuste({ titulo, opcoes, detalhes = {}, atual, escolher, amostra, larga }, aoEscolher) {
  return (folha) => ({
    titulo,
    centro: true,
    corpo: el(
      "ul",
      { class: larga ? "ajuste ajuste-largo" : "ajuste" },
      Object.entries(opcoes).map(([valor, texto]) => {
        const marcada = valor === atual();
        const tocar = () => {
          escolher(valor);
          aoEscolher();
          folha.voltar();
        };
        return el(
          "li",
          {},
          el(
            "button",
            { type: "button", "aria-pressed": String(marcada), onclick: tocar },
            amostra?.(valor),
            el("span", { class: "ajuste-texto" }, texto, detalhes[valor] && el("small", { texto: detalhes[valor] })),
            marcada && icone("feito"),
          ),
        );
      }),
    ),
  });
}

const PASSOS = {
  iphone: ["Abra a Anilha no Safari.", "Toque em Compartilhar, o quadrado com a seta para cima.", "Escolha Adicionar à Tela de Início."],
  manual: ["Abra o menu do navegador, geralmente os três pontos no canto.", "Escolha Instalar app ou Adicionar à tela inicial."],
};

/** Onde o navegador não deixa o app abrir a instalação, o caminho vai por escrito. */
export const vistaInstalar = (estado) => () => ({
  titulo: "Instalar a Anilha",
  centro: true,
  corpo: [
    el("p", { class: "folha-ajuda", texto: "Ela ganha um ícone no aparelho e abre em tela cheia, como os outros apps." }),
    el("ol", { class: "passos" }, PASSOS[estado].map((texto) => el("li", { texto }))),
  ],
});
