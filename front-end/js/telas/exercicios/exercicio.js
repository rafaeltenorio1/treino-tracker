// Um exercício do catálogo: movimento, músculos, o que a pessoa já fez e em que ficha ele entra.
import { api } from "../../api.js";
import { avisar } from "../../avisos.js";
import { cena } from "../../componentes/figura.js";
import { el, icone, ocupar } from "../../dom.js";
import { carga, duracao, lista } from "../../formatos.js";
import { navegar } from "../../rotas.js";
import { doCatalogo, excluirExercicio, restaurarExercicio } from "../../treino/catalogo.js";
import { EQUIPAMENTOS, MUSCULOS } from "../../treino/nomes.js";
import { ehAquecimento, peso } from "../../treino/resumo.js";
import { quantos } from "../fichas/opcoes.js";
import { musculos } from "../treino/escolher.js";
import { comDesfazer, itemNovo } from "../treino/opcoes.js";
import { vistaFormulario } from "./formulario.js";

const TREINOS = 3;

/** A marca com unidades: "60 kg × 10", "12 reps", "1:30" ou "20 kg × 45 s". */
function marca(exercicio, serie) {
  const valor = serie.duracao_s ? duracao(serie.duracao_s) : String(serie.repeticoes);
  const kg = peso(exercicio, serie);
  if (kg) return `${kg} × ${valor}`;
  return serie.duracao_s ? valor : `${valor} ${serie.repeticoes === 1 ? "rep" : "reps"}`;
}

/** Uma série na linha do dia: "60×10", com as quedas: "40×10 → 30×8". */
const curta = ({ carga: kg, repeticoes, duracao_s, quedas = [] }) =>
  [{ carga: kg, repeticoes }, ...quedas].map((parte) => `${Number(parte.carga) ? `${carga(parte.carga)}×` : ""}${parte.repeticoes ?? duracao(duracao_s)}`).join(" → ");

function dia(data, fuso) {
  const deste = new Date(data);
  const ano = new Intl.DateTimeFormat("pt-BR", { year: "numeric", timeZone: fuso });
  const partes = { day: "numeric", month: "short", timeZone: fuso };
  if (ano.format(deste) !== ano.format(new Date())) partes.year = "2-digit";
  return new Intl.DateTimeFormat("pt-BR", partes).format(deste).replaceAll(" de ", " ").replaceAll(".", "");
}

/** contexto: o da aba (telas/exercicios.js). achado: o que veio da busca, se ainda não está no aparelho. */
export function vistaDoCatalogo(contexto, id, achado) {
  let exercicio = doCatalogo(id) ?? achado;
  let figura = null; // uma só: redesenhar a folha não recomeça o movimento
  let tocando = !document.documentElement.hasAttribute("data-calmo");
  let feito; // undefined: carregando; { treinos, melhor }; ou um ErroApi
  let folhaAtual = null;

  function comMovimento() {
    const { elemento, animada, tocar } = cena(exercicio);
    if (!animada) return { elemento, tocar };
    const botao = el("button", { type: "button", class: "pausar", onclick: () => ((tocando = !tocando), mostrar()) });
    function mostrar() {
      tocar(tocando);
      botao.setAttribute("aria-label", tocando ? "Pausar o movimento" : "Ver o movimento");
      botao.replaceChildren(icone(tocando ? "pausa" : "como"));
    }
    queueMicrotask(mostrar); // depois de a figura entrar na página
    return { elemento: el("div", { class: "com-pausa" }, elemento, botao), tocar };
  }

  async function buscar() {
    feito = undefined;
    try {
      const [treinos, marcas] = await Promise.all([api.get(`/exercicios/${id}/historico?limit=${TREINOS}`), api.get("/historico/recordes")]);
      feito = { treinos, melhor: marcas.find((outra) => outra.id_exercicio === id) };
    } catch (erro) {
      if (!("status" in erro)) throw erro;
      feito = erro;
    }
    if (folhaAtual) folhaAtual.redesenhar();
  }
  buscar();

  function historico() {
    if (!feito) return [el("p", { class: "folha-ajuda", role: "status", texto: "Carregando o que você já fez…" })];
    if (feito instanceof Error) return [el("p", { class: "folha-ajuda", texto: feito.semConexao ? "Sem internet. O que você já fez aparece quando a conexão voltar." : feito.message })];
    const { treinos, melhor } = feito;
    if (!treinos.length) return [el("p", { class: "folha-ajuda", texto: "Você ainda não fez este exercício." })];
    const ultima = treinos[0].melhor_serie;
    const numero = (titulo, serie) => serie && el("div", {}, el("dt", { texto: titulo }), el("dd", { texto: marca(exercicio, serie) }));
    return [
      (melhor || ultima) && el("dl", { class: "numeros" }, numero("Melhor marca", melhor), numero("Última vez", ultima)),
      el(
        "ul",
        { class: "vezes", "aria-label": "Últimos treinos" },
        treinos.map((treino) => {
          const uteis = treino.series.filter((serie) => !ehAquecimento(serie));
          return el("li", {}, el("time", { datetime: treino.iniciada_em, texto: dia(treino.iniciada_em, contexto.usuario.fuso) }), el("span", {}, uteis.length ? uteis.map((serie) => el("span", { texto: curta(serie) })) : "só aquecimento"));
        }),
      ),
    ];
  }

  return (folha) => {
    folhaAtual = folha;
    const agora = doCatalogo(id) ?? exercicio;
    if (!figura || agora !== exercicio) {
      figura?.tocar(false);
      exercicio = agora;
      figura = comMovimento();
    }
    const ajudam = lista(exercicio.musculos.filter((m) => !m.principal).map((m) => MUSCULOS[m.musculo]));
    return {
      titulo: exercicio.nome,
      sub: EQUIPAMENTOS[exercicio.equipamento],
      centro: true,
      corpo: [
        figura.elemento,
        el("p", { class: "trabalha" }, el("strong", { texto: musculos(exercicio) }), ajudam && `, com ajuda de ${ajudam}`),
        exercicio.personalizado &&
          el(
            "div",
            { class: "atalhos meio" },
            el("button", { type: "button", class: "atalho", "data-chave": "editar", onclick: () => folha.abrir(vistaFormulario(contexto, { exercicio })) }, icone("lapis"), "Editar"),
            el("button", { type: "button", class: "atalho perigo", "data-chave": "excluir", onclick: () => folha.abrir(vistaExcluir(contexto, exercicio)) }, icone("lixo"), "Excluir"),
          ),
        ...historico(),
      ],
      pe: el("button", { type: "button", class: "btn btn-acao", "data-chave": "adicionar", texto: "Adicionar a uma ficha", onclick: () => folha.abrir(vistaOnde(contexto, exercicio)) }),
      aoSair(fica) {
        if (fica) return;
        folhaAtual = null;
        figura.tocar(false);
      },
    };
  };
}

function vistaOnde({ dados, edicao, ...contexto }, exercicio) {
  let erro = null;
  let esperando = false;
  return (folha) => {
    const vista = { titulo: "Adicionar a qual ficha?", sub: exercicio.nome, centro: true };
    if (!dados.fichas) {
      if (erro) return { ...vista, corpo: el("p", { class: "folha-ajuda", role: "alert", texto: erro.message }) };
      if (!esperando) {
        esperando = true;
        contexto.fichas.catch((falha) => (erro = falha)).then(() => folha.naFrente() && folha.redesenhar());
      }
      return { ...vista, corpo: el("p", { class: "folha-ajuda", role: "status", texto: "Carregando suas fichas…" }) };
    }
    if (!dados.fichas.length) {
      return {
        ...vista,
        titulo: "Nenhuma ficha ainda",
        corpo: el("p", { class: "folha-ajuda", texto: "Crie uma ficha e depois adicione este exercício." }),
        pe: el("button", { type: "button", class: "btn btn-acao", texto: "Ir para Fichas", onclick: () => folha.fechar(() => navegar("/fichas")) }),
      };
    }
    return {
      ...vista,
      corpo: el(
        "ul",
        { class: "lista-opcoes" },
        dados.fichas.map((ficha, i) => {
          const jaEsta = ficha.itens.some((item) => item.exercicio.id_exercicio === exercicio.id_exercicio);
          const adicionar = () => folha.fechar(comDesfazer({ edicao, idFicha: ficha.id_ficha }, [...ficha.itens, itemNovo(exercicio)], `${exercicio.nome} entrou em ${ficha.nome}.`));
          return el(
            "li",
            {},
            el("button", { type: "button", class: "opcao onde", disabled: jaEsta, onclick: adicionar }, el("span", { class: "selo-dia", texto: `Dia ${i + 1}` }), el("span", { texto: ficha.nome }), el("small", { texto: jaEsta ? "já está nela" : quantos(ficha.itens.length) })),
          );
        }),
      ),
    };
  };
}

function vistaExcluir(contexto, { id_exercicio: id, nome }) {
  return (folha) => {
    async function excluir(evento) {
      const liberar = ocupar(evento.currentTarget, "Excluindo…");
      try {
        const acao = await excluirExercicio(contexto.usuario, id);
        folha.fechar(() => {
          contexto.mudou();
          if (acao === "apagado") avisar(`${nome} foi excluído.`);
          else avisar(`${nome} foi para Arquivados.`, { acao: { texto: "Desfazer", executar: () => restaurar(contexto, { id_exercicio: id, nome }) } });
        });
      } catch (falha) {
        if (!("status" in falha)) throw falha;
        avisar(falha.message);
        liberar();
      }
    }
    return {
      titulo: `Excluir ${nome}?`,
      centro: true,
      corpo: el("p", { class: "folha-ajuda", texto: "Se ele está em uma ficha ou em treinos feitos, vai para Arquivados e continua neles. Se nunca foi usado, é apagado de vez." }),
      pe: el("div", { class: "dupla" }, el("button", { type: "button", class: "btn", texto: "Cancelar", onclick: () => folha.voltar() }), el("button", { type: "button", class: "btn btn-acao", texto: "Excluir", onclick: excluir })),
    };
  };
}

async function restaurar(contexto, { id_exercicio, nome }) {
  try {
    await restaurarExercicio(contexto.usuario, id_exercicio);
    contexto.mudou();
    avisar(`${nome} voltou para os seus exercícios.`);
  } catch (falha) {
    if (!("status" in falha)) throw falha;
    avisar(falha.message);
  }
}

export function vistaArquivados(contexto, arquivados) {
  return (folha) => ({
    titulo: "Arquivados",
    centro: true,
    corpo: el(
      "ul",
      { class: "arquivadas" },
      arquivados.map((exercicio) =>
        el(
          "li",
          {},
          el("span", {}, el("strong", { texto: exercicio.nome }), el("small", { texto: musculos(exercicio) })),
          el("button", { type: "button", class: "atalho", "aria-label": `Restaurar ${exercicio.nome}`, texto: "Restaurar", onclick: () => folha.fechar(() => restaurar(contexto, exercicio)) }),
        ),
      ),
    ),
  });
}
