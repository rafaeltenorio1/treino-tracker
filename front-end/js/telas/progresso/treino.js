// Um treino já feito: o que foi levantado em cada exercício. Dá para corrigir uma série ou excluir
// o treino, com internet. Os recordes se refazem sozinhos no servidor.
import { api } from "../../api.js";
import { avisar } from "../../avisos.js";
import { seloDoMusculo } from "../../componentes/corpo.js";
import { miniatura } from "../../componentes/figura.js";
import { abrirFolha } from "../../componentes/folha.js";
import { rodaDeNumeros, rodasDePeso, rodasDeTempo } from "../../componentes/roda.js";
import { subirAoTopo } from "../../componentes/rodape.js";
import { el, icone, mensagem, ocupar } from "../../dom.js";
import { duracaoLonga } from "../../formatos.js";
import { usuarioAtual } from "../../sessao.js";
import { soltar } from "../../treino/progresso.js";
import { curta, ehAquecimento } from "../../treino/resumo.js";
import { navegar } from "../../rotas.js";
import { acompanhar, botaoVoltar, carregando, entrar, erroAoAbrir, exercicioDe, preparar } from "./comum.js";

const RECORDES = { carga: "mais peso", repeticoes: "mais reps", duracao: "mais tempo" };
const PARTES = { dropset: "Queda", rest_pause: "Pausa" };
const LETRAS = { aquecimento: "Aquecimento", dropset: "Drop-set", ate_falha: "Até a falha", rest_pause: "Rest-pause" };

/** Kg movidos, como em VOLUME no servidor. Só para mostrar. */
const volume = (grupos) =>
  Math.round(
    grupos
      .filter(({ exercicio }) => exercicio.tipo === "carga_repeticoes" && !exercicio.carga_assistida)
      .flatMap(({ series }) => series.filter((serie) => !ehAquecimento(serie)))
      .flatMap((serie) => [serie, ...serie.quedas])
      .reduce((soma, parte) => soma + Number(parte.carga ?? 0) * parte.repeticoes, 0),
  );

/** As séries por exercício, na ordem da lista do dia; depois, os que saíram dela (substituídos). */
function porExercicio({ itens, series }) {
  const grupos = new Map(itens.map(({ exercicio }) => [exercicio.id_exercicio, { exercicio, series: [] }]));
  for (const serie of series) {
    const { id_exercicio: id } = serie;
    if (!grupos.has(id)) grupos.set(id, { exercicio: { tipo: serie.duracao_s ? "tempo" : "carga_repeticoes", ...exercicioDe(id, serie.nome_exercicio) }, series: [] });
    grupos.get(id).series.push(serie);
  }
  return [...grupos.values()].filter((grupo) => grupo.series.length);
}

export function montar(raiz, { parametros, rodape }) {
  raiz.classList.add("conteudo-fixo");
  const id = parametros.get("id");
  const usuario = usuarioAtual();
  const caminho = `/treinos/${id}`;
  const temAnterior = entrar();
  const voltar = () => botaoVoltar("/progresso?aba=treinos", temAnterior);
  let rolagem = null;
  rodape.soSimbolo(() => subirAoTopo(rolagem));

  function moldura(topo, ...filhos) {
    const rolada = rolagem?.scrollTop ?? 0;
    const foco = rolagem?.contains(document.activeElement) && document.activeElement.dataset.chave;
    rolagem = el("div", { class: "rolagem" }, filhos);
    raiz.replaceChildren(el("header", { class: "ficha-topo" }, el("div", { class: "ficha-centro" }, topo)), rolagem);
    rodape.acompanhar(rolagem);
    rolagem.scrollTop = rolada;
    if (!rolagem.scrollTop) rodape.recolher(false); // a lista nova pode ter ficado curta demais para rolar
    if (foco) rolagem.querySelector(`[data-chave="${foco}"]`)?.focus({ preventScroll: true });
  }

  function desenhar(treino) {
    const grupos = porExercicio(treino);
    const kg = volume(grupos);
    const segundos = Math.max(60, (Date.parse(treino.finalizada_em ?? treino.series.at(-1)?.concluida_em ?? treino.iniciada_em) - Date.parse(treino.iniciada_em)) / 1000);
    const quando = new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: usuario.fuso }).format(new Date(treino.iniciada_em)).replace(" às ", ", ");
    const dado = (nome, valor) => el("div", {}, el("dt", { texto: nome }), el("dd", { texto: valor }));
    moldura(
      [
        el("div", { class: "fichas-titulo" }, voltar(), el("button", { type: "button", class: "tres-pontos", "aria-label": "Excluir treino", onclick: () => abrirFolha(vistaExcluir(treino)) }, icone("lixo"))),
        el("h1", { class: "nome-do-treino", texto: treino.nome }),
        el("p", { class: "quando", texto: quando }),
        el("dl", { class: "resumo-treino" }, dado("Duração", duracaoLonga(segundos)), dado("Séries", treino.series.length), kg > 0 && dado("Volume", `${kg.toLocaleString("pt-BR")} kg`)),
      ],
      treino.observacao && el("p", { class: "nota-do-treino", texto: treino.observacao }),
      el("p", { class: "dica", texto: "Errou algum número? Toque na série para corrigir." }),
      el("ul", { class: "feitos" }, grupos.map((grupo) => umExercicio(treino, grupo))),
    );
  }

  function umExercicio(treino, { exercicio, series }) {
    const doCatalogo = exercicioDe(exercicio.id_exercicio, exercicio.nome);
    let numero = 0;
    const botao = (serie) => {
      const nome = ehAquecimento(serie) ? "Aquecimento" : `Série ${++numero}`;
      const recorde = serie.recordes.length > 0;
      const tipo = LETRAS[serie.tipo];
      return el(
        "button",
        { type: "button", class: ["serie-feita", recorde && "recorde", ehAquecimento(serie) && "leve"].filter(Boolean).join(" "), "data-chave": serie.id_serie, "aria-label": `${[nome, tipo !== nome && tipo].filter(Boolean).join(", ")}: ${curta(serie).replaceAll("×", " quilos, ").replaceAll("→", "depois")}${recorde ? ", recorde" : ""}. Corrigir`, onclick: () => abrirFolha(vistaCorrigir(treino, exercicio, serie, nome)) },
        curta(serie),
      );
    };
    const recordes = [...new Set(series.flatMap((serie) => serie.recordes))].map((tipo) => RECORDES[tipo]);
    return el(
      "li",
      {},
      el("a", { class: "retrato", href: `#/progresso/exercicio/${exercicio.id_exercicio}`, "aria-label": `Evolução: ${exercicio.nome}` }, miniatura(doCatalogo), seloDoMusculo(doCatalogo)),
      el("div", {}, el("h2", { texto: exercicio.nome }), el("div", { class: "series-feitas" }, series.map(botao)), recordes.length > 0 && el("p", { class: "recorde-texto", texto: `Recorde: ${recordes.join(" e ")}` })),
    );
  }

  // --- Corrigir ---

  function vistaCorrigir(treino, exercicio, serie, nome) {
    const deTempo = exercicio.tipo === "tempo";
    const partes = [serie, ...serie.quedas].map(({ carga, repeticoes }) => ({ carga, repeticoes }));
    let segundos = serie.duracao_s;
    let qual = 0;
    const recado = el("div", { role: "alert" });
    const rota = `${caminho}/series/${serie.id_serie}`;

    /** Envia, atualiza a tela de trás e fecha. */
    const enviar = (texto, pedido, aviso) => async (evento) => {
      mensagem(recado, "");
      const liberar = ocupar(evento.currentTarget, texto);
      try {
        await pedido();
        await acompanharTreino();
        aberta.voltar(() => avisar(aviso));
      } catch (erro) {
        if (!("status" in erro)) throw erro;
        liberar();
        mensagem(recado, erro.semConexao ? "Sem internet. Para corrigir, é preciso estar conectado." : erro.message);
      }
    };
    const salvar = enviar(
      "Salvando…",
      () => {
        if (deTempo) return api.patch(rota, { duracao_s: segundos });
        const [{ carga, repeticoes }, ...quedas] = partes;
        return api.patch(rota, { repeticoes, carga, ...(serie.quedas.length && { quedas }) });
      },
      "Série corrigida.",
    );
    const remover = enviar("Removendo…", () => api.apagar(rota), "Série removida.");
    let aberta = null;

    return (folha) => {
      aberta = folha;
      const parte = partes[qual];
      return {
        titulo: `Corrigir ${nome.toLowerCase()}`,
        sub: exercicio.nome,
        centro: true,
        corpo: [
          partes.length > 1 && el("div", { class: "pilulas partes-da-serie", role: "group", "aria-label": "Parte da série" }, partes.map((_, i) => el("button", { type: "button", "data-chave": `parte-${i}`, "aria-pressed": String(i === qual), texto: i ? `${PARTES[serie.tipo]} ${i}` : "Começo", onclick: () => ((qual = i), folha.redesenhar()) }))),
          el(
            "div",
            { class: "rodas" },
            deTempo
              ? rodasDeTempo(segundos, (s) => (segundos = Math.max(1, s)))
              : [
                  rodaDeNumeros({ de: Math.min(1, parte.repeticoes), ate: 50, valor: parte.repeticoes, rotulo: "Repetições", estreita: true, aoMudar: (n) => (parte.repeticoes = n) }),
                  el("span", { texto: "reps" }),
                  ...rodasDePeso({ carga: parte.carga ?? "0", aoMudar: (kg) => (parte.carga = kg) }),
                  el("span", { texto: exercicio.carga_assistida ? "kg de ajuda" : "kg" }),
                ],
          ),
          recado,
          treino.series.length > 1 && el("ul", { class: "lista-opcoes" }, el("li", {}, el("button", { type: "button", class: "opcao perigo", onclick: remover }, icone("lixo"), "Remover série"))),
        ],
        pe: el("button", { type: "button", class: "btn btn-acao", texto: "Salvar", onclick: salvar }),
      };
    };
  }

  function vistaExcluir(treino) {
    return (folha) => {
      const recado = el("div", { role: "alert" });
      async function excluir(evento) {
        mensagem(recado, "");
        const liberar = ocupar(evento.currentTarget, "Excluindo…");
        try {
          await api.apagar(caminho);
        } catch (erro) {
          if (!("status" in erro)) throw erro;
          if (erro.status !== 404) {
            liberar();
            return mensagem(recado, erro.semConexao ? "Sem internet. Para excluir, é preciso estar conectado." : erro.message);
          }
        }
        soltar(caminho);
        folha.fechar(() => {
          navegar("/progresso?aba=treinos", { substituir: true });
          avisar("Treino excluído.");
        });
      }
      return {
        titulo: "Excluir treino?",
        sub: treino.nome,
        centro: true,
        corpo: [el("p", { class: "folha-ajuda", texto: "As séries dele saem do seu histórico, e os recordes e a sequência são refeitos sem ele. Não dá para desfazer." }), recado],
        pe: el("div", { class: "dupla" }, el("button", { type: "button", class: "btn", texto: "Cancelar", onclick: () => folha.voltar() }), el("button", { type: "button", class: "btn btn-perigo", texto: "Excluir", onclick: excluir })),
      };
    };
  }

  // --- Abrir ---

  function falhou(erro) {
    const sumiu = erro.status === 404 || erro.status === 422;
    moldura(
      [el("div", { class: "fichas-titulo" }, voltar()), el("h1", { class: "nome-do-treino", texto: "Treino feito" })],
      sumiu ? el("div", { class: "vazio" }, el("h2", { texto: "Treino não encontrado" }), el("p", { texto: "Ele pode ter sido excluído." }), el("a", { class: "btn btn-acao", href: "#/progresso?aba=treinos", texto: "Ver meus treinos" })) : erroAoAbrir(erro, abrir),
    );
  }

  const acompanharTreino = () => acompanhar({ usuario, caminhos: [caminho], vale: () => raiz.isConnected, desenhar, falhou });
  const abrir = () => preparar(usuario).then(acompanharTreino);
  moldura([el("div", { class: "fichas-titulo" }, voltar()), el("h1", { class: "nome-do-treino", texto: "Treino feito" })], carregando("Carregando o treino…"));
  abrir();
}
