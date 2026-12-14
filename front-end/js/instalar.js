import { avisar } from "./avisos.js";

let convite = null; // evento do Chrome que permite abrir a janela de instalação
const ouvintes = new Set();

const ehIphone = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

/** "instalado", "disponivel" (há botão), "iphone" (só pelo menu Compartilhar) ou "manual". */
export function estadoDaInstalacao() {
  if (matchMedia("(display-mode: standalone)").matches || navigator.standalone) return "instalado";
  if (convite) return "disponivel";
  return ehIphone ? "iphone" : "manual";
}

/** Devolve a função que para de avisar. */
export function aoMudarInstalacao(ouvinte) {
  ouvintes.add(ouvinte);
  return () => ouvintes.delete(ouvinte);
}

export async function instalar() {
  const pedido = convite;
  convite = null; // cada convite só pode ser usado uma vez
  await pedido?.prompt();
  avisarOuvintes();
}

function avisarOuvintes() {
  for (const ouvinte of ouvintes) ouvinte();
}

function oferecerVersaoNova(registro) {
  avisar("Há uma versão nova do app.", {
    duracao: null,
    acao: {
      texto: "Atualizar",
      executar: () => {
        navigator.serviceWorker.addEventListener("controllerchange", () => location.reload(), { once: true });
        registro.waiting?.postMessage("ativar");
      },
    },
  });
}

async function registrarServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  const registro = await navigator.serviceWorker.register("sw.js");
  // A versão nova espera a pessoa aceitar: nunca recarrega sozinha no meio de um treino.
  const conferir = () => registro.waiting && navigator.serviceWorker.controller && oferecerVersaoNova(registro);
  conferir();
  registro.addEventListener("updatefound", () => registro.installing.addEventListener("statechange", conferir));
}

export function iniciarInstalacao() {
  addEventListener("beforeinstallprompt", (evento) => {
    evento.preventDefault();
    convite = evento;
    avisarOuvintes();
  });
  addEventListener("appinstalled", () => {
    convite = null;
    avisarOuvintes();
  });
  registrarServiceWorker().catch((erro) => console.warn("O app não vai abrir sem internet.", erro));
}
