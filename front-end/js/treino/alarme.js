// Vibração e tela acesa durante as contagens. Sem som: o navegador não garante que ele saia só
// no fone. O iPhone não vibra por aqui.
let trava = null;
let querAcesa = false;

export function vibrar() {
  navigator.vibrate?.([250, 120, 250]);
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
