import { api } from "../api.js";
import { el } from "../dom.js";
import { linkBotao, resultado, telaAuth, tirarToken } from "./auth-comum.js";

export function montar(raiz, { parametros }) {
  const token = tirarToken(parametros, "/verificar-email");

  const trocar = telaAuth(
    raiz,
    el("h1", { texto: "Confirmando seu e-mail" }),
    el("p", { class: "auth-espera", role: "status" }, el("span", { class: "girando calmo-ok", "aria-hidden": "true" }), "Só um instante…"),
  );

  async function confirmar() {
    try {
      await api.post("/auth/verificar-email", { token });
      trocar(...resultado("E-mail confirmado", "Sua conta está pronta. Agora é só entrar.", linkBotao("Entrar", "/entrar")));
    } catch (erro) {
      if (erro.status === 400) return vencido();
      // Sem internet ou servidor fora: o link continua valendo, então dá para tentar de novo.
      const tentar = el("button", { class: "btn btn-acao", type: "button", texto: "Tentar de novo", onclick: confirmar });
      trocar(...resultado("Não deu para confirmar", erro.message, tentar));
    }
  }

  const vencido = () =>
    trocar(
      ...resultado(
        "Este link não vale mais",
        "Se você já confirmou o e-mail, é só entrar. Se não, entre com seu e-mail e senha que enviamos um link novo.",
        linkBotao("Entrar", "/entrar"),
      ),
    );

  if (token) confirmar();
  else vencido();
}
