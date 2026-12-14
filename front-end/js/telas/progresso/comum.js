// O que as telas do Progresso têm em comum: abrir do aparelho, atualizar do servidor e voltar.
import { el, icone } from "../../dom.js";
import { prepararFiguras } from "../../componentes/figura.js";
import { catalogoVazio, doCatalogo, prepararCatalogo } from "../../treino/catalogo.js";
import { abrirProgresso, buscar, guardado } from "../../treino/progresso.js";
import { enviar } from "../../treino/registro.js";

/**
 * Desenha com o que há no aparelho e de novo se o servidor trouxer algo diferente.
 * vale(): a pessoa ainda está vendo isto? desenhar(...dados), na ordem dos caminhos. falhou(erro): sem nada para mostrar.
 */
export async function acompanhar({ usuario, caminhos, vale, desenhar, falhou }) {
  const desenharSeDer = () => {
    const dados = caminhos.map(guardado);
    if (!vale() || dados.includes(undefined)) return false;
    desenhar(...dados);
    return true;
  };
  const mostrou = desenharSeDer();
  try {
    await enviar(); // um treino que acabou de terminar precisa chegar antes da consulta
    const mudancas = await Promise.all(caminhos.map((caminho) => buscar(usuario, caminho)));
    if (!mostrou || mudancas.includes(true)) desenharSeDer();
  } catch (erro) {
    if (!("status" in erro)) throw erro;
    // O que já está na tela continua valendo, a não ser que não exista mais.
    if (vale() && (!mostrou || erro.status === 404)) falhou(erro);
  }
}

const esperar = (ms) => new Promise((resolver) => setTimeout(resolver, ms));

/** Antes da primeira tela: o que está no aparelho, as figuras e o catálogo. Ele só traz as imagens: se a rede demora, a tela não espera. */
export async function preparar(usuario) {
  const catalogo = prepararCatalogo(usuario);
  await Promise.all([abrirProgresso(usuario), prepararFiguras(), Promise.race([catalogo, esperar(150)])]);
  if (catalogoVazio()) await Promise.race([catalogo, esperar(2_500)]);
}

/** O exercício do catálogo ou, se já saiu dele, o bastante para a tela. */
export const exercicioDe = (id, nome) => doCatalogo(id) ?? { id_exercicio: id, nome, musculos: [] };

export const carregando = (texto) => el("div", { role: "status" }, el("span", { class: "sr", texto }), Array.from({ length: 4 }, () => el("div", { class: "lista-espera", "aria-hidden": "true" }, el("span", { class: "figura" }), el("span"))));

export const erroAoAbrir = (erro, tentar) =>
  el(
    "div",
    { class: "vazio", role: "alert" },
    el("h2", { texto: erro.semConexao ? "Sem internet" : "Não deu para abrir" }),
    el("p", { texto: erro.semConexao ? "Isto ainda não foi aberto neste aparelho. Conecte-se para ver." : erro.message }),
    el("button", { type: "button", class: "btn btn-acao", texto: "Tentar de novo", onclick: tentar }),
  );

let jaEntrou = false;
/** Cada tela chama ao abrir. Devolve false se é a primeira (link aberto direto): "voltar" não teria para onde ir. */
export function entrar() {
  const antes = jaEntrou;
  jaEntrou = true;
  return antes;
}

/** Volta para a tela anterior, que pode ser a lista, um treino ou um exercício; sem ela, vai para o endereço. */
export function botaoVoltar(endereco, temAnterior) {
  function voltar(evento) {
    if (!temAnterior) return;
    evento.preventDefault();
    history.back();
  }
  return el("a", { class: "voltar", href: `#${endereco}`, "aria-label": "Voltar", onclick: voltar }, icone("voltar"));
}
