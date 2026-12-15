// Fim das contagens: vibração, tela acesa e, se a pessoa ligar em Perfil, um bipe. O som não vem ligado: o navegador
// não escolhe a saída, e sem fone ele sai no alto-falante, no meio da academia. O iPhone não vibra por aqui.
const CHAVE_SOM = "som";
const BIPES = [0, 0.22, 0.44]; // segundos depois do início
const DURACAO_BIPE = 0.14;
const FREQUENCIA = 880; // um lá agudo: se ouve bem por cima da música da academia
const VOLUME = 0.3;

let trava = null;
let querAcesa = false;
let audio = null;

export function somLigado() {
  try {
    return localStorage.getItem(CHAVE_SOM) === "ligado" ? "ligado" : "desligado";
  } catch {
    return "desligado";
  }
}

/** Ligar toca um bipe na hora: a pessoa ouve como vai ser, e o toque libera o áudio no navegador. */
export function escolherSom(opcao) {
  try {
    localStorage.setItem(CHAVE_SOM, opcao);
  } catch {
    // Navegação privada: a escolha não é lembrada.
  }
  if (opcao !== "ligado") return;
  // Aqui houve um toque: dá para esperar o navegador liberar o áudio, e o exemplo toca mesmo na primeira vez.
  liberarAudio();
  audio?.resume().then(tocar, () => {});
}

/**
 * O navegador só libera o som depois de um toque na página. O contexto de áudio é criado (ou retomado) em cada toque,
 * para estar pronto quando o descanso acabar, talvez sem ninguém tocando na tela.
 */
function liberarAudio() {
  if (somLigado() !== "ligado") return;
  try {
    audio ??= new AudioContext();
    if (audio.state === "suspended") audio.resume().catch(() => {});
  } catch {
    // Navegador sem Web Audio: fica só a vibração.
  }
}
for (const evento of ["pointerup", "keydown"]) addEventListener(evento, liberarAudio, { passive: true });

/** Só com o áudio já liberado: sem toque recente, esperar a liberação faria o bipe sair atrasado, no próximo toque. */
function tocar() {
  if (audio?.state !== "running") return;
  const agora = audio.currentTime;
  for (const atraso of BIPES) {
    const onda = audio.createOscillator();
    const volume = audio.createGain();
    onda.frequency.value = FREQUENCIA;
    // Sobe e desce rápido: sem o estalo de ligar e desligar o som de uma vez.
    volume.gain.setValueAtTime(0, agora + atraso);
    volume.gain.linearRampToValueAtTime(VOLUME, agora + atraso + 0.01);
    volume.gain.exponentialRampToValueAtTime(0.001, agora + atraso + DURACAO_BIPE);
    onda.connect(volume).connect(audio.destination);
    onda.start(agora + atraso);
    onda.stop(agora + atraso + DURACAO_BIPE + 0.02);
  }
}

/** Fim de uma contagem, com o app na tela. */
export function alarmar() {
  navigator.vibrate?.([250, 120, 250]);
  if (somLigado() !== "ligado") return;
  liberarAudio(); // o contexto pode ter sido suspenso com o app em segundo plano
  tocar();
}

/** O aparelho solta a trava quando o app sai da frente: chamar de novo ao voltar. */
export async function manterAcesa(sim) {
  querAcesa = sim;
  if (!sim) {
    trava?.release();
    trava = null;
    return;
  }
  if (document.visibilityState !== "visible" || (trava && !trava.released)) return;
  try {
    trava = await navigator.wakeLock?.request("screen");
    if (!querAcesa) manterAcesa(false);
  } catch {
    // Bateria fraca ou navegador sem suporte: a contagem continua certa, só a tela pode apagar.
  }
}
