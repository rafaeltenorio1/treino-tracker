// Registrar um cardio já feito, fora do treino: escolher qual, dizer quanto tempo e pronto.
// Para a API é um treino livre de uma série só, que já nasce concluído.
import { api } from "../../api.js";
import { avisar } from "../../avisos.js";
import { rodaDeNumeros } from "../../componentes/roda.js";
import { el, mensagem, ocupar } from "../../dom.js";
import { duracaoLonga } from "../../formatos.js";
import { vistaEscolher } from "./escolher.js";

const CARDIOS = [
  "esteira-caminhada",
  "esteira-corrida",
  "esteira-inclinada",
  "bicicleta-ergometrica",
  "eliptico",
  "escada-ergometrica",
  "bicicleta-spinning",
  "remo-ergometro",
  "pular-corda",
  "caminhada",
  "corrida",
  "ciclismo",
  "natacao",
  "bicicleta-de-ar",
  "esqui-ergometro",
  "corda-naval",
];
const MINUTOS_INICIAIS = 30;
const HORAS_MAXIMAS = 9;

async function apagar(id) {
  try {
    await api.apagar(`/treinos/${id}`);
  } catch (erro) {
    if (erro.status !== 404) throw erro;
  }
}

async function registrar(id, exercicio, segundos) {
  const fim = new Date();
  const treino = `/treinos/${id}`;
  await api.post("/treinos", { id_sessao_treino: id, nome: exercicio.nome, iniciada_em: new Date(fim - segundos * 1000).toISOString() });
  await api.post(`${treino}/series`, { id_exercicio: exercicio.id_exercicio, duracao_s: segundos, concluida_em: fim.toISOString() });
  await api.patch(treino, { finalizada_em: fim.toISOString() });
}

function vistaDuracao(exercicio) {
  let horas = 0;
  let minutos = MINUTOS_INICIAIS;
  let sobrou = null; // treino de uma tentativa que falhou e não deu para apagar
  let saiu = false;

  return (folha) => {
    const recado = el("div", { role: "alert" });
    const botao = el("button", { type: "button", class: "btn btn-acao", texto: "Registrar", onclick: enviar });

    async function enviar() {
      const segundos = (horas * 60 + minutos) * 60;
      if (!segundos) return mensagem(recado, "Escolha pelo menos 1 minuto.");
      mensagem(recado, "");
      const liberar = ocupar(botao, "Registrando…");
      const id = crypto.randomUUID();
      try {
        if (sobrou) await apagar(sobrou);
        sobrou = id;
        await registrar(id, exercicio, segundos);
        sobrou = null;
        const avisarFeito = () => avisar(`${exercicio.nome}: ${duracaoLonga(segundos)} registrados.`, { acao: { texto: "Desfazer", executar: () => desfazer(id) } });
        if (saiu) avisarFeito();
        else folha.fechar(avisarFeito);
      } catch (erro) {
        if (!("status" in erro)) throw erro;
        // Pela metade, ficaria um treino aberto no servidor.
        if (sobrou) await apagar(sobrou).then(() => (sobrou = null), () => {});
        const texto = erro.semConexao
          ? "Sem internet. Registrar cardio precisa de conexão."
          : erro.status === 409
            ? "Há um treino em andamento. Conclua o treino antes de registrar o cardio."
            : erro.message;
        if (saiu) avisar(`O cardio não foi registrado. ${texto}`);
        else mensagem(recado, texto);
        liberar();
      }
    }

    return {
      titulo: exercicio.nome,
      sub: "Quanto tempo durou?",
      centro: true,
      corpo: [
        el(
          "div",
          { class: "rodas" },
          rodaDeNumeros({ de: 0, ate: HORAS_MAXIMAS, valor: horas, rotulo: "Horas", estreita: true, aoMudar: (n) => (horas = n) }),
          el("span", { texto: "h" }),
          rodaDeNumeros({ de: 0, ate: 59, valor: minutos, rotulo: "Minutos", estreita: true, aoMudar: (n) => (minutos = n) }),
          el("span", { texto: "min" }),
        ),
        recado,
      ],
      pe: botao,
      aoSair: (fica) => (saiu = !fica),
    };
  };
}

async function desfazer(id) {
  try {
    await apagar(id);
    avisar("Cardio apagado.");
  } catch (erro) {
    if (!("status" in erro)) throw erro;
    avisar(erro.semConexao ? "Sem internet: o cardio continua registrado." : erro.message, { acao: { texto: "Tentar de novo", executar: () => desfazer(id) } });
  }
}

export const vistaCardio = () =>
  vistaEscolher({
    titulo: "Registrar cardio",
    rota: "/exercicios?tipo=tempo&personalizados=false&limit=500",
    somente: CARDIOS,
    simbolo: "seta",
    fora: new Set(),
    aoEscolher: (exercicio, folha) => folha.abrir(vistaDuracao(exercicio)),
  });
