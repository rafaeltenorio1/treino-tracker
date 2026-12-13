const SVG = "http://www.w3.org/2000/svg";

function preencher(elemento, atributos, filhos) {
  for (const [nome, valor] of Object.entries(atributos)) {
    if (valor === undefined || valor === null || valor === false) continue;
    if (nome === "texto") elemento.textContent = valor;
    else if (nome.startsWith("on")) elemento.addEventListener(nome.slice(2), valor);
    else elemento.setAttribute(nome, valor === true ? "" : valor);
  }
  elemento.append(...filhos.flat().filter((filho) => filho !== null && filho !== undefined && filho !== false));
  return elemento;
}

/** Cria um elemento. Texto entra sempre como texto: nada aqui interpreta HTML. */
export function el(tag, atributos = {}, ...filhos) {
  return preencher(document.createElement(tag), atributos, filhos);
}

export function svg(tag, atributos = {}, ...filhos) {
  return preencher(document.createElementNS(SVG, tag), atributos, filhos);
}

export function icone(id) {
  return svg("svg", { class: "ic", "aria-hidden": "true" }, svg("use", { href: `img/icones.svg#${id}` }));
}

/** Troca o conteúdo de uma caixa de mensagem (role="alert"). Sem texto, ela some. */
export function mensagem(alvo, texto, tipo = "erro") {
  alvo.className = `mensagem mensagem-${tipo}`;
  alvo.replaceChildren(...(texto ? [icone(tipo), el("span", { texto })] : []));
}

/** Trava o botão enquanto a ação acontece. Devolve a função que o libera. */
export function ocupar(botao, texto) {
  const originais = [...botao.childNodes];
  botao.disabled = true;
  botao.setAttribute("aria-busy", "true");
  botao.replaceChildren(el("span", { class: "girando calmo-ok", "aria-hidden": "true" }), texto);
  return () => {
    botao.disabled = false;
    botao.removeAttribute("aria-busy");
    botao.replaceChildren(...originais);
  };
}
