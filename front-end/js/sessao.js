import { api, esquecerCsrf } from "./api.js";
import * as banco from "./banco.js";
import { esquecer as esquecerLembrete } from "./lembrete.js";
import { esquecer } from "./treino/dados.js";
import { esquecer as esquecerRegistro } from "./treino/registro.js";

const CHAVE = "usuario";

let usuario = null;
let conferido = false;

export const usuarioAtual = () => usuario;

/** Guarda a pessoa no aparelho. Sem IndexedDB (navegação privada), o app só não abre offline. */
export async function definirUsuario(dados) {
  usuario = dados;
  conferido = true;
  try {
    await (dados ? banco.gravar(CHAVE, dados) : banco.apagar(CHAVE));
  } catch (erro) {
    console.warn("Não foi possível guardar a sessão no aparelho.", erro);
  }
}

async function buscarNoServidor() {
  const antes = usuario;
  // Se a pessoa entrou ou saiu enquanto a resposta vinha, ela já não vale.
  const guardar = (dados) => usuario === antes && definirUsuario(dados);
  try {
    await guardar(await api.get("/auth/me"));
  } catch (erro) {
    if (erro.status === 401) await guardar(null);
    // Outras falhas (sem internet, servidor fora): fica o que já se sabia.
  }
}

/**
 * Quem está logado. Se o aparelho já conhece a pessoa, responde na hora e confere com o
 * servidor em segundo plano: o app abre sem esperar a rede, e também sem internet.
 */
export async function carregarUsuario() {
  if (conferido) return usuario;
  usuario = (await banco.ler(CHAVE).catch(() => null)) ?? null;
  if (usuario) {
    conferido = true;
    buscarNoServidor();
  } else {
    await buscarNoServidor();
  }
  return usuario;
}

export async function encerrarLocalmente() {
  esquecerCsrf();
  await definirUsuario(null);
}

/** Sem internet, falha: só o servidor apaga a sessão e o cookie. */
export async function sair() {
  try {
    await api.post("/auth/logout");
  } catch (erro) {
    if (erro.status !== 401) throw erro; // 401 = a sessão já não existia
  }
  await limparAparelho();
}

/** Apaga a conta no servidor e tudo dela neste aparelho. Senha errada chega como erro 401. */
export async function excluirConta(senha) {
  await api.post("/auth/excluir-conta", { senha });
  await limparAparelho();
}

/** Saiu de propósito: os treinos guardados saem junto. Se a sessão só expirou, eles ficam. */
async function limparAparelho() {
  await Promise.all([esquecer(usuario), esquecerRegistro(usuario), esquecerLembrete(usuario)]).catch(() => {});
  await encerrarLocalmente();
}
