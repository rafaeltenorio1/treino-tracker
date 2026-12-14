// Aba Treino: a ficha do dia, com os músculos e a lista de exercícios.
import { api } from "../api.js";
import { avisar, fecharAviso } from "../avisos.js";
import { tornarArrastavel } from "../componentes/arrastar.js";
import { corpo, seloDoMusculo } from "../componentes/corpo.js";
import { miniatura, prepararFiguras } from "../componentes/figura.js";
import { decorrido, relogio } from "../componentes/contagem.js";
import { abrirFolha, atualizarFolhas } from "../componentes/folha.js";
import { el, icone } from "../dom.js";
import { diaDeHoje, duracaoLonga } from "../formatos.js";
import { usuarioAtual } from "../sessao.js";
import { doAparelho, doServidor, guardar } from "../treino/dados.js";
import { prepararCatalogo } from "../treino/catalogo.js";
import { criarEdicao } from "../treino/edicao.js";
import * as registro from "../treino/registro.js";
import { etiquetas, falado, fichaDoDia, minutos, resumoDoItem } from "../treino/resumo.js";
import { vistaAlcance } from "./treino/alcance.js";
import { vistaCardio } from "./treino/cardio.js";
import { vistaConcluir, vistaConflito } from "./treino/concluir.js";
import { vistaDoExercicio } from "./treino/exercicio.js";
import { botaoDaFicha, botaoOpcoes, mudarNoTreino, vistaAdicionar, vistaOpcoesDoExercicio } from "./treino/opcoes.js";
import { vistaRegistrar } from "./treino/registrar.js";

// A ficha que a pessoa abriu por último continua aberta ao voltar para a aba.
let escolhida = null;

export async function montar(raiz, { rodape }) {
  raiz.classList.add("conteudo-fixo");
  const usuario = usuarioAtual();
  const dados = { fichas: null, ultima: {}, pesos: {}, metas: {} };
  const edicao = criarEdicao({ usuario, dados, aoMudar: atualizar });
  const edicaoDoTreino = registro.edicaoDoTreino(dados);
  let ordenando = false;
  let ordem = null; // durante o treino, a ordem só vale depois do "Pronto" e da pergunta
  let partes = null; // { topo, rolagem } da ficha na tela
  let acabou = false; // o descanso acabou de terminar: o botão principal chama a atenção uma vez

  /** A ficha aberta, ou undefined se não houver nenhuma. */
  const fichaAtual = () => dados.fichas?.find((ficha) => ficha.id_ficha === escolhida) ?? dados.fichas?.[fichaDoDia(dados.fichas, diaDeHoje(usuario.fuso))];

  function desenhar() {
    const ficha = registro.treinoAtual() ?? fichaAtual();
    if (!ficha) return mostrarVazio();
    partes = { topo: cabecalho(ficha), rolagem: el("div", { class: "rolagem" }, exercicios(ficha)) };
    raiz.replaceChildren(partes.topo, partes.rolagem);
    partes.topo.querySelector('.abas [aria-pressed="true"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
    rodape.acompanhar(partes.rolagem);
    botaoPrincipal(ficha);
  }

  /** Depois de uma edição: troca o conteúdo sem perder a rolagem. */
  function atualizar() {
    if (!raiz.isConnected || !partes) return;
    const ficha = registro.treinoAtual() ?? fichaAtual();
    if (!ficha) return desenhar();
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
    const treino = registro.treinoAtual();
    if (ordenando) rodape.definirAcao(el("button", { type: "button", class: "btn btn-acao", texto: "Pronto", onclick: () => (treino ? salvarOrdem(treino) : ordenar(false)) }));
    else if (treino) rodape.definirAcao(botaoDoTreino(treino));
    else rodape.definirAcao(ficha.itens.length ? botaoIniciar() : null);
  }

  function ordenar(sim) {
    ordenando = sim;
    ordem = sim ? (registro.treinoAtual()?.itens ?? null) : null;
    fecharAviso(); // ficaria em cima da última linha
    atualizar();
    if (sim) partes.rolagem.querySelector(".alca")?.focus({ preventScroll: true });
  }

  function salvarOrdem(treino) {
    const mudou = ordem.some((item, i) => item.chave !== treino.itens[i].chave);
    if (!mudou) return ordenar(false);
    // Fechar a pergunta sem responder volta para a lista, ainda arrastável.
    abrirFolha(
      vistaAlcance({
        titulo: "Mudar a ordem?",
        aoEscolher(nosProximos) {
          const nova = ordem;
          ordenar(false);
          mudarNoTreino({ edicao: edicaoDoTreino }, nova, "A ordem mudou.", nosProximos);
        },
      }),
    );
  }

  /** Durante o treino, o botão leva à próxima série; no descanso, mostra quanto falta. */
  function botaoDoTreino(treino) {
    const proxima = registro.proxima();
    const abrir = () => abrirFolha(vistaRegistrar({ posicao: treino.contagem?.tipo === "serie" ? treino.contagem.posicao : proxima.posicao, dados }));
    if (treino.contagem) return el("button", { type: "button", class: "btn btn-descanso", onclick: abrir }, icone("descanso"), treino.contagem.tipo === "serie" ? "Valendo" : "Descanso", relogio(treino.contagem));
    if (!proxima) return el("button", { type: "button", class: "btn btn-acao", texto: "Concluir treino", onclick: () => abrirFolha(vistaConcluir(dados)) });
    return el("button", { type: "button", class: acabou ? "btn btn-acao chama" : "btn btn-acao", texto: "Continuar treino", onclick: abrir });
  }

  function cabecalhoDoTreino(treino) {
    const feitas = registro.feitas().length;
    const total = feitas + registro.faltamSeries();
    const barra = el("span");
    barra.style.transform = `scaleX(${feitas / total})`;
    return el(
      "header",
      { class: "ficha-topo" },
      el(
        "div",
        { class: "ficha-centro" },
        el("div", { class: "andamento" }, el("p", {}, el("strong", { texto: `${feitas} de ${total}` }), " séries"), el("button", { type: "button", texto: "Concluir treino", onclick: () => abrirFolha(vistaConcluir(dados)) })),
        el("div", { class: "progresso", "aria-hidden": "true" }, barra),
        el(
          "div",
          { class: "ficha-capa" },
          el("div", {}, el("h1", { texto: treino.nome }), el("p", { class: "tempo-total" }, icone("descanso"), decorrido(treino.iniciadaEm), "de treino")),
          corpo(treino.itens),
        ),
      ),
    );
  }

  /** Só aparece quando há algo parado na fila. */
  function recadoDaFila() {
    if (registro.parada() === "conflito") return el("button", { type: "button", class: "recado-fila", onclick: () => abrirFolha(vistaConflito()) }, icone("erro"), el("span", { texto: "Já havia outro treino aberto. Toque para resolver." }), icone("seta"));
    if (registro.parada() !== "conexao" || !registro.pendentes()) return null;
    const n = registro.seriesPendentes();
    return el("p", { class: "recado-fila", role: "status" }, icone("sem-rede"), el("span", { texto: n ? `Sem conexão. ${n} ${n === 1 ? "série guardada" : "séries guardadas"} neste aparelho.` : "Sem conexão. O treino está guardado neste aparelho." }));
  }

  function cabecalho(ficha) {
    if (registro.treinoAtual()) return cabecalhoDoTreino(ficha);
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
    const nova = [...(ordem ?? fichaAtual().itens)];
    nova.splice(para, 0, ...nova.splice(de, 1));
    if (ordem) {
      ordem = nova;
      atualizar();
    } else edicao.salvarItens(fichaAtual().id_ficha, nova);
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

  function linhaDoTreino(item, i) {
    const feitas = item.series.filter((serie) => serie.feita).length;
    const total = item.series.length;
    const marcas = etiquetas(item);
    const resumo = resumoDoItem(item, dados);
    return el(
      "li",
      { class: feitas === total ? "pronto" : null },
      el(
        "button",
        { type: "button", class: "lista-abre", onclick: () => abrirFolha(vistaRegistrar({ posicao: i, dados })) },
        el("span", { class: "retrato" }, miniatura(item.exercicio), seloDoMusculo(item.exercicio)),
        el(
          "span",
          { class: "lista-texto" },
          marcas.length > 0 && el("span", { class: "etiquetas" }, marcas.map(({ tipo, texto }) => el("span", { class: `etiqueta ${tipo}`, texto }))),
          el("strong", { texto: item.exercicio.nome }),
          el("small", { "aria-hidden": "true", texto: resumo }),
          el("span", { class: "sr", texto: `${falado(resumo)}. ${feitas} de ${total} feitas` }),
        ),
        el("span", { class: "feitas", "aria-hidden": "true" }, feitas === total ? icone("feito") : `${feitas}/${total}`),
      ),
    );
  }

  function exercicios(ficha) {
    const emTreino = Boolean(registro.treinoAtual());
    const itens = (emTreino && ordem) || ficha.itens;
    const total = itens.length;
    const alvo = emTreino ? { edicao: edicaoDoTreino, emTreino } : { edicao, idFicha: ficha.id_ficha };
    if (!total) {
      return el(
        "div",
        { class: "vazio" },
        el("h2", { texto: "Ficha sem exercícios" }),
        el("p", { texto: "Escolha no catálogo o que você faz neste dia." }),
        el("button", { type: "button", class: "btn btn-acao", texto: "Adicionar exercício", onclick: () => abrirFolha(vistaAdicionar(alvo)) }),
      );
    }
    const lista = el("ul", { class: emTreino ? "lista-exercicios em-treino" : "lista-exercicios" }, itens.map((item, i) => (emTreino && !ordenando ? linhaDoTreino(item, i) : linha({ ...ficha, itens }, item, i))));
    // No treino, segurar uma linha não arrasta: um toque demorado mudaria a ordem sem querer.
    if (!emTreino || ordenando) tornarArrastavel(lista, { fim: () => rodape.elemento.getBoundingClientRect().top, aoSoltar: mover });
    return [
      recadoDaFila(),
      el(
        "div",
        { class: "lista-titulo" },
        el("h2", { texto: ordenando ? "Arraste para mudar a ordem" : `${total} ${total === 1 ? "exercício" : "exercícios"}` }),
        !ordenando && botaoDaFicha(alvo, { editarOrdem }),
      ),
      lista,
      !ordenando && el("div", { class: "fim-lista" }, acrescentar("mais", "Adicionar exercício", () => vistaAdicionar(alvo)), !emTreino && acrescentar("cardio", "Registrar cardio", vistaCardio)),
    ].filter(Boolean);
  }
  const acrescentar = (nomeDoIcone, texto, vista) => el("button", { type: "button", class: "adicionar", onclick: () => abrirFolha(vista()) }, el("span", {}, icone(nomeDoIcone)), texto);

  // Se uma mudança na ficha ainda está indo, o treino espera: o servidor copia a lista dela.
  async function iniciar() {
    await edicao.terminar();
    if (!registro.treinoAtual()) registro.iniciar(fichaAtual(), dados);
  }
  const botaoIniciar = () =>
    el("button", {
      type: "button",
      class: "btn btn-acao",
      texto: "Iniciar treino",
      onclick: async () => {
        await iniciar();
        abrirFolha(vistaRegistrar({ posicao: registro.proxima().posicao, dados }));
      },
    });

  const parar = registro.ouvir(({ recusada, fimDoDescanso, esquecido, fichaMudou }) => {
    if (!raiz.isConnected) return parar();
    acabou = Boolean(fimDoDescanso);
    if (ordem && !registro.treinoAtual()) {
      ordem = null;
      ordenando = false;
    }
    if (fichaMudou) atualizarFicha(fichaMudou);
    if (partes || registro.treinoAtual()) (partes ? atualizar : desenhar)();
    if (fimDoDescanso) anuncio.textContent = "Descanso terminado.";
    else if (anuncio.textContent) anuncio.textContent = "";
    if (recusada) avisar(recusada, { duracao: null });
    if (esquecido) avisar("O treino anterior ficou parado e foi concluído no horário da última série.", { duracao: null });
  });

  /** A mudança feita no treino chegou à ficha: traz a versão nova. */
  async function atualizarFicha(id) {
    const nova = await api.get(`/fichas/${id}`).catch(() => null); // sem conexão, vem na próxima abertura
    if (!nova || !dados.fichas) return;
    dados.fichas = dados.fichas.map((ficha) => (ficha.id_ficha === id ? nova : ficha));
    await guardar(usuario, dados);
    if (!registro.treinoAtual()) atualizar();
  }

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
    await registro.carregar(usuario);
    Object.assign(dados, await doAparelho(usuario));
    if (!raiz.isConnected) return;
    if (dados.fichas || registro.treinoAtual()) desenhar();
    else mostrarCarregando();
    prepararCatalogo(usuario);
    try {
      await registro.enviar(); // o que está na fila muda a "última vez"
      const novos = await doServidor();
      const aberto = registro.treinoAtual() || registro.pendentes() ? null : await api.get("/treinos/em-andamento");
      if (!raiz.isConnected) return;
      // Se a pessoa já mexeu na ficha ou treinou, a resposta pode ser de antes: fica para a próxima.
      // Sem mudança, não redesenha: a pessoa pode estar no meio da lista.
      const igual = JSON.stringify(novos.fichas) === JSON.stringify(dados.fichas) && JSON.stringify(novos.ultima) === JSON.stringify(dados.ultima);
      if (!igual && !edicao.mexeu() && !registro.pendentes()) {
        Object.assign(dados, novos);
        await guardar(usuario, dados);
        if (partes) atualizar();
        else desenhar();
      }
      if (aberto) {
        registro.adotar(aberto, dados);
        avisar("Você tem um treino em andamento. Ele continua aqui.");
      }
    } catch (erro) {
      if (!("status" in erro)) throw erro;
      if (raiz.isConnected && !dados.fichas && !registro.treinoAtual()) mostrarErro(erro);
    }
  }

  carregar();
}
