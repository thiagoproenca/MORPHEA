import {
  PROPERTY_TYPES,
  readAs,
  TreeError,
  type LinkValue,
  type NodeId,
  type PropertyType,
  type PropertyValue,
  type ResolvedTree,
} from "@morphea/core";
import { ChevronRight, Plus, X } from "lucide-react";
import { useId, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactElement } from "react";
import { followLink } from "../knowledge/follow";
import { documentSummaries, resolveLink } from "../knowledge/links";
import { ContextMenu, type MenuItem } from "../workbench/ContextMenu";
import { Icon, useServices, useTree, useUi, type WorkbenchServices } from "../workbench/services";

export const TYPE_ICONS: Record<PropertyType, string> = {
  text: "type",
  date: "calendar",
  list: "list",
  tags: "tags",
  link: "link",
};

/**
 * De quem são as propriedades mostradas na aba deste documento. Numa página
 * associada, são as da estrutura (projeto ou pasta) que ela representa: a
 * especificação diz que o status de um projeto fica "nos Metadados da sua
 * nota", e por baixo o dado mora no projeto (ADR-030).
 */
export function metadataOwner(tree: ResolvedTree, docId: NodeId): NodeId {
  const node = tree.nodes.get(docId);
  if (node?.role !== "note") return docId;
  const parent = tree.parentOf.get(docId) ?? null;
  return parent ?? docId;
}

/** Painel de Metadados (wireframe 1.3.1): entre a navegação e o conteúdo, recolhível. */
export function Metadata({ docId, readOnly }: { docId: NodeId; readOnly: boolean }): ReactElement | null {
  const services = useServices();
  const { session, ui } = services;
  const tree = useTree();
  const collapsed = useUi((s) => s.metadataCollapsed);
  const ownerId = metadataOwner(tree, docId);
  const owner = tree.nodes.get(ownerId);
  const [adding, setAdding] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null);
  if (!owner) return null;
  const properties = Object.entries(owner.properties ?? {});
  const types = session.tree.propertyTypes();
  const forStructure = ownerId !== docId;
  const title = forStructure ? `Propriedades ${owner.kind === "project" ? "do projeto" : "da pasta"}` : "Propriedades";

  const report = (error: unknown) =>
    ui.toast(error instanceof TreeError ? error.message : "Não foi possível salvar a propriedade", "error");
  const run = (fn: () => void) => {
    try {
      fn();
    } catch (error) {
      report(error);
    }
  };

  const typeMenu = (event: MouseEvent, name: string) => {
    const current = types.get(name) ?? "text";
    setMenu({
      x: event.clientX,
      y: event.clientY,
      items: [
        ...PROPERTY_TYPES.map(
          (t): MenuItem => ({
            label: t.type === current ? `${t.label} (atual)` : t.label,
            icon: TYPE_ICONS[t.type],
            disabled: t.type === current,
            run: () => run(() => session.tree.setPropertyType(name, t.type)),
          }),
        ),
        { separator: true },
        {
          label: "Tirar deste item",
          icon: "trash",
          run: () => run(() => session.tree.removeProperty(ownerId, name)),
        },
      ],
    });
  };

  if (properties.length === 0 && !adding) {
    if (readOnly) return null;
    return (
      <div className="mo-metadata flex shrink-0 justify-center px-6 pt-3">
        <div className="w-full max-w-[46rem]">
          <button
            type="button"
            onClick={() => setAdding(true)}
            className="flex items-center gap-1.5 rounded-control px-1.5 py-0.5 text-small text-faint hover:bg-hover hover:text-muted"
          >
            <Plus size={14} />
            {forStructure ? `Adicionar propriedade ${owner.kind === "project" ? "ao projeto" : "à pasta"}` : "Adicionar propriedade"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <section aria-label={title} className="mo-metadata flex shrink-0 justify-center border-b border-line px-6 pb-2 pt-3">
      <div className="w-full max-w-[46rem]">
        <button
          type="button"
          aria-expanded={!collapsed}
          onClick={() => ui.update((s) => ({ metadataCollapsed: !s.metadataCollapsed }))}
          className="-ml-1.5 flex items-center gap-1 rounded-control px-1.5 py-0.5 text-small font-semibold uppercase tracking-wide text-muted hover:bg-hover"
        >
          <ChevronRight size={14} className={`transition-transform ${collapsed ? "" : "rotate-90"}`} />
          {title}
          {forStructure && <span className="font-normal normal-case tracking-normal text-faint">· {owner.name}</span>}
          {collapsed && <span className="font-normal normal-case tracking-normal text-faint">· {properties.length}</span>}
        </button>
        {!collapsed && (
          <div className="mt-1 grid grid-cols-[minmax(8rem,12rem)_1fr] items-start gap-x-3 gap-y-0.5">
            {properties.map(([name, value]) => (
              <PropertyRow
                key={name}
                services={services}
                ownerId={ownerId}
                name={name}
                type={types.get(name) ?? "text"}
                value={value}
                readOnly={readOnly}
                onTypeMenu={(e) => typeMenu(e, name)}
                run={run}
              />
            ))}
            {!readOnly && (
              <AddProperty
                services={services}
                existing={properties.map(([n]) => n)}
                open={adding}
                onOpen={setAdding}
                onAdd={(name) =>
                  run(() => {
                    const type = session.tree.propertyType(name) ?? "text";
                    session.tree.setProperty(ownerId, name, emptyFor(type), type);
                  })
                }
              />
            )}
          </div>
        )}
      </div>
      {menu && <ContextMenu x={menu.x} y={menu.y} items={menu.items} onClose={() => setMenu(null)} />}
    </section>
  );
}

function emptyFor(type: PropertyType): PropertyValue {
  return type === "list" || type === "tags" ? [] : type === "link" ? { name: "" } : "";
}

interface RowProps {
  services: WorkbenchServices;
  ownerId: NodeId;
  name: string;
  type: PropertyType;
  value: PropertyValue;
  readOnly: boolean;
  onTypeMenu(event: MouseEvent): void;
  run(fn: () => void): void;
}

function PropertyRow(props: RowProps): ReactElement {
  const { services, ownerId, name, type, value, readOnly, run } = props;
  const tree = services.session.tree;
  const [renaming, setRenaming] = useState(false);
  const read = readAs(value, type);
  const label = PROPERTY_TYPES.find((t) => t.type === type)?.label ?? type;
  const set = (next: PropertyValue) => run(() => tree.setProperty(ownerId, name, next));

  return (
    <>
      <div className="group flex min-h-7 items-center gap-1 text-muted">
        <button
          type="button"
          disabled={readOnly}
          onClick={props.onTypeMenu}
          title={`${label} — clique para mudar o tipo (vale para o Space inteiro)`}
          aria-label={`Tipo de “${name}”: ${label}`}
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-control text-faint hover:bg-hover hover:text-fg disabled:pointer-events-none"
        >
          <Icon name={TYPE_ICONS[type]} size={14} />
        </button>
        {renaming ? (
          <input
            autoFocus
            defaultValue={name}
            aria-label="Nome da propriedade"
            className="min-w-0 flex-1 rounded-control border border-line bg-editor px-1.5 py-0.5 text-fg outline-none focus:border-accent"
            onBlur={(e) => {
              setRenaming(false);
              if (e.currentTarget.value.trim() !== name) run(() => tree.renameProperty(ownerId, name, e.currentTarget.value));
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
              if (e.key === "Escape") setRenaming(false);
            }}
          />
        ) : (
          <button
            type="button"
            disabled={readOnly}
            onDoubleClick={() => setRenaming(true)}
            title={readOnly ? name : `${name} — clique duas vezes para renomear`}
            className="min-w-0 flex-1 truncate text-left disabled:cursor-default"
          >
            {name}
          </button>
        )}
      </div>
      <div className="group flex min-h-7 min-w-0 items-center gap-1">
        <div className="min-w-0 flex-1">
          {!read.ok ? (
            <span className="flex items-center gap-2 text-small">
              <span className="truncate text-fg">{read.text || "—"}</span>
              <span className="shrink-0 text-danger">não é um valor de {label.toLowerCase()}</span>
              {!readOnly && (
                <button type="button" className="shrink-0 text-accent hover:underline" onClick={() => set(emptyFor(type))}>
                  Limpar
                </button>
              )}
            </span>
          ) : type === "date" ? (
            <DateValue value={read.value as string} readOnly={readOnly} onChange={set} name={name} />
          ) : type === "list" || type === "tags" ? (
            <ListValue
              value={read.value as readonly string[]}
              readOnly={readOnly}
              tags={type === "tags"}
              suggestions={tree.propertyValues(name)}
              onChange={set}
              name={name}
            />
          ) : type === "link" ? (
            <LinkValueEditor
              services={services}
              ownerId={ownerId}
              value={read.value as LinkValue}
              readOnly={readOnly}
              onChange={set}
              name={name}
            />
          ) : (
            <TextValue value={read.value as string} readOnly={readOnly} onChange={set} name={name} />
          )}
        </div>
        {!readOnly && (
          <button
            type="button"
            aria-label={`Tirar “${name}”`}
            title="Tirar a propriedade deste item"
            onClick={() => run(() => tree.removeProperty(ownerId, name))}
            className="invisible flex h-6 w-6 shrink-0 items-center justify-center rounded-control text-faint hover:bg-hover hover:text-fg group-hover:visible focus-visible:visible"
          >
            <X size={14} />
          </button>
        )}
      </div>
    </>
  );
}

const FIELD =
  "w-full min-w-0 rounded-control border border-transparent bg-transparent px-1.5 py-0.5 text-fg outline-none hover:border-line focus:border-accent focus:bg-editor read-only:hover:border-transparent";

function TextValue(props: { value: string; readOnly: boolean; name: string; onChange(v: string): void }): ReactElement {
  return (
    <input
      key={props.value}
      defaultValue={props.value}
      readOnly={props.readOnly}
      aria-label={props.name}
      placeholder={props.readOnly ? "" : "Vazio"}
      className={FIELD}
      onBlur={(e) => {
        if (e.currentTarget.value !== props.value) props.onChange(e.currentTarget.value);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") {
          e.currentTarget.value = props.value;
          e.currentTarget.blur();
        }
      }}
    />
  );
}

function DateValue(props: { value: string; readOnly: boolean; name: string; onChange(v: string): void }): ReactElement {
  return (
    <input
      type="date"
      value={props.value}
      readOnly={props.readOnly}
      aria-label={props.name}
      className={FIELD.replace("w-full", "w-auto")}
      onChange={(e) => props.onChange(e.currentTarget.value)}
    />
  );
}

function ListValue(props: {
  value: readonly string[];
  readOnly: boolean;
  tags: boolean;
  name: string;
  suggestions: readonly string[];
  onChange(v: string[]): void;
}): ReactElement {
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  const add = (raw: string) => {
    const items = raw
      .split(props.tags ? /[,\s]+/ : /,/)
      .map((s) => s.trim().replace(/^#/, ""))
      .filter((s) => s !== "" && !props.value.includes(s));
    if (items.length > 0) props.onChange([...props.value, ...items]);
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    const el = e.currentTarget;
    if (e.key === "Enter" || (props.tags && e.key === " ") || e.key === ",") {
      if (el.value.trim() !== "") {
        e.preventDefault();
        add(el.value);
        el.value = "";
      }
    } else if (e.key === "Backspace" && el.value === "" && props.value.length > 0) {
      props.onChange(props.value.slice(0, -1));
    }
  };
  return (
    <div
      className="flex min-h-7 flex-wrap items-center gap-1 px-1.5 py-0.5"
      onClick={() => input.current?.focus()}
      role="group"
      aria-label={props.name}
    >
      {props.value.map((item) => (
        <span
          key={item}
          className={`flex items-center gap-0.5 rounded-control px-1.5 text-small ${props.tags ? "bg-accent-subtle text-accent" : "bg-active text-fg"}`}
        >
          {props.tags ? `#${item}` : item}
          {!props.readOnly && (
            <button
              type="button"
              aria-label={`Tirar “${item}”`}
              className="-mr-0.5 opacity-60 hover:opacity-100"
              onClick={(e) => {
                e.stopPropagation();
                props.onChange(props.value.filter((v) => v !== item));
              }}
            >
              <X size={12} />
            </button>
          )}
        </span>
      ))}
      {!props.readOnly && (
        <>
          <input
            ref={input}
            list={listId}
            aria-label={`Adicionar em “${props.name}”`}
            placeholder={props.value.length === 0 ? (props.tags ? "Adicionar tag" : "Adicionar item") : ""}
            className="min-w-[6rem] flex-1 bg-transparent py-0.5 text-fg outline-none placeholder:text-faint"
            onKeyDown={onKey}
            onBlur={(e) => {
              if (e.currentTarget.value.trim() !== "") {
                add(e.currentTarget.value);
                e.currentTarget.value = "";
              }
            }}
          />
          <datalist id={listId}>
            {props.suggestions
              .filter((s) => !props.value.includes(s))
              .map((s) => (
                <option key={s} value={s} />
              ))}
          </datalist>
        </>
      )}
    </div>
  );
}

function LinkValueEditor(props: {
  services: WorkbenchServices;
  ownerId: NodeId;
  value: LinkValue;
  readOnly: boolean;
  name: string;
  onChange(v: LinkValue): void;
}): ReactElement {
  const { services, value } = props;
  const tree = useTree();
  const listId = useId();
  const [editing, setEditing] = useState(value.name === "" && !value.target);
  const resolved = value.name || value.target ? resolveLink(tree, value) : null;
  const docs = documentSummaries(tree);

  if (editing && !props.readOnly) {
    const commit = (raw: string) => {
      setEditing(false);
      const name = raw.trim();
      if (name === "") return;
      const found = docs.find((d) => d.name.toLocaleLowerCase("pt-BR") === name.toLocaleLowerCase("pt-BR"));
      props.onChange(found ? { target: found.id, name: found.name } : { name });
    };
    return (
      <>
        <input
          autoFocus
          list={listId}
          defaultValue={resolved?.name ?? ""}
          aria-label={props.name}
          placeholder="Nome de um documento"
          className={FIELD}
          onBlur={(e) => commit(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") setEditing(false);
          }}
        />
        <datalist id={listId}>
          {docs.map((d) => (
            <option key={d.id} value={d.name}>
              {d.path}
            </option>
          ))}
        </datalist>
      </>
    );
  }

  if (!resolved) return <span className="px-1.5 text-faint">—</span>;
  const from = services.session.tree.get(props.ownerId);
  return (
    <span className="flex items-center gap-1 px-1.5">
      <button
        type="button"
        className="mo-property-link truncate"
        data-status={resolved.status}
        title={
          resolved.status === "ok"
            ? `Abrir “${resolved.name}”`
            : resolved.status === "trashed"
              ? `“${resolved.name}” está na lixeira`
              : `“${resolved.name}” ainda não existe: clique para criar`
        }
        onClick={async () => {
          if (!from) return;
          const id = await followLink(services, services.links, value, from);
          if (id && id !== value.target && !props.readOnly) {
            props.onChange({ target: id, name: services.session.tree.get(id)?.name ?? value.name });
          }
        }}
      >
        {resolved.name}
      </button>
      {!props.readOnly && (
        <button
          type="button"
          aria-label={`Trocar o link de “${props.name}”`}
          title="Trocar o documento"
          onClick={() => setEditing(true)}
          className="invisible flex h-6 w-6 shrink-0 items-center justify-center rounded-control text-faint hover:bg-hover hover:text-fg group-hover:visible"
        >
          <Icon name="pencil" size={13} />
        </button>
      )}
    </span>
  );
}

function AddProperty(props: {
  services: WorkbenchServices;
  existing: readonly string[];
  open: boolean;
  onOpen(open: boolean): void;
  onAdd(name: string): void;
}): ReactElement {
  const listId = useId();
  const known = [...props.services.session.tree.propertyTypes().keys()].filter((n) => !props.existing.includes(n));
  if (!props.open) {
    return (
      <div className="col-span-2">
        <button
          type="button"
          onClick={() => props.onOpen(true)}
          className="-ml-1.5 mt-0.5 flex items-center gap-1.5 rounded-control px-1.5 py-0.5 text-small text-faint hover:bg-hover hover:text-muted"
        >
          <Plus size={14} />
          Adicionar propriedade
        </button>
      </div>
    );
  }
  const finish = (input: HTMLInputElement, keep: boolean) => {
    const name = input.value.trim();
    if (name !== "") props.onAdd(name);
    input.value = "";
    if (!keep) props.onOpen(false);
  };
  return (
    <div className="col-span-2 flex items-center gap-1">
      <Icon name="plus" size={14} className="mx-1.5 shrink-0 text-faint" />
      <input
        autoFocus
        list={listId}
        aria-label="Nome da nova propriedade"
        placeholder="Nome da propriedade (ex.: status, prazo, tags)"
        className={`${FIELD} max-w-[24rem]`}
        onBlur={(e) => finish(e.currentTarget, false)}
        onKeyDown={(e) => {
          if (e.key === "Enter") finish(e.currentTarget, false);
          if (e.key === "Escape") {
            e.currentTarget.value = "";
            props.onOpen(false);
          }
        }}
      />
      <datalist id={listId}>
        {known.map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>
    </div>
  );
}
