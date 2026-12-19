import { definePlugin, type EditorContext, type EditorInstance, type Y } from "@morphea/plugin-api";
import { applyTextChange, BINDING_ORIGIN, transformIndex } from "./binding";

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
    height: "100%",
    resize: "none",
    border: "0",
    outline: "none",
    margin: "0",
    // Linha confortável de ler, centralizada, como no Obsidian.
    padding: "var(--mo-space-8) max(var(--mo-space-6), calc((100% - 46rem) / 2))",
    background: "var(--mo-bg-editor)",
    color: "var(--mo-text)",
    caretColor: "var(--mo-accent)",
    fontFamily: "var(--mo-font-text)",
    fontSize: "var(--mo-font-size-text)",
    lineHeight: "var(--mo-line-height-text)",
    tabSize: "4",
  } satisfies Partial<CSSStyleDeclaration>);
  container.appendChild(area);

  let shown = area.value;
  const onInput = () => {
    applyTextChange(text, shown, area.value);
    shown = area.value;
  };
  // Mudança que não veio desta tela (outra aba, outro computador): atualiza mantendo o cursor.
  const onRemote = (event: Y.YTextEvent, transaction: Y.Transaction) => {
    if (transaction.origin === BINDING_ORIGIN && shown === text.toString()) return;
    const delta = event.delta as { insert?: unknown; delete?: number; retain?: number }[];
    const start = transformIndex(area.selectionStart, delta);
    const end = transformIndex(area.selectionEnd, delta);
    shown = text.toString();
    area.value = shown;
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

  return {
    focus: () => area.focus(),
    insertText: (value: string) => {
      if (area.readOnly) return;
      area.focus();
      area.setRangeText(value, area.selectionStart, area.selectionEnd, "end");
      onInput();
    },
    dispose: () => {
      text.unobserve(onRemote);
      area.removeEventListener("input", onInput);
      area.removeEventListener("keydown", onKeyDown);
      area.removeEventListener("focus", onFocus);
      area.remove();
    },
  };
}

export default definePlugin({
  manifest: {
    id: "text",
    name: "Nota",
    version: "0.1.0",
    minApiVersion: "0.2.0",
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
      exporter: {
        extension: "txt",
        mimeType: "text/plain;charset=utf-8",
        run: (doc) => doc.getText(TEXT_KEY).toString(),
      },
      index: (doc) => ({ text: doc.getText(TEXT_KEY).toString() }),
    });
  },
});
