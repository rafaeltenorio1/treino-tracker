// Aba Fichas: a semana em cima e todas as fichas embaixo.
import { avisar, fecharAviso } from "../avisos.js";
import { tornarArrastavel } from "../componentes/arrastar.js";
import { corpo } from "../componentes/corpo.js";
import { abrirFolha } from "../componentes/folha.js";
import { el, icone } from "../dom.js";
import { diaCurto, diaDeHoje, diaInteiro, dias, duracaoLonga, lista, SEMANA } from "../formatos.js";
import { usuarioAtual } from "../sessao.js";
import { criarEdicao } from "../treino/edicao.js";
import { buscarArquivadas, ordenar as salvarOrdem } from "../treino/fichas.js";
import { minutos } from "../treino/resumo.js";
import { abrirFichas } from "./fichas/comum.js";
import { botaoDosPontos, quantos, vistaArquivadas, vistaNovaFicha, vistaOpcoesDaFicha } from "./fichas/opcoes.js";
import { alcaDeOrdem } from "./treino/lista.js";

export function montar(raiz, { rodape }) {
  raiz.classList.add("conteudo-fixo");
  const usuario = usuarioAtual();
  const dados = { fichas: null, ultima: {}, pesos: {}, metas: {} };
  const contexto = { usuario, dados };
  const edicao = criarEdicao({ usuario, dados, aoMudar: desenhar });
  let arquivadas = [];
  let ordem = null; // a lista enquanto a pessoa arrasta; só vale no "Pronto"
  const anuncio = el("p", { class: "sr", role: "status" });
  raiz.after(anuncio);

  const novaFicha = () => abrirFolha(vistaNovaFicha(contexto));

  /** Qual ficha é de cada dia: o número dela, o mesmo das abas "Dia 1", "Dia 2"… */
  function semana(fichas) {
    const hoje = diaDeHoje(usuario.fuso);
    return el(
      "ul",
      { class: "semana", "aria-label": "Sua semana" },
      SEMANA.map((dia) => {
        const deste = fichas.map((ficha, i) => ({ ficha, numero: i + 1 })).filter(({ ficha }) => ficha.dias_semana.includes(dia));
        const numeros = deste.map(({ numero }) => numero);
        const juntos = numeros.join("+") || "–";
        const classe = [deste.length && "tem", dia === hoje && "hoje"].filter(Boolean).join(" ");
        return el(
          "li",
          { class: classe || null },
          el("span", { "aria-hidden": "true", texto: diaCurto(dia) }),
          el("b", { "aria-hidden": "true", texto: juntos.length > 3 ? `${numeros[0]}+` : juntos }),
          el("span", { class: "sr", texto: `${diaInteiro(dia)}${dia === hoje ? ", hoje" : ""}: ${lista(deste.map(({ ficha }) => ficha.nome)) || "descanso"}` }),
        );
      }),
    );
  }

  function linha(ficha, i, total) {
    const conteudo = [
      corpo(ficha.itens),
      el(
        "span",
        { class: "ficha-texto" },
        el("span", { class: "ficha-dias" }, el("span", { class: "selo-dia", texto: `Dia ${i + 1}` }), dias(ficha.dias_semana) || "sem dia fixo"),
        el("strong", { texto: ficha.nome }),
        el("small", { texto: quantos(ficha.itens.length) + (ficha.itens.length ? ` • ${duracaoLonga(minutos(ficha) * 60)}` : "") }),
      ),
    ];
    if (ordem) return el("li", {}, el("div", { class: "ficha-linha" }, conteudo), alcaDeOrdem(ficha.nome, i, total, mover));
    return el(
      "li",
      {},
      el("a", { class: "ficha-linha", href: `#/fichas/${ficha.id_ficha}` }, conteudo),
      botaoDosPontos(ficha.nome, () => abrirFolha(vistaOpcoesDaFicha({ contexto, edicao, id: ficha.id_ficha, reordenar: total > 1 && (() => ordenar(true)), aoMudar: recarregarArquivadas }))),
    );
  }

  function mover(de, para) {
    ordem.splice(para, 0, ...ordem.splice(de, 1));
    desenhar();
    anuncio.textContent = `${ordem[para].nome}: posição ${para + 1} de ${ordem.length}`;
  }

  function ordenar(sim) {
    ordem = sim ? [...dados.fichas] : null;
    fecharAviso();
    rodape.fixar(sim);
    rodape.definirAcao(sim ? el("button", { type: "button", class: "btn btn-acao", texto: "Pronto", onclick: terminarOrdem }) : null);
    desenhar();
    if (sim) raiz.querySelector(".alca")?.focus({ preventScroll: true });
  }

  async function terminarOrdem() {
    const antes = dados.fichas;
    const nova = ordem;
    dados.fichas = nova; // vale já na tela
    ordenar(false);
    if (nova.every((ficha, i) => ficha === antes[i])) return;
    try {
      await salvarOrdem(contexto, nova);
    } catch (erro) {
      if (!("status" in erro)) throw erro;
      dados.fichas = antes;
      if (raiz.isConnected) desenhar();
      avisar(erro.semConexao ? "A ordem não mudou: editar precisa de internet." : `A ordem não mudou. ${erro.message}`);
    }
  }

  function desenhar() {
    if (!raiz.isConnected) return;
    const fichas = ordem ?? dados.fichas;
    const rolada = raiz.querySelector(".rolagem")?.scrollTop ?? 0;
    const linhas = el("ul", { class: "lista-fichas" }, fichas.map((ficha, i) => linha(ficha, i, fichas.length)));
    if (ordem) tornarArrastavel(linhas, { fim: () => rodape.elemento.getBoundingClientRect().top, aoSoltar: mover });
    const rolagem = el(
      "div",
      { class: "rolagem" },
      ordem && el("h2", { class: "ordem-titulo", texto: "Arraste para mudar a ordem" }),
      fichas.length
        ? linhas
        : el("div", { class: "vazio" }, el("h2", { texto: "Nenhuma ficha ainda" }), el("p", { texto: "Crie uma ficha para cada treino da sua semana, como “Peito e tríceps”." }), el("button", { type: "button", class: "btn btn-acao", texto: "Criar a primeira ficha", onclick: novaFicha })),
      !ordem && arquivadas.length > 0 && el("button", { type: "button", class: "ver-arquivadas", onclick: () => abrirFolha(vistaArquivadas(contexto, arquivadas)) }, `Arquivadas (${arquivadas.length})`, icone("seta")),
    );
    raiz.replaceChildren(
      el(
        "header",
        { class: "ficha-topo" },
        el(
          "div",
          { class: "ficha-centro" },
          el("div", { class: "fichas-titulo" }, el("h1", { texto: "Fichas" }), !ordem && fichas.length > 0 && el("button", { type: "button", class: "nova-ficha", onclick: novaFicha }, icone("mais"), "Nova ficha")),
          semana(fichas),
        ),
      ),
      rolagem,
    );
    rolagem.scrollTop = rolada;
    rodape.acompanhar(rolagem);
  }

  /** Sem internet a linha das arquivadas só não aparece. */
  async function recarregarArquivadas() {
    desenhar();
    const novas = await buscarArquivadas().catch(() => arquivadas);
    if (JSON.stringify(novas) === JSON.stringify(arquivadas)) return;
    arquivadas = novas;
    desenhar();
  }

  let buscou = false;
  abrirFichas({
    raiz,
    contexto,
    edicao,
    desenhar() {
      if (!ordem) desenhar();
      if (buscou) return;
      buscou = true;
      recarregarArquivadas();
    },
  });
}
