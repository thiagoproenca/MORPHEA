import { definePlugin, type EditorContext, type EditorInstance, type EmbedContext, type Y } from "@morphea/plugin-api";
import { applyTextChange, BINDING_ORIGIN, transformIndex } from "./binding";
import { attachLinkUi, caretPoint } from "./link-ui";
import { findLinks, headingRenameEdits, renameEdits, textHeadings, textSection, textTags } from "./links";

/** Nome do `Y.Text` com o conteúdo, dentro do `Y.Doc` do documento. */
export const TEXT_KEY = "text";

/**
 * Tipo de documento "Nota" (id interno `text`, ADR-026): texto puro, sem
 * formatação. Nasceu no M0 como "Texto"; só o nome exibido mudou.
 * Serve para testar o caminho inteiro (árvore, abas, salvamento, plugins)
 * antes da Nota com blocos, no M1. Continua útil depois, como no Obsidian
 * os arquivos .txt. Usa só a API pública e estilos por tokens (--mo-*).
 */
export function mountTextEditor(container: HTMLElement, context: EditorContext): EditorInstance {
  const text = context.doc.getText(TEXT_KEY);
  const area = container.ownerDocument.createElement("textarea");
  area.value = text.toString();
  area.readOnly = context.readOnly;
  area.spellcheck = true;
  area.setAttribute("aria-label", context.node.name);
  area.placeholder = context.readOnly ? "" : "Comece a escrever…";
  Object.assign(area.style, {
    display: "block",
    boxSizing: "border-box",
    width: "100%",
    // Cresce com o texto e preenche o espaço; quem rola é o documento (ADR-038).
    flex: "1 0 auto",
    overflow: "hidden",
    resize: "none",
    border: "0",
    outline: "none",
    margin: "0",
    // Linha confortável de ler, centralizada, como no Obsidian.
    padding: "var(--mo-space-3) max(var(--mo-space-6), calc((100% - var(--mo-doc-width, 46rem)) / 2)) var(--mo-space-8)",
    background: "var(--mo-bg-editor)",
    color: "var(--mo-text)",
    caretColor: "var(--mo-accent)",
    fontFamily: "var(--mo-doc-font, var(--mo-font-text))",
    fontSize: "var(--mo-doc-font-size, var(--mo-font-size-text))",
    lineHeight: "var(--mo-line-height-text)",
    tabSize: "4",
  } satisfies Partial<CSSStyleDeclaration>);
  // O invólucro posiciona a etiqueta do link e o menu `[[` sobre a caixa de texto.
  const wrapper = container.ownerDocument.createElement("div");
  Object.assign(wrapper.style, { position: "relative", display: "flex", flexDirection: "column", flex: "1 0 auto" });
  wrapper.appendChild(area);
  container.appendChild(wrapper);

  // Altura do texto: medir pede encolher a caixa um instante, e a rolagem do
  // documento volta para onde estava.
  const fit = () => {
    const scroller = scrollParent(wrapper);
    const top = scroller?.scrollTop ?? 0;
    area.style.height = "0px";
    area.style.height = `${area.scrollHeight}px`;
    if (scroller) scroller.scrollTop = top;
  };
  // A largura muda a quebra de linha, e com ela a altura.
  const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => fit());
  resize?.observe(wrapper);
  fit();

  let shown = area.value;
  const onInput = () => {
    applyTextChange(text, shown, area.value);
    shown = area.value;
    fit();
  };
  // Mudança que não veio desta tela (outra aba, outro computador): atualiza mantendo o cursor.
  const onRemote = (event: Y.YTextEvent, transaction: Y.Transaction) => {
    if (transaction.origin === BINDING_ORIGIN && shown === text.toString()) return;
    const delta = event.delta as { insert?: unknown; delete?: number; retain?: number }[];
    const start = transformIndex(area.selectionStart, delta);
    const end = transformIndex(area.selectionEnd, delta);
    shown = text.toString();
    area.value = shown;
    fit();
    if (container.ownerDocument.activeElement === area) area.setSelectionRange(start, end);
  };
  // Tab insere tabulação em vez de sair do campo; Esc devolve o Tab à navegação.
  let trapTab = true;
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") trapTab = false;
    if (event.key !== "Tab" || !trapTab || event.ctrlKey || event.metaKey || event.altKey || area.readOnly) return;
    event.preventDefault();
    area.setRangeText("\t", area.selectionStart, area.selectionEnd, "end");
    onInput();
  };
  const onFocus = () => {
    trapTab = true;
  };
  area.addEventListener("input", onInput);
  area.addEventListener("keydown", onKeyDown);
  area.addEventListener("focus", onFocus);
  text.observe(onRemote);
  const detachLinks = attachLinkUi(area, wrapper, context);
  // O nome do documento muda pelo título ou pelo Explorador: o rótulo acompanha.
  const stopLabel = context.workspace.onDocumentsChange?.(() => {
    const name = context.workspace.documents?.().find((d) => d.id === context.node.id)?.name;
    if (name) area.setAttribute("aria-label", name);
  });

  return {
    focus: () => area.focus(),
    // `[[Nota#Título]]`: cursor no fim da linha do título e ela no topo da tela.
    reveal: (heading: string) => {
      const wanted = foldTitle(heading);
      const found = textHeadings(area.value).find((h) => foldTitle(h.text) === wanted);
      if (!found) return false;
      area.focus();
      area.setSelectionRange(found.end, found.end);
      const scroller = scrollParent(wrapper);
      if (scroller) {
        const caret = caretPoint(area, found.end);
        const top = area.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
        scroller.scrollTop = Math.max(0, top + caret.top - 16);
      }
      return true;
    },
    insertText: (value: string) => {
      if (area.readOnly) return;
      area.focus();
      area.setRangeText(value, area.selectionStart, area.selectionEnd, "end");
      onInput();
    },
    dispose: () => {
      resize?.disconnect();
      stopLabel?.();
      text.unobserve(onRemote);
      area.removeEventListener("input", onInput);
      area.removeEventListener("keydown", onKeyDown);
      area.removeEventListener("focus", onFocus);
      detachLinks();
      wrapper.remove();
    },
  };
}

/** O elemento que rola acima da caixa de texto, se houver. */
function scrollParent(element: HTMLElement): HTMLElement | null {
  const view = element.ownerDocument.defaultView;
  for (let el = element.parentElement; el; el = el.parentElement) {
    const overflow = view?.getComputedStyle(el).overflowY;
    if (overflow === "auto" || overflow === "scroll") return el;
  }
  return null;
}

/** `[[de]]` vira `[[para]]` no texto, numa só transação. Retorna quantos mudaram. */
export function renameTextLinks(text: Y.Text, from: string, to: string): number {
  return applyEdits(text, renameEdits(text.toString(), from, to));
}

function applyEdits(text: Y.Text, edits: readonly { start: number; end: number; insert: string }[]): number {
  if (edits.length === 0) return 0;
  const apply = () => {
    for (const e of edits) {
      text.delete(e.start, e.end - e.start);
      text.insert(e.start, e.insert);
    }
  };
  if (text.doc) text.doc.transact(apply);
  else apply();
  return edits.length;
}

export default definePlugin({
  manifest: {
    id: "text",
    name: "Nota",
    version: "0.1.0",
    minApiVersion: "0.2.11",
    description: "Notas de texto puro, sem formatação, como os .txt do Obsidian.",
    author: "MORPHÈA",
  },
  activate(context) {
    context.registerDocumentType({
      id: "text",
      title: "Nota",
      icon: "notepad-text",
      createLabel: "Nova nota",
      mount: mountTextEditor,
      embed: mountTextEmbed,
      exporter: {
        // .md com o texto igual: abre no Obsidian, com os [[links]] (ADR-037).
        extension: "md",
        mimeType: "text/markdown;charset=utf-8",
        run: (doc) => doc.getText(TEXT_KEY).toString(),
      },
      index: (doc) => {
        const value = doc.getText(TEXT_KEY).toString();
        // Na Nota o link vale pelo nome: `[[Nome]]` não guarda ID (ADR-028).
        return {
          text: value,
          headings: textHeadings(value).map((h) => h.text),
          // `[[#Título]]` é desta Nota: não é link para outro documento.
          links: findLinks(value)
            .filter((l) => l.name !== "")
            .map((l) => ({ name: l.name, ...(l.heading ? { heading: l.heading } : {}) })),
          tags: textTags(value),
        };
      },
      renameLinks: (doc, { from, to }) => renameTextLinks(doc.getText(TEXT_KEY), from, to),
      // Os títulos da Nota não têm identidade (são linhas `# `): só os links dela para títulos de outros mudam.
      renameHeadingLinks: (doc, rename) => {
        const text = doc.getText(TEXT_KEY);
        return applyEdits(text, headingRenameEdits(text.toString(), rename));
      },
    });
  },
});

/** Sem acento e sem maiúsculas, para achar o título de `[[Nota#Título]]`. */
function foldTitle(text: string): string {
  return text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("pt-BR").trim();
}

/**
 * Nota embutida numa Página (`![[Nota]]`, ADR-041): o texto, ou só a seção do
 * título, só para leitura e acompanhando as edições.
 */
export function mountTextEmbed(container: HTMLElement, context: EmbedContext): EditorInstance {
  const text = context.doc.getText(TEXT_KEY);
  const box = container.ownerDocument.createElement("div");
  box.className = "mo-text-embed";
  Object.assign(box.style, {
    whiteSpace: "pre-wrap",
    overflowWrap: "anywhere",
    fontFamily: "var(--mo-doc-font, var(--mo-font-text))",
    fontSize: "var(--mo-doc-font-size, var(--mo-font-size-text))",
    lineHeight: "1.6",
    color: "var(--mo-text)",
  });
  container.append(box);
  const render = () => {
    const section = textSection(text.toString(), context.heading, foldTitle);
    box.textContent = section ?? `Não há o título “${context.heading}” nesta nota.`;
    box.style.color = section === null ? "var(--mo-text-faint)" : "var(--mo-text)";
  };
  render();
  text.observe(render);
  return {
    dispose: () => {
      text.unobserve(render);
      box.remove();
    },
  };
}
