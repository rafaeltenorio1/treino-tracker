import { avisar } from "./avisos.js";
import { NOME_DO_APP } from "./config.js";
import { carregarUsuario, usuarioAtual } from "./sessao.js";

// Rotas no hash (#/perfil): o endereço da página é sempre o mesmo, que o service worker tem guardado.
const rotas = new Map();
let montarLayout = null;
let versao = 0;

/**
 * publica: abre sem login. soDeslogado: quem já entrou vai para o início.
 * topoCobalto: a barra de status do celular acompanha o cabeçalho azul.
 * carregar: import da tela, que exporta montar(raiz, { parametros, rodape }).
 */
export function registrar(caminho, rota) {
  rotas.set(caminho, rota);
}

export function enderecoAtual() {
  const [caminho, consulta = ""] = (location.hash.slice(1) || "/").split("?");
  return { caminho, parametros: new URLSearchParams(consulta) };
}

export function navegar(caminho, { substituir = false } = {}) {
  if (location.hash !== `#${caminho}`) {
    if (!substituir) {
      location.hash = caminho; // dispara hashchange, que desenha
      return;
    }
    history.replaceState(null, "", `#${caminho}`);
  }
  desenhar();
}

async function desenhar() {
  // Se a pessoa trocar de tela no meio do carregamento, só a última continua.
  const minha = ++versao;
  const { caminho, parametros } = enderecoAtual();
  const rota = rotas.get(caminho);
  if (!rota) return navegar("/", { substituir: true });

  if (!rota.publica || rota.soDeslogado) {
    const usuario = await carregarUsuario();
    if (minha !== versao) return;
    if (!rota.publica && !usuario) {
      return navegar(caminho === "/" ? "/entrar" : `/entrar?volta=${encodeURIComponent(caminho)}`, { substituir: true });
    }
    if (rota.soDeslogado && usuario) return navegar("/", { substituir: true });
  }

  let tela;
  try {
    tela = await rota.carregar();
  } catch {
    avisar("Não foi possível abrir esta tela. Confira a internet.", {
      duracao: null,
      acao: { texto: "Tentar de novo", executar: () => location.reload() },
    });
    return;
  }
  if (minha !== versao) return;
  // A sessão é conferida em segundo plano e pode ter acabado enquanto a tela vinha.
  if (!rota.publica && !usuarioAtual()) return desenhar();

  document.title = `${rota.titulo} | ${NOME_DO_APP}`;
  const { raiz, rodape } = montarLayout(caminho, rota);
  tela.montar(raiz, { parametros, rodape });
  focar(raiz);
}

function focar(raiz) {
  // No celular, focar um campo abriria o teclado por cima da tela: lá o foco vai para o título.
  const comMouse = matchMedia("(pointer: fine)").matches;
  const alvo = (comMouse && raiz.querySelector("[data-foco]")) || raiz.querySelector("h1");
  if (alvo?.matches("h1")) alvo.tabIndex = -1;
  alvo?.focus({ preventScroll: true });
}

export function iniciarRotas(layout) {
  montarLayout = layout;
  addEventListener("hashchange", desenhar);
  return desenhar();
}
