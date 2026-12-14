// As folhas da conta no Perfil: mudar o nome, trocar a senha, excluir a conta e sair com treino por enviar.
import { api } from "../../api.js";
import { avisar } from "../../avisos.js";
import { el, mensagem, ocupar } from "../../dom.js";
import { navegar } from "../../rotas.js";
import { definirUsuario, excluirConta, usuarioAtual } from "../../sessao.js";
import { caixaDeErro, campo, campoSenha, campoSenhaNova, textoDoErro, todosValidos } from "../auth-comum.js";

// A pessoa pode ter fechado a folha enquanto o servidor respondia.
const fecharSeAberta = (folha) => folha.naFrente() && folha.voltar();

/**
 * Formulário numa folha. acao() fala com o servidor e cuida do sucesso; aoErrar(erro) devolve true se já mostrou o
 * erro num campo.
 */
function preparar({ campos, espera, acao, aoErrar = () => false }) {
  const erro = caixaDeErro();
  async function enviar(evento) {
    evento.preventDefault();
    const botao = evento.submitter;
    if (botao.disabled) return;
    mensagem(erro, "");
    if (!todosValidos(...campos)) return;
    const liberar = ocupar(botao, espera);
    try {
      await acao();
    } catch (falha) {
      if (!("status" in falha)) throw falha;
      if (!aoErrar(falha)) mensagem(erro, textoDoErro(falha));
    } finally {
      liberar();
    }
  }
  const formulario = (...conteudo) => el("form", { id: "form-conta", class: "form-ficha", novalidate: true, onsubmit: enviar }, erro, conteudo);
  return { erro, formulario };
}

const botaoEnviar = (texto, classe = "btn-acao") => el("button", { type: "submit", form: "form-conta", class: `btn ${classe}`, texto });

/** Diz ao gerenciador de senhas de quem é a senha. */
const contaDaSenha = () => el("input", { type: "text", name: "username", autocomplete: "username", value: usuarioAtual().email, readonly: true, hidden: true });

function senhaErrada(campoDaSenha) {
  return (erro) => {
    if (erro.status !== 401) return false;
    campoDaSenha.marcar("Senha incorreta.");
    campoDaSenha.entrada.focus();
    return true;
  };
}

export const vistaNome = (aoMudar) => (folha) => {
  const nome = campo({
    id: "nome",
    rotulo: "Nome",
    ajuda: "O primeiro nome aparece para quem abre uma ficha que você compartilhou.",
    autocomplete: "name",
    maxlength: 255,
    enterkeyhint: "done",
    conferir: (valor) => (valor.trim() ? "" : "Informe seu nome."),
  });
  nome.entrada.value = usuarioAtual().nome;
  const { formulario } = preparar({
    campos: [nome],
    espera: "Salvando…",
    async acao() {
      const novo = nome.entrada.value.trim();
      if (novo !== usuarioAtual().nome) {
        const usuario = await api.patch("/auth/me", { nome: novo });
        await definirUsuario(usuario);
        aoMudar(usuario.nome);
      }
      fecharSeAberta(folha);
    },
  });
  return { titulo: "Seu nome", centro: true, corpo: formulario(nome.bloco), pe: botaoEnviar("Salvar") };
};

export const vistaSenha = () => (folha) => {
  const atual = campoSenha({ id: "senha-atual", rotulo: "Senha atual", conferir: (valor) => (valor ? "" : "Informe a senha atual.") });
  const nova = campoSenhaNova("Senha nova");
  const { erro, formulario } = preparar({
    campos: [atual, nova],
    espera: "Trocando…",
    async acao() {
      await api.post("/auth/trocar-senha", { senha_atual: atual.entrada.value, senha_nova: nova.entrada.value });
      fecharSeAberta(folha);
      avisar("Senha trocada. Os outros aparelhos saíram da conta.");
    },
    aoErrar: senhaErrada(atual),
  });

  async function mandarLink(evento) {
    const { email } = usuarioAtual();
    const liberar = ocupar(evento.currentTarget, "Enviando…");
    try {
      await api.post("/auth/esqueci-senha", { email });
      mensagem(erro, `Enviamos um link para ${email}. Ele vale por 30 minutos e, ao criar a senha nova, a conta sai de todos os aparelhos.`, "info");
    } catch (falha) {
      if (!("status" in falha)) throw falha;
      mensagem(erro, textoDoErro(falha));
    } finally {
      liberar();
    }
  }

  return {
    titulo: "Trocar senha",
    centro: true,
    corpo: formulario(
      contaDaSenha(),
      atual.bloco,
      el("button", { type: "button", class: "auth-link auth-esqueci", texto: "Esqueci a senha atual", onclick: mandarLink }),
      nova.bloco,
      el("p", { class: "campo-ajuda", texto: "Ao trocar, a conta sai dos outros aparelhos." }),
    ),
    pe: botaoEnviar("Trocar senha"),
  };
};

export const vistaExcluirConta = () => (folha) => {
  const senha = campoSenha({ rotulo: "Sua senha" });
  const { formulario } = preparar({
    campos: [senha],
    espera: "Excluindo…",
    async acao() {
      await excluirConta(senha.entrada.value);
      const ir = () => {
        navegar("/entrar", { substituir: true });
        avisar("Sua conta foi excluída.");
      };
      if (folha.naFrente()) folha.fechar(ir);
      else ir();
    },
    aoErrar: senhaErrada(senha),
  });
  return {
    titulo: "Excluir sua conta?",
    centro: true,
    corpo: formulario(
      contaDaSenha(),
      el(
        "div",
        {},
        el("p", { texto: "Não dá para desfazer. Serão apagados para sempre:" }),
        el("ul", { class: "perde" }, ["suas fichas e os links compartilhados", "seus treinos, recordes e a sequência", "os exercícios que você criou"].map((texto) => el("li", { texto }))),
      ),
      senha.bloco,
    ),
    pe: el("div", { class: "dupla" }, botaoEnviar("Excluir conta", "btn-perigo"), el("button", { type: "button", class: "btn btn-acao", texto: "Ficar", onclick: () => folha.voltar() })),
  };
};

/** Sair apaga do aparelho o que o servidor ainda não recebeu. */
export const vistaSairComPendencias = (sairDeVez) => (folha) => ({
  titulo: "Sair e perder registros?",
  centro: true,
  corpo: el("p", { class: "folha-ajuda", texto: "Parte do seu treino ainda não foi enviada e só existe neste aparelho. Se sair agora, ela se perde. Conecte-se à internet e espere o envio para não perder nada." }),
  pe: el(
    "div",
    { class: "dupla" },
    el("button", { type: "button", class: "btn btn-perigo", texto: "Sair e perder", onclick: () => folha.fechar(sairDeVez) }),
    el("button", { type: "button", class: "btn btn-acao", texto: "Ficar", onclick: () => folha.voltar() }),
  ),
});
