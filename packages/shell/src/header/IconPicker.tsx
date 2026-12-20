import { icons } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactElement } from "react";
import { Icon } from "../workbench/services";
import { filterEmojis, loadEmojis, type EmojiGroup } from "./emoji";

/**
 * Nomes dos ícones Lucide, como "book-open". Fica só quem volta ao mesmo
 * ícone pelo nome (o que é gravado e desenhado): uns poucos nomes com siglas,
 * como "ArrowDownAZ", têm um apelido que serve no lugar.
 */
export const LUCIDE_NAMES: readonly string[] = [
  ...new Set(
    Object.keys(icons)
      .map((pascal) =>
        pascal
          .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
          .replace(/([A-Z])([A-Z][a-z])/g, "$1-$2")
          .replace(/([A-Za-z])(\d)/g, "$1-$2")
          .toLowerCase(),
      )
      .filter((name) => name.replace(/(^|-)([a-z0-9])/g, (_m, _d, c: string) => c.toUpperCase()) in icons),
  ),
].sort();
const LUCIDE_LIMIT = 240;

type Tab = "emoji" | "lucide";

/**
 * Escolha de ícone (ADR-038): emoji ou ícone Lucide, com busca. Abre perto
 * de `anchor` e fecha ao escolher, com Esc ou ao clicar fora.
 */
export function IconPicker(props: {
  anchor: DOMRect;
  hasIcon: boolean;
  onPick(icon: string): void;
  onRemove(): void;
  onClose(): void;
}): ReactElement {
  const ref = useRef<HTMLDivElement>(null);
  const [tab, setTab] = useState<Tab>("emoji");
  const [query, setQuery] = useState("");
  const [groups, setGroups] = useState<readonly EmojiGroup[] | null>(null);
  const [pos, setPos] = useState({ left: props.anchor.left, top: props.anchor.bottom + 4 });

  useEffect(() => {
    let alive = true;
    void loadEmojis().then((g) => alive && setGroups(g));
    return () => {
      alive = false;
    };
  }, []);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setPos({
      left: Math.max(4, Math.min(props.anchor.left, window.innerWidth - r.width - 4)),
      top: Math.max(4, Math.min(props.anchor.bottom + 4, window.innerHeight - r.height - 4)),
    });
  }, [props.anchor]);

  useEffect(() => {
    const close = (e: Event) => {
      if (!ref.current?.contains(e.target as Node)) props.onClose();
    };
    window.addEventListener("mousedown", close, true);
    return () => window.removeEventListener("mousedown", close, true);
  }, [props]);

  const lucide = useMemo(() => {
    const q = query.trim().toLowerCase().replace(/\s+/g, "-");
    return (q ? LUCIDE_NAMES.filter((n) => n.includes(q)) : LUCIDE_NAMES).slice(0, LUCIDE_LIMIT);
  }, [query]);
  const emojis = useMemo(() => (groups && query.trim() ? filterEmojis(groups, query) : null), [groups, query]);

  const pick = (icon: string) => {
    props.onPick(icon);
    props.onClose();
  };

  return (
    <div
      ref={ref}
      role="dialog"
      aria-label="Escolher ícone"
      className="fixed z-50 flex h-96 w-[22rem] flex-col rounded-floating border border-line bg-elevated shadow-floating"
      style={pos}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          props.onClose();
        }
      }}
    >
      <div className="flex items-center gap-1 border-b border-line px-2 pt-1.5" role="tablist">
        {(
          [
            ["emoji", "Emoji"],
            ["lucide", "Ícones"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={`-mb-px border-b-2 px-2 pb-1.5 text-small ${tab === id ? "border-accent text-fg" : "border-transparent text-muted hover:text-fg"}`}
          >
            {label}
          </button>
        ))}
        <span className="flex-1" />
        {props.hasIcon && (
          <button
            type="button"
            onClick={() => {
              props.onRemove();
              props.onClose();
            }}
            className="mb-1 rounded-control px-1.5 py-0.5 text-small text-muted hover:bg-hover hover:text-fg"
          >
            Remover
          </button>
        )}
      </div>
      <div className="p-2">
        <input
          autoFocus
          type="search"
          value={query}
          onChange={(e) => setQuery(e.currentTarget.value)}
          aria-label={tab === "emoji" ? "Buscar emoji" : "Buscar ícone"}
          placeholder={tab === "emoji" ? "Buscar emoji (ex.: livro, estrela)" : "Buscar ícone, em inglês (ex.: book)"}
          className="w-full rounded-control border border-line bg-editor px-2 py-1 text-fg outline-none placeholder:text-faint focus:border-accent"
        />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        {tab === "emoji" ? (
          groups === null ? (
            <p className="px-1 text-small text-faint">Carregando emojis…</p>
          ) : emojis ? (
            <EmojiGrid items={emojis} onPick={(e) => pick(`emoji:${e}`)} />
          ) : (
            groups.map((g) => (
              <section key={g.name} aria-label={g.name}>
                <h3 className="sticky top-0 bg-elevated px-1 py-1 text-small text-faint">{g.name}</h3>
                <EmojiGrid items={g.emojis} onPick={(e) => pick(`emoji:${e}`)} />
              </section>
            ))
          )
        ) : (
          <div className="grid grid-cols-8 gap-0.5" role="listbox" aria-label="Ícones">
            {lucide.map((name) => (
              <button
                key={name}
                type="button"
                role="option"
                aria-selected={false}
                title={name}
                aria-label={name}
                onClick={() => pick(`lucide:${name}`)}
                className="flex h-9 items-center justify-center rounded-control text-muted hover:bg-hover hover:text-fg"
              >
                <Icon name={name} size={18} />
              </button>
            ))}
          </div>
        )}
        {tab === "emoji" && emojis?.length === 0 && <p className="px-1 text-small text-faint">Nenhum emoji encontrado.</p>}
        {tab === "lucide" && lucide.length === 0 && <p className="px-1 text-small text-faint">Nenhum ícone encontrado.</p>}
      </div>
    </div>
  );
}

function EmojiGrid(props: { items: readonly { emoji: string; label: string }[]; onPick(emoji: string): void }): ReactElement {
  return (
    <div className="grid grid-cols-9 gap-0.5" role="listbox">
      {props.items.map((e) => (
        <button
          key={e.emoji}
          type="button"
          role="option"
          aria-selected={false}
          title={e.label}
          aria-label={e.label}
          onClick={() => props.onPick(e.emoji)}
          className="flex h-9 items-center justify-center rounded-control text-[22px] leading-none hover:bg-hover"
        >
          {e.emoji}
        </button>
      ))}
    </div>
  );
}
