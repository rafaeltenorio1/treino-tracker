import { avisar } from "./avisos.js";
import { el, icone } from "./dom.js";
import { iniciarInstalacao } from "./instalar.js";
import { enderecoAtual, iniciarRotas, navegar, registrar } from "./rotas.js";
import { encerrarLocalmente, usuarioAtual } from "./sessao.js";

const ABAS = [
  { caminho: "/", titulo: "Treino", icone: "treino" },
  { caminho: "/fichas", titulo: "Fichas", icone: "fichas" },
  { caminho: "/progresso", titulo: "Progresso", icone: "progresso" },
  { caminho: "/exercicios", titulo: "Exercícios", icone: "exercicios" },
  { caminho: "/perfil", titulo: "Perfil", icone: "perfil" },
];

const emBreve = () => import("./telas/em-breve.js");

registrar("/entrar", { titulo: "Entrar", publica: true, soDeslogado: true, carregar: () => import("./telas/login.js") });
registrar("/cadastro", { titulo: "Criar conta", publica: true, soDeslogado: true, carregar: () => import("./telas/cadastro.js") });
registrar("/esqueci-senha", { titulo: "Esqueci a senha", publica: true, carregar: () => import("./telas/esqueci-senha.js") });
registrar("/redefinir-senha", { titulo: "Criar senha nova", publica: true, carregar: () => import("./telas/redefinir-senha.js") });
registrar("/verificar-email", { titulo: "Confirmar e-mail", publica: true, carregar: () => import("./telas/verificar-email.js") });
registrar("/", { titulo: "Treino", carregar: emBreve });
registrar("/fichas", { titulo: "Fichas", carregar: emBreve });
registrar("/progresso", { titulo: "Progresso", carregar: emBreve });
registrar("/exercicios", { titulo: "Exercícios", carregar: emBreve });
registrar("/perfil", { titulo: "Perfil", carregar: () => import("./telas/perfil.js") });

function barraInferior(atual) {
  return el(
    "nav",
    { class: "nav", "aria-label": "Principal" },
    el(
      "ul",
      {},
      ABAS.map((aba) =>
        el(
          "li",
          {},
          el("a", { href: `#${aba.caminho}`, "aria-current": aba.caminho === atual && "page" }, icone(aba.icone), el("span", { texto: aba.titulo })),
        ),
      ),
    ),
  );
}

function layout(caminho, rota) {
  const app = document.getElementById("app");
  const principal = el("main", { id: "conteudo", tabindex: "-1" });
  window.tema.definirTopo(Boolean(rota.publica));
  if (rota.publica) {
    app.replaceChildren(principal);
    scrollTo(0, 0);
    return principal;
  }
  principal.className = "conteudo";
  const pular = el("button", { type: "button", class: "btn btn-acao pular", texto: "Pular para o conteúdo", onclick: () => principal.focus() });
  app.replaceChildren(el("div", { class: "app" }, pular, principal, barraInferior(caminho)));
  return principal;
}

addEventListener("sessao-expirada", async () => {
  if (!usuarioAtual()) return;
  await encerrarLocalmente();
  const { caminho } = enderecoAtual();
  navegar(caminho === "/" ? "/entrar" : `/entrar?volta=${encodeURIComponent(caminho)}`, { substituir: true });
  avisar("Sua sessão expirou. Entre de novo para continuar.");
});

iniciarInstalacao();
iniciarRotas(layout);
