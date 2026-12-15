// Guarda os arquivos do app e as ilustrações já vistas. Nunca outra resposta da API: dados da pessoa
// ficam no IndexedDB (js/banco.js).
// tests/test_front_arquivos.py confere a lista e a versão, e diz o que colocar aqui.
const VERSAO = "b773bc7a2c9b";
const ARQUIVOS = [
  "/",
  "/css/app.css",
  "/css/auth.css",
  "/css/base.css",
  "/css/exercicios.css",
  "/css/fichas.css",
  "/css/figuras.css",
  "/css/perfil.css",
  "/css/progresso.css",
  "/css/tokens.css",
  "/css/treino.css",
  "/fontes/red-hat-display-800.woff2",
  "/fontes/red-hat-text.woff2",
  "/img/icones.svg",
  "/img/pwa/apple-touch-icon.png",
  "/img/pwa/aviso-96.png",
  "/img/pwa/icone-192.png",
  "/img/pwa/icone-512.png",
  "/img/pwa/icone-mascara-512.png",
  "/img/pwa/icone.svg",
  "/js/api.js",
  "/js/app.js",
  "/js/avisos.js",
  "/js/banco.js",
  "/js/componentes/arrastar.js",
  "/js/componentes/contagem.js",
  "/js/componentes/corpo.js",
  "/js/componentes/figura.js",
  "/js/componentes/fogo.js",
  "/js/componentes/folha.js",
  "/js/componentes/grafico.js",
  "/js/componentes/menu.js",
  "/js/componentes/roda.js",
  "/js/componentes/rodape.js",
  "/js/componentes/semanas.js",
  "/js/config.js",
  "/js/dev.js",
  "/js/dom.js",
  "/js/figuras.js",
  "/js/formatos.js",
  "/js/instalar.js",
  "/js/lembrete.js",
  "/js/marca.js",
  "/js/rotas.js",
  "/js/sessao.js",
  "/js/telas/abertura.js",
  "/js/telas/auth-comum.js",
  "/js/telas/cadastro.js",
  "/js/telas/compartilhada.js",
  "/js/telas/esqueci-senha.js",
  "/js/telas/exercicios/exercicio.js",
  "/js/telas/exercicios/formulario.js",
  "/js/telas/exercicios.js",
  "/js/telas/fichas/comum.js",
  "/js/telas/fichas/ficha.js",
  "/js/telas/fichas/opcoes.js",
  "/js/telas/fichas.js",
  "/js/telas/login.js",
  "/js/telas/perfil/ajustes.js",
  "/js/telas/perfil/conta.js",
  "/js/telas/perfil/lembrete.js",
  "/js/telas/perfil.js",
  "/js/telas/progresso/comum.js",
  "/js/telas/progresso/evolucao.js",
  "/js/telas/progresso/treino.js",
  "/js/telas/progresso.js",
  "/js/telas/redefinir-senha.js",
  "/js/telas/treino/alcance.js",
  "/js/telas/treino/cardio.js",
  "/js/telas/treino/como-fazer.js",
  "/js/telas/treino/concluir.js",
  "/js/telas/treino/escolher.js",
  "/js/telas/treino/exercicio.js",
  "/js/telas/treino/lista.js",
  "/js/telas/treino/opcoes.js",
  "/js/telas/treino/registrar.js",
  "/js/telas/treino/serie.js",
  "/js/telas/treino.js",
  "/js/telas/verificar-email.js",
  "/js/tema.js",
  "/js/treino/alarme.js",
  "/js/treino/catalogo.js",
  "/js/treino/dados.js",
  "/js/treino/edicao.js",
  "/js/treino/fichas.js",
  "/js/treino/fila.js",
  "/js/treino/nomes.js",
  "/js/treino/progresso.js",
  "/js/treino/registro.js",
  "/js/treino/resumo.js",
  "/manifest.webmanifest",
];

const CACHE = `treino-${VERSAO}`;
const DESENVOLVIMENTO = self.location.hostname === "localhost";

// As ilustrações são iguais para todos e não têm dados de ninguém: a única exceção da API. O endereço
// tem a versão da imagem, então a guardada nunca fica velha. Cache à parte: continua entre as versões do app.
const CACHE_ILUSTRACOES = "treino-ilustracoes";
const ILUSTRACOES = DESENVOLVIMENTO ? "http://localhost:8001/ilustracoes/" : `${self.location.origin}/api/ilustracoes/`;

self.addEventListener("install", (evento) => {
  // cache: "reload" ignora o cache comum do navegador, que poderia ter um arquivo antigo.
  const pedidos = ARQUIVOS.map((arquivo) => new Request(arquivo, { cache: "reload" }));
  evento.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(pedidos)));
});

self.addEventListener("activate", (evento) => {
  evento.waitUntil(
    caches
      .keys()
      .then((nomes) => Promise.all(nomes.filter((nome) => ![CACHE, CACHE_ILUSTRACOES].includes(nome)).map((nome) => caches.delete(nome))))
      .then(() => self.clients.claim()),
  );
});

// A versão nova espera a pessoa tocar em "Atualizar" (js/instalar.js).
self.addEventListener("message", (evento) => {
  if (evento.data === "ativar") self.skipWaiting();
});

// O lembrete de treino, enviado pela API (back-end/utils/lembretes.py). O Safari cancela a permissão de quem recebe
// um aviso e não mostra nada: se o conteúdo vier estranho, aparece um texto geral.
self.addEventListener("push", (evento) => {
  let aviso = {};
  try {
    aviso = evento.data.json();
  } catch {
    // Segue com o texto geral.
  }
  evento.waitUntil(
    self.registration.showNotification(aviso.titulo ?? "Hora do treino", {
      body: aviso.texto ?? "Abra a Anilha para ver a ficha de hoje.",
      icon: "/img/pwa/icone-192.png",
      badge: "/img/pwa/aviso-96.png", // o desenho pequeno da barra do Android, só em branco
      tag: "lembrete", // o de hoje toma o lugar do de ontem, se ele ainda estiver lá
      lang: "pt-BR",
    }),
  );
});

// O app aberto só vem para a frente, na tela em que estava: pode haver um treino em andamento.
self.addEventListener("notificationclick", (evento) => {
  evento.notification.close();
  evento.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((janelas) => (janelas.length ? janelas[0].focus() : self.clients.openWindow("/"))),
  );
});

self.addEventListener("fetch", (evento) => {
  const { request: pedido } = evento;
  const { origin, pathname } = new URL(pedido.url);
  if (pedido.method === "GET" && pedido.url.startsWith(ILUSTRACOES)) return void evento.respondWith(ilustracao(evento));
  // O resto (API, outros sites) passa direto, sem o service worker tocar.
  if (pedido.method !== "GET" || origin !== self.location.origin || !ARQUIVOS.includes(pathname)) return;

  evento.respondWith(DESENVOLVIMENTO ? daRede(pathname) : doCache(pathname));
});

async function ilustracao(evento) {
  const { url } = evento.request;
  const cache = await caches.open(CACHE_ILUSTRACOES);
  const guardada = await cache.match(url);
  if (guardada) return guardada;
  // Sem cookie, que a rota não usa, e sem o cache comum do navegador, que guardaria a mesma imagem outra vez.
  const resposta = await fetch(url, { mode: "cors", credentials: "omit", cache: "no-store" });
  // Aparelho sem espaço: a imagem aparece do mesmo jeito, só não fica guardada.
  if (resposta.ok) evento.waitUntil(cache.put(url, resposta.clone()).catch(() => {}));
  return resposta;
}

// No aparelho: abre do cache, sem esperar a rede da academia.
async function doCache(caminho) {
  const cache = await caches.open(CACHE);
  return (await cache.match(caminho)) ?? fetch(caminho);
}

// Programando: sempre o arquivo mais novo; o cache só entra sem conexão.
async function daRede(caminho) {
  try {
    return await fetch(caminho, { cache: "no-cache" });
  } catch {
    return (await (await caches.open(CACHE)).match(caminho)) ?? Response.error();
  }
}
