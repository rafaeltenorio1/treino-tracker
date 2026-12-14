// Aba Progresso: a sequência e as últimas semanas em cima; embaixo, a semana, os exercícios ou os
// treinos feitos. Ver funciona sem internet com o que já foi aberto.
import { corpo, seloDoMusculo } from "../componentes/corpo.js";
import { miniatura } from "../componentes/figura.js";
import { abrirFolha } from "../componentes/folha.js";
import { desenharFogo, fogo, paraMudarDeCor } from "../componentes/fogo.js";
import { graficoPequeno } from "../componentes/grafico.js";
import { subirAoTopo } from "../componentes/rodape.js";
import { desenharSemanas, QUANTAS } from "../componentes/semanas.js";
import { el, icone } from "../dom.js";
import { carga, dataTexto, dia, diaDaSemana, diaIso, duracao, duracaoLonga, segundaDe, somarDias } from "../formatos.js";
import { usuarioAtual } from "../sessao.js";
import { MUSCULOS } from "../treino/nomes.js";
import { pendentes } from "../treino/registro.js";
import { marca } from "../treino/resumo.js";
import { acompanhar, carregando, entrar, erroAoAbrir, exercicioDe, preparar } from "./progresso/comum.js";

const ABAS = { semana: "Semana", exercicios: "Exercícios", treinos: "Treinos" };
// Pontos de cada exercício: bastam para os recordes das semanas do alto, até com treino quase todo dia.
const EVOLUCAO = "/historico/evolucao?pontos=40";
const NO_GRAFICO = 12;
const MUSCULOS_A_VISTA = 6;
const RECORDES = { carga: "Mais peso", repeticoes: "Mais reps", duracao: "Mais tempo" };

// Onde a pessoa estava, para a volta de um treino ou exercício cair no mesmo lugar.
let lembrado = null;

const maiuscula = (texto) => texto[0].toUpperCase() + texto.slice(1);
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

export function montar(raiz, { parametros, rodape }) {
  raiz.classList.add("conteudo-fixo");
  entrar();
  const usuario = usuarioAtual();
  const hoje = diaIso(Date.now(), usuario.fuso);
  const estaSemana = segundaDe(hoje);
  const esteMes = hoje.slice(0, 7);
  let aba = parametros.get("aba") in ABAS ? parametros.get("aba") : "semana";
  const volta = lembrado?.aba === aba ? lembrado : null;
  lembrado = null;
  let semana = volta?.semana ?? estaSemana; // a segunda-feira da que está à vista
  let mes = volta?.mes ?? esteMes;
  let todosOsMusculos = false;
  let rolar = volta?.rolada ?? 0;
  let pedido = 0;

  // --- O cabeçalho ---

  const lugarDoFogo = el("div");
  const lugarDasSemanas = el("div", { class: "lugar-semanas" });
  const abas = el("div", { class: "abas-progresso", role: "group", "aria-label": "O que ver" });
  const rolagem = el("div", { class: "rolagem" });
  raiz.replaceChildren(el("header", { class: "ficha-topo" }, el("div", { class: "ficha-centro" }, el("div", { class: "fichas-titulo" }, el("h1", { texto: "Progresso" }), lugarDoFogo), lugarDasSemanas, abas)), rolagem);
  rodape.acompanhar(rolagem);
  rodape.soSimbolo(() => subirAoTopo(rolagem));

  function desenharAbas() {
    const foco = abas.contains(document.activeElement);
    abas.replaceChildren(...Object.entries(ABAS).map(([valor, texto]) => el("button", { type: "button", "aria-pressed": String(valor === aba), texto, onclick: () => escolherAba(valor) })));
    if (foco) abas.querySelector("[aria-pressed=true]").focus({ preventScroll: true });
  }

  function escolherAba(valor) {
    if (valor === aba) return rolagem.scrollTo({ top: 0 });
    aba = valor;
    rolar = 0;
    // Troca o endereço sem criar uma volta para cada aba.
    history.replaceState(history.state, "", aba === "semana" ? "#/progresso" : `#/progresso?aba=${aba}`);
    desenharAbas();
    abrirAba();
  }

  function cabecalho(semanas, sequencia) {
    const foco = lugarDoFogo.contains(document.activeElement);
    lugarDoFogo.replaceChildren(fogo(sequencia.atual, () => abrirFolha(vistaSequencia(sequencia))));
    if (foco) lugarDoFogo.firstChild.focus({ preventScroll: true });
    lugarDasSemanas.replaceChildren(desenharSemanas(semanas));
  }

  // --- O conteúdo de cada aba ---

  /** Troca o conteúdo. Na primeira vez depois de voltar, rola até onde a pessoa estava. */
  function mostrar(...filhos) {
    const { scrollTop } = rolagem;
    const foco = rolagem.contains(document.activeElement) && document.activeElement.dataset.chave;
    const aviso = pendentes() > 0 && el("p", { class: "dica aviso-envio", texto: "Um treino deste aparelho ainda não foi enviado e aparece aqui quando a internet voltar." });
    rolagem.replaceChildren(...[aviso, ...filhos].flat().filter(Boolean));
    rolagem.scrollTop = rolar || scrollTop;
    if (foco) rolagem.querySelector(`[data-chave="${foco}"]`)?.focus({ preventScroll: true });
  }

  function abrir(caminhos, desenhar, antes = []) {
    const meu = ++pedido;
    const vale = () => meu === pedido && raiz.isConnected;
    let pronto = false;
    acompanhar({ usuario, caminhos, vale, desenhar: (...dados) => ((pronto = true), mostrar(antes, desenhar(...dados)), (rolar = 0)), falhou: (erro) => mostrar(antes, erroAoAbrir(erro, abrirAba)) });
    if (!pronto) mostrar(antes, carregando("Carregando seu progresso…"));
  }

  function abrirAba() {
    if (!rolar) rolagem.scrollTop = 0;
    if (aba === "semana") abrirSemana();
    else if (aba === "exercicios") abrir([EVOLUCAO, "/historico/recordes"], exercicios);
    else abrirMes();
  }

  /** "‹ Esta semana ›": não há o que ver depois de hoje. */
  function passador(titulo, detalhe, { anterior, seguinte, ultimo }) {
    const botao = (nome, id, acao, disabled) => el("button", { type: "button", "aria-label": nome, "data-chave": id, disabled, onclick: acao }, icone(id));
    return el("div", { class: "passador" }, botao(anterior.nome, "voltar", anterior.ir), el("div", { role: "status" }, el("h2", { texto: titulo }), detalhe && el("small", { texto: detalhe })), botao(seguinte.nome, "seta", seguinte.ir, ultimo));
  }

  // Semana

  function abrirSemana() {
    const fim = somarDias(semana, 6);
    const passar = (dias) => () => ((semana = somarDias(semana, dias)), (todosOsMusculos = false), abrirSemana());
    const partes = { day: "numeric", month: "short" };
    const curto = (iso, opcoes) => dataTexto(iso, opcoes).replaceAll(" de ", " ").replaceAll(".", "");
    const faixa = `${curto(semana, semana.slice(0, 7) === fim.slice(0, 7) ? { day: "numeric" } : partes)} a ${curto(fim, semana.slice(0, 4) === hoje.slice(0, 4) ? partes : { ...partes, year: "2-digit" })}`;
    const titulo = semana === estaSemana ? "Esta semana" : semana === somarDias(estaSemana, -7) ? "Semana passada" : faixa;
    abrir([`/historico/musculos?inicio=${semana}&fim=${fim}`, EVOLUCAO], daSemana, [
      passador(titulo, titulo === faixa ? null : faixa, { anterior: { nome: "Semana anterior", ir: passar(-7) }, seguinte: { nome: "Próxima semana", ir: passar(7) }, ultimo: semana === estaSemana }),
    ]);
  }

  function daSemana(musculos, evolucao) {
    if (!musculos.length) {
      return el("div", { class: "nada" }, el("p", { texto: semana === estaSemana ? "Nenhum treino nesta semana ainda." : "Nenhum treino nesta semana." }), semana === estaSemana && el("a", { class: "btn btn-acao", href: "#/", texto: "Ir para o treino" }));
    }
    const maior = Number(musculos[0].series);
    // No corpo, em destaque os que tiveram pelo menos metade das séries do mais treinado.
    const acesos = musculos.map(({ musculo, series }) => ({ musculo, principal: Number(series) >= maior / 2 }));
    const aVista = todosOsMusculos ? musculos : musculos.slice(0, MUSCULOS_A_VISTA);
    const barra = ({ musculo, series }) => {
      const medida = el("b");
      medida.style.width = `${(Number(series) / maior) * 100}%`;
      return el("li", {}, el("span", { texto: maiuscula(MUSCULOS[musculo]) }), el("i", { "aria-hidden": "true" }, medida), el("strong", {}, carga(series), el("span", { class: "sr", texto: Number(series) === 1 ? " série" : " séries" })));
    };
    const verTodos = () => ((todosOsMusculos = !todosOsMusculos), abrirSemana());
    return [
      el("div", { class: "corpo-da-semana" }, corpo([{ exercicio: { musculos: acesos } }], "Músculos mais treinados na semana")),
      el("h3", { texto: "Séries por músculo" }),
      el("ul", { class: "barras" }, aVista.map(barra)),
      todosOsMusculos && el("p", { class: "dica", texto: "Uma série conta 1 para o músculo principal e meia para os que ajudam. Aquecimento não conta." }),
      musculos.length > MUSCULOS_A_VISTA && el("button", { type: "button", class: "ver-mais", "data-chave": "todos", "aria-expanded": String(todosOsMusculos), onclick: verTodos }, todosOsMusculos ? "Ver menos" : `Ver todos (${musculos.length})`, icone("seta-baixo")),
      ...recordes(evolucao),
    ];
  }

  function recordes(evolucao) {
    // Antes disso, os pontos guardados podem não alcançar a semana: melhor não dizer que não houve.
    if (semana < somarDias(estaSemana, -7 * (QUANTAS - 1))) return [];
    const daqui = evolucao
      .flatMap((exercicio) => exercicio.pontos.filter((ponto) => ponto.recordes.length && segundaDe(diaIso(ponto.iniciada_em, usuario.fuso)) === semana).map((ponto) => ({ exercicio, ponto })))
      .sort((a, b) => b.ponto.iniciada_em.localeCompare(a.ponto.iniciada_em));
    return [
      el("h3", { texto: "Recordes da semana" }),
      daqui.length
        ? el(
            "ul",
            { class: "lista-progresso" },
            daqui.map(({ exercicio, ponto }) =>
              linha({
                href: `#/progresso/exercicio/${exercicio.id_exercicio}`,
                chave: `${exercicio.id_exercicio}-${ponto.id_sessao_treino}`,
                imagem: retrato(exercicioDe(exercicio.id_exercicio, exercicio.nome_exercicio)),
                titulo: exercicio.nome_exercicio,
                detalhe: dia(ponto.iniciada_em, usuario.fuso),
                // O ponto é a série mais pesada do treino: só o recorde de peso (ou de tempo) é dela com certeza.
                fim: el("span", { class: "marcas" }, ponto.recordes.map((tipo) => el("b", { class: "recorde", texto: tipo === "repeticoes" ? RECORDES[tipo] : marca(exercicio, ponto) }))),
              }),
            ),
          )
        : el("p", { class: "dica", texto: semana === estaSemana ? "Nenhum ainda. Recorde é mais peso, ou mais reps com um peso que você já usou." : "Nenhum recorde nesta semana." }),
    ];
  }

  // Exercícios

  /** O número que conta a evolução de cada tipo de exercício. */
  const medir = ({ tipo }, ponto) => (tipo === "tempo" ? ponto.duracao_s : tipo === "repeticoes" ? ponto.repeticoes : Number(ponto.carga ?? 0));

  /** "+12,5 kg", se houve ganho nos treinos do gráfico. Menos ajuda da máquina também é ganho. */
  function ganho(exercicio, valores) {
    const diferenca = valores.at(-1) - valores[0];
    if (exercicio.carga_assistida ? diferenca >= 0 : diferenca <= 0) return "";
    const n = Math.abs(diferenca);
    if (exercicio.tipo === "tempo") return `+${duracao(n)}`;
    if (exercicio.tipo === "repeticoes") return `+${plural(n, "rep", "reps")}`;
    return `${exercicio.carga_assistida ? "−" : "+"}${carga(n.toFixed(2))} kg${exercicio.carga_assistida ? " de ajuda" : ""}`;
  }

  function exercicios(evolucao, marcas) {
    if (!evolucao.length) return el("div", { class: "vazio" }, el("h2", { texto: "Nada por aqui ainda" }), el("p", { texto: "Depois do primeiro treino, cada exercício aparece aqui com a sua evolução." }), el("a", { class: "btn btn-acao", href: "#/", texto: "Ir para o treino" }));
    const melhores = new Map(marcas.map((melhor) => [melhor.id_exercicio, melhor]));
    return [
      el("h2", { class: "sr", texto: "Exercícios" }),
      el(
        "ul",
        { class: "lista-progresso" },
        evolucao.map((exercicio) => {
          const valores = exercicio.pontos.slice(-NO_GRAFICO).map((ponto) => medir(exercicio, ponto));
          const melhor = melhores.get(exercicio.id_exercicio) ?? exercicio.pontos.at(-1);
          return linha({
            href: `#/progresso/exercicio/${exercicio.id_exercicio}`,
            chave: exercicio.id_exercicio,
            imagem: retrato(exercicioDe(exercicio.id_exercicio, exercicio.nome_exercicio)),
            titulo: exercicio.nome_exercicio,
            detalhe: [marca(exercicio, melhor), ganho(exercicio, valores)].filter(Boolean).join(" • "),
            fim: valores.length > 1 && graficoPequeno(valores),
          });
        }),
      ),
    ];
  }

  // Treinos

  function abrirMes() {
    const inicio = `${mes}-01`;
    const seguinte = somarDias(`${mes}-28`, 4).slice(0, 7);
    const passar = (outro) => () => ((mes = outro), abrirMes());
    const titulo = maiuscula(dataTexto(inicio, mes.slice(0, 4) === hoje.slice(0, 4) ? { month: "long" } : { month: "long", year: "numeric" }));
    abrir([`/treinos?inicio=${inicio}&fim=${somarDias(`${seguinte}-01`, -1)}&limit=100`], (treinos) => [calendario(treinos, seguinte), ...listaDeTreinos(treinos)], [
      passador(titulo, null, { anterior: { nome: "Mês anterior", ir: passar(somarDias(inicio, -1).slice(0, 7)) }, seguinte: { nome: "Próximo mês", ir: passar(seguinte) }, ultimo: mes === esteMes }),
    ]);
  }

  const enderecoDoTreino = ({ id_sessao_treino: id }) => `#/progresso/treino/${id}`;

  function calendario(treinos, seguinte) {
    const feitos = new Map(treinos.map((treino) => [diaIso(treino.iniciada_em, usuario.fuso), treino]));
    const primeiro = `${mes}-01`;
    const dias = [];
    for (let iso = primeiro; iso.slice(0, 7) !== seguinte; iso = somarDias(iso, 1)) dias.push(iso);
    const celula = (iso) => {
      const treino = feitos.get(iso);
      const numero = el("span", { class: [treino && "tem", iso === hoje && "hoje"].filter(Boolean).join(" "), texto: Number(iso.slice(8)) });
      const quando = dataTexto(iso, { day: "numeric", month: "long" });
      return el("li", { "aria-current": iso === hoje && "date" }, treino ? el("a", { href: enderecoDoTreino(treino), "aria-label": `${quando}: ${treino.nome}`, onclick: lembrar }, numero) : numero);
    };
    return el(
      "div",
      { class: "calendario" },
      el("div", { class: "calendario-dias", "aria-hidden": "true" }, [..."DSTQQSS"].map((letra) => el("small", { texto: letra }))),
      // O mês começa na coluna do dia da semana (domingo primeiro).
      el("ol", { class: `calendario-mes comeca-${diaDaSemana(primeiro)}` }, dias.map(celula)),
    );
  }

  function listaDeTreinos(treinos) {
    if (!treinos.length) return [el("p", { class: "nada", texto: mes === esteMes ? "Nenhum treino neste mês ainda." : "Nenhum treino neste mês." })];
    return [
      el("h3", { texto: plural(treinos.length, "treino", "treinos") }),
      el(
        "ul",
        { class: "lista-progresso treinos-feitos" },
        treinos.map((treino) => {
          const iso = diaIso(treino.iniciada_em, usuario.fuso);
          const segundos = Math.max(60, (Date.parse(treino.finalizada_em) - Date.parse(treino.iniciada_em)) / 1000);
          const kg = Math.round(Number(treino.volume));
          return linha({
            href: enderecoDoTreino(treino),
            chave: treino.id_sessao_treino,
            imagem: el("span", { class: "dia-do-treino" }, el("strong", { texto: Number(iso.slice(8)) }), el("small", { texto: dataTexto(iso, { weekday: "short" }).replace(".", "") })),
            titulo: treino.nome,
            detalhe: [duracaoLonga(segundos), plural(treino.quantidade_series, "série", "séries"), kg > 0 && `${kg.toLocaleString("pt-BR")} kg`].filter(Boolean).join(" • "),
            fim: icone("seta"),
          });
        }),
      ),
    ];
  }

  // --- Peças ---

  const retrato = (exercicio) => el("span", { class: "retrato" }, miniatura(exercicio), seloDoMusculo(exercicio));
  const lembrar = () => (lembrado = { aba, semana, mes, rolada: rolagem.scrollTop });
  const linha = ({ href, chave, imagem, titulo, detalhe, fim }) =>
    el("li", {}, el("a", { class: "lista-abre", href, "data-chave": chave, onclick: lembrar }, imagem, el("span", { class: "lista-texto" }, el("strong", { texto: titulo }), detalhe && el("small", { texto: detalhe })), fim));

  desenharAbas();
  mostrar(carregando("Carregando seu progresso…"));
  preparar(usuario).then(() => {
    if (!raiz.isConnected) return;
    // Sem estes dados o cabeçalho só fica sem o desenho: quem avisa do erro é a aba.
    acompanhar({ usuario, caminhos: [`/historico/semanas?quantidade=${QUANTAS}`, "/historico/sequencia"], vale: () => raiz.isConnected, desenhar: cabecalho, falhou: () => {} });
    abrirAba();
  });
}

function vistaSequencia({ atual, melhor, semana, faltam }) {
  return () => {
    const numero = (titulo, texto) => el("div", {}, el("dt", { texto: titulo }), el("dd", { texto }));
    const agora = !semana.programados
      ? "Nada programado nesta semana: a sequência fica em pausa. Os dias de cada ficha se escolhem em Fichas."
      : faltam.length
        ? "Para completar esta semana:"
        : "Semana completa.";
    return {
      titulo: atual ? plural(atual, "semana seguida", "semanas seguidas") : "Nenhuma semana seguida ainda",
      topo: el("div", { class: "fogo-grande", "aria-hidden": "true" }, desenharFogo(atual)),
      centro: true,
      classe: "da-sequencia",
      corpo: [
        el("dl", { class: "numeros" }, numero("Nesta semana", semana.programados ? `${semana.cumpridos} de ${semana.programados}` : "Livre"), numero("Seu melhor", plural(melhor, "semana", "semanas"))),
        el("p", { class: "folha-ajuda destaque", texto: agora }),
        faltam.length > 0 && el("ul", { class: "fichas-que-faltam" }, faltam.map(({ nome, vezes }) => el("li", { texto: vezes > 1 ? `${nome} (${vezes} vezes)` : nome }))),
        el("p", { class: "folha-ajuda", texto: "Uma semana conta quando você faz todos os treinos programados, em qualquer dia, de segunda a domingo." }),
        atual > 0 && el("p", { class: "folha-ajuda", texto: `Mais ${plural(paraMudarDeCor(atual), "semana", "semanas")} e a chama muda de cor.` }),
      ],
    };
  };
}
