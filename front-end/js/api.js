import { API_URL, TEMPO_LIMITE_MS } from "./config.js";

// Rotas sem sessão: não levam CSRF, e um 401 nelas não quer dizer "sessão expirada".
const PUBLICAS = new Set([
  "/auth/login",
  "/auth/register",
  "/auth/verificar-email",
  "/auth/esqueci-senha",
  "/auth/redefinir-senha",
]);
// Pedem a senha de novo: aqui o 401 é senha errada.
const CONFEREM_SENHA = new Set(["/auth/trocar-senha", "/auth/excluir-conta"]);

const SEM_CONEXAO = "Sem conexão com o servidor. Confira a internet e tente de novo.";
const MENSAGENS = {
  401: "Sua sessão expirou. Entre de novo.",
  404: "Não encontramos o que você procurou.",
  422: "Confira os campos e tente de novo.",
  429: "Muitas tentativas. Espere um pouco e tente de novo.",
};

export class ErroApi extends Error {
  constructor(status, mensagem, { campos = [], esperarSegundos = 0 } = {}) {
    super(mensagem);
    this.name = "ErroApi";
    /** 0 = não chegou ao servidor (sem internet, tempo esgotado). */
    this.status = status;
    /** Nomes dos campos recusados num 422. */
    this.campos = campos;
    this.esperarSegundos = esperarSegundos;
  }

  get semConexao() {
    return this.status === 0;
  }
}

let csrf = null;

export function esquecerCsrf() {
  csrf = null;
}

async function obterCsrf() {
  // Guarda a promessa: pedidos simultâneos dividem a mesma busca.
  csrf ??= requisitar("GET", "/auth/csrf").then((resposta) => resposta.csrf_token);
  try {
    return await csrf;
  } catch (erro) {
    csrf = null;
    throw erro;
  }
}

async function lerJson(resposta) {
  if (resposta.status === 204) return null;
  try {
    return await resposta.json();
  } catch {
    return null;
  }
}

async function requisitar(metodo, caminho, corpo, repetida = false) {
  const rota = caminho.split("?")[0];
  const precisaCsrf = metodo !== "GET" && !PUBLICAS.has(rota);
  const cabecalhos = { Accept: "application/json" };
  if (corpo !== undefined) cabecalhos["Content-Type"] = "application/json";
  if (precisaCsrf) cabecalhos["X-CSRF-Token"] = await obterCsrf();

  let resposta;
  try {
    resposta = await fetch(API_URL + caminho, {
      method: metodo,
      headers: cabecalhos,
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
      credentials: "include",
      signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
    });
  } catch {
    throw new ErroApi(0, SEM_CONEXAO);
  }

  if (resposta.ok) return lerJson(resposta);

  // O token CSRF morre com a sessão: se a pessoa entrou de novo em outra aba, busca o novo uma vez.
  if (resposta.status === 403 && precisaCsrf && !repetida) {
    esquecerCsrf();
    return requisitar(metodo, caminho, corpo, true);
  }
  if (resposta.status === 401 && !PUBLICAS.has(rota) && !CONFEREM_SENHA.has(rota)) {
    esquecerCsrf();
    dispatchEvent(new Event("sessao-expirada"));
  }

  const dados = await lerJson(resposta);
  const detalhe = dados?.detail;
  throw new ErroApi(
    resposta.status,
    typeof detalhe === "string" ? detalhe : (MENSAGENS[resposta.status] ?? "Algo deu errado do nosso lado. Tente de novo em instantes."),
    {
      campos: Array.isArray(detalhe) ? detalhe.map((erro) => erro.loc?.at(-1)) : [],
      esperarSegundos: Number(resposta.headers.get("Retry-After")) || 0,
    },
  );
}

export const api = {
  get: (caminho) => requisitar("GET", caminho),
  post: (caminho, corpo) => requisitar("POST", caminho, corpo),
  put: (caminho, corpo) => requisitar("PUT", caminho, corpo),
  patch: (caminho, corpo) => requisitar("PATCH", caminho, corpo),
  apagar: (caminho) => requisitar("DELETE", caminho),
};
