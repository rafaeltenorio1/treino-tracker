// Aba Exercícios: o catálogo inteiro, por músculo, por equipamento ou pelo nome. Abre do aparelho.
import { api } from "../api.js";
import { corpo, seloDoMusculo } from "../componentes/corpo.js";
import { miniatura, prepararFiguras } from "../componentes/figura.js";
import { abrirFolha, atualizarFolhas } from "../componentes/folha.js";
import { el, icone } from "../dom.js";
import { usuarioAtual } from "../sessao.js";
import { atualizarPersonalizados, catalogoVazio, combina, prepararCatalogo, procurar, temPersonalizados } from "../treino/catalogo.js";
import { atualizarDados, doAparelho } from "../treino/dados.js";
import { criarEdicao, terminarEdicoes } from "../treino/edicao.js";
import { EQUIPAMENTOS, GRUPOS } from "../treino/nomes.js";
import { quantos } from "./fichas/opcoes.js";
import { vistaArquivados, vistaDoCatalogo } from "./exercicios/exercicio.js";
import { vistaFormulario } from "./exercicios/formulario.js";
import { musculos } from "./treino/escolher.js";

const ESPERA_DA_BUSCA = 250;
const MINIMO_DA_BUSCA = 3; // com menos letras, o servidor não acha nada além do que o aparelho já achou
const POR_VEZ = 40; // linhas desenhadas a cada trecho da rolagem
const TODOS = "todos";
const MEUS = "meus";

export function montar(raiz, { rodape }) {
  raiz.classList.add("conteudo-fixo");
  const usuario = usuarioAtual();
  const dados = { fichas: null, ultima: {}, pesos: {}, metas: {} };
  const edicao = criarEdicao({ usuario, dados, aoMudar: atualizarFolhas });
  // O que as folhas usam. fichas: espera as fichas chegarem; mudou(id): redesenha e abre o exercício.
  const contexto = { usuario, dados, edicao, fichas: null, mudou };

  let grupo = TODOS; // a posição em GRUPOS, TODOS ou MEUS
  let equipamento = "";
  let parecidos = []; // o que só o servidor achou: apelidos e erros de digitação
  let procurando = false;
  let arquivados = [];
  let espera = null;
  let pedido = 0;

  const filtros = () => ({ musculos: GRUPOS[grupo]?.musculos, equipamento, meus: grupo === MEUS });

  // --- O cabeçalho fica; só a faixa e a lista são redesenhadas ---

  const campo = el("input", { type: "search", id: "busca-exercicio", name: "busca", autocomplete: "off", spellcheck: "false", enterkeyhint: "search", placeholder: "Buscar exercício…", oninput: aoDigitar });
  campo.addEventListener("keydown", (evento) => evento.key === "Enter" && campo.blur()); // recolhe o teclado
  const limpar = el("button", { type: "button", "aria-label": "Limpar a busca", onclick: limparBusca }, icone("fechar"));
  limpar.hidden = true;
  const faixa = el("div", { class: "faixa-musculos", role: "group", "aria-label": "Músculo" });
  const escolhaEquipamento = el(
    "select",
    { id: "equipamento", name: "equipamento", onchange: aoEscolherEquipamento },
    el("option", { value: "", texto: "Equipamento" }),
    Object.entries(EQUIPAMENTOS).map(([valor, texto]) => el("option", { value: valor, texto })),
  );
  const pilula = el("label", { class: "filtro-equipamento" }, el("span", { class: "sr", texto: "Equipamento" }), escolhaEquipamento, icone("seta-baixo"));
  const total = el("h2", { role: "status" });
  const resultado = el("div");
  const rolagem = el("div", { class: "rolagem" }, el("div", { class: "lista-titulo" }, total, pilula), resultado);

  function desenhar() {
    raiz.replaceChildren(
      el(
        "header",
        { class: "ficha-topo" },
        el(
          "div",
          { class: "ficha-centro" },
          el("div", { class: "fichas-titulo" }, el("h1", { texto: "Exercícios" }), el("button", { type: "button", class: "nova-ficha", "aria-label": "Criar exercício", onclick: () => criar() }, icone("mais"), "Criar")),
          el("div", { class: "busca" }, el("label", { for: "busca-exercicio" }, icone("busca"), el("span", { class: "sr", texto: "Buscar exercício" })), campo, limpar),
          faixa,
        ),
      ),
      rolagem,
    );
    rodape.acompanhar(rolagem);
    desenharFaixa();
    listar();
  }

  function desenharFaixa() {
    const botao = (valor, texto, imagem) =>
      el(
        "button",
        { type: "button", "data-chave": valor, "aria-pressed": String(grupo === valor), onclick: () => escolherGrupo(valor) },
        el("span", { class: "quadro-musculo", "aria-hidden": "true" }, imagem),
        el("span", { texto }),
      );
    const { scrollLeft } = faixa;
    const foco = faixa.contains(document.activeElement) && document.activeElement.dataset.chave;
    const comMeus = temPersonalizados() || arquivados.length > 0;
    if (grupo === MEUS && !comMeus) grupo = TODOS;
    faixa.replaceChildren(
      ...[
        botao(TODOS, "Todos", corpo([])),
        comMeus && botao(MEUS, "Criados", icone("lapis")),
        ...GRUPOS.map(({ nome, musculos: deste }, i) => botao(i, nome, seloDoMusculo({ musculos: deste.map((musculo) => ({ musculo, principal: true })) }))),
      ].filter(Boolean),
    );
    faixa.scrollLeft = scrollLeft;
    if (foco) faixa.querySelector(`[data-chave="${foco}"]`)?.focus({ preventScroll: true });
  }

  function escolherGrupo(valor) {
    grupo = grupo === valor ? TODOS : valor; // tocar de novo tira o filtro
    desenharFaixa();
    faixa.querySelector("[aria-pressed=true]").scrollIntoView({ block: "nearest", inline: "nearest" });
    listar();
  }

  function aoEscolherEquipamento() {
    equipamento = escolhaEquipamento.value;
    pilula.classList.toggle("ligado", Boolean(equipamento));
    listar();
  }

  // --- A busca: na hora no aparelho e, com internet, completada pelo servidor ---

  function aoDigitar() {
    limpar.hidden = !campo.value;
    clearTimeout(espera);
    const meu = ++pedido;
    const termo = campo.value.trim();
    parecidos = [];
    procurando = termo.length >= MINIMO_DA_BUSCA;
    listar();
    if (!procurando) return;
    espera = setTimeout(async () => {
      const achados = await api.get(`/exercicios?${new URLSearchParams({ busca: termo, limit: 100 })}`).catch((erro) => {
        if ("status" in erro) return []; // sem internet, vale o que o aparelho achou
        throw erro;
      });
      if (meu !== pedido || !raiz.isConnected) return; // chegou depois de uma busca mais nova
      procurando = false;
      parecidos = achados;
      listar({ manter: true });
    }, ESPERA_DA_BUSCA);
  }

  function limparBusca() {
    campo.value = "";
    aoDigitar();
    campo.focus();
  }

  function limparTudo() {
    grupo = TODOS;
    escolhaEquipamento.value = "";
    aoEscolherEquipamento();
    desenharFaixa();
    faixa.scrollLeft = 0;
    limparBusca();
  }

  // --- A lista ---

  const linha = (exercicio) =>
    el(
      "li",
      {},
      el(
        "button",
        { type: "button", class: "lista-abre", "data-chave": exercicio.id_exercicio, onclick: () => abrirFolha(vistaDoCatalogo(contexto, exercicio.id_exercicio, exercicio)) },
        el("span", { class: "retrato" }, miniatura(exercicio), seloDoMusculo(exercicio)),
        el(
          "span",
          { class: "lista-texto" },
          exercicio.personalizado && grupo !== MEUS && el("span", { class: "etiquetas" }, el("span", { class: "etiqueta", texto: "Criado por você" })),
          el("strong", { texto: exercicio.nome }),
          el("small", { texto: [musculos(exercicio), EQUIPAMENTOS[exercicio.equipamento]].filter(Boolean).join(" • ") }),
        ),
      ),
    );

  /** Desenha aos poucos, conforme a rolagem: são mais de trezentos, cada um com imagem e selo. */
  const perto = new IntersectionObserver((vistos) => vistos.some((visto) => visto.isIntersecting) && continuar(), { root: rolagem, rootMargin: "600px" });
  const fim = el("div");
  let faltam = []; // [{ lista, exercicios }]
  function continuar() {
    if (!raiz.isConnected) return perto.disconnect();
    let cabem = POR_VEZ;
    while (cabem > 0 && faltam.length) {
      const [{ titulo, lista, exercicios }] = faltam;
      if (titulo && !lista.isConnected) fim.before(el("h3", { texto: titulo }));
      if (!lista.isConnected) fim.before(lista);
      const trecho = exercicios.splice(0, cabem);
      lista.append(...trecho.map(linha));
      cabem -= trecho.length;
      if (!exercicios.length) faltam.shift();
    }
    perto.unobserve(fim); // observar de novo avisa se o fim continua à vista
    if (faltam.length) perto.observe(fim);
  }

  const daPessoa = () => new Set((dados.fichas ?? []).flatMap((ficha) => ficha.itens.map((item) => item.exercicio.id_exercicio)));

  function listar({ manter = false } = {}) {
    const busca = campo.value.trim();
    const achados = procurar(busca, filtros());
    const jaVi = new Set(achados.map((exercicio) => exercicio.id_exercicio));
    achados.push(...parecidos.filter((exercicio) => !jaVi.has(exercicio.id_exercicio) && combina(exercicio, filtros())));

    total.textContent = achados.length ? quantos(achados.length) : procurando ? "Buscando…" : "Nenhum exercício";
    const rolada = rolagem.scrollTop;
    resultado.replaceChildren(fim);
    const bloco = (titulo, exercicios) => ({ titulo, exercicios, lista: el("ul", { class: "lista-exercicios" }) });
    const usados = daPessoa();
    const minhas = busca ? [] : achados.filter((exercicio) => usados.has(exercicio.id_exercicio));
    const outros = busca ? achados : achados.filter((exercicio) => !usados.has(exercicio.id_exercicio));
    // Um bloco só não precisa de título.
    faltam = [bloco(outros.length ? "Nas suas fichas" : "", minhas), bloco(minhas.length ? "Outros" : "", outros)].filter(({ exercicios }) => exercicios.length);
    if (!achados.length && !procurando) fim.before(semResultado(busca));
    // O servidor acha nomes parecidos, e nenhum pode ser o que a pessoa quer.
    if (busca && achados.length && !procurando) fim.after(el("div", { class: "fim-lista" }, el("button", { type: "button", class: "adicionar", onclick: () => criar(busca) }, el("span", {}, icone("mais")), `Criar “${busca}”`)));
    continuar();
    if (grupo === MEUS && !busca && arquivados.length) {
      fim.after(el("button", { type: "button", class: "ver-arquivadas", onclick: () => abrirFolha(vistaArquivados(contexto, arquivados)) }, `Arquivados (${arquivados.length})`, icone("seta")));
    }
    rolagem.scrollTop = manter ? rolada : 0;
  }

  function semResultado(busca) {
    if (grupo === MEUS && !busca && !equipamento) return el("div", { class: "nada" }, el("p", { texto: "Os exercícios que você criou estão arquivados." }));
    const filtrando = equipamento || grupo !== TODOS;
    return el(
      "div",
      { class: "nada" },
      el("p", { texto: filtrando ? "Nenhum exercício com esses filtros." : "Tente outro nome, ou crie o exercício para usar nas suas fichas." }),
      filtrando && el("button", { type: "button", class: "btn", texto: busca ? "Limpar busca e filtros" : "Limpar filtros", onclick: limparTudo }),
      busca && el("button", { type: "button", class: "btn btn-acao", texto: `Criar “${busca}”`, onclick: () => criar(busca) }),
    );
  }

  // --- Criar, editar, excluir e restaurar ---

  const criar = (nome = "") => abrirFolha(vistaFormulario(contexto, { nome }));

  /** abrir: id do exercício para mostrar. */
  async function mudou({ abrir } = {}) {
    if (!raiz.isConnected) return;
    if (abrir) abrirFolha(vistaDoCatalogo(contexto, abrir));
    // Antes de redesenhar: sem saber dos arquivados, "Criados" sumiria ao arquivar o último.
    await buscarArquivados();
    if (!raiz.isConnected) return;
    desenharFaixa();
    listar({ manter: true });
  }

  /** Devolve true se algo mudou. Sem internet, fica o que havia. */
  async function buscarArquivados() {
    const agora = () => JSON.stringify([arquivados, procurar("", { meus: true })]);
    const antes = agora();
    try {
      arquivados = await atualizarPersonalizados(usuario);
    } catch (erro) {
      if (!("status" in erro)) throw erro;
    }
    return agora() !== antes;
  }

  // --- Abrir ---

  function mostrarCarregando() {
    raiz.replaceChildren(
      el("div", { class: "ficha-topo ficha-espera", role: "status" }, el("h1", { class: "sr", texto: "Exercícios" }), el("span", { class: "sr", texto: "Carregando os exercícios…" })),
      el("div", { class: "rolagem", "aria-hidden": "true" }, Array.from({ length: 5 }, () => el("div", { class: "lista-espera" }, el("span", { class: "figura" }), el("span")))),
    );
  }

  function mostrarErro(erro) {
    raiz.replaceChildren(
      el(
        "div",
        { class: "vazio", role: "alert" },
        el("h1", { texto: erro.semConexao ? "Sem internet" : "Não deu para abrir os exercícios" }),
        el("p", { texto: erro.semConexao ? "Conecte-se uma vez para baixar o catálogo. Depois ele abre sem internet." : erro.message }),
        el("button", { type: "button", class: "btn btn-acao", texto: "Tentar de novo", onclick: abrir }),
      ),
    );
  }

  async function buscarFichas() {
    await terminarEdicoes();
    if ((await atualizarDados(usuario, dados, edicao.mexeu)) && raiz.isConnected && raiz.contains(rolagem)) listar({ manter: true });
  }

  async function abrir() {
    mostrarCarregando();
    await prepararFiguras();
    const [guardados, erro] = await Promise.all([doAparelho(usuario), prepararCatalogo(usuario)]);
    Object.assign(dados, guardados);
    if (!raiz.isConnected) return;
    if (catalogoVazio()) return mostrarErro(erro);
    desenhar();
    // Sem internet, ficam as do aparelho; quem precisar delas mostra o erro.
    contexto.fichas = buscarFichas();
    contexto.fichas.catch((falha) => {
      if (!("status" in falha)) throw falha;
    });
    if (!(await buscarArquivados()) || !raiz.isConnected) return;
    desenharFaixa();
    listar({ manter: true });
  }
  abrir();
}
