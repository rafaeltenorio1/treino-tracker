import { avisar } from "./avisos.js";
import { criarRodape } from "./componentes/rodape.js";
import { el } from "./dom.js";
import { iniciarInstalacao } from "./instalar.js";
import { manter as manterLembrete } from "./lembrete.js";
import { enderecoAtual, iniciarRotas, navegar, registrar } from "./rotas.js";
import { encerrarLocalmente, usuarioAtual } from "./sessao.js";
import { carregar as carregarRegistro, ouvir } from "./treino/registro.js";

const ABAS = [
  { caminho: "/", titulo: "Treino", icone: "treino" },
  { caminho: "/fichas", titulo: "Fichas", icone: "fichas" },
  { caminho: "/progresso", titulo: "Progresso", icone: "progresso" },
  { caminho: "/exercicios", titulo: "Exercícios", icone: "exercicios" },
  { caminho: "/perfil", titulo: "Perfil", icone: "perfil" },
];

registrar("/entrar", { titulo: "Entrar", publica: true, soDeslogado: true, carregar: () => import("./telas/login.js") });
registrar("/cadastro", { titulo: "Criar conta", publica: true, soDeslogado: true, carregar: () => import("./telas/cadastro.js") });
registrar("/esqueci-senha", { titulo: "Esqueci a senha", publica: true, carregar: () => import("./telas/esqueci-senha.js") });
registrar("/redefinir-senha", { titulo: "Criar senha nova", publica: true, carregar: () => import("./telas/redefinir-senha.js") });
registrar("/verificar-email", { titulo: "Confirmar e-mail", publica: true, carregar: () => import("./telas/verificar-email.js") });
registrar("/", { titulo: "Treino", topoCobalto: true, carregar: () => import("./telas/treino.js") });
registrar("/fichas", { titulo: "Fichas", topoCobalto: true, carregar: () => import("./telas/fichas.js") });
registrar("/fichas/:id", { titulo: "Ficha", aba: "/fichas", topoCobalto: true, carregar: () => import("./telas/fichas/ficha.js") });
registrar("/compartilhada/:codigo", { titulo: "Ficha compartilhada", publica: true, carregar: () => import("./telas/compartilhada.js") });
registrar("/progresso", { titulo: "Progresso", topoCobalto: true, carregar: () => import("./telas/progresso.js") });
registrar("/progresso/exercicio/:id", { titulo: "Evolução", aba: "/progresso", topoCobalto: true, carregar: () => import("./telas/progresso/evolucao.js") });
registrar("/progresso/treino/:id", { titulo: "Treino feito", aba: "/progresso", topoCobalto: true, carregar: () => import("./telas/progresso/treino.js") });
registrar("/exercicios", { titulo: "Exercícios", topoCobalto: true, carregar: () => import("./telas/exercicios.js") });
registrar("/perfil", { titulo: "Perfil", carregar: () => import("./telas/perfil.js") });

function layout(caminho, rota) {
  const app = document.getElementById("app");
  const principal = el("main", { id: "conteudo", tabindex: "-1" });
  window.tema.definirTopo(Boolean(rota.publica || rota.topoCobalto));
  if (rota.publica) {
    app.replaceChildren(principal);
    scrollTo(0, 0);
    return { raiz: principal };
  }
  principal.className = "conteudo";
  carregarRegistro(usuarioAtual()); // em qualquer aba, o que falta enviar do treino continua indo
  manterLembrete(usuarioAtual());
  const pular = el("button", { type: "button", class: "btn btn-acao pular", texto: "Pular para o conteúdo", onclick: () => principal.focus() });
  const rodape = criarRodape(ABAS, rota.aba ?? caminho);
  app.replaceChildren(el("div", { class: "app" }, pular, principal, rodape.elemento));
  return { raiz: principal, rodape };
}

addEventListener("sessao-expirada", async () => {
  if (!usuarioAtual()) return;
  await encerrarLocalmente();
  const { caminho } = enderecoAtual();
  navegar(caminho === "/" ? "/entrar" : `/entrar?volta=${encodeURIComponent(caminho)}`, { substituir: true });
  avisar("Sua sessão expirou. Entre de novo para continuar.");
});

// Fora da aba Treino, o fim do descanso precisa aparecer de outro jeito.
ouvir(({ fimDoDescanso }) => {
  if (fimDoDescanso && enderecoAtual().caminho !== "/") avisar("Descanso terminado.", { acao: { texto: "Voltar ao treino", executar: () => navegar("/") } });
});

iniciarInstalacao();
iniciarRotas(layout);
