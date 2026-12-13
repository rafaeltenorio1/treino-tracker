// Fim do treino: conferir e concluir (ou descartar), o resumo, e o que fazer quando o servidor
// já tem outro treino aberto.
import { api } from "../../api.js";
import { abrirFolha } from "../../componentes/folha.js";
import { el, mensagem, ocupar } from "../../dom.js";
import { carga, duracaoLonga } from "../../formatos.js";
import * as registro from "../../treino/registro.js";
import { ehAquecimento } from "../../treino/resumo.js";

const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

/** Kg movidos, como em VOLUME no servidor: sem aquecimento nem exercício assistido. Só para mostrar. */
function volume(treino) {
  const kg = treino.itens
    .filter(({ exercicio }) => exercicio.tipo === "carga_repeticoes" && !exercicio.carga_assistida)
    .flatMap((item) => item.series)
    .filter((serie) => serie.feita && !ehAquecimento(serie))
    .flatMap((serie) => [serie, ...serie.quedas])
    .reduce((soma, parte) => soma + Number(parte.carga ?? 0) * parte.repeticoes, 0);
  return Math.round(kg);
}

function numeros(treino, fim) {
  const kg = volume(treino);
  const segundos = Math.max(60, (Date.parse(fim) - Date.parse(treino.iniciadaEm)) / 1000);
  const dado = (valor, nome) => el("div", {}, el("dt", { texto: nome }), el("dd", { texto: valor }));
  return el("dl", { class: "numeros" }, dado(duracaoLonga(segundos), "Duração"), dado(String(registro.feitas(treino).length), "Séries"), kg > 0 && dado(`${kg.toLocaleString("pt-BR")} kg`, "Volume"));
}

const dupla = (...botoes) => el("div", { class: "dupla" }, botoes);

export function vistaConcluir(dados) {
  return (folha) => {
    const treino = registro.treinoAtual();
    const feitas = registro.feitas().length;
    const faltam = treino.itens.reduce((soma, item) => soma + item.series.length, 0) - feitas;
    const descartar = el("button", { type: "button", class: "btn btn-perigo", texto: "Descartar", onclick: () => folha.abrir(vistaDescartar()) });
    if (!feitas) {
      return {
        titulo: "Nenhuma série feita",
        centro: true,
        corpo: el("p", { class: "folha-ajuda", texto: "Para concluir, marque pelo menos uma série. Se não vai treinar agora, descarte o treino." }),
        pe: dupla(descartar, el("button", { type: "button", class: "btn btn-acao", texto: "Continuar", onclick: () => folha.voltar() })),
      };
    }
    const concluir = () =>
      folha.fechar(() => {
        registro.concluir(dados);
        abrirFolha(vistaResumo());
      });
    return {
      titulo: "Concluir treino?",
      centro: true,
      corpo: [numeros(treino, new Date().toISOString()), el("p", { class: "folha-ajuda", texto: faltam ? `${plural(faltam, "série ficou", "séries ficaram")} por fazer e não ${faltam === 1 ? "entra" : "entram"} no histórico.` : "Todas as séries foram feitas." })],
      pe: dupla(descartar, el("button", { type: "button", class: "btn btn-acao", texto: "Concluir", onclick: concluir })),
    };
  };
}

function vistaDescartar() {
  return (folha) => {
    const feitas = registro.feitas().length;
    return {
      titulo: "Descartar treino?",
      centro: true,
      corpo: el("p", { class: "folha-ajuda", texto: feitas ? `${plural(feitas, "série registrada será apagada", "séries registradas serão apagadas")}. Não dá para desfazer.` : "O treino não entra no histórico." }),
      pe: dupla(el("button", { type: "button", class: "btn", texto: "Cancelar", onclick: () => folha.voltar() }), el("button", { type: "button", class: "btn btn-perigo", texto: "Descartar", onclick: () => folha.fechar(registro.descartar) })),
    };
  };
}

const RECORDES = { carga: (serie) => `${carga(serie.carga ?? "0")} kg`, repeticoes: (serie) => `${serie.repeticoes} reps com ${carga(serie.carga ?? "0")} kg`, duracao: (serie) => duracaoLonga(serie.duracao_s) };

/** Aparece logo, mesmo sem internet. Os recordes entram quando o servidor responde. */
function vistaResumo() {
  return (folha) => {
    const treino = registro.treinoConcluido();
    if (!treino) return { titulo: "Treino concluído", corpo: null };
    const recordes = treino.itens.flatMap(({ exercicio, series }) => series.filter((serie) => serie.feita?.recordes.length).map((serie) => el("li", {}, el("strong", { texto: exercicio.nome }), el("span", { texto: serie.feita.recordes.map((tipo) => RECORDES[tipo](serie)).join(", ") }))));
    return {
      titulo: "Treino concluído",
      sub: treino.nome,
      centro: true,
      viva: true,
      corpo: [
        numeros(treino, treino.finalizadaEm),
        recordes.length > 0 && el("section", { class: "recordes" }, el("h3", { texto: plural(recordes.length, "recorde", "recordes") }), el("ul", {}, recordes)),
        registro.parada() === "conexao" && registro.pendentes() > 0 && el("p", { class: "folha-ajuda", texto: "Guardado neste aparelho. Ele vai para o seu histórico quando a internet voltar." }),
      ],
      pe: el("button", { type: "button", class: "btn btn-acao", texto: "Pronto", onclick: () => folha.voltar() }),
    };
  };
}

/** O treino começou sem internet, mas já havia outro aberto no servidor. */
export function vistaConflito() {
  return (folha) => {
    const recado = el("div", { role: "alert" });
    const resolver = (descartar) => async (evento) => {
      mensagem(recado, "");
      const liberar = ocupar(evento.currentTarget, descartar ? "Descartando…" : "Concluindo…");
      try {
        const outro = await api.get("/treinos/em-andamento");
        // Sem série nenhuma, a API não conclui: não há o que guardar.
        if (outro && (descartar || !outro.series.length)) await api.apagar(`/treinos/${outro.id_sessao_treino}`);
        else if (outro) await api.patch(`/treinos/${outro.id_sessao_treino}`, { finalizada_em: outro.series.at(-1).concluida_em });
        folha.voltar(registro.liberarFila);
      } catch (erro) {
        if (!("status" in erro)) throw erro;
        liberar();
        mensagem(recado, erro.semConexao ? "Sem internet. Tente de novo quando a conexão voltar." : erro.message);
      }
    };
    return {
      titulo: "Já havia um treino aberto",
      centro: true,
      corpo: [el("p", { class: "folha-ajuda", texto: "Ele foi começado antes e não foi concluído. O treino de agora está guardado neste aparelho e vai para o histórico depois que você decidir o que fazer com o outro." }), recado],
      pe: dupla(el("button", { type: "button", class: "btn btn-perigo", texto: "Descartar o outro", onclick: resolver(true) }), el("button", { type: "button", class: "btn btn-acao", texto: "Concluir o outro", onclick: resolver(false) })),
    };
  };
}
