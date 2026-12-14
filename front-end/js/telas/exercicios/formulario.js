// Criar ou editar um exercício da própria pessoa. Só nome, músculo e tipo são obrigatórios.
import { avisar } from "../../avisos.js";
import { el, icone, mensagem, ocupar } from "../../dom.js";
import { criarExercicio, editarExercicio } from "../../treino/catalogo.js";
import { EQUIPAMENTOS, GRUPOS, MUSCULOS } from "../../treino/nomes.js";
import { caixaDeErro, campo } from "../auth-comum.js";

// Os mesmos limites do servidor.
const MAXIMO_PRINCIPAIS = 5;
const MAXIMO_AJUDAM = 8;
const TIPOS = { carga_repeticoes: "Peso e reps", repeticoes: "Só reps", tempo: "Tempo" };

const maiuscula = (texto) => texto[0].toUpperCase() + texto.slice(1);

/** Botões que ligam e desligam. opcoes: [[valor, texto]]. */
const pilulas = (nome, rotulo, opcoes, ligado, aoTocar) =>
  el(
    "div",
    { class: "pilulas", role: "group", "aria-label": rotulo },
    opcoes.map(([valor, texto]) => el("button", { type: "button", "data-chave": `${nome}-${valor}`, "aria-pressed": String(ligado(valor)), texto, onclick: () => aoTocar(valor) })),
  );

/** exercicio: o que está sendo editado. nome: já vem preenchido (o que a pessoa buscou). */
export function vistaFormulario(contexto, { exercicio, nome: sugerido = "" }) {
  const dela = (principal) => new Set(exercicio?.musculos.filter((m) => m.principal === principal).map((m) => m.musculo));
  const principais = dela(true);
  const ajudam = dela(false);
  let tipo = exercicio?.tipo ?? "carga_repeticoes";
  let equipamento = exercicio?.equipamento ?? null;
  let expandido = Boolean(exercicio);

  const nome = campo({ id: "nome-exercicio", rotulo: "Nome", maxlength: 100, autocomplete: "off", enterkeyhint: "done", placeholder: "Ex.: Remada na máquina nova…", "data-chave": "nome", conferir: (texto) => (texto.trim() ? "" : "Dê um nome para o exercício.") });
  nome.entrada.value = exercicio?.nome ?? sugerido.slice(0, 100);
  const erro = caixaDeErro();
  const semMusculo = el("p", { class: "campo-erro", role: "alert" });

  return (folha) => {
    /** Liga ou desliga um valor do conjunto, respeitando o limite, e redesenha. */
    function alternar(conjunto, valor, maximo) {
      if (conjunto.has(valor)) conjunto.delete(valor);
      else if (conjunto.size >= maximo) return avisar(`Escolha no máximo ${maximo} músculos.`);
      else conjunto.add(valor);
      if (conjunto === principais) ajudam.delete(valor); // principal e ajudante ao mesmo tempo não existe
      semMusculo.textContent = "";
      folha.redesenhar();
    }
    const doGrupo = (i) => GRUPOS[i].musculos.filter((musculo) => principais.has(musculo));
    function alternarGrupo(i) {
      const ligados = doGrupo(i);
      if (!ligados.length) return alternar(principais, GRUPOS[i].musculos[0], MAXIMO_PRINCIPAIS);
      for (const musculo of ligados) principais.delete(musculo);
      folha.redesenhar();
    }

    async function salvar(evento) {
      evento.preventDefault();
      if (botao.disabled) return;
      mensagem(erro, "");
      const comNome = nome.valido();
      semMusculo.textContent = principais.size ? "" : "Escolha pelo menos um músculo.";
      if (!comNome) return nome.entrada.focus();
      if (!principais.size) return semMusculo.previousElementSibling.querySelector("button").focus();
      const valores = { nome: nome.entrada.value.trim(), equipamento, musculos_principais: [...principais], musculos_secundarios: [...ajudam] };
      const liberar = ocupar(botao, exercicio ? "Salvando…" : "Criando…");
      try {
        if (exercicio) {
          await editarExercicio(contexto.usuario, exercicio.id_exercicio, valores);
          folha.voltar(() => contexto.mudou());
        } else {
          const { id_exercicio } = await criarExercicio(contexto.usuario, { ...valores, tipo });
          folha.fechar(() => contexto.mudou({ abrir: id_exercicio }));
        }
      } catch (falha) {
        if (!("status" in falha)) throw falha;
        mensagem(erro, falha.message);
        erro.scrollIntoView({ block: "nearest" });
        liberar();
      }
    }

    const botao = el("button", { type: "submit", form: "form-exercicio", class: "btn btn-acao", texto: exercicio ? "Salvar" : "Criar exercício" });
    const abertos = GRUPOS.filter((grupo, i) => grupo.musculos.length > 1 && doGrupo(i).length);
    const extras = el(
      "div",
      { class: "form-ficha", id: "extras-exercicio" },
      el("div", {}, el("p", { class: "rotulo", "aria-hidden": "true", texto: "Equipamento" }), pilulas("equipamento", "Equipamento", Object.entries(EQUIPAMENTOS), (valor) => valor === equipamento, (valor) => ((equipamento = valor === equipamento ? null : valor), folha.redesenhar()))),
      el(
        "div",
        {},
        el("p", { class: "rotulo", "aria-hidden": "true", texto: "Músculos que ajudam" }),
        pilulas("ajuda", "Músculos que ajudam", Object.entries(MUSCULOS).filter(([musculo]) => !principais.has(musculo)).map(([musculo, texto]) => [musculo, maiuscula(texto)]), (musculo) => ajudam.has(musculo), (musculo) => alternar(ajudam, musculo, MAXIMO_AJUDAM)),
      ),
    );
    extras.hidden = !expandido;

    return {
      titulo: exercicio ? "Editar exercício" : "Criar exercício",
      centro: true,
      corpo: el(
        "form",
        { id: "form-exercicio", class: "form-ficha", novalidate: true, onsubmit: salvar },
        erro,
        nome.bloco,
        el(
          "div",
          {},
          el("p", { class: "rotulo", "aria-hidden": "true", texto: "Músculo principal" }),
          el(
            "div",
            { class: "partes-do-grupo" },
            pilulas("grupo", "Músculo principal", GRUPOS.map((grupo, i) => [i, grupo.nome]), (i) => doGrupo(i).length > 0, alternarGrupo),
            abertos.map((grupo) => el("div", { class: "detalhe-grupo" }, el("p", { "aria-hidden": "true", texto: `${grupo.nome}, qual parte?` }), pilulas("parte", `${grupo.nome}, qual parte`, grupo.musculos.map((musculo) => [musculo, maiuscula(MUSCULOS[musculo])]), (musculo) => principais.has(musculo), (musculo) => alternar(principais, musculo, MAXIMO_PRINCIPAIS)))),
          ),
          semMusculo,
        ),
        !exercicio &&
          el(
            "div",
            { class: "em-tres" },
            el("p", { class: "rotulo", "aria-hidden": "true", texto: "O que você registra" }),
            pilulas("tipo", "O que você registra", Object.entries(TIPOS), (valor) => valor === tipo, (valor) => ((tipo = valor), folha.redesenhar())),
            el("p", { class: "campo-ajuda", texto: "Não dá para mudar depois." }),
          ),
        el("button", { type: "button", class: "mais-campos", "data-chave": "extras", "aria-expanded": String(expandido), "aria-controls": "extras-exercicio", onclick: () => ((expandido = !expandido), folha.redesenhar()) }, "Equipamento e músculos que ajudam", icone("seta-baixo")),
        extras,
      ),
      pe: botao,
    };
  };
}
