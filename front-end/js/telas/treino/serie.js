// O que abre ao tocar numa linha de série: tipo, meta (reps ou tempo) e peso.
// alvo: o do exercício, com indice (posição da série) e nome ("Série 2", "Aquecimento").
import { rodaDeNumeros, rodasDePeso, rodasDeTempo } from "../../componentes/roda.js";
import { el, icone } from "../../dom.js";
import { carga, duracao } from "../../formatos.js";
import { TIPOS_DE_SERIE } from "../../treino/nomes.js";
import { anterior, peso, pesoDaSerie } from "../../treino/resumo.js";

const EXTRAS = { dropset: ["queda", "quedas"], rest_pause: ["pausa", "pausas"] };

export const textoExtras = ({ tipo, extras: n }) => `+ ${n} ${EXTRAS[tipo][n === 1 ? 0 : 1]}`;

const itemDe = ({ edicao, idFicha, posicao }) => edicao.ficha(idFicha).itens[posicao];

function salvarSeries({ edicao, idFicha, posicao }, series) {
  edicao.salvarItem(idFicha, posicao, { series });
}

export const pronto = (folha) => el("button", { type: "button", class: "btn btn-acao", texto: "Pronto", onclick: () => folha.voltar() });

export function caixa(texto) {
  const campo = el("input", { type: "checkbox" });
  return { campo, elemento: el("label", { class: "marcar" }, campo, texto) };
}

/** "Última vez: 60 kg × 10". Drop-set e rest-pause: "40 × 10 → 30 × 8 → 20 × 6". */
function ultimaVez({ edicao, ...alvo }) {
  const { exercicio, series } = itemDe({ edicao, ...alvo });
  const feita = anterior(series, alvo.indice, edicao.dados.ultima[exercicio.id_exercicio]);
  if (!feita) return "Ainda sem registro deste exercício.";
  if (feita.quedas.length) {
    return `Última vez: ${[feita, ...feita.quedas].map((parte) => (Number(parte.carga) ? `${carga(parte.carga)} × ${parte.repeticoes}` : parte.repeticoes)).join(" → ")}`;
  }
  return `Última vez: ${[peso(exercicio, feita), feita.duracao_s ? duracao(feita.duracao_s) : `${feita.repeticoes} reps`].filter(Boolean).join(" × ")}`;
}

/** Muda esta série e, se a pessoa marcar, as seguintes do mesmo tipo. */
const daquiEmDiante = (series, indice, seguintes) => (serie, i) => i === indice || (seguintes && i > indice && serie.tipo === series[indice].tipo && !serie.feita);
const temSeguintes = (series, indice) => series.some((serie, i) => i > indice && serie.tipo === series[indice].tipo && !serie.feita);

export function vistaTipo(alvo) {
  return (folha) => {
    const { exercicio, series } = itemDe(alvo);
    const atual = series[alvo.indice];
    function escolher(tipo) {
      // Só "até a falha" pode ficar sem meta: os outros ganham uma.
      const semMeta = tipo !== "ate_falha" && !atual.repeticoes && !atual.duracao_s;
      const padrao = exercicio.tipo === "tempo" ? { duracao_s: 30 } : { repeticoes: 10 };
      const nova = { ...atual, tipo, extras: tipo in EXTRAS ? (atual.extras ?? 2) : null, ...(semMeta && padrao) };
      folha.voltar();
      if (tipo !== atual.tipo) salvarSeries(alvo, series.map((serie, i) => (i === alvo.indice ? nova : serie)));
    }
    function remover() {
      folha.voltar();
      alvo.edicao.tirarSerie(alvo.idFicha, alvo.posicao, alvo.indice);
    }
    return {
      titulo: "Tipo da série",
      sub: `${alvo.nome}, ${exercicio.nome}`,
      centro: true,
      corpo: el(
        "ul",
        { class: "lista-opcoes" },
        Object.entries(TIPOS_DE_SERIE).map(([tipo, { letra, nome }]) =>
          el(
            "li",
            {},
            el("button", { type: "button", class: "opcao", "aria-pressed": String(tipo === atual.tipo), onclick: () => escolher(tipo) }, el("span", { class: `selo ${tipo}`, "aria-hidden": "true", texto: letra || "1" }), nome, tipo === atual.tipo && icone("feito")),
          ),
        ),
        series.length > 1 && el("li", {}, el("button", { type: "button", class: "opcao perigo", onclick: remover }, icone("lixo"), "Remover série")),
      ),
    };
  };
}

/** Repetições (e quedas ou pausas), ou o tempo. */
export function vistaMeta(alvo) {
  return (folha) => {
    const { exercicio, series } = itemDe(alvo);
    const { indice } = alvo;
    const serie = series[indice];
    const deTempo = exercicio.tipo === "tempo";
    const seguintes = caixa("Usar nas próximas séries também");
    // Sem repetições definidas (até a falha), o que a roda mostra já vale.
    let mudanca = alvo.emTreino && !deTempo && !serie.repeticoes ? { repeticoes: 10 } : null;
    const mudar = (novo) => (mudanca = { ...mudanca, ...novo });
    return {
      titulo: deTempo ? "Tempo" : "Repetições",
      sub: `${alvo.nome}, ${exercicio.nome}`,
      centro: true,
      corpo: [
        el(
          "div",
          { class: "rodas" },
          deTempo
            ? rodasDeTempo(serie.duracao_s ?? 30, (s) => mudar({ duracao_s: Math.max(1, s) }))
            : [rodaDeNumeros({ de: 1, ate: 50, valor: serie.repeticoes ?? 10, rotulo: "Repetições", aoMudar: (n) => mudar({ repeticoes: n, repeticoes_max: null }) }), el("span", { texto: "reps" })],
          serie.tipo in EXTRAS && [
            rodaDeNumeros({ de: 1, ate: 10, valor: serie.extras ?? 1, rotulo: EXTRAS[serie.tipo][1], aoMudar: (n) => mudar({ extras: n }) }),
            el("span", { texto: EXTRAS[serie.tipo][1] }),
          ],
        ),
        el("p", { class: "folha-ajuda", texto: ultimaVez(alvo) }),
        temSeguintes(series, indice) && seguintes.elemento,
      ],
      pe: pronto(folha),
      aoSair(fica) {
        if (fica || (!mudanca && !seguintes.campo.checked)) return;
        const { repeticoes, repeticoes_max, duracao_s, extras } = { ...serie, ...mudanca };
        const muda = daquiEmDiante(series, indice, seguintes.campo.checked);
        salvarSeries(alvo, series.map((outra, i) => (muda(outra, i) ? { ...outra, repeticoes, repeticoes_max, duracao_s, extras } : outra)));
      },
    };
  };
}

export function vistaPeso(alvo) {
  return (folha) => {
    const item = itemDe(alvo);
    const { exercicio, series } = item;
    const inicial = pesoDaSerie(item, alvo.indice, alvo.edicao.dados) ?? "0";
    const seguintes = caixa("Usar nas próximas séries também");
    let novo = inicial;
    // Se as próximas tinham o mesmo peso, o mais provável é que ele mude em todas.
    seguintes.campo.checked = Boolean(alvo.emTreino) && series.every((_, i) => !daquiEmDiante(series, alvo.indice, true)(series[i], i) || Number(pesoDaSerie(item, i, alvo.edicao.dados)) === Number(inicial));
    return {
      titulo: exercicio.carga_assistida ? "Ajuda da máquina" : "Peso",
      sub: `${alvo.nome}, ${exercicio.nome}`,
      centro: true,
      corpo: [
        el("div", { class: "rodas" }, rodasDePeso({ carga: inicial, aoMudar: (valor) => (novo = valor) }), el("span", { texto: "kg" })),
        el("p", { class: "folha-ajuda", texto: ultimaVez(alvo) }),
        !alvo.emTreino && el("p", { class: "folha-ajuda", texto: "O peso fica neste aparelho, para o próximo treino." }),
        temSeguintes(series, alvo.indice) && seguintes.elemento,
      ],
      pe: pronto(folha),
      aoSair(fica) {
        if (fica || (Number(novo) === Number(inicial) && !seguintes.campo.checked)) return;
        alvo.edicao.escolherPesos(alvo.idFicha, alvo.posicao, novo, daquiEmDiante(series, alvo.indice, seguintes.campo.checked));
      },
    };
  };
}
