// A evolução num exercício: um gráfico de uma medida por vez e, embaixo, cada treino.
import { miniatura } from "../../componentes/figura.js";
import { graficoDeLinha } from "../../componentes/grafico.js";
import { subirAoTopo } from "../../componentes/rodape.js";
import { el, icone } from "../../dom.js";
import { carga, dia, duracao } from "../../formatos.js";
import { usuarioAtual } from "../../sessao.js";
import { curta, ehAquecimento, marca } from "../../treino/resumo.js";
import { acompanhar, botaoVoltar, carregando, entrar, erroAoAbrir, exercicioDe, preparar } from "./comum.js";

const PERIODOS = { 3: "3 meses", 6: "6 meses", 12: "1 ano", 0: "Tudo" };
const LARGURA_MAXIMA = 520; // a coluna central, sem as margens

const kg = (valor) => `${carga(valor)} kg`;
const numero = (valor) => valor.toLocaleString("pt-BR", { maximumFractionDigits: 1 });

// valor(treino): o número do gráfico, ou null se aquele treino não tem a medida.
const PESO = { nome: "Peso", ajuda: "O maior peso de cada treino.", recorde: "carga", valor: ({ melhor_serie: m }) => m && Number(m.carga ?? 0), texto: (treino, exercicio) => marca(exercicio, treino.melhor_serie), eixo: numero };
const AJUDA = { ...PESO, nome: "Ajuda", ajuda: "A ajuda da máquina em cada treino. Quanto menor, mais forte você está." };
const FORCA = { nome: "Força estimada", ajuda: "Quanto você levantaria uma única vez, calculado das suas séries de até 12 reps.", valor: ({ um_rm_estimado: rm }) => rm && Number(rm), texto: ({ um_rm_estimado: rm }) => kg(Number(rm).toFixed(1)), eixo: numero };
const VOLUME = { nome: "Volume", ajuda: "Peso vezes reps, somando todas as séries do treino.", valor: ({ volume }) => Number(volume) || null, texto: ({ volume }) => `${Math.round(Number(volume)).toLocaleString("pt-BR")} kg`, eixo: numero };
const REPS = { nome: "Reps", ajuda: "As reps da melhor série de cada treino.", recorde: "repeticoes", valor: ({ melhor_serie: m }) => m && m.repeticoes, texto: (treino, exercicio) => marca(exercicio, treino.melhor_serie), eixo: numero };
const TEMPO = { nome: "Tempo", ajuda: "A melhor série de cada treino.", recorde: "duracao", valor: ({ melhor_serie: m }) => m && m.duracao_s, texto: (treino, exercicio) => marca(exercicio, treino.melhor_serie), eixo: duracao, tempo: true };

function medidasDe({ tipo, carga_assistida: assistida }) {
  if (tipo === "tempo") return [TEMPO];
  if (tipo === "repeticoes") return [REPS];
  return assistida ? [AJUDA] : [PESO, FORCA, VOLUME];
}

export function montar(raiz, { parametros, rodape }) {
  raiz.classList.add("conteudo-fixo");
  const id = parametros.get("id");
  const usuario = usuarioAtual();
  const caminhos = [`/exercicios/${id}`, `/exercicios/${id}/historico`];
  let periodo = null; // meses; 0 = tudo
  let medida = 0;
  let dados = null;

  const voltar = botaoVoltar("/progresso?aba=exercicios", entrar());
  const escolha = el("select", { id: "periodo", name: "periodo", onchange: () => ((periodo = Number(escolha.value)), conteudo()) }, Object.entries(PERIODOS).sort((a, b) => (Number(a[0]) || 99) - (Number(b[0]) || 99)).map(([valor, texto]) => el("option", { value: valor, texto })));
  const pilula = el("label", { class: "filtro-equipamento periodo" }, el("span", { class: "sr", texto: "Período" }), escolha, icone("seta-baixo"));
  pilula.hidden = true;
  const nome = el("h1", { texto: "Evolução" });
  const capa = el("div", { class: "capa-exercicio" }, nome);
  const rolagem = el("div", { class: "rolagem" }, carregando("Carregando a evolução…"));
  raiz.replaceChildren(el("header", { class: "ficha-topo" }, el("div", { class: "ficha-centro" }, el("div", { class: "fichas-titulo" }, voltar, pilula), capa)), rolagem);
  rodape.acompanhar(rolagem);
  rodape.soSimbolo(() => subirAoTopo(rolagem));

  const desde = (meses) => {
    const inicio = new Date();
    inicio.setMonth(inicio.getMonth() - meses);
    return meses ? inicio.getTime() : 0;
  };
  const noPeriodo = (meses) => dados.treinos.filter((treino) => Date.parse(treino.iniciada_em) >= desde(meses));

  function desenhar(exercicio, treinos) {
    dados = { exercicio, treinos };
    nome.textContent = exercicio.nome;
    if (!capa.querySelector(".figura")) capa.prepend(miniatura(exercicioDe(id, exercicio.nome)));
    pilula.hidden = !treinos.length;
    // O menor período em que já dá para ver uma linha.
    periodo ??= [3, 6, 12].find((meses) => noPeriodo(meses).filter((treino) => treino.melhor_serie).length > 1) ?? 0;
    escolha.value = periodo;
    conteudo();
  }

  function conteudo() {
    const { exercicio, treinos } = dados;
    const { scrollTop } = rolagem;
    if (!treinos.length) return rolagem.replaceChildren(el("div", { class: "vazio" }, el("h2", { texto: "Ainda sem registro" }), el("p", { texto: "A evolução aparece depois do primeiro treino com este exercício." })));
    const medidas = medidasDe(exercicio);
    const daqui = noPeriodo(periodo);
    rolagem.replaceChildren(
      ...[
        medidas.length > 1 &&
          el("div", { class: "abas-progresso medidas", role: "group", "aria-label": "Medida" }, medidas.map((m, i) => el("button", { type: "button", "aria-pressed": String(i === medida), texto: m.nome, onclick: () => trocarMedida(i) }))),
        ...grafico(medidas[medida], daqui),
        el("h2", { class: "titulo-lista", texto: "Treino a treino" }),
        daqui.length ? el("ul", { class: "vezes com-link" }, daqui.map(umTreino)) : el("p", { class: "dica", texto: "Nenhum treino neste período." }),
      ].filter(Boolean),
    );
    rolagem.scrollTop = scrollTop;
  }

  function trocarMedida(i) {
    medida = i;
    conteudo();
    rolagem.querySelector(".medidas [aria-pressed=true]").focus({ preventScroll: true });
  }

  function grafico(qual, treinos) {
    const pontos = treinos
      .filter((treino) => qual.valor(treino) !== null)
      .map((treino) => ({ em: Date.parse(treino.iniciada_em), valor: qual.valor(treino), texto: qual.texto(treino, dados.exercicio), data: dia(treino.iniciada_em, usuario.fuso), recorde: treino.recordes.includes(qual.recorde) }))
      .reverse();
    if (!pontos.length) return [el("p", { class: "dica", texto: qual === FORCA && treinos.length ? "Sem séries de até 12 reps com peso neste período." : "Nada para mostrar neste período." })];
    return [
      ...graficoDeLinha({ pontos, rotulo: `${qual.nome}: ${dados.exercicio.nome}. Use as setas para ver cada treino`, formatar: qual.eixo, tempo: qual.tempo, largura: Math.min(LARGURA_MAXIMA, raiz.clientWidth - 40) }),
      el("p", { class: "dica", texto: pontos.length > 1 ? `${qual.ajuda} Deslize o dedo no gráfico.` : `${qual.ajuda} A linha aparece a partir do segundo treino.` }),
    ];
  }

  function umTreino(treino) {
    const uteis = treino.series.filter((serie) => !ehAquecimento(serie));
    return el(
      "li",
      {},
      el(
        "a",
        { href: `#/progresso/treino/${treino.id_sessao_treino}` },
        el("time", { datetime: treino.iniciada_em, texto: dia(treino.iniciada_em, usuario.fuso) }),
        el("span", {}, uteis.length ? uteis.map((serie) => el("span", { texto: curta(serie) })) : "só aquecimento"),
        treino.recordes.length > 0 && el("em", { class: "recorde", texto: "Recorde" }),
      ),
    );
  }

  function falhou(erro) {
    pilula.hidden = true;
    if (erro.status !== 404 && erro.status !== 422) return rolagem.replaceChildren(erroAoAbrir(erro, abrir));
    rolagem.replaceChildren(el("div", { class: "vazio" }, el("h2", { texto: "Exercício não encontrado" }), el("p", { texto: "Ele pode ter sido excluído." }), el("a", { class: "btn btn-acao", href: "#/progresso?aba=exercicios", texto: "Ver meus exercícios" })));
  }

  const abrir = () => preparar(usuario).then(() => acompanhar({ usuario, caminhos, vale: () => raiz.isConnected, desenhar, falhou }));
  abrir();
}
