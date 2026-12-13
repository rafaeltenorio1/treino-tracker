export const NOME_DO_APP = "Anilha";

// Programando no próprio computador. No ar, o endereço nunca é localhost.
export const DESENVOLVIMENTO = location.hostname === "localhost";

// Único lugar com o endereço da API. Em produção, o Caddy serve a API em /api no mesmo domínio.
export const API_URL = DESENVOLVIMENTO ? "http://localhost:8001" : "/api";

// Sinal ruim de academia: depois disto, a requisição conta como falha de conexão.
export const TEMPO_LIMITE_MS = 15_000;
