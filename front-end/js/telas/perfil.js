// Perfil: uma lista com a conta, as preferências deste aparelho e as ações de sair e excluir.
// Cada linha mostra a escolha atual e abre uma folha (./perfil/conta.js e ./perfil/ajustes.js).
import { avisar } from "../avisos.js";
import { abrirFolha } from "../componentes/folha.js";
import { el, icone, ocupar } from "../dom.js";
import { aoMudarInstalacao, estadoDaInstalacao, instalar } from "../instalar.js";
import { navegar } from "../rotas.js";
import { horaLigada } from "../lembrete.js";
import { sair, usuarioAtual } from "../sessao.js";
import { enviar, pendentes } from "../treino/registro.js";
import { AJUSTES, vistaAjuste, vistaInstalar } from "./perfil/ajustes.js";
import { vistaLembrete } from "./perfil/lembrete.js";
import { vistaExcluirConta, vistaNome, vistaSairComPendencias, vistaSenha } from "./perfil/conta.js";

const grupo = (id, titulo, ...linhas) =>
  el("section", { "aria-labelledby": `perfil-${id}` }, el("h2", { id: `perfil-${id}`, texto: titulo }), el("ul", { class: "perfil-lista" }, linhas));

/** aoTocar recebe o botão. valor: o que aparece à direita. */
function linha(texto, aoTocar, { valor, simbolo = "seta", perigo } = {}) {
  const botao = el(
    "button",
    { type: "button", class: perigo ? "perfil-linha perigo" : "perfil-linha", onclick: () => aoTocar(botao) },
    el("span", { texto }),
    valor,
    icone(simbolo),
  );
  return el("li", {}, botao);
}

export function montar(raiz) {
  const nome = el("small", { texto: usuarioAtual().nome });

  const ajustes = AJUSTES.map((ajuste) => {
    const valor = el("small", { texto: ajuste.opcoes[ajuste.atual()] });
    const aoEscolher = () => (valor.textContent = ajuste.opcoes[ajuste.atual()]);
    return linha(ajuste.titulo, () => abrirFolha(vistaAjuste(ajuste, aoEscolher)), { valor });
  });

  raiz.append(
    el(
      "div",
      { class: "tela perfil" },
      el("h1", { texto: "Perfil" }),
      grupo(
        "conta",
        "Conta",
        linha("Nome", () => abrirFolha(vistaNome((novo) => (nome.textContent = novo))), { valor: nome }),
        el("li", { class: "perfil-linha" }, el("span", { texto: "E-mail" }), el("small", { texto: usuarioAtual().email })),
        linha("Trocar senha", () => abrirFolha(vistaSenha())),
      ),
      grupo("preferencias", "Preferências", linhaLembrete(), ...ajustes),
      grupo(
        "aparelho",
        "Neste aparelho",
        linhaInstalar(),
        linha("Sair da conta", sairDaConta, { simbolo: "sair" }),
        linha("Excluir conta", () => abrirFolha(vistaExcluirConta()), { perigo: true }),
      ),
    ),
  );
}

/** Mostra o que vale neste aparelho, guardado nele: aparece na hora e sem internet. */
function linhaLembrete() {
  const valor = el("small");
  const mostrar = async () => (valor.textContent = (await horaLigada(usuarioAtual())) ?? "Desligado");
  mostrar();
  return linha("Lembrete de treino", () => abrirFolha(vistaLembrete(mostrar)), { valor });
}

/** Some quando o app já está instalado. Onde o navegador deixa, o toque já abre a instalação. */
function linhaInstalar() {
  const item = el("li");
  function desenhar() {
    const estado = estadoDaInstalacao();
    item.hidden = estado === "instalado";
    const direto = estado === "disponivel";
    item.replaceChildren(...linha("Instalar a Anilha", direto ? instalar : () => abrirFolha(vistaInstalar(estado)), { simbolo: direto ? "baixar" : "seta" }).children);
  }
  const parar = aoMudarInstalacao(() => (item.isConnected ? desenhar() : parar()));
  desenhar();
  return item;
}

async function sairDaConta(botao) {
  const liberar = ocupar(botao, "Saindo…");
  try {
    await enviar();
    if (pendentes()) abrirFolha(vistaSairComPendencias(() => sairDeVez()));
    else await sairDeVez();
  } finally {
    liberar();
  }
}

async function sairDeVez() {
  try {
    await sair();
    navegar("/entrar", { substituir: true });
  } catch (erro) {
    avisar(erro.semConexao ? "Para sair da conta, é preciso estar com internet." : erro.message);
  }
}
