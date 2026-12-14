// Aba Exercícios: um quadrado para cada músculo. Tocar nele sobe a aba com os exercícios, que filtra por
// equipamento; a busca pelo nome fica sempre em cima. Abre do aparelho.
import { api } from "../api.js";
import { corpo, seloDoMusculo } from "../componentes/corpo.js";
import { miniatura } from "../componentes/figura.js";
import { abrirFolha, atualizarFolhas, puxarParaFechar } from "../componentes/folha.js";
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

  // A posição em GRUPOS, TODOS, MEUS ou null (só a grade). Fica no histórico: o voltar do aparelho fecha a aba.
  let grupo = history.state?.exercicios ?? null;
  let equipamento = "";
  let parecidos = []; // o que só o servidor achou: apelidos e erros de digitação
  let procurando = false;
  let arquivados = [];
  let espera = null;
  let pedido = 0;

  const filtros = () => ({ musculos: GRUPOS[grupo]?.musculos, equipamento, meus: grupo === MEUS });
  const nomeDoGrupo = () => GRUPOS[grupo]?.nome ?? { [TODOS]: "Todos", [MEUS]: "Criados" }[grupo] ?? "Resultados";

  // --- O cabeçalho fica; embaixo, a grade e, por cima dela, a aba com a lista ---

  const campo = el("input", { type: "search", id: "busca-exercicio", name: "busca", autocomplete: "off", spellcheck: "false", enterkeyhint: "search", oninput: aoDigitar });
  campo.addEventListener("keydown", (evento) => evento.key === "Enter" && campo.blur()); // recolhe o teclado
  const limpar = el("button", { type: "button", "aria-label": "Limpar a busca", onclick: limparBusca }, icone("fechar"));
  limpar.hidden = true;
  const grade = el("div", { class: "rolagem" });
  const escolhaEquipamento = el(
    "select",
    { id: "equipamento", name: "equipamento", onchange: aoEscolherEquipamento },
    el("option", { value: "", texto: "Equipamento" }),
    Object.entries(EQUIPAMENTOS).map(([valor, texto]) => el("option", { value: valor, texto })),
  );
  const pilula = el("label", { class: "filtro-equipamento" }, el("span", { class: "sr", texto: "Equipamento" }), escolhaEquipamento, icone("seta-baixo"));
  const titulo = el("h2", { tabindex: "-1" });
  const total = el("p", { role: "status" });
  const resultado = el("div");
  const rolagem = el("div", { class: "rolagem" }, resultado);
  const alca = el("button", { type: "button", class: "folha-alca", "aria-label": "Fechar" });
  const aba = el(
    "section",
    { class: "aba-exercicios", "aria-label": "Lista de exercícios" },
    alca,
    el("header", {}, el("button", { type: "button", class: "voltar", "aria-label": "Voltar aos músculos", onclick: fechar }, icone("voltar")), el("div", {}, titulo, total), pilula),
    rolagem,
  );
  aba.inert = true;
  puxarParaFechar(alca, aba, fechar);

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
        ),
      ),
      el("div", { class: "palco" }, grade, aba),
    );
    rodape.acompanhar(grade);
    rodape.acompanhar(rolagem, { voltaNoTopo: false });
    rodape.soSimbolo(() => {
      const behavior = document.documentElement.hasAttribute("data-calmo") ? "auto" : "smooth";
      const lista = aba.inert ? grade : rolagem;
      if (lista.scrollTop) lista.scrollTo({ top: 0, behavior });
      else rodape.recolher(false); // na aba, chegar ao topo não traz a barra: só um toque com a lista já no começo
    });
    desenharGrade();
    mostrarAba();
    if (!aba.inert) listar();
  }

  function desenharGrade() {
    const conta = (filtro) => procurar("", filtro).length;
    const quadrado = ({ nome, musculos: deste }, i) =>
      el(
        "button",
        { type: "button", "data-chave": i, "aria-label": `${nome}, ${quantos(conta({ musculos: deste }))}`, onclick: () => abrirGrupo(i) },
        el("span", { class: "quadro-musculo", "aria-hidden": "true" }, seloDoMusculo({ musculos: deste.map((musculo) => ({ musculo, principal: true })) })),
        el("strong", { texto: nome }),
        el("small", { texto: conta({ musculos: deste }) }),
      );
    const linhaInteira = (valor, texto, quantidade, imagem) =>
      el("button", { type: "button", class: "grupo-inteiro", "data-chave": valor, onclick: () => abrirGrupo(valor) }, el("span", { class: "quadro-musculo", "aria-hidden": "true" }, imagem), el("strong", { texto }), el("small", { texto: quantidade }), icone("seta"));
    grade.replaceChildren(
      ...[
        el("div", { class: "grade-musculos" }, GRUPOS.map(quadrado)),
        linhaInteira(TODOS, "Todos os exercícios", conta({}), corpo([])),
        (temPersonalizados() || arquivados.length > 0) && linhaInteira(MEUS, "Criados por você", conta({ meus: true }), icone("lapis")),
      ].filter(Boolean),
    );
  }

  // --- A aba sobe com um músculo ou com uma busca ---

  function mostrarAba() {
    const aberta = grupo !== null || Boolean(campo.value.trim());
    const mudou = aba.inert === aberta;
    aba.style.transform = ""; // o que sobrou de puxar com o dedo
    aba.classList.toggle("aberta", aberta);
    aba.inert = !aberta;
    grade.inert = aberta;
    campo.placeholder = typeof grupo === "number" ? `Buscar em ${GRUPOS[grupo].nome.toLowerCase()}…` : "Buscar exercício…";
    if (aberta) titulo.textContent = nomeDoGrupo(); // ao fechar, o nome fica enquanto ela desce
    if (mudou) rodape.recolher(aberta); // com a lista aberta, o espaço é dela: o símbolo já vai para o canto
  }

  function abrirGrupo(valor) {
    history.pushState({ exercicios: valor }, "");
    trocarGrupo(valor);
    titulo.focus({ preventScroll: true });
  }

  function trocarGrupo(valor) {
    grupo = valor;
    escolhaEquipamento.value = equipamento = "";
    pilula.classList.remove("ligado");
    apagarBusca();
    mostrarAba();
    if (grupo !== null) listar();
  }

  function fechar() {
    if (grupo !== null) history.back(); // quem fecha é o popstate
    else limparBusca();
  }

  function aoVoltar({ state }) {
    if (!raiz.isConnected) return removeEventListener("popstate", aoVoltar);
    if (state?.folha) return; // avançou para uma folha que já fechou
    const antes = grupo;
    const agora = state?.exercicios ?? null;
    if (agora === antes) return; // fechou uma folha que estava por cima
    trocarGrupo(agora);
    if (agora === null) grade.querySelector(`[data-chave="${antes}"]`)?.focus({ preventScroll: true });
  }
  addEventListener("popstate", aoVoltar);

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
    mostrarAba();
    if (aba.inert) return; // apagou a busca: volta a grade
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

  function apagarBusca() {
    campo.value = "";
    limpar.hidden = true;
    clearTimeout(espera);
    pedido++;
    parecidos = [];
    procurando = false;
  }

  function limparBusca() {
    campo.value = "";
    aoDigitar();
    campo.focus();
  }

  function limparEquipamento() {
    escolhaEquipamento.value = "";
    aoEscolherEquipamento();
    escolhaEquipamento.focus();
  }

  /** A mesma busca, sem ficar presa ao músculo aberto. */
  function buscarEmTodos() {
    grupo = TODOS;
    history.replaceState({ exercicios: TODOS }, "");
    aoDigitar();
    titulo.focus({ preventScroll: true });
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
    if (busca && achados.length && !procurando) fim.after(el("div", { class: "fim-lista" }, grupo !== null && grupo !== TODOS && el("button", { type: "button", class: "adicionar", onclick: buscarEmTodos }, el("span", {}, icone("busca")), "Buscar em todos"), el("button", { type: "button", class: "adicionar", onclick: () => criar(busca) }, el("span", {}, icone("mais")), `Criar “${busca}”`)));
    continuar();
    if (grupo === MEUS && !busca && arquivados.length) {
      fim.after(el("button", { type: "button", class: "ver-arquivadas", onclick: () => abrirFolha(vistaArquivados(contexto, arquivados)) }, `Arquivados (${arquivados.length})`, icone("seta")));
    }
    rolagem.scrollTop = manter ? rolada : 0;
  }

  function semResultado(busca) {
    if (grupo === MEUS && !busca && !equipamento) return el("div", { class: "nada" }, el("p", { texto: arquivados.length ? "Os exercícios que você criou estão arquivados." : "Você não tem mais exercícios criados." }));
    const noGrupo = busca && grupo !== null && grupo !== TODOS;
    return el(
      "div",
      { class: "nada" },
      el("p", { texto: equipamento ? `Nenhum exercício com ${EQUIPAMENTOS[equipamento].toLowerCase()} aqui.` : noGrupo ? `Nada com esse nome em ${nomeDoGrupo().toLowerCase()}.` : "Tente outro nome, ou crie o exercício para usar nas suas fichas." }),
      equipamento && el("button", { type: "button", class: "btn", texto: "Todos os equipamentos", onclick: limparEquipamento }),
      noGrupo && el("button", { type: "button", class: "btn", texto: "Buscar em todos", onclick: buscarEmTodos }),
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
    if (raiz.isConnected) redesenhar();
  }

  function redesenhar() {
    desenharGrade();
    if (!aba.inert) listar({ manter: true });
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
      el("div", { class: "ficha-topo ficha-espera so-busca", role: "status" }, el("h1", { class: "sr", texto: "Exercícios" }), el("span", { class: "sr", texto: "Carregando os exercícios…" })),
      el("div", { class: "rolagem", "aria-hidden": "true" }, el("div", { class: "grade-musculos espera" }, Array.from({ length: 12 }, () => el("span", { class: "quadro-musculo" })))),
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
    if ((await atualizarDados(usuario, dados, edicao.mexeu)) && raiz.isConnected && raiz.contains(rolagem) && !aba.inert) listar({ manter: true });
  }

  async function abrir() {
    mostrarCarregando();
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
    if ((await buscarArquivados()) && raiz.isConnected) redesenhar();
  }
  abrir();
}
