// Mudar a ordem de uma lista arrastando. Pela alça, na hora; no resto da linha, segurando o
// dedo (ou puxando com o mouse). Perto da borda, a lista rola sozinha.
const SEGURAR_MS = 320;
const FOLGA = 7; // px: menos que isso ainda é um toque
const BORDA = 64;

/**
 * lista: o <ul>, dentro de um .rolagem.
 * fim(): limite de baixo visível, em px da janela.
 * aoSoltar(de, para): só quando a posição mudou.
 */
export function tornarArrastavel(lista, { fim, aoSoltar }) {
  let g = null;
  let rolagem = null;

  function pegar() {
    rolagem = lista.closest(".rolagem");
    const linhas = [...lista.children];
    const i = linhas.indexOf(g.linha);
    Object.assign(g, { ativo: true, linhas, i, para: i, topo: rolagem.scrollTop, centros: linhas.map((l) => l.offsetTop + l.offsetHeight / 2), altura: g.linha.offsetHeight });
    lista.classList.add("arrastando");
    g.linha.classList.add("na-mao");
    navigator.vibrate?.(15);
    const maximo = rolagem.scrollHeight - rolagem.clientHeight;
    const rolar = () => {
      if (!g?.ativo) return;
      const cima = rolagem.getBoundingClientRect().top + BORDA;
      const baixo = fim() - BORDA;
      const passo = g.y > baixo ? Math.min(10, (g.y - baixo) / 7) : g.y < cima ? Math.max(-10, (g.y - cima) / 7) : 0;
      if (passo) {
        rolagem.scrollTop = Math.max(0, Math.min(maximo, rolagem.scrollTop + passo));
        levar();
      }
      requestAnimationFrame(rolar);
    };
    requestAnimationFrame(rolar);
  }

  function levar() {
    const { linhas, i, centros, altura } = g;
    const livre = g.y - g.y0 + rolagem.scrollTop - g.topo;
    const anda = Math.max(centros[0] - centros[i], Math.min(centros.at(-1) - centros[i], livre));
    g.linha.style.transform = `translateY(${anda}px)`;
    const centro = centros[i] + anda;
    g.para = i;
    linhas.forEach((linha, n) => {
      if (n === i) return;
      const desce = n < i && centro < centros[n] + altura / 2;
      const sobe = n > i && centro > centros[n] - altura / 2;
      if (desce) g.para = Math.min(g.para, n);
      if (sobe) g.para = Math.max(g.para, n);
      linha.style.transform = desce ? `translateY(${altura}px)` : sobe ? `translateY(${-altura}px)` : "";
    });
  }

  function largar(aplicar) {
    if (!g) return;
    const { ativo, linhas, i, para, espera } = g;
    clearTimeout(espera);
    g = null;
    if (!ativo) return;
    lista.classList.remove("arrastando");
    for (const linha of linhas) {
      linha.classList.remove("na-mao");
      linha.style.transform = "";
    }
    // O toque que soltou não pode abrir o exercício.
    const engolir = (evento) => (evento.stopPropagation(), evento.preventDefault());
    lista.addEventListener("click", engolir, { capture: true, once: true });
    setTimeout(() => lista.removeEventListener("click", engolir, { capture: true }), 80);
    if (aplicar && para !== i) aoSoltar(i, para);
  }

  lista.addEventListener("pointerdown", (evento) => {
    const linha = evento.target.closest("li");
    if (!linha || evento.button !== 0 || g || evento.target.closest(".tres-pontos")) return;
    const mouse = evento.pointerType === "mouse";
    g = { linha, id: evento.pointerId, x0: evento.clientX, y0: evento.clientY, y: evento.clientY, mouse, ativo: false };
    if (evento.target.closest(".alca")) {
      evento.preventDefault();
      pegar();
    } else if (!mouse) g.espera = setTimeout(() => g && pegar(), SEGURAR_MS);
  });
  const controle = new AbortController();
  const ouvir = (tipo, funcao, opcoes) =>
    addEventListener(tipo, (evento) => (lista.isConnected ? funcao(evento) : controle.abort()), { signal: controle.signal, ...opcoes });
  ouvir("pointermove", (evento) => {
    if (!g || evento.pointerId !== g.id) return;
    g.y = evento.clientY;
    if (!g.ativo) {
      if (Math.hypot(evento.clientX - g.x0, g.y - g.y0) <= FOLGA) return;
      if (!g.mouse) return void (clearTimeout(g.espera), (g = null)); // mexeu antes do tempo: está rolando
      pegar();
    }
    levar();
  });
  ouvir("pointerup", (evento) => g?.id === evento.pointerId && largar(true));
  ouvir("pointercancel", (evento) => g?.id === evento.pointerId && largar(false));
  // Arrastando, o dedo move a linha, não a página.
  ouvir("touchmove", (evento) => g?.ativo && evento.preventDefault(), { passive: false });
  lista.addEventListener("contextmenu", (evento) => evento.preventDefault());
  lista.addEventListener("dragstart", (evento) => evento.preventDefault());
}
