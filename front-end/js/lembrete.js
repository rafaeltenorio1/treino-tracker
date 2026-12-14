// Lembrete de treino neste aparelho: a permissão, a inscrição no serviço de notificações do navegador e o aviso à API
// de para onde enviar. O horário é da conta; ligar ou desligar é de cada aparelho.
import { api } from "./api.js";
import * as banco from "./banco.js";
import { estadoDaInstalacao } from "./instalar.js";

const ESPERA_DO_SERVICE_WORKER = 10_000;

/** O aparelho não deixou: a mensagem já explica o que fazer. */
export class ErroDoAparelho extends Error {}

const BLOQUEADO = "As notificações da Anilha estão bloqueadas neste aparelho. Libere nos ajustes do navegador ou do app e tente de novo.";
const SEM_SERVICO = "O navegador não conseguiu ligar as notificações. Confira a internet e tente de novo.";

// Guardado no aparelho enquanto o lembrete está ligado nele: { endereco, hora }.
const chave = (usuario) => `lembrete:${usuario.id_usuario}`;
const guardado = (usuario) => banco.ler(chave(usuario)).catch(() => null);
const guardar = (usuario, dados) => banco.gravar(chave(usuario), dados).catch((erro) => console.warn("O lembrete não ficou guardado no aparelho.", erro));

const curta = (hora) => hora?.slice(0, 5) ?? null; // "18:15:00" vira "18:15"

/** "ok", "bloqueado", "instalar" (iPhone fora do app instalado) ou "sem-suporte". */
export function situacao() {
  if (!("serviceWorker" in navigator && "PushManager" in window && "Notification" in window)) return estadoDaInstalacao() === "iphone" ? "instalar" : "sem-suporte";
  return Notification.permission === "denied" ? "bloqueado" : "ok";
}

/** "18:15", ou null se este aparelho não recebe. Sem internet, responde com o que sabe. */
export const horaLigada = async (usuario) => (await guardado(usuario))?.hora ?? null;

export async function consultar(usuario) {
  const dados = await api.get("/lembrete");
  const aqui = await guardado(usuario);
  // Só vale com os dois lados: a inscrição neste navegador e a do servidor.
  const ligado = Boolean(dados.neste_aparelho && aqui && dados.hora);
  if (ligado) await guardar(usuario, { ...aqui, hora: curta(dados.hora) });
  else await esquecer(usuario);
  return { disponivel: dados.disponivel, chavePublica: dados.chave_publica, hora: curta(dados.hora), sugerida: curta(dados.hora_sugerida), ligado };
}

const registro = () =>
  Promise.race([
    navigator.serviceWorker.ready,
    new Promise((_, falhar) => setTimeout(falhar, ESPERA_DO_SERVICE_WORKER, new ErroDoAparelho(SEM_SERVICO))),
  ]);

const bytes = (base64url) => Uint8Array.from(atob(base64url.replaceAll("-", "+").replaceAll("_", "/")), (letra) => letra.charCodeAt(0));
const mesmaChave = (inscricao, chavePublica) => {
  const atual = new Uint8Array(inscricao.options.applicationServerKey ?? []);
  const nova = bytes(chavePublica);
  return atual.length === nova.length && atual.every((byte, i) => byte === nova[i]);
};

/** A inscrição deste navegador. Cria se não houver, ou se a chave do servidor mudou. */
async function inscrever(chavePublica) {
  const { pushManager } = await registro();
  const atual = await pushManager.getSubscription();
  if (atual && mesmaChave(atual, chavePublica)) return atual;
  await atual?.unsubscribe();
  try {
    return await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(chavePublica) });
  } catch (erro) {
    throw new ErroDoAparelho(erro.name === "NotAllowedError" ? BLOQUEADO : SEM_SERVICO);
  }
}

/** Chamar direto do toque, sem esperar nada antes: o iPhone só abre a pergunta assim. */
export async function ligar(usuario, hora, chavePublica) {
  const permissao = await Notification.requestPermission();
  if (permissao === "denied") throw new ErroDoAparelho(BLOQUEADO);
  if (permissao !== "granted") throw new ErroDoAparelho("Para receber o lembrete, é preciso permitir as notificações.");
  const inscricao = await inscrever(chavePublica);
  try {
    await api.post("/lembrete/aparelho", inscricao.toJSON());
  } catch (erro) {
    // A API só aceita os serviços de notificação conhecidos (back-end/utils/push.py).
    if (erro.status === 422) throw new ErroDoAparelho("A Anilha ainda não consegue enviar avisos para este navegador. Tente pelo Chrome, Edge, Firefox ou Safari.");
    throw erro;
  }
  await api.put("/lembrete", { hora });
  await guardar(usuario, { endereco: inscricao.endpoint, hora });
}

export async function desligar(usuario) {
  await api.apagar("/lembrete/aparelho");
  await esquecer(usuario);
}

/** Ao desligar ou sair da conta: o navegador também esquece a inscrição. */
export async function esquecer(usuario) {
  if (!(await guardado(usuario))) return;
  await banco.apagar(chave(usuario));
  const registrado = await navigator.serviceWorker?.getRegistration();
  await (await registrado?.pushManager?.getSubscription())?.unsubscribe();
}

let conferido = null;
addEventListener("sessao-expirada", () => (conferido = null));

/**
 * Uma vez por abertura ou login, só para quem ligou o lembrete aqui. O navegador pode ter trocado o endereço, e a
 * sessão nova (depois de expirar) ainda não tem inscrição: sem isto, o lembrete pararia sem ninguém perceber.
 */
export async function manter(usuario) {
  if (conferido === usuario.id_usuario) return;
  conferido = usuario.id_usuario;
  try {
    const aqui = await guardado(usuario);
    if (!aqui) return;
    if (Notification.permission !== "granted") return void (await desligar(usuario));
    const dados = await api.get("/lembrete");
    if (!dados.disponivel) return;
    const inscricao = await inscrever(dados.chave_publica);
    if (!dados.neste_aparelho || inscricao.endpoint !== aqui.endereco) await api.post("/lembrete/aparelho", inscricao.toJSON());
    await guardar(usuario, { endereco: inscricao.endpoint, hora: curta(dados.hora) });
  } catch {
    conferido = null; // sem internet: tenta de novo na próxima tela
  }
}
