import { avisar } from "../avisos.js";
import { escolherImagens, haIlustracoes, imagens, prepararFiguras } from "../componentes/figura.js";
import { el, icone, ocupar } from "../dom.js";
import { aoMudarInstalacao, estadoDaInstalacao, instalar } from "../instalar.js";
import { navegar } from "../rotas.js";
import { sair, usuarioAtual } from "../sessao.js";

/** Grupo de opções em que só uma vale, aplicada na hora. */
function escolha({ titulo, nome, opcoes, atual, aoEscolher }) {
  return el(
    "fieldset",
    {},
    el("legend", { texto: titulo }),
    el(
      "div",
      { class: "opcoes" },
      Object.entries(opcoes).map(([valor, rotulo]) =>
        el(
          "label",
          {},
          el("input", { type: "radio", name: nome, value: valor, checked: valor === atual, onchange: () => aoEscolher(valor) }),
          el("span", { texto: rotulo }),
        ),
      ),
    ),
  );
}

function instalacao() {
  const bloco = el("section", { "aria-labelledby": "titulo-instalar" });
  function desenhar() {
    const estado = estadoDaInstalacao();
    bloco.hidden = estado === "instalado";
    bloco.replaceChildren(
      el("h2", { id: "titulo-instalar", texto: "Instalar no aparelho" }),
      el("p", {
        class: "suave",
        texto: {
          disponivel: "A Anilha abre em tela cheia, como um app, e funciona sem internet.",
          iphone: "No Safari, toque em Compartilhar e depois em Adicionar à Tela de Início.",
          manual: "Abra o menu do navegador e escolha Instalar ou Adicionar à tela inicial.",
        }[estado] ?? "",
      }),
    );
    if (estado === "disponivel") bloco.append(el("button", { class: "btn", type: "button", onclick: instalar }, icone("baixar"), "Instalar a Anilha"));
  }
  aoMudarInstalacao(desenhar);
  desenhar();
  return bloco;
}

export function montar(raiz) {
  const { nome, email } = usuarioAtual();
  const botaoSair = el("button", { class: "btn btn-perigo", type: "button" }, icone("sair"), "Sair da conta");
  botaoSair.addEventListener("click", async () => {
    const liberar = ocupar(botaoSair, "Saindo…");
    try {
      await sair();
      navegar("/entrar", { substituir: true });
    } catch (erro) {
      liberar();
      avisar(erro.semConexao ? "Para sair da conta, é preciso estar com internet." : erro.message);
    }
  });

  const opcaoDeImagens = escolha({
    titulo: "Imagens dos exercícios",
    nome: "imagens",
    opcoes: { ilustracoes: "Ilustrações", desenhos: "Desenhos" },
    atual: imagens(),
    aoEscolher: escolherImagens,
  });
  // Sem ilustrações, não há o que escolher.
  opcaoDeImagens.hidden = !haIlustracoes();
  prepararFiguras().then(() => (opcaoDeImagens.hidden = !haIlustracoes()));

  raiz.append(
    el(
      "div",
      { class: "tela perfil" },
      el("div", { class: "perfil-quem" }, el("h1", { texto: nome }), el("p", { texto: email })),
      escolha({
        titulo: "Aparência",
        nome: "tema",
        opcoes: { auto: "Automático", claro: "Claro", escuro: "Escuro" },
        atual: window.tema.escolhido(),
        aoEscolher: window.tema.escolher,
      }),
      escolha({
        titulo: "Animações",
        nome: "animacoes",
        opcoes: { completas: "Completas", reduzidas: "Reduzidas" },
        atual: window.tema.animacoes(),
        aoEscolher: window.tema.escolherAnimacoes,
      }),
      opcaoDeImagens,
      instalacao(),
      botaoSair,
    ),
  );
}
