import { api } from "../api.js";
import { el, mensagem, ocupar } from "../dom.js";
import { encerrarLocalmente } from "../sessao.js";
import { caixaDeErro, campoSenhaNova, linkBotao, resultado, telaAuth, tirarToken, todosValidos } from "./auth-comum.js";

const linkVencido = () =>
  resultado(
    "Este link não vale mais",
    "Ele expira em 30 minutos e só pode ser usado uma vez. Peça um novo para continuar.",
    el("div", { class: "auth-acoes" }, linkBotao("Pedir um novo link", "/esqueci-senha"), linkBotao("Voltar para o login", "/entrar", false)),
  );

export function montar(raiz, { parametros }) {
  const token = tirarToken(parametros, "/redefinir-senha");
  if (!token) {
    telaAuth(raiz, ...linkVencido());
    return;
  }

  const erroGeral = caixaDeErro();
  // Um campo só: o botão de mostrar a senha evita o erro que o "repita a senha" evitaria.
  const senha = campoSenhaNova("Senha nova");
  senha.entrada.dataset.foco = "";
  const salvar = el("button", { class: "btn btn-acao", type: "submit", texto: "Salvar senha" });

  async function enviar(evento) {
    evento.preventDefault();
    mensagem(erroGeral, "");
    if (!todosValidos(senha)) return;
    const liberar = ocupar(salvar, "Salvando…");
    try {
      await api.post("/auth/redefinir-senha", { token, senha_nova: senha.entrada.value });
      await encerrarLocalmente(); // o servidor apagou todas as sessões, inclusive a deste aparelho
      trocar(...resultado("Senha salva", "Agora é só entrar com a senha nova.", linkBotao("Entrar", "/entrar")));
    } catch (erro) {
      if (erro.status === 400) return trocar(...linkVencido());
      mensagem(erroGeral, erro.message);
      liberar();
    }
  }

  const trocar = telaAuth(
    raiz,
    el("h1", { texto: "Criar senha nova" }),
    el("p", { texto: "Ao salvar, a conta sai de todos os aparelhos." }),
    erroGeral,
    el("form", { novalidate: true, onsubmit: enviar }, senha.bloco, salvar),
  );
}
