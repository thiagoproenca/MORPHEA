import { useEffect, useLayoutEffect, useRef, useState, type ReactElement } from "react";
import { Icon } from "./services";

export type MenuItem =
  | { separator: true }
  | {
      separator?: false;
      label: string;
      icon?: string;
      shortcut?: string;
      danger?: boolean;
      disabled?: boolean;
      /** Opção que liga e desliga (ou uma de várias): mostra ✓ quando ligada. */
      checked?: boolean;
      run(): void;
    };

/** Menu flutuante: arredondado e com sombra, como todo elemento flutuante. */
export function ContextMenu(props: { x: number; y: number; items: MenuItem[]; onClose(): void }): ReactElement {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: props.x, top: props.y });
  const [focus, setFocus] = useState(-1);
  const actionable = props.items
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => !item.separator && !item.disabled);

  // Mantém o menu dentro da janela.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setPos({
      left: Math.min(props.x, window.innerWidth - r.width - 4),
      top: Math.min(props.y, window.innerHeight - r.height - 4),
    });
    el.focus();
  }, [props.x, props.y]);

  useEffect(() => {
    const close = (e: Event) => {
      if (!ref.current?.contains(e.target as Node)) props.onClose();
    };
    window.addEventListener("mousedown", close, true);
    window.addEventListener("blur", props.onClose);
    return () => {
      window.removeEventListener("mousedown", close, true);
      window.removeEventListener("blur", props.onClose);
    };
  }, [props.onClose]);

  const run = (index: number) => {
    const item = props.items[index];
    if (!item || item.separator || item.disabled) return;
    props.onClose();
    item.run();
  };

  return (
    <div
      ref={ref}
      role="menu"
      tabIndex={-1}
      className="fixed z-50 min-w-52 rounded-floating border border-line bg-elevated p-1 shadow-floating outline-none"
      style={pos}
      onKeyDown={(e) => {
        const at = actionable.findIndex((a) => a.index === focus);
        if (e.key === "Escape") props.onClose();
        else if (e.key === "ArrowDown") setFocus(actionable[(at + 1) % actionable.length]?.index ?? -1);
        else if (e.key === "ArrowUp") setFocus(actionable[(at - 1 + actionable.length) % actionable.length]?.index ?? -1);
        else if (e.key === "Enter") run(focus);
        else return;
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      {props.items.map((item, i) =>
        item.separator ? (
          <div key={i} className="my-1 h-px bg-line" />
        ) : (
          <button
            key={i}
            type="button"
            role={item.checked === undefined ? "menuitem" : "menuitemcheckbox"}
            aria-checked={item.checked}
            disabled={item.disabled}
            onMouseEnter={() => setFocus(i)}
            onClick={() => run(i)}
            className={[
              "flex h-row w-full items-center gap-2 rounded-control px-2 text-left",
              item.disabled ? "text-faint" : item.danger ? "text-danger" : "text-fg",
              focus === i && !item.disabled ? "bg-hover" : "",
            ].join(" ")}
          >
            <span className="flex w-4 justify-center">{item.icon && <Icon name={item.icon} size={15} />}</span>
            <span className="flex-1">{item.label}</span>
            {item.shortcut && <span className="text-small text-faint">{item.shortcut}</span>}
            {item.checked !== undefined && (
              <span className="flex w-4 justify-center text-accent">{item.checked && <Icon name="check" size={15} />}</span>
            )}
          </button>
        ),
      )}
    </div>
  );
}
