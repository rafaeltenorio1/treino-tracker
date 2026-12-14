// As folhas da aba Fichas: criar, mudar nome e dias, compartilhar, duplicar, excluir e arquivadas.
import { api } from "../../api.js";
import { avisar } from "../../avisos.js";
import { el, icone, mensagem, ocupar } from "../../dom.js";
import { diaCurto, diaInteiro, SEMANA } from "../../formatos.js";
import { navegar } from "../../rotas.js";
import * as fichas from "../../treino/fichas.js";
import { caixaDeErro, campo } from "../auth-comum.js";
import { opcao } from "../treino/opcoes.js";

/** Os sete dias, cada um liga e desliga. aoMudar(dias) recebe a lista nova, em números ISO. */
export function escolherDias(escolhidos, aoMudar) {
  let dias = [...escolhidos];
  return el(
    "div",
    { class: "escolher-dias", role: "group", "aria-label": "Dias da semana" },
    SEMANA.map((dia) =>
      el("button", {
        type: "button",
        "data-chave": `dia-${dia}`,
        "aria-pressed": String(dias.includes(dia)),
        "aria-label": diaInteiro(dia),
        texto: diaCurto(dia),
        onclick: (evento) => {
          dias = dias.includes(dia) ? dias.filter((outro) => outro !== dia) : [...dias, dia].sort((a, b) => a - b);
          evento.currentTarget.setAttribute("aria-pressed", String(dias.includes(dia)));
          aoMudar(dias);
        },
      }),
    ),
  );
}

const campoNome = (valor = "") => {
  const nome = campo({ id: "nome-ficha", rotulo: "Nome", maxlength: 100, autocomplete: "off", placeholder: "Ex.: Peito e tríceps…", enterkeyhint: "done", conferir: (texto) => (texto.trim() ? "" : "Dê um nome para a ficha.") });
  nome.entrada.value = valor;
  return nome;
};

/** O formulário, com o botão no pé da folha. enviar(valores, botao) só roda com o nome preenchido. */
function formulario({ titulo, botao: texto, ficha, enviar }) {
  return (folha) => {
    const nome = campoNome(ficha?.nome);
    const erro = caixaDeErro();
    let dias = ficha?.dias_semana ?? [];
    const botao = el("button", { type: "submit", form: "form-ficha", class: "btn btn-acao", texto });
    function aoEnviar(evento) {
      evento.preventDefault();
      if (botao.disabled) return;
      if (nome.valido()) enviar({ nome: nome.entrada.value.trim(), dias_semana: dias }, { folha, botao, erro });
      else nome.entrada.focus();
    }
    return {
      titulo,
      centro: true,
      corpo: el(
        "form",
        { id: "form-ficha", class: "form-ficha", novalidate: true, onsubmit: aoEnviar },
        erro,
        nome.bloco,
        el("div", { class: "campo" }, el("p", { class: "rotulo", "aria-hidden": "true", texto: "Dias da semana" }), escolherDias(dias, (novos) => (dias = novos)), el("p", { class: "campo-ajuda", texto: "Pode deixar sem dia e escolher depois." })),
      ),
      pe: botao,
    };
  };
}

// A ficha que acabou de ser criada abre já no catálogo de exercícios (ver ficha.js).
let recemCriada = null;
export function eRecemCriada(id) {
  const sim = recemCriada === id;
  if (sim) recemCriada = null;
  return sim;
}

export const vistaNovaFicha = (contexto) =>
  formulario({
    titulo: "Nova ficha",
    botao: "Criar e adicionar exercícios",
    async enviar(valores, { folha, botao, erro }) {
      mensagem(erro, "");
      const liberar = ocupar(botao, "Criando…");
      try {
        const nova = await fichas.criar(contexto, valores);
        recemCriada = nova.id_ficha;
        folha.fechar(() => navegar(`/fichas/${nova.id_ficha}`));
      } catch (falha) {
        if (!("status" in falha)) throw falha;
        mensagem(erro, falha.message);
        liberar();
      }
    },
  });

const vistaNomeEDias = (edicao, ficha) =>
  formulario({
    titulo: "Nome e dias",
    botao: "Salvar",
    ficha,
    enviar({ nome, dias_semana }, { folha }) {
      const mudancas = {};
      if (nome !== ficha.nome) mudancas.nome = nome;
      if (String(dias_semana) !== String(ficha.dias_semana)) mudancas.dias_semana = dias_semana;
      folha.fechar(() => Object.keys(mudancas).length && edicao.salvarFicha(ficha.id_ficha, mudancas));
    },
  });

/**
 * contexto: { usuario, dados }. reordenar: só na lista, com mais de uma ficha.
 * aoMudar(): redesenha a lista depois de duplicar ou excluir.
 */
export function vistaOpcoesDaFicha({ contexto, edicao, id, reordenar, aoMudar }) {
  return (folha) => {
    const ficha = edicao.ficha(id);
    async function duplicar(evento) {
      const liberar = ocupar(evento.currentTarget, "Duplicando…");
      try {
        const nova = await fichas.duplicar(contexto, ficha);
        folha.fechar(() => {
          navegar(`/fichas/${nova.id_ficha}`);
          avisar("Cópia criada, ainda sem dias da semana.");
        });
      } catch (falha) {
        if (!("status" in falha)) throw falha;
        avisar(falha.message);
        liberar();
      }
    }
    return {
      titulo: ficha.nome,
      centro: true,
      corpo: el(
        "ul",
        { class: "lista-opcoes" },
        opcao("lapis", "Mudar nome e dias", () => folha.abrir(vistaNomeEDias(edicao, ficha))),
        reordenar && opcao("pega", "Reordenar fichas", () => folha.fechar(reordenar)),
        opcao("compartilhar", "Compartilhar", () => folha.abrir(vistaCompartilhar(ficha))),
        opcao("biset", "Duplicar", duplicar),
        opcao("lixo", "Excluir ficha", () => folha.abrir(vistaExcluir({ contexto, ficha, aoMudar })), { perigo: true }),
      ),
    };
  };
}

function vistaExcluir({ contexto, ficha, aoMudar }) {
  return (folha) => {
    async function excluir(evento) {
      const liberar = ocupar(evento.currentTarget, "Excluindo…");
      try {
        const acao = await fichas.excluir(contexto, ficha.id_ficha);
        folha.fechar(() => {
          aoMudar();
          if (acao === "apagado") avisar(`${ficha.nome} foi excluída.`);
          else avisar(`${ficha.nome} foi para Arquivadas.`, { acao: { texto: "Desfazer", executar: () => trazerDeVolta(contexto, ficha) } });
        });
      } catch (falha) {
        if (!("status" in falha)) throw falha;
        avisar(falha.message);
        liberar();
      }
    }
    return {
      titulo: `Excluir ${ficha.nome}?`,
      centro: true,
      corpo: el("p", { class: "folha-ajuda", texto: "Se você já treinou com ela, a ficha vai para Arquivadas e o histórico continua. Se nunca usou, ela é apagada de vez." }),
      pe: el("div", { class: "dupla" }, el("button", { type: "button", class: "btn", texto: "Cancelar", onclick: () => folha.voltar() }), el("button", { type: "button", class: "btn btn-acao", texto: "Excluir", onclick: excluir })),
    };
  };
}

async function trazerDeVolta(contexto, { id_ficha, nome }) {
  try {
    await fichas.restaurar(contexto, id_ficha);
    navegar("/fichas"); // remonta a lista, de qualquer lugar do app
    avisar(`${nome} voltou para as suas fichas.`);
  } catch (falha) {
    if (!("status" in falha)) throw falha;
    avisar(falha.message);
  }
}

export function vistaArquivadas(contexto, arquivadas) {
  return (folha) => ({
    titulo: "Arquivadas",
    centro: true,
    corpo: el(
      "ul",
      { class: "arquivadas" },
      arquivadas.map((ficha) =>
        el(
          "li",
          {},
          el("span", {}, el("strong", { texto: ficha.nome }), el("small", { texto: quantos(ficha.quantidade_exercicios) })),
          el("button", { type: "button", class: "atalho", "aria-label": `Restaurar ${ficha.nome}`, texto: "Restaurar", onclick: () => folha.fechar(() => trazerDeVolta(contexto, ficha)) }),
        ),
      ),
    ),
  });
}

export const quantos = (n) => (n ? `${n} ${n === 1 ? "exercício" : "exercícios"}` : "Sem exercícios");

// --- Compartilhar ---

function vistaCompartilhar(ficha) {
  const rota = `/fichas/${ficha.id_ficha}/compartilhamento`;
  let link; // undefined: ainda não sei; null: não está compartilhada
  let problema = "";
  let ocupado = false;

  return (folha) => {
    async function pedir(acao) {
      if (ocupado) return;
      ocupado = true;
      problema = "";
      try {
        link = await acao();
      } catch (falha) {
        if (!("status" in falha)) throw falha;
        if (falha.status === 404) link = null;
        else problema = falha.message;
      } finally {
        ocupado = false;
      }
      folha.redesenhar();
    }
    const buscar = () => pedir(() => api.get(rota));
    const criar = (evento) => {
      ocupar(evento.currentTarget, "Criando…");
      pedir(() => api.post(rota));
    };
    const enviar = () => navigator.share({ title: `Ficha ${ficha.nome}`, url: link.url }).catch(() => {}); // a pessoa desistiu
    const copiar = async () => {
      try {
        await navigator.clipboard.writeText(link.url);
        avisar("Link copiado.");
      } catch {
        avisar("Não deu para copiar. Selecione o link e copie.");
      }
    };
    if (link === undefined && !problema && !ocupado) buscar();

    const explica = el("p", { class: "folha-ajuda", texto: "Quem abrir o link vê esta ficha, sempre na versão atual, e o seu primeiro nome. Com uma conta, pode copiar para as fichas dela." });
    const botao = (texto, classe, acao) => el("button", { type: "button", class: `btn ${classe}`, texto, onclick: acao });
    const vista = { titulo: "Compartilhar ficha", sub: ficha.nome, centro: true };
    if (problema) return { ...vista, corpo: el("p", { class: "folha-ajuda", role: "alert", texto: problema }), pe: botao("Tentar de novo", "btn-acao", buscar) };
    if (link === undefined) return { ...vista, corpo: el("p", { class: "folha-ajuda", role: "status", texto: "Conferindo o link…" }) };
    if (!link) return { ...vista, corpo: explica, pe: botao("Criar link", "btn-acao", criar) };
    return {
      ...vista,
      corpo: [el("p", { class: "link-da-ficha", texto: link.url }), explica],
      pe: el(
        "div",
        { class: "alcance" },
        navigator.share && botao("Enviar link", "btn-acao", enviar),
        botao("Copiar link", navigator.share ? "" : "btn-acao", copiar),
        botao("Cancelar link", "btn-perigo", () => folha.abrir(vistaCancelarLink(async () => pedir(() => api.apagar(rota))))),
      ),
    };
  };
}

function vistaCancelarLink(cancelar) {
  return (folha) => ({
    titulo: "Cancelar o link?",
    centro: true,
    corpo: el("p", { class: "folha-ajuda", texto: "Ele para de funcionar na hora. Quem já copiou a ficha continua com a cópia." }),
    pe: el("div", { class: "dupla" }, el("button", { type: "button", class: "btn", texto: "Voltar", onclick: () => folha.voltar() }), el("button", { type: "button", class: "btn btn-acao", texto: "Cancelar link", onclick: () => folha.voltar(cancelar) })),
  });
}

/** Os três pontos, no mesmo desenho dos exercícios. */
export const botaoDosPontos = (nome, aoTocar) => el("button", { type: "button", class: "tres-pontos", "aria-label": `Opções de ${nome}`, onclick: aoTocar }, icone("pontos"));
