import { api } from "../api.js";
import { DESENVOLVIMENTO } from "../config.js";
import { el, mensagem, ocupar } from "../dom.js";
import { navegar } from "../rotas.js";
import { definirUsuario } from "../sessao.js";
import { caixaDeErro, campo, campoEmail, telaAuth, todosValidos } from "./auth-comum.js";

function textoDoErro(erro) {
  if (erro.status !== 429 || !erro.esperarSegundos) return erro.message;
  const minutos = Math.ceil(erro.esperarSegundos / 60);
  return `Muitas tentativas. Espere ${minutos} ${minutos === 1 ? "minuto" : "minutos"} e tente de novo.`;
}

/** Só caminhos do próprio app: o endereço pode ter sido montado por outra pessoa. */
function destino(volta) {
  return volta && /^\/[a-z]/.test(volta) ? volta : "/";
}

export function montar(raiz, { parametros }) {
  const erroGeral = caixaDeErro();
  const email = campoEmail({ autocomplete: "username" });
  const senha = campo({
    id: "senha",
    rotulo: "Senha",
    type: "password",
    autocomplete: "current-password",
    maxlength: 128,
    conferir: (valor) => (valor ? "" : "Informe sua senha."),
  });
  email.entrada.dataset.foco = "";
  const entrar = el("button", { class: "btn btn-acao", type: "submit", texto: "Entrar" });

  function enviar(evento) {
    evento.preventDefault();
    if (todosValidos(email, senha)) acessar(entrar, { email: email.entrada.value.trim(), senha: senha.entrada.value });
    else mensagem(erroGeral, "");
  }

  async function acessar(botao, credenciais) {
    mensagem(erroGeral, "");
    const liberar = ocupar(botao, "Entrando…");
    try {
      await definirUsuario(await api.post("/auth/login", credenciais));
      navegar(destino(parametros.get("volta")), { substituir: true });
    } catch (erro) {
      // 403: senha certa, mas falta confirmar o e-mail. É um próximo passo, não um erro.
      mensagem(erroGeral, textoDoErro(erro), erro.status === 403 ? "info" : "erro");
      liberar();
    }
  }

  // Passa pelo login normal da API: não existe entrada sem senha no servidor.
  function atalhoDev() {
    const botao = el("button", { type: "button", class: "auth-link auth-dev", texto: "Entrar como desenvolvedor" });
    botao.addEventListener("click", async () => acessar(botao, (await import("../dev.js")).CONTA_DEV));
    return botao;
  }

  telaAuth(
    raiz,
    el("h1", { texto: "Entrar" }),
    erroGeral,
    el(
      "form",
      { novalidate: true, onsubmit: enviar },
      email.bloco,
      senha.bloco,
      el("a", { class: "auth-link auth-esqueci", href: "#/esqueci-senha", texto: "Esqueci a senha" }),
      entrar,
    ),
    el("p", { class: "auth-rodape" }, "Ainda não tem conta?", el("a", { class: "auth-link", href: "#/cadastro", texto: "Criar conta" })),
    DESENVOLVIMENTO && atalhoDev(),
  );
  if (!navigator.onLine) mensagem(erroGeral, "Você está sem internet. Para entrar, é preciso se conectar uma vez.", "info");
}
