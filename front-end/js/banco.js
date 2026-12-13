// Dados guardados no aparelho (IndexedDB) para o app abrir sem internet.
// O service worker nunca guarda respostas da API: quem grava dados da pessoa é só este módulo.
const NOME = "treino";
const VERSAO = 1;
const APARELHO = "aparelho"; // chave e valor: o que é deste aparelho, como a pessoa logada

let conexao = null;

function abrir() {
  conexao ??= new Promise((resolver, rejeitar) => {
    const pedido = indexedDB.open(NOME, VERSAO);
    pedido.onupgradeneeded = () => pedido.result.createObjectStore(APARELHO);
    pedido.onsuccess = () => {
      // Outra aba com uma versão mais nova do banco: solta a conexão para não travá-la.
      pedido.result.onversionchange = () => {
        pedido.result.close();
        conexao = null;
      };
      resolver(pedido.result);
    };
    pedido.onerror = () => {
      conexao = null;
      rejeitar(pedido.error);
    };
  });
  return conexao;
}

async function executar(modo, acao) {
  const banco = await abrir();
  return new Promise((resolver, rejeitar) => {
    const transacao = banco.transaction(APARELHO, modo);
    const pedido = acao(transacao.objectStore(APARELHO));
    transacao.oncomplete = () => resolver(pedido.result);
    transacao.onabort = () => rejeitar(transacao.error);
  });
}

export const ler = (chave) => executar("readonly", (loja) => loja.get(chave));
export const gravar = (chave, valor) => executar("readwrite", (loja) => loja.put(valor, chave));
export const apagar = (chave) => executar("readwrite", (loja) => loja.delete(chave));
