// O que vê quem recebe o link de uma ficha. Abre sem conta; copiar exige entrar.
import { api } from "../api.js";
import { avisar } from "../avisos.js";
import { corpo } from "../componentes/corpo.js";
import { prepararFiguras } from "../componentes/figura.js";
import { abrirFolha } from "../componentes/folha.js";
import { el, icone, ocupar } from "../dom.js";
import { duracaoLonga, tempo } from "../formatos.js";
import { navegar } from "../rotas.js";
import { carregarUsuario } from "../sessao.js";
import { minutos } from "../treino/resumo.js";
import { quantos } from "./fichas/opcoes.js";
import { vistaComoFazer } from "./treino/como-fazer.js";
import { conteudoDaLinha } from "./treino/lista.js";

const SEM_HISTORICO = { ultima: {}, pesos: {}, metas: {} };

export async function montar(raiz, { parametros }) {
  const codigo = encodeURIComponent(parametros.get("codigo"));
  const tela = el("div", { class: "app compartilhada" });
  raiz.replaceChildren(tela);

  function recado(titulo, texto, botao, papel = "alert") {
    tela.replaceChildren(el("div", { class: "vazio", role: papel }, el("h1", { texto: titulo }), el("p", { texto }), botao));
  }

  async function copiar(evento) {
    const liberar = ocupar(evento.currentTarget, "Copiando…");
    try {
      const copia = await api.post(`/compartilhadas/${codigo}/copiar`);
      navegar(`/fichas/${copia.id_ficha}`, { substituir: true });
      avisar("Ficha copiada. Agora escolha os dias dela.");
    } catch (erro) {
      if (!("status" in erro)) throw erro;
      if (erro.status !== 401) avisar(erro.message);
      liberar();
    }
  }

  const pe = (usuario) =>
    el(
      "footer",
      { class: "compartilhada-pe" },
      usuario
        ? el("button", { type: "button", class: "btn btn-acao", texto: "Copiar para minhas fichas", onclick: copiar })
        : [
            el("a", { class: "btn btn-acao", href: `#/entrar?volta=${encodeURIComponent(`/compartilhada/${codigo}`)}`, texto: "Entrar para copiar" }),
            el("p", {}, "Ainda não tem conta?", el("a", { class: "auth-link", href: "#/cadastro", texto: "Criar conta" })),
          ],
    );

  function desenhar(ficha, usuario) {
    const linhas = ficha.itens.map((item) =>
      el(
        "li",
        {},
        el(
          "button",
          { type: "button", class: "lista-abre", onclick: () => abrirFolha(vistaComoFazer(item.exercicio)) },
          conteudoDaLinha(item, SEM_HISTORICO),
          item.descanso_s > 0 && el("span", { class: "descanso-da-linha" }, icone("descanso"), el("span", { class: "sr", texto: "Descanso de " }), tempo(item.descanso_s)),
        ),
      ),
    );
    tela.replaceChildren(
      el(
        "header",
        { class: "ficha-topo" },
        el(
          "div",
          { class: "ficha-centro" },
          el("p", { class: "de-quem", texto: `Ficha de ${ficha.compartilhada_por}` }),
          el(
            "div",
            { class: "ficha-capa" },
            el("div", {}, el("h1", { texto: ficha.nome }), ficha.itens.length > 0 && el("p", { class: "tempo-total" }, icone("descanso"), el("strong", { texto: duracaoLonga(minutos(ficha) * 60) }), "estimados")),
            corpo(ficha.itens),
          ),
        ),
      ),
      el("div", { class: "rolagem" }, el("div", { class: "lista-titulo" }, el("h2", { texto: quantos(ficha.itens.length) })), el("ul", { class: "lista-exercicios" }, linhas)),
      pe(usuario),
    );
  }

  async function abrir() {
    recado("Abrindo a ficha…", "", null, "status");
    try {
      const [ficha, usuario] = await Promise.all([api.get(`/compartilhadas/${codigo}`), carregarUsuario(), prepararFiguras()]);
      if (tela.isConnected) desenhar(ficha, usuario);
    } catch (erro) {
      if (!("status" in erro)) throw erro;
      if (erro.status === 404) return recado("Link não encontrado", "Ele não existe ou foi cancelado por quem criou.", el("a", { class: "btn btn-acao", href: "#/", texto: "Abrir a Anilha" }));
      recado(erro.semConexao ? "Sem internet" : "Não deu para abrir a ficha", erro.semConexao ? "Conecte-se para ver a ficha." : erro.message, el("button", { type: "button", class: "btn btn-acao", texto: "Tentar de novo", onclick: abrir }));
    }
  }
  abrir();
}
