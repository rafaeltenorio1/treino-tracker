import { api } from "../api.js";
import { el, mensagem, ocupar } from "../dom.js";
import { caixaDeErro, campo, campoEmail, campoSenhaNova, linkBotao, resultado, telaAuth, todosValidos } from "./auth-comum.js";

export function montar(raiz) {
  const erroGeral = caixaDeErro();
  const nome = campo({
    id: "nome",
    rotulo: "Nome",
    autocomplete: "name",
    maxlength: 255,
    conferir: (valor) => (valor.trim() ? "" : "Informe seu nome."),
  });
  const campos = { nome, email: campoEmail(), senha: campoSenhaNova() };
  nome.entrada.dataset.foco = "";
  const criar = el("button", { class: "btn btn-acao", type: "submit", texto: "Criar conta" });

  async function enviar(evento) {
    evento.preventDefault();
    mensagem(erroGeral, "");
    if (!todosValidos(...Object.values(campos))) return;
    const liberar = ocupar(criar, "Criando conta…");
    const email = campos.email.entrada.value.trim();
    try {
      await api.post("/auth/register", { nome: nome.entrada.value.trim(), email, senha: campos.senha.entrada.value });
      trocar(
        ...resultado(
          "Confira seu e-mail",
          el("span", {}, "Enviamos um link para ", el("span", { class: "auth-destaque", texto: email }), ". Toque nele para confirmar a conta e depois é só entrar."),
          el("p", { class: "suave", texto: "Não chegou em alguns minutos? Olhe a caixa de spam." }),
          linkBotao("Ir para o login", "/entrar"),
        ),
      );
    } catch (erro) {
      const recusados = (erro.campos ?? []).filter((c) => c in campos);
      for (const c of recusados) campos[c].marcar("Este valor não foi aceito. Confira e tente de novo.");
      if (recusados.length) campos[recusados[0]].entrada.focus();
      else mensagem(erroGeral, erro.message);
      liberar();
    }
  }

  const trocar = telaAuth(
    raiz,
    el("h1", { texto: "Criar conta" }),
    erroGeral,
    el("form", { novalidate: true, onsubmit: enviar }, Object.values(campos).map((c) => c.bloco), criar),
    el("p", { class: "auth-rodape" }, "Já tem conta?", el("a", { class: "auth-link", href: "#/entrar", texto: "Entrar" })),
  );
}
