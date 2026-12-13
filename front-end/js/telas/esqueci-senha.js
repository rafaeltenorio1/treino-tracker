import { api } from "../api.js";
import { el, mensagem, ocupar } from "../dom.js";
import { caixaDeErro, campoEmail, linkBotao, resultado, telaAuth, todosValidos } from "./auth-comum.js";

export function montar(raiz) {
  const erroGeral = caixaDeErro();
  const email = campoEmail();
  email.entrada.dataset.foco = "";
  const botao = el("button", { class: "btn btn-acao", type: "submit", texto: "Enviar link" });

  async function enviar(evento) {
    evento.preventDefault();
    mensagem(erroGeral, "");
    if (!todosValidos(email)) return;
    const liberar = ocupar(botao, "Enviando…");
    try {
      const resposta = await api.post("/auth/esqueci-senha", { email: email.entrada.value.trim() });
      trocar(
        ...resultado(
          "Confira seu e-mail",
          resposta.mensagem,
          el("p", { class: "suave", texto: "O link vale por 30 minutos e só pode ser usado uma vez." }),
          linkBotao("Voltar para o login", "/entrar"),
        ),
      );
    } catch (erro) {
      if (erro.campos?.includes("email")) {
        email.marcar("Este e-mail não foi aceito. Confira e tente de novo.");
        email.entrada.focus();
      } else {
        mensagem(erroGeral, erro.message);
      }
      liberar();
    }
  }

  const trocar = telaAuth(
    raiz,
    el("h1", { texto: "Esqueci a senha" }),
    el("p", { texto: "Enviamos um link para você criar uma senha nova." }),
    erroGeral,
    el("form", { novalidate: true, onsubmit: enviar }, email.bloco, botao),
    el("p", { class: "auth-rodape" }, "Lembrou?", el("a", { class: "auth-link", href: "#/entrar", texto: "Voltar para o login" })),
  );
}
