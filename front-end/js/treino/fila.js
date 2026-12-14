// O que falta enviar do treino, em ordem. Os ids são gerados no aparelho: repetir um envio não
// duplica nada. Quem guarda a lista no aparelho é registro.js.
import { api } from "../api.js";

const TENTAR_DE_NOVO = 20_000;
// Não dizem que o registro está errado: fica na fila. Recusado de vez, só os outros 4xx.
const PASSAGEIROS = new Set([0, 401, 403, 408, 429]);
const ehPassageiro = (status) => PASSAGEIROS.has(status) || status >= 500;

/** tarefa: { tipo, idTreino, idSerie, corpo, tentada }. */
function enviarTarefa({ tipo, idTreino, idSerie, corpo }) {
  const treino = `/treinos/${idTreino}`;
  switch (tipo) {
    case "iniciar":
      return api.post("/treinos", corpo);
    case "serie":
      return api.post(`${treino}/series`, corpo);
    case "corrigir":
      return api.patch(`${treino}/series/${idSerie}`, corpo);
    case "apagar":
      return api.apagar(`${treino}/series/${idSerie}`);
    case "itens":
      return api.put(`${treino}/itens`, corpo);
    case "concluir":
      return api.patch(treino, corpo);
    case "descartar":
      return api.apagar(treino);
  }
}

/**
 * itens: a lista, alterada no lugar. salvar(): guarda no aparelho.
 * aoResponder(tarefa, resposta). aoRecusar(tarefa, erro): o servidor não aceitou e não adianta repetir.
 * aoParar(): mudou o motivo da parada.
 */
export function criarFila(itens, { salvar, aoResponder, aoRecusar, aoParar }) {
  let parada = null; // null, "conexao" ou "conflito" (já há outro treino aberto no servidor)
  let envio = null;
  let espera = null;

  function parar(motivo) {
    if (parada === motivo) return;
    parada = motivo;
    aoParar();
  }

  function tirar(tarefa) {
    const i = itens.indexOf(tarefa); // pode já ter saído, se o treino foi descartado no meio do envio
    if (i >= 0) itens.splice(i, 1);
  }

  async function esvaziar() {
    while (itens.length && parada !== "conflito") {
      const tarefa = itens[0];
      // A partir daqui o servidor pode ter recebido, mesmo que a resposta não chegue.
      tarefa.tentada = true;
      await salvar();
      try {
        const resposta = await enviarTarefa(tarefa);
        tirar(tarefa);
        parar(null);
        aoResponder(tarefa, resposta);
      } catch (erro) {
        if (!("status" in erro)) throw erro;
        if (ehPassageiro(erro.status)) {
          parar("conexao");
          clearTimeout(espera);
          espera = setTimeout(enviar, Math.max(TENTAR_DE_NOVO, erro.esperarSegundos * 1000));
          return;
        }
        if (tarefa.tipo === "iniciar" && erro.status === 409) return parar("conflito");
        tirar(tarefa);
        // Apagar o que já não existe é o resultado esperado.
        if (!(erro.status === 404 && ["apagar", "descartar"].includes(tarefa.tipo))) aoRecusar(tarefa, erro);
      }
      await salvar();
    }
  }

  function enviar() {
    envio ??= esvaziar().finally(() => (envio = null));
    return envio;
  }

  const naoTentada = (tipo, idSerie) => itens.find((tarefa) => tarefa.tipo === tipo && tarefa.idSerie === idSerie && !tarefa.tentada);

  /** Acrescenta e tenta enviar. Junta com o que ainda não saiu do aparelho. */
  function colocar(tarefa) {
    const { tipo, idTreino, idSerie, corpo } = tarefa;
    const criacao = idSerie && naoTentada("serie", idSerie);
    if (tipo === "corrigir") {
      const alvo = criacao ?? naoTentada("corrigir", idSerie);
      if (alvo) Object.assign(alvo.corpo, corpo);
      else itens.push(tarefa);
    } else if (tipo === "apagar") {
      const correcao = naoTentada("corrigir", idSerie);
      if (correcao) tirar(correcao);
      if (criacao) tirar(criacao);
      else itens.push(tarefa);
    } else if (tipo === "itens") {
      // A lista vai sempre inteira: a nova substitui a que ainda não saiu, se tiverem o mesmo alcance.
      const ultima = itens.findLast((outra) => outra.tipo === "itens" && outra.idTreino === idTreino);
      if (ultima && !ultima.tentada && ultima.corpo.salvar_na_ficha === corpo.salvar_na_ficha) ultima.corpo = corpo;
      else itens.push(tarefa);
    } else if (tipo === "descartar") {
      const inicio = itens.find((outra) => outra.tipo === "iniciar" && outra.idTreino === idTreino);
      for (const outra of itens.filter((outra) => outra.idTreino === idTreino)) tirar(outra);
      if (!inicio || inicio.tentada) itens.push(tarefa);
      if (inicio && parada === "conflito") parar(null);
    } else {
      itens.push(tarefa);
    }
    salvar();
    return enviar();
  }

  return {
    itens,
    colocar,
    enviar,
    parada: () => parada,
    enviando: () => envio !== null,
    /** O outro treino aberto foi resolvido. */
    liberar() {
      parar(null);
      return enviar();
    },
  };
}
