import { definePlugin } from "@morphea/plugin-api";

/**
 * Exemplo de plugin (Plugins e temas: “Inserir data de hoje”).
 * Mostra os três registros mais comuns: uma configuração, um comando com
 * atalho e o uso do editor ativo. Usa só a API pública.
 */

export type DateFormat = "iso" | "br" | "long";

export function formatDate(date: Date, format: DateFormat): string {
  const d = String(date.getDate()).padStart(2, "0");
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const y = String(date.getFullYear());
  if (format === "br") return `${d}/${m}/${y}`;
  if (format === "long") {
    return new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "long", year: "numeric" }).format(date);
  }
  return `${y}-${m}-${d}`;
}

export function createTodayPlugin(now: () => Date = () => new Date()) {
  return definePlugin({
    manifest: {
      id: "today",
      name: "Data de hoje",
      version: "0.1.0",
      minApiVersion: "0.2.0",
      description: "Insere a data de hoje onde está o cursor.",
      author: "MORPHÈA",
    },
    activate(context) {
      context.registerSetting({
        id: "today.format",
        title: "Formato da data",
        schema: {
          type: "enum",
          default: "iso",
          options: ["iso", "br", "long"],
          optionLabels: { iso: "2026-12-20 (ISO)", br: "20/12/2026", long: "20 de dezembro de 2026" },
        },
      });
      context.registerCommand({
        id: "today.insert",
        title: "Inserir data de hoje",
        category: "Editar",
        icon: "calendar",
        keybinding: "Mod+Shift+D",
        isEnabled: (workspace) => workspace.activeEditor()?.instance.insertText !== undefined,
        run: (workspace) => {
          const editor = workspace.activeEditor();
          if (!editor?.instance.insertText) return;
          editor.instance.insertText(formatDate(now(), context.settings.get<DateFormat>("today.format")));
        },
      });
    },
  });
}

export default createTodayPlugin();
