// Script comum (não é módulo): roda antes da primeira pintura, para a tela não piscar
// no tema errado. O resto do app usa window.tema. Cuida também da escolha das animações.
(() => {
  const CHAVE = "tema";
  const CHAVE_ANIMACOES = "animacoes"; // decisão do produto: todas para todos, sem seguir o "reduzir animações" do aparelho
  const OPCOES = ["auto", "claro", "escuro"];
  const CAMPO = "#1d3fd1";
  const FUNDO = { claro: "#ffffff", escuro: "#0c1233" };
  const sistemaEscuro = matchMedia("(prefers-color-scheme: dark)");
  let topoCobalto = true;

  /** A primeira opção é o padrão. */
  function ler(chave, opcoes) {
    try {
      const salvo = localStorage.getItem(chave);
      return opcoes.includes(salvo) ? salvo : opcoes[0];
    } catch {
      return opcoes[0];
    }
  }

  function gravar(chave, valor) {
    try {
      localStorage.setItem(chave, valor);
    } catch {
      // Sem armazenamento (navegação privada): a escolha não é lembrada.
    }
    aplicar();
  }

  const escolhido = () => ler(CHAVE, OPCOES);
  const animacoes = () => ler(CHAVE_ANIMACOES, ["completas", "reduzidas"]);

  function aplicar() {
    const escolha = escolhido();
    const tema = escolha === "auto" ? (sistemaEscuro.matches ? "escuro" : "claro") : escolha;
    document.documentElement.dataset.tema = tema;
    document.documentElement.toggleAttribute("data-calmo", animacoes() === "reduzidas");
    // A barra de status do celular acompanha o que está no topo da tela.
    document.querySelector('meta[name="theme-color"]').content = topoCobalto ? CAMPO : FUNDO[tema];
  }

  sistemaEscuro.addEventListener("change", aplicar);
  addEventListener("storage", aplicar); // outra aba mudou a escolha
  aplicar();

  window.tema = {
    escolhido,
    escolher: (opcao) => gravar(CHAVE, opcao),
    animacoes,
    escolherAnimacoes: (opcao) => gravar(CHAVE_ANIMACOES, opcao),
    definirTopo(cobalto) {
      topoCobalto = cobalto;
      aplicar();
    },
  };
})();
