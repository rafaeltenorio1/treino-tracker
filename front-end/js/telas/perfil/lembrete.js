// A folha do lembrete de treino: ligar neste aparelho e escolher o horário.
import { avisar } from "../../avisos.js";
import { rodasDeHorario } from "../../componentes/roda.js";
import { el, mensagem, ocupar } from "../../dom.js";
import { consultar, desligar, ErroDoAparelho, ligar, situacao } from "../../lembrete.js";
import { usuarioAtual } from "../../sessao.js";
import { caixaDeErro } from "../auth-comum.js";
import { vistaInstalar } from "./ajustes.js";

const HORA_COMUM = "18:00"; // para quem ainda não tem treinos suficientes para uma sugestão
const REGRA = "Um aviso nos dias com ficha, se você ainda não treinou. O horário vale para todos os aparelhos em que você ligar o lembrete.";

const IMPEDIDO = {
  instalar: "No iPhone, o lembrete só funciona com a Anilha instalada na Tela de Início.",
  "sem-suporte": "Este navegador não recebe notificações. No iPhone, é preciso ter o iOS 16.4 ou mais novo.",
  bloqueado: "As notificações da Anilha estão bloqueadas neste aparelho. Libere nos ajustes do navegador ou do app e abra esta tela de novo.",
};

const texto = (conteudo) => el("p", { class: "folha-ajuda", texto: conteudo });

/** aoMudar(): atualiza a linha do Perfil. */
export function vistaLembrete(aoMudar) {
  const usuario = usuarioAtual();
  let dados = null;
  let falha = null;
  let buscando = false;

  function buscar(folha) {
    buscando = true;
    falha = null;
    consultar(usuario)
      .then((resposta) => ((dados = resposta), aoMudar()))
      .catch((erro) => (falha = erro))
      .finally(() => {
        buscando = false;
        folha.redesenhar();
      });
  }

  return (folha) => {
    const titulo = { titulo: "Lembrete de treino", centro: true };
    const impedido = situacao();
    if (impedido !== "ok") {
      const instalar = impedido === "instalar" && el("button", { type: "button", class: "btn btn-acao", texto: "Como instalar", onclick: () => folha.abrir(vistaInstalar("iphone")) });
      return { ...titulo, corpo: texto(IMPEDIDO[impedido]), pe: instalar || null };
    }
    if (falha) return { ...titulo, corpo: texto(falha.message), pe: el("button", { type: "button", class: "btn", texto: "Tentar de novo", onclick: () => (buscar(folha), folha.redesenhar()) }) };
    if (!dados) {
      if (!buscando) buscar(folha);
      return { ...titulo, corpo: el("p", { class: "folha-ajuda", role: "status", texto: "Carregando…" }) };
    }
    if (!dados.disponivel) return { ...titulo, corpo: texto("O lembrete não está disponível agora. Tente de novo mais tarde.") };
    return { ...titulo, ...formulario(folha) };
  };

  function formulario(folha) {
    let hora = dados.hora ?? dados.sugerida ?? HORA_COMUM;
    const erro = caixaDeErro();
    const rodas = el("div", { class: "rodas" }, rodasDeHorario(hora, (nova) => (hora = nova)));
    const chave = el("input", { type: "checkbox", role: "switch", class: "chave", checked: dados.ligado, onchange: mostrar });
    function mostrar() {
      rodas.classList.toggle("apagada", !chave.checked);
      rodas.inert = !chave.checked;
    }
    mostrar();

    async function salvar(evento) {
      const querLigado = chave.checked;
      if (!querLigado && !dados.ligado) return folha.voltar();
      if (querLigado && dados.ligado && hora === dados.hora) return folha.voltar();
      mensagem(erro, "");
      const liberar = ocupar(evento.currentTarget, "Salvando…");
      try {
        await (querLigado ? ligar(usuario, hora, dados.chavePublica) : desligar(usuario));
        aoMudar();
        if (folha.naFrente()) folha.voltar();
        avisar(querLigado ? `Lembrete ligado: ${hora}.` : "Lembrete desligado neste aparelho.");
      } catch (problema) {
        if (!(problema instanceof ErroDoAparelho) && !("status" in problema)) throw problema;
        mensagem(erro, problema.message);
      } finally {
        liberar();
      }
    }

    return {
      corpo: [
        erro,
        el("label", { class: "linha-chave" }, "Avisar neste aparelho", chave),
        rodas,
        !dados.hora && dados.sugerida && texto(`Sugerimos ${dados.sugerida}, um pouco antes de quando você costuma treinar.`),
        texto(REGRA),
      ],
      pe: el("button", { type: "button", class: "btn btn-acao", texto: "Salvar", onclick: salvar }),
    };
  }
}
