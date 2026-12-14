// Lista para escolher um exercício: os parecidos (substituir) ou a busca no catálogo (adicionar).
import { api } from "../../api.js";
import { miniatura } from "../../componentes/figura.js";
import { el, icone } from "../../dom.js";
import { lista as juntar } from "../../formatos.js";
import { MUSCULOS } from "../../treino/nomes.js";

const ESPERA_DA_BUSCA = 250;
const LIMITE = 50;

/** Os músculos principais: "Glúteos e quadríceps". */
export function musculos(exercicio) {
  const texto = juntar(exercicio.musculos.filter((m) => m.principal).map((m) => MUSCULOS[m.musculo]));
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

/** rota: lista fixa. somente: slugs que aparecem, nesta ordem. simbolo: ícone no fim da linha. trocando: o exercício que sai, mostrado no alto. busca: mostra o campo e o filtro por músculo. semRede({ busca, musculo }): a lista do aparelho, se faltar internet. fora: ids que não aparecem. */
export function vistaEscolher({ titulo, trocando, rota, somente, simbolo = "mais", busca = false, fora, semRede, aoEscolher }) {
  return (folha) => {
    const lista = el("ul", { class: "lista-exercicios separada" });
    const recado = el("p", { class: "suave recado", role: "status" });
    const campo = el("input", { class: "entrada", type: "search", id: "busca", name: "busca", autocomplete: "off", spellcheck: "false", enterkeyhint: "search", placeholder: "Buscar…" });
    const musculo = el("select", { class: "entrada", id: "musculo", name: "musculo" }, el("option", { value: "", texto: "Músculo" }), Object.entries(MUSCULOS).map(([valor, texto]) => el("option", { value: valor, texto: texto[0].toUpperCase() + texto.slice(1) })));
    let pedido = 0;
    let espera = null;

    const endereco = () => {
      if (rota) return rota;
      const consulta = new URLSearchParams({ limit: LIMITE });
      if (campo.value.trim()) consulta.set("busca", campo.value.trim());
      if (musculo.value) consulta.set("musculo", musculo.value);
      return `/exercicios?${consulta}`;
    };

    async function pedir() {
      try {
        return await api.get(endereco());
      } catch (erro) {
        const locais = erro.semConexao && semRede?.({ busca: campo.value, musculo: musculo.value });
        if (locais?.length) return locais;
        throw erro;
      }
    }

    async function carregar() {
      const meu = ++pedido;
      if (!lista.children.length) recado.textContent = "Carregando…";
      try {
        let exercicios = (await pedir()).filter((exercicio) => !fora.has(exercicio.id_exercicio));
        if (somente) exercicios = somente.map((slug) => exercicios.find((exercicio) => exercicio.slug === slug)).filter(Boolean);
        if (meu !== pedido) return; // chegou depois de uma busca mais nova
        recado.textContent = exercicios.length ? "" : busca ? "Nenhum exercício encontrado. Tente outro nome ou músculo." : "Não há outro exercício parecido no catálogo.";
        lista.replaceChildren(
          ...exercicios.map((exercicio) =>
            el(
              "li",
              {},
              el(
                "button",
                { type: "button", class: "lista-abre", onclick: () => aoEscolher(exercicio, folha) },
                miniatura(exercicio),
                el("span", { class: "lista-texto" }, el("strong", { texto: exercicio.nome }), el("small", { texto: musculos(exercicio) })),
                icone(trocando ? "trocar" : simbolo),
              ),
            ),
          ),
        );
        lista.closest(".folha-corpo")?.scrollTo(0, 0);
      } catch (erro) {
        if (!("status" in erro)) throw erro;
        if (meu !== pedido) return;
        lista.replaceChildren();
        recado.replaceChildren(erro.semConexao ? "Sem internet. A lista de exercícios precisa de conexão." : erro.message, el("button", { type: "button", class: "btn", texto: "Tentar de novo", onclick: carregar }));
      }
    }
    campo.addEventListener("input", () => {
      clearTimeout(espera);
      espera = setTimeout(carregar, ESPERA_DA_BUSCA);
    });
    musculo.addEventListener("change", carregar);
    carregar();

    return {
      titulo,
      centro: true,
      classe: "alta",
      antes: busca && el("div", { class: "filtros" }, el("label", { class: "sr", for: "busca", texto: "Buscar exercício" }), campo, el("label", { class: "sr", for: "musculo", texto: "Músculo" }), musculo),
      corpo: [
        trocando && el("div", { class: "trocando" }, miniatura(trocando), el("strong", { texto: trocando.nome }), el("span", { texto: musculos(trocando) })),
        trocando && el("h3", { texto: "Recomendados" }),
        recado,
        lista,
      ],
      aoSair: () => {
        clearTimeout(espera);
        pedido += 1;
      },
    };
  };
}
