// Aba Treino: a ficha do dia, com os músculos e a lista de exercícios.
import { avisar, fecharAviso } from "../avisos.js";
import { tornarArrastavel } from "../componentes/arrastar.js";
import { corpo, seloDoMusculo } from "../componentes/corpo.js";
import { miniatura, prepararFiguras } from "../componentes/figura.js";
import { abrirFolha, atualizarFolhas } from "../componentes/folha.js";
import { el, icone } from "../dom.js";
import { diaDeHoje, duracaoLonga } from "../formatos.js";
import { usuarioAtual } from "../sessao.js";
import { doAparelho, doServidor, guardar } from "../treino/dados.js";
import { criarEdicao } from "../treino/edicao.js";
import { etiquetas, falado, fichaDoDia, minutos, resumoDoItem } from "../treino/resumo.js";
import { vistaCardio } from "./treino/cardio.js";
import { vistaDoExercicio } from "./treino/exercicio.js";
import { botaoDaFicha, botaoOpcoes, vistaAdicionar, vistaOpcoesDoExercicio } from "./treino/opcoes.js";

// A ficha que a pessoa abriu por último continua aberta ao voltar para a aba.
let escolhida = null;

export async function montar(raiz, { rodape }) {
  raiz.classList.add("conteudo-fixo");
  const usuario = usuarioAtual();
  const dados = { fichas: null, ultima: {}, pesos: {} };
  const edicao = criarEdicao({ usuario, dados, aoMudar: atualizar });
  let ordenando = false;
  let partes = null; // { topo, rolagem } da ficha na tela

  const fichaAtual = () => dados.fichas.find((ficha) => ficha.id_ficha === escolhida) ?? dados.fichas[fichaDoDia(dados.fichas, diaDeHoje(usuario.fuso))];

  function desenhar() {
    if (!dados.fichas.length) return mostrarVazio();
    const ficha = fichaAtual();
    partes = { topo: cabecalho(ficha), rolagem: el("div", { class: "rolagem" }, exercicios(ficha)) };
    raiz.replaceChildren(partes.topo, partes.rolagem);
    partes.topo.querySelector('.abas [aria-pressed="true"]').scrollIntoView({ block: "nearest", inline: "nearest" });
    rodape.acompanhar(partes.rolagem);
    botaoPrincipal(ficha);
  }

  /** Depois de uma edição: troca o conteúdo sem perder a rolagem. */
  function atualizar() {
    if (!raiz.isConnected || !partes) return;
    const ficha = fichaAtual();
    const topo = cabecalho(ficha);
    partes.topo.replaceWith(topo);
    partes.topo = topo;
    const { scrollTop } = partes.rolagem;
    partes.rolagem.replaceChildren(...[exercicios(ficha)].flat());
    partes.rolagem.scrollTop = scrollTop;
    botaoPrincipal(ficha);
    atualizarFolhas();
  }

  function botaoPrincipal(ficha) {
    rodape.fixar(ordenando);
    if (ordenando) rodape.definirAcao(el("button", { type: "button", class: "btn btn-acao", texto: "Pronto", onclick: () => ordenar(false) }));
    else rodape.definirAcao(ficha.itens.length ? botaoIniciar() : null);
  }

  function ordenar(sim) {
    ordenando = sim;
    fecharAviso(); // ficaria em cima da última linha
    atualizar();
    if (sim) partes.rolagem.querySelector(".alca")?.focus({ preventScroll: true });
  }

  function cabecalho(ficha) {
    return el(
      "header",
      { class: "ficha-topo" },
      el(
        "div",
        { class: "ficha-centro" },
        el(
          "div",
          { class: "abas", role: "group", "aria-label": "Dias de treino" },
          dados.fichas.map((outra, i) => el("button", { type: "button", "aria-pressed": String(outra === ficha), onclick: () => trocarFicha(outra) }, el("span", { texto: `Dia ${i + 1}` }))),
        ),
        el(
          "div",
          { class: "ficha-capa" },
          el("div", {}, el("h1", { texto: ficha.nome }), ficha.itens.length > 0 && el("p", { class: "tempo-total" }, icone("descanso"), el("strong", { texto: duracaoLonga(minutos(ficha) * 60) }), "estimados")),
          corpo(ficha.itens),
        ),
      ),
    );
  }

  function trocarFicha(ficha) {
    escolhida = ficha.id_ficha;
    ordenando = false;
    rodape.recolher(false);
    desenhar();
    raiz.querySelector('.abas [aria-pressed="true"]').focus({ preventScroll: true });
  }

  function mover(de, para) {
    const { id_ficha: id, itens } = fichaAtual();
    const nova = [...itens];
    nova.splice(para, 0, ...nova.splice(de, 1));
    edicao.salvarItens(id, nova);
    anuncio.textContent = `${nova[para].exercicio.nome}: posição ${para + 1} de ${nova.length}`;
  }
  const anuncio = el("p", { class: "sr", role: "status" });
  raiz.after(anuncio);

  const editarOrdem = () => ordenar(true);

  function linha(ficha, item, i) {
    const { nome } = item.exercicio;
    const alvo = { edicao, idFicha: ficha.id_ficha, posicao: i, iniciar };
    const resumo = resumoDoItem(item, dados);
    const marcas = etiquetas(item);
    const conteudo = [
      el("span", { class: "retrato" }, miniatura(item.exercicio), seloDoMusculo(item.exercicio)),
      el(
        "span",
        { class: "lista-texto" },
        marcas.length > 0 && el("span", { class: "etiquetas" }, marcas.map(({ tipo, texto }) => el("span", { class: `etiqueta ${tipo}`, texto }))),
        el("strong", { texto: nome }),
        el("small", { "aria-hidden": "true", texto: resumo }),
        el("span", { class: "sr", texto: falado(resumo) }),
      ),
    ];
    if (!ordenando) {
      return el(
        "li",
        {},
        el("button", { type: "button", class: "lista-abre", onclick: () => abrirFolha(vistaDoExercicio(alvo)) }, conteudo),
        botaoOpcoes(`Opções de ${nome}`, () => abrirFolha(vistaOpcoesDoExercicio(alvo, { editarOrdem }))),
      );
    }
    const alca = el("button", { type: "button", class: "alca", "aria-label": `Mover ${nome}, posição ${i + 1}. Use as setas para cima e para baixo` }, icone("pega"));
    alca.addEventListener("keydown", (evento) => {
      const para = i + ({ ArrowUp: -1, ArrowDown: 1 }[evento.key] ?? 0);
      if (para === i || !ficha.itens[para]) return;
      evento.preventDefault();
      mover(i, para);
      partes.rolagem.querySelectorAll(".alca")[para].focus();
    });
    return el("li", {}, el("div", { class: "lista-abre" }, conteudo), alca);
  }

  function exercicios(ficha) {
    const total = ficha.itens.length;
    const alvo = { edicao, idFicha: ficha.id_ficha };
    if (!total) {
      return el(
        "div",
        { class: "vazio" },
        el("h2", { texto: "Ficha sem exercícios" }),
        el("p", { texto: "Escolha no catálogo o que você faz neste dia." }),
        el("button", { type: "button", class: "btn btn-acao", texto: "Adicionar exercício", onclick: () => abrirFolha(vistaAdicionar(alvo)) }),
      );
    }
    const lista = el("ul", { class: "lista-exercicios" }, ficha.itens.map((item, i) => linha(ficha, item, i)));
    tornarArrastavel(lista, { fim: () => rodape.elemento.getBoundingClientRect().top, aoSoltar: mover });
    return [
      el(
        "div",
        { class: "lista-titulo" },
        el("h2", { texto: ordenando ? "Arraste para mudar a ordem" : `${total} ${total === 1 ? "exercício" : "exercícios"}` }),
        !ordenando && botaoDaFicha(alvo, { editarOrdem }),
      ),
      lista,
      !ordenando && el("div", { class: "fim-lista" }, acrescentar("mais", "Adicionar exercício", () => vistaAdicionar(alvo)), acrescentar("cardio", "Registrar cardio", vistaCardio)),
    ].filter(Boolean);
  }
  const acrescentar = (nomeDoIcone, texto, vista) => el("button", { type: "button", class: "adicionar", onclick: () => abrirFolha(vista()) }, el("span", {}, icone(nomeDoIcone)), texto);

  // Etapa 2: inicia o treino de verdade.
  const iniciar = () => avisar("O registro das séries chega na próxima etapa.");
  const botaoIniciar = () => el("button", { type: "button", class: "btn btn-acao", texto: "Iniciar treino", onclick: iniciar });

  function mostrarVazio() {
    partes = null;
    rodape.definirAcao(null);
    raiz.replaceChildren(
      el(
        "div",
        { class: "vazio" },
        el("h1", { texto: "Nenhuma ficha ainda" }),
        el("p", { texto: "Monte sua primeira ficha e ela aparece aqui no dia do treino." }),
        el("a", { class: "btn btn-acao", href: "#/fichas", texto: "Montar uma ficha" }),
      ),
    );
  }

  function mostrarCarregando() {
    raiz.replaceChildren(
      el("div", { class: "ficha-topo ficha-espera", role: "status" }, el("h1", { class: "sr", texto: "Treino" }), el("span", { class: "sr", texto: "Carregando suas fichas…" })),
      el("div", { class: "rolagem", "aria-hidden": "true" }, Array.from({ length: 5 }, () => el("div", { class: "lista-espera" }, el("span", { class: "figura" }), el("span")))),
    );
  }

  function mostrarErro(erro) {
    raiz.replaceChildren(
      el(
        "div",
        { class: "vazio", role: "alert" },
        el("h1", { texto: erro.semConexao ? "Sem internet" : "Não deu para abrir as fichas" }),
        el("p", { texto: erro.semConexao ? "Conecte-se uma vez para baixar suas fichas. Depois elas abrem sem internet." : erro.message }),
        el("button", { type: "button", class: "btn btn-acao", texto: "Tentar de novo", onclick: carregar }),
      ),
    );
  }

  async function carregar() {
    await prepararFiguras();
    Object.assign(dados, await doAparelho(usuario));
    if (dados.fichas) desenhar();
    else mostrarCarregando();
    try {
      const novos = await doServidor(usuario, dados.pesos);
      // Se a pessoa já mexeu na ficha, a resposta pode ser de antes da mudança: fica para a próxima.
      if (!raiz.isConnected || edicao.mexeu()) return;
      // Sem mudança, não redesenha: a pessoa pode estar no meio da lista.
      if (JSON.stringify(novos.fichas) === JSON.stringify(dados.fichas) && JSON.stringify(novos.ultima) === JSON.stringify(dados.ultima)) return;
      dados.fichas = novos.fichas;
      dados.ultima = novos.ultima;
      await guardar(usuario, dados);
      desenhar();
    } catch (erro) {
      if (!("status" in erro)) throw erro;
      if (raiz.isConnected && !dados.fichas) mostrarErro(erro);
    }
  }

  carregar();
}
