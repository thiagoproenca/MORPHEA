/**
 * Atalhos de teclado (Interface > Comportamentos: "toda ação tem comando com
 * nome e atalho editável").
 *
 * Forma canônica: modificadores em ordem fixa e depois a tecla, separados por "+".
 * "Mod" é Cmd no Mac e Ctrl nos outros sistemas, então um atalho só serve para os dois.
 * Exemplos: "Mod+Shift+P", "Mod+\\", "Alt+ArrowUp", "F2".
 */

const MODIFIERS = ["Mod", "Ctrl", "Alt", "Shift"] as const;
type Modifier = (typeof MODIFIERS)[number];

const ALIASES: Record<string, Modifier> = {
  mod: "Mod",
  cmd: "Mod",
  meta: "Mod",
  ctrl: "Ctrl",
  control: "Ctrl",
  alt: "Alt",
  option: "Alt",
  shift: "Shift",
};

const NAMED_KEYS = new Map(
  [
    "Enter", "Escape", "Tab", "Backspace", "Delete", "Space", "Home", "End", "PageUp", "PageDown",
    "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Insert",
    ...Array.from({ length: 12 }, (_, i) => `F${i + 1}`),
  ].map((k) => [k.toLowerCase(), k]),
);

/** Atalho na forma canônica, ou `null` se não for válido. */
export function normalizeKeybinding(input: string): string | null {
  const parts = input.trim() === "+" ? ["+"] : input.split(/\+(?!$)/).map((p) => p.trim());
  if (parts.length === 0 || parts.some((p) => p === "")) return null;
  const key = parts.pop() as string;
  const mods = new Set<Modifier>();
  for (const part of parts) {
    const mod = ALIASES[part.toLowerCase()];
    if (!mod || mods.has(mod)) return null;
    mods.add(mod);
  }
  const normalizedKey = normalizeKey(key);
  if (!normalizedKey) return null;
  return [...MODIFIERS.filter((m) => mods.has(m)), normalizedKey].join("+");
}

function normalizeKey(key: string): string | null {
  if (key.length === 1) return key === " " ? "Space" : key.toUpperCase();
  return NAMED_KEYS.get(key.toLowerCase()) ?? null;
}

/** Dados mínimos de um KeyboardEvent, para não depender do DOM nos testes. */
export interface KeyPress {
  readonly key: string;
  readonly code?: string;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly altKey: boolean;
  readonly shiftKey: boolean;
}

/** Atalho canônico de uma tecla pressionada; `null` para teclas só de modificador. */
export function keybindingFromEvent(event: KeyPress, isMac: boolean): string | null {
  if (["Control", "Meta", "Alt", "Shift"].includes(event.key)) return null;
  const mods: Modifier[] = [];
  if (isMac ? event.metaKey : event.ctrlKey) mods.push("Mod");
  if (isMac && event.ctrlKey) mods.push("Ctrl");
  if (event.altKey) mods.push("Alt");
  if (event.shiftKey) mods.push("Shift");
  // Com Alt ou Shift, `key` muda conforme o teclado ("Ç", "?"); `code` dá a tecla física.
  let key = event.key;
  const code = event.code ?? "";
  if (/^Key[A-Z]$/.test(code)) key = code.slice(3);
  else if (/^Digit[0-9]$/.test(code)) key = code.slice(5);
  const normalized = normalizeKey(key);
  return normalized ? [...mods, normalized].join("+") : null;
}

/** Como mostrar o atalho na interface. */
export function formatKeybinding(keybinding: string, isMac: boolean): string {
  return keybinding
    .split("+")
    .map((part) => {
      if (part === "Mod") return isMac ? "⌘" : "Ctrl";
      if (part === "Alt") return isMac ? "⌥" : "Alt";
      if (part === "Shift") return isMac ? "⇧" : "Shift";
      if (part === "Ctrl") return isMac ? "⌃" : "Ctrl";
      return part;
    })
    .join(isMac ? "" : "+");
}

export interface KeybindingConflict {
  readonly keybinding: string;
  readonly commands: readonly string[];
}

/**
 * Tabela de atalhos: padrões declarados pelos comandos, sobrepostos pelas
 * escolhas do usuário (`null` remove o atalho de um comando).
 */
export class KeybindingTable {
  private readonly byKey = new Map<string, string[]>();
  private readonly byCommand = new Map<string, string>();

  constructor(
    defaults: Iterable<{ readonly id: string; readonly keybinding?: string }>,
    overrides: Readonly<Record<string, string | null>> = {},
  ) {
    for (const command of defaults) {
      const chosen = Object.hasOwn(overrides, command.id) ? overrides[command.id] : command.keybinding;
      const key = chosen ? normalizeKeybinding(chosen) : null;
      if (!key) continue;
      this.byCommand.set(command.id, key);
      this.byKey.set(key, [...(this.byKey.get(key) ?? []), command.id]);
    }
  }

  /** Comando do atalho. Em conflito, vale o último registrado, como no VS Code. */
  commandFor(keybinding: string): string | undefined {
    const key = normalizeKeybinding(keybinding);
    return key ? this.byKey.get(key)?.at(-1) : undefined;
  }

  keybindingFor(commandId: string): string | undefined {
    return this.byCommand.get(commandId);
  }

  /** Atalhos usados por mais de um comando, para avisar na tela de atalhos. */
  conflicts(): KeybindingConflict[] {
    return [...this.byKey]
      .filter(([, ids]) => ids.length > 1)
      .map(([keybinding, commands]) => ({ keybinding, commands }));
  }
}
