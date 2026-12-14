// Uma ficha aberta: nome, dias da semana e a mesma lista de exercícios da aba Treino.
import { fecharAviso } from "../../avisos.js";
import { corpo } from "../../componentes/corpo.js";
import { abrirFolha, atualizarFolhas } from "../../componentes/folha.js";
import { el, icone } from "../../dom.js";
import { duracaoLonga } from "../../formatos.js";
import { navegar } from "../../rotas.js";
import { usuarioAtual } from "../../sessao.js";
import { criarEdicao } from "../../treino/edicao.js";
import { minutos } from "../../treino/resumo.js";
import { acrescentar, listaDaFicha } from "../treino/lista.js";
import { botaoDaFicha, vistaAdicionar } from "../treino/opcoes.js";
import { abrirFichas, mostrarCarregando } from "./comum.js";
import { botaoDosPontos, eRecemCriada, escolherDias, quantos, vistaOpcoesDaFicha } from "./opcoes.js";

export function montar(raiz, { parametros, rodape }) {
  raiz.classList.add("conteudo-fixo");
  const id = parametros.get("id");
  const usuario = usuarioAtual();
  const dados = { fichas: null, ultima: {}, pesos: {}, metas: {} };
  const contexto = { usuario, dados };
  const edicao = criarEdicao({ usuario, dados, aoMudar: atualizar });
  const alvo = { edicao, idFicha: id };
  let ordenando = false;
  let partes = null;
  const anuncio = el("p", { class: "sr", role: "status" });
  raiz.after(anuncio);

  const voltar = () => el("a", { class: "voltar", href: "#/fichas", "aria-label": "Voltar para as fichas" }, icone("voltar"));
  const adicionar = () => vistaAdicionar(alvo);
  const editarOrdem = () => ordenar(true);

  function cabecalho(ficha) {
    return el(
      "header",
      { class: "ficha-topo" },
      el(
        "div",
        { class: "ficha-centro" },
        el("div", { class: "fichas-titulo" }, voltar(), botaoDosPontos(ficha.nome, () => abrirFolha(vistaOpcoesDaFicha({ contexto, edicao, id, aoMudar: () => navegar("/fichas", { substituir: true }) })))),
        el(
          "div",
          { class: "ficha-capa" },
          el("div", {}, el("h1", { texto: ficha.nome }), ficha.itens.length > 0 && el("p", { class: "tempo-total" }, icone("descanso"), el("strong", { texto: duracaoLonga(minutos(ficha) * 60) }), "estimados")),
          corpo(ficha.itens),
        ),
        escolherDias(ficha.dias_semana, (dias_semana) => edicao.salvarFicha(id, { dias_semana })),
      ),
    );
  }

  function exercicios(ficha) {
    const { itens } = ficha;
    if (!itens.length) {
      return [
        el(
          "div",
          { class: "vazio" },
          el("h2", { texto: "Ficha sem exercícios" }),
          el("p", { texto: "Escolha no catálogo o que você faz neste treino." }),
          el("button", { type: "button", class: "btn btn-acao", texto: "Adicionar exercício", onclick: () => abrirFolha(adicionar()) }),
        ),
      ];
    }
    return [
      el("div", { class: "lista-titulo" }, el("h2", { texto: ordenando ? "Arraste para mudar a ordem" : quantos(itens.length) }), !ordenando && botaoDaFicha(alvo, { editarOrdem })),
      listaDaFicha({ itens, dados, alvo, ordenando, editarOrdem, mover, fim: () => rodape.elemento.getBoundingClientRect().top }),
      !ordenando && el("div", { class: "fim-lista" }, acrescentar("mais", "Adicionar exercício", adicionar)),
    ].filter(Boolean);
  }

  function mover(de, para) {
    const nova = [...edicao.ficha(id).itens];
    nova.splice(para, 0, ...nova.splice(de, 1));
    edicao.salvarItens(id, nova);
    anuncio.textContent = `${nova[para].exercicio.nome}: posição ${para + 1} de ${nova.length}`;
  }

  function ordenar(sim) {
    ordenando = sim;
    fecharAviso();
    rodape.fixar(sim);
    rodape.definirAcao(sim ? el("button", { type: "button", class: "btn btn-acao", texto: "Pronto", onclick: () => ordenar(false) }) : null);
    atualizar();
    if (sim) partes.rolagem.querySelector(".alca")?.focus({ preventScroll: true });
  }

  function desenhar(ficha) {
    partes = { topo: cabecalho(ficha), rolagem: el("div", { class: "rolagem" }, exercicios(ficha)) };
    raiz.replaceChildren(partes.topo, partes.rolagem);
    rodape.acompanhar(partes.rolagem);
  }

  /** Depois de uma edição: troca o conteúdo sem perder a rolagem nem o foco. */
  function atualizar() {
    const ficha = edicao.ficha(id);
    if (!raiz.isConnected || !partes || !ficha) return;
    const foco = partes.topo.contains(document.activeElement) && document.activeElement.dataset.chave;
    const topo = cabecalho(ficha);
    partes.topo.replaceWith(topo);
    partes.topo = topo;
    if (foco) topo.querySelector(`[data-chave="${foco}"]`)?.focus({ preventScroll: true });
    const { scrollTop } = partes.rolagem;
    partes.rolagem.replaceChildren(...exercicios(ficha));
    partes.rolagem.scrollTop = scrollTop;
    atualizarFolhas();
  }

  function naoExiste() {
    raiz.replaceChildren(
      el("div", { class: "vazio" }, el("h1", { texto: "Ficha não encontrada" }), el("p", { texto: "Ela pode ter sido excluída ou estar em Arquivadas." }), el("a", { class: "btn btn-acao", href: "#/fichas", texto: "Ver minhas fichas" })),
    );
  }

  abrirFichas({
    raiz,
    contexto,
    edicao,
    desenhar(final) {
      const ficha = edicao.ficha(id);
      if (!ficha) return final ? naoExiste() : mostrarCarregando(raiz);
      if (partes) return atualizar();
      desenhar(ficha);
      if (eRecemCriada(id)) abrirFolha(adicionar());
    },
  });
}
