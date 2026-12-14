import { el, icone } from "../dom.js";
import { marca } from "../marca.js";

/** Monta a tela de entrada e devolve a função que troca o conteúdo da folha. */
export function telaAuth(raiz, ...conteudo) {
  const caixa = el("div", { class: "auth-caixa" }, conteudo);
  raiz.append(
    el(
      "div",
      { class: "auth" },
      el("header", { class: "auth-campo" }, marca()),
      el("div", { class: "auth-folha" }, caixa),
    ),
  );
  return (...novo) => {
    caixa.replaceChildren(...novo);
    const titulo = caixa.querySelector("h1");
    titulo.tabIndex = -1;
    titulo.focus();
  };
}

/** Conteúdo só de leitura (deu certo, link vencido). Os extras são textos ou botões. */
export function resultado(titulo, texto, ...extras) {
  return [el("h1", { texto: titulo }), el("p", {}, texto), ...extras];
}

export const linkBotao = (texto, caminho, principal = true) => el("a", { class: `btn ${principal ? "btn-acao" : ""}`, href: `#${caminho}`, texto });

export function caixaDeErro() {
  return el("div", { class: "mensagem", role: "alert" });
}

/** Campo com rótulo, ajuda e lugar do erro. conferir(valor) devolve o texto do erro ou "". */
export function campo({ id, rotulo, ajuda, conferir, ...atributos }) {
  const entrada = el("input", {
    class: "entrada",
    id,
    name: id,
    required: true,
    "aria-describedby": `${ajuda ? `${id}-ajuda ` : ""}${id}-erro`,
    ...atributos,
  });
  const erro = el("p", { class: "campo-erro", id: `${id}-erro` });

  function marcar(texto) {
    erro.textContent = texto;
    if (texto) entrada.setAttribute("aria-invalid", "true");
    else entrada.removeAttribute("aria-invalid");
  }
  entrada.addEventListener("input", () => marcar(""));

  return {
    entrada,
    marcar,
    valido() {
      const texto = conferir(entrada.value);
      marcar(texto);
      return !texto;
    },
    bloco: el(
      "div",
      { class: "campo" },
      el("label", { for: id, texto: rotulo }),
      atributos.type === "password" ? comBotaoDeVer(entrada) : entrada,
      ajuda && el("p", { class: "campo-ajuda", id: `${id}-ajuda`, texto: ajuda }),
      erro,
    ),
  };
}

function comBotaoDeVer(entrada) {
  const botao = el("button", { type: "button", "aria-label": "Mostrar senha", "aria-pressed": "false" }, icone("olho"));
  botao.addEventListener("click", () => {
    const mostrar = entrada.type === "password";
    entrada.type = mostrar ? "text" : "password";
    botao.setAttribute("aria-pressed", mostrar);
    botao.replaceChildren(icone(mostrar ? "olho-fechado" : "olho"));
  });
  return el("div", { class: "entrada-com-botao" }, entrada, botao);
}

/** Nas rotas que conferem a senha, o servidor diz quanto falta para tentar de novo. */
export function textoDoErro(erro) {
  if (erro.status !== 429 || !erro.esperarSegundos) return erro.message;
  const minutos = Math.ceil(erro.esperarSegundos / 60);
  return `Muitas tentativas. Espere ${minutos} ${minutos === 1 ? "minuto" : "minutos"} e tente de novo.`;
}

/** Confere todos os campos, mostra todos os erros e foca o primeiro. */
export function todosValidos(...campos) {
  const errados = campos.filter((c) => !c.valido());
  errados[0]?.entrada.focus();
  return errados.length === 0;
}

export const campoEmail = (atributos = {}) =>
  campo({
    id: "email",
    rotulo: "E-mail",
    type: "email",
    autocomplete: "email",
    autocapitalize: "none",
    spellcheck: "false",
    maxlength: 255,
    conferir: (valor) => {
      if (!valor.trim()) return "Informe seu e-mail.";
      return /^\S+@\S+\.\S+$/.test(valor.trim()) ? "" : "O e-mail parece incompleto. Exemplo: nome@exemplo.com";
    },
    ...atributos,
  });

/** A senha que a pessoa já tem. */
export const campoSenha = (atributos = {}) =>
  campo({
    id: "senha",
    rotulo: "Senha",
    type: "password",
    autocomplete: "current-password",
    maxlength: 128,
    conferir: (valor) => (valor ? "" : "Informe sua senha."),
    ...atributos,
  });

export const campoSenhaNova = (rotulo = "Senha") =>
  campo({
    id: "senha",
    rotulo,
    ajuda: "Pelo menos 8 caracteres.",
    type: "password",
    autocomplete: "new-password",
    minlength: 8,
    maxlength: 128,
    conferir: (valor) => (valor.length < 8 ? "A senha precisa ter pelo menos 8 caracteres." : ""),
  });

/** Lê o token do link do e-mail e o tira do endereço, para não ficar no histórico do navegador. */
export function tirarToken(parametros, caminho) {
  const token = parametros.get("token");
  if (token) history.replaceState(null, "", `#${caminho}`);
  return token;
}
