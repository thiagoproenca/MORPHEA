import {
  SettingsError,
  type SettingDefinition,
  type SettingProblem,
  type SettingScope,
  type Settings,
} from "@morphea/core";
import { PLUGIN_API_VERSION, formatKeybinding } from "@morphea/plugin-api";
import { RotateCcw, Search, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactElement, type ReactNode } from "react";
import { fold } from "../knowledge/search-index";
import { Icon, useServices, useUi, type WorkbenchServices } from "../workbench/services";
import { LayoutSettings } from "./LayoutSettings";

/** Seções da tela, na ordem do menu à esquerda (ADR-039). */
export const SETTINGS_SECTIONS = [
  { id: "appearance", label: "Aparência", icon: "palette" },
  { id: "editor", label: "Editor", icon: "file-pen-line" },
  { id: "layout", label: "Disposição", icon: "layout-dashboard" },
  { id: "shortcuts", label: "Atalhos", icon: "keyboard" },
  { id: "plugins", label: "Plugins", icon: "puzzle" },
  { id: "other", label: "Outras", icon: "sliders-horizontal" },
  { id: "about", label: "Sobre", icon: "info" },
] as const;
type SectionId = (typeof SETTINGS_SECTIONS)[number]["id"];

/** Cores prontas para o destaque, além do seletor livre. */
export const ACCENT_PRESETS: readonly { color: string; label: string }[] = [
  { color: "#7c5cff", label: "Violeta" },
  { color: "#3b82f6", label: "Azul" },
  { color: "#0ea5e9", label: "Céu" },
  { color: "#14b8a6", label: "Verde-azulado" },
  { color: "#22c55e", label: "Verde" },
  { color: "#eab308", label: "Amarelo" },
  { color: "#f97316", label: "Laranja" },
  { color: "#ef4444", label: "Vermelho" },
  { color: "#ec4899", label: "Rosa" },
  { color: "#64748b", label: "Ardósia" },
];

/** Ordem em que as do núcleo aparecem; as outras vêm depois, pelo id. */
const ORDER = [
  "appearance.theme",
  "appearance.accentColor",
  "appearance.density",
  "appearance.uiFontSize",
  "appearance.fontUi",
  "appearance.fontText",
  "appearance.fontMono",
  "appearance.communityTheme",
  "appearance.cssSnippets",
  "editor.fontSize",
  "plugins.restrictedMode",
];
const rank = (id: string) => {
  const i = ORDER.indexOf(id);
  return i === -1 ? ORDER.length : i;
};

/** Em que seção cada configuração aparece: a declarada, ou pela área do id. */
export function sectionOf(definition: SettingDefinition, isPlugin: (area: string) => boolean): SectionId {
  const declared = SETTINGS_SECTIONS.find((s) => s.id === definition.section);
  if (declared) return declared.id;
  const area = definition.id.split(".")[0] ?? "";
  if (area === "appearance" || area === "editor" || area === "layout" || area === "plugins") return area;
  return isPlugin(area) ? "plugins" : "other";
}

/** Redesenha quando qualquer configuração muda (valor ou camada). */
function useSettingsVersion(settings: Settings): number {
  const version = useRef(0);
  const subscribe = (cb: () => void) => {
    const a = settings.events.on("settings.changed", () => {
      version.current++;
      cb();
    });
    const b = settings.events.on("settings.layerChanged", () => {
      version.current++;
      cb();
    });
    return () => {
      a();
      b();
    };
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useSyncExternalStore(useMemo(() => subscribe, [settings]), () => version.current);
}

/**
 * Configurações como no Obsidian (ADR-039): janela flutuante, seções à
 * esquerda, busca no topo e a escolha entre Usuário e Este Space, como no
 * VS Code. Tudo sai do registro de configurações, inclusive o dos plugins.
 */
export function SettingsDialog(): ReactElement | null {
  const services = useServices();
  const open = useUi((s) => s.settings);
  if (!open) return null;
  return <Dialog services={services} section={open.section} />;
}

function Dialog({ services, section: initial }: { services: WorkbenchServices; section: string }): ReactElement {
  const { settings, ui, session, host } = services;
  useSettingsVersion(settings);
  const [section, setSection] = useState<SectionId>(
    (SETTINGS_SECTIONS.find((s) => s.id === initial)?.id ?? "appearance") as SectionId,
  );
  const [scope, setScope] = useState<SettingScope>("user");
  const [query, setQuery] = useState("");
  const [json, setJson] = useState<string | null>(null);
  const search = useRef<HTMLInputElement>(null);
  const close = () => ui.update({ settings: null });

  useEffect(() => {
    search.current?.focus();
  }, []);
  // Aberto de novo noutra seção (comando "Disposição da janela", por exemplo).
  useEffect(() => {
    const target = SETTINGS_SECTIONS.find((s) => s.id === initial);
    if (target) setSection(target.id);
  }, [initial]);

  const isPlugin = (area: string) => host.status(area) !== undefined;
  const definitions = settings.all().sort((a, b) => rank(a.id) - rank(b.id));
  const bySection = (id: SectionId) => definitions.filter((d) => sectionOf(d, isPlugin) === id);
  const terms = fold(query).split(/\s+/).filter(Boolean);
  const matches = (d: SettingDefinition) => {
    const text = fold(`${d.title} ${d.description ?? ""} ${d.id}`);
    return terms.every((t) => text.includes(t));
  };
  const sections = SETTINGS_SECTIONS.filter((s) => s.id !== "other" || bySection("other").length > 0);

  let body: ReactNode;
  if (json !== null) {
    body = <JsonEditor settings={settings} scope={scope} initial={json} onDone={() => setJson(null)} />;
  } else if (terms.length > 0) {
    const found = sections
      .map((s) => ({ section: s, items: bySection(s.id).filter(matches) }))
      .filter((g) => g.items.length > 0);
    body =
      found.length === 0 ? (
        <p className="text-muted">Nenhuma configuração encontrada para “{query.trim()}”.</p>
      ) : (
        found.map((g) => (
          <section key={g.section.id} className="mb-6">
            <h3 className="mb-1 text-small font-semibold uppercase tracking-wide text-muted">{g.section.label}</h3>
            {g.section.id === "layout" ? (
              <button type="button" onClick={() => (setQuery(""), setSection("layout"))} className="text-accent hover:underline">
                Abrir Disposição da janela
              </button>
            ) : (
              g.items.map((d) => <SettingRow key={d.id} settings={settings} definition={d} scope={scope} />)
            )}
          </section>
        ))
      );
  } else if (section === "layout") {
    body = (
      <>
        <SectionTitle title="Disposição da janela" detail="Vale para todos os Spaces. Os temas não mexem nela." />
        <LayoutSettings />
      </>
    );
  } else if (section === "shortcuts") {
    body = <Shortcuts services={services} />;
  } else if (section === "plugins") {
    body = <Plugins services={services} scope={scope} rows={bySection("plugins")} />;
  } else if (section === "about") {
    body = <About services={services} />;
  } else {
    const label = SETTINGS_SECTIONS.find((s) => s.id === section)?.label ?? "";
    body = (
      <>
        <SectionTitle title={label} />
        {bySection(section).map((d) => (
          <SettingRow key={d.id} settings={settings} definition={d} scope={scope} />
        ))}
      </>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-scrim p-4" onMouseDown={close}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Configurações"
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === "Escape" && json === null) {
            e.stopPropagation();
            close();
          }
        }}
        className="flex h-[min(680px,calc(100vh-2rem))] w-[min(960px,calc(100vw-2rem))] overflow-hidden rounded-floating border border-line bg-elevated shadow-floating"
      >
        <nav aria-label="Seções das configurações" className="flex w-52 shrink-0 flex-col gap-0.5 border-r border-line bg-panel p-2">
          <h2 className="px-2 pb-2 pt-1 text-base font-semibold text-fg">Configurações</h2>
          {sections.map((s) => (
            <button
              key={s.id}
              type="button"
              aria-current={section === s.id && terms.length === 0 && json === null ? "page" : undefined}
              onClick={() => {
                setQuery("");
                setJson(null);
                setSection(s.id);
              }}
              className={`flex h-row items-center gap-2 rounded-control px-2 text-left ${
                section === s.id && terms.length === 0 && json === null ? "bg-active text-fg" : "text-muted hover:bg-hover hover:text-fg"
              }`}
            >
              <Icon name={s.icon} size={16} />
              {s.label}
            </button>
          ))}
        </nav>
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex items-center gap-2 border-b border-line px-4 py-2.5">
            <div className="flex min-w-0 flex-1 items-center gap-1.5 rounded-control border border-line bg-editor px-2 focus-within:border-accent">
              <Search size={14} className="shrink-0 text-faint" />
              <input
                ref={search}
                type="search"
                value={query}
                disabled={json !== null}
                onChange={(e) => setQuery(e.currentTarget.value)}
                aria-label="Buscar configurações"
                placeholder="Buscar configurações"
                className="min-w-0 flex-1 bg-transparent py-1 text-fg outline-none placeholder:text-faint"
              />
            </div>
            <div role="radiogroup" aria-label="Onde a mudança vale" className="flex shrink-0 rounded-control border border-line p-0.5">
              {(
                [
                  ["user", "Usuário"],
                  ["space", "Este Space"],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={scope === value}
                  title={value === "user" ? "Vale em todos os Spaces" : `Só em “${session.name}”, por cima das do usuário`}
                  onClick={() => {
                    setScope(value);
                    if (json !== null) setJson(layerJson(settings, value));
                  }}
                  className={`rounded-control px-2.5 py-0.5 text-small ${scope === value ? "bg-active text-fg" : "text-muted hover:text-fg"}`}
                >
                  {label}
                </button>
              ))}
            </div>
            <button
              type="button"
              aria-pressed={json !== null}
              onClick={() => setJson(json === null ? layerJson(settings, scope) : null)}
              className="flex shrink-0 items-center gap-1 rounded-control px-2 py-1 text-small text-muted hover:bg-hover hover:text-fg"
              title="Ver e editar o arquivo de configurações"
            >
              <Icon name="braces" size={14} />
              JSON
            </button>
            <button
              type="button"
              aria-label="Fechar"
              onClick={close}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-control text-muted hover:bg-hover hover:text-fg"
            >
              <X size={16} />
            </button>
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">{body}</div>
        </div>
      </div>
    </div>
  );
}

function SectionTitle({ title, detail }: { title: string; detail?: string }): ReactElement {
  return (
    <div className="mb-3">
      <h3 className="text-lg font-semibold text-fg">{title}</h3>
      {detail && <p className="text-small text-muted">{detail}</p>}
    </div>
  );
}

function layerJson(settings: Settings, scope: SettingScope): string {
  return `${JSON.stringify(settings.layer(scope), null, 2)}\n`;
}

/** Uma configuração: título, descrição e o controle do tipo dela. */
export function SettingRow(props: { settings: Settings; definition: SettingDefinition; scope: SettingScope }): ReactElement {
  const { settings, definition: d, scope } = props;
  const [error, setError] = useState<string | null>(null);
  const inspection = settings.inspect(d.id);
  const scopes = d.scopes ?? ["user", "space"];
  const allowed = scopes.includes(scope);
  const stored = settings.has(d.id, scope);
  const below = scope === "space" ? (inspection.user ?? inspection.default) : inspection.default;
  const value = (scope === "space" ? inspection.space : inspection.user) ?? below;
  const set = (next: unknown) => {
    try {
      settings.set(d.id, next, scope);
      setError(null);
    } catch (e) {
      setError(e instanceof SettingsError ? e.message.replace(/^Valor inválido para [^:]+: /, "") : "Valor inválido");
    }
  };
  const label = `${d.title}`;

  return (
    <div
      className={`flex items-start gap-4 border-b border-line py-3 pl-3 last:border-b-0 ${
        stored ? "border-l-2 border-l-accent" : "border-l-2 border-l-transparent"
      }`}
      data-setting={d.id}
    >
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5 text-fg">
          {d.title}
          {stored && (
            <span className="rounded-control bg-accent-subtle px-1 text-small text-muted">
              {scope === "space" ? "neste Space" : "alterada"}
            </span>
          )}
        </div>
        {d.description && <p className="text-small text-muted">{d.description}</p>}
        <p className="text-small text-faint">{d.id}</p>
        {!allowed && (
          <p className="text-small text-faint">{scope === "space" ? "Só nas configurações do usuário." : "Só por Space: escolha Este Space."}</p>
        )}
        {allowed && scope === "user" && settings.has(d.id, "space") && (
          <p className="text-small text-faint">Este Space usa outro valor.</p>
        )}
        {error && <p className="text-small text-danger">{error}</p>}
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <Control definition={d} value={value} disabled={!allowed} label={label} onChange={set} />
        <button
          type="button"
          aria-label={`Restaurar “${d.title}”`}
          title={scope === "space" ? "Deixar de usar um valor só deste Space" : "Voltar ao padrão"}
          disabled={!stored}
          onClick={() => settings.reset(d.id, scope)}
          className="flex h-7 w-7 items-center justify-center rounded-control text-faint hover:bg-hover hover:text-fg disabled:invisible"
        >
          <RotateCcw size={14} />
        </button>
      </div>
    </div>
  );
}

const INPUT =
  "rounded-control border border-line bg-editor px-2 py-1 text-fg outline-none focus:border-accent disabled:opacity-50";

function Control(props: {
  definition: SettingDefinition;
  value: unknown;
  disabled: boolean;
  label: string;
  onChange(value: unknown): void;
}): ReactElement {
  const { definition: d, value, disabled, label, onChange } = props;
  const schema = d.schema;
  switch (schema.type) {
    case "boolean":
      return (
        <button
          type="button"
          role="switch"
          aria-checked={value === true}
          aria-label={label}
          disabled={disabled}
          onClick={() => onChange(value !== true)}
          className={`relative h-5 w-9 rounded-full transition-colors disabled:opacity-50 ${value === true ? "bg-accent" : "bg-line-strong"}`}
        >
          <span
            className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-[left] ${value === true ? "left-[18px]" : "left-0.5"}`}
          />
        </button>
      );
    case "enum":
      return (
        <select
          aria-label={label}
          disabled={disabled}
          value={String(value)}
          onChange={(e) => onChange(e.currentTarget.value)}
          className={INPUT}
        >
          {schema.options.map((o) => (
            <option key={o} value={o}>
              {schema.optionLabels?.[o] ?? o}
            </option>
          ))}
        </select>
      );
    case "number":
      return (
        <input
          key={String(value)}
          type="number"
          aria-label={label}
          disabled={disabled}
          defaultValue={Number(value)}
          min={schema.min}
          max={schema.max}
          step={schema.integer ? 1 : "any"}
          onBlur={(e) => {
            const next = e.currentTarget.valueAsNumber;
            if (next !== value) onChange(next);
          }}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          className={`${INPUT} w-24`}
        />
      );
    case "color":
      return <ColorControl value={String(value)} disabled={disabled} label={label} onChange={onChange} />;
    case "string-list":
      return (
        <textarea
          key={JSON.stringify(value)}
          aria-label={label}
          disabled={disabled}
          rows={3}
          defaultValue={(value as string[]).join("\n")}
          placeholder="Um por linha"
          onBlur={(e) => {
            const next = e.currentTarget.value
              .split("\n")
              .map((l) => l.trim())
              .filter(Boolean);
            if (JSON.stringify(next) !== JSON.stringify(value)) onChange(next);
          }}
          className={`${INPUT} w-60 resize-y`}
        />
      );
    case "string":
      return (
        <input
          key={String(value)}
          type="text"
          aria-label={label}
          disabled={disabled}
          defaultValue={String(value)}
          maxLength={schema.maxLength}
          onBlur={(e) => {
            if (e.currentTarget.value !== value) onChange(e.currentTarget.value);
          }}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          className={`${INPUT} w-60`}
        />
      );
  }
}

/** Cores prontas e o seletor livre, como no Obsidian. */
function ColorControl(props: { value: string; disabled: boolean; label: string; onChange(value: string): void }): ReactElement {
  const current = props.value.toLowerCase();
  return (
    <div className="flex max-w-80 flex-wrap items-center justify-end gap-1.5" role="radiogroup" aria-label={props.label}>
      {ACCENT_PRESETS.map((p) => (
        <button
          key={p.color}
          type="button"
          role="radio"
          aria-checked={current === p.color}
          aria-label={p.label}
          title={p.label}
          disabled={props.disabled}
          onClick={() => props.onChange(p.color)}
          className={`h-6 w-6 rounded-full border-2 disabled:opacity-50 ${current === p.color ? "border-fg" : "border-transparent"}`}
          style={{ backgroundColor: p.color }}
        />
      ))}
      <label className="relative h-6 w-6 cursor-pointer overflow-hidden rounded-full border border-line" title="Outra cor">
        <span className="absolute inset-0" style={{ background: "conic-gradient(red, yellow, lime, cyan, blue, magenta, red)" }} />
        <input
          type="color"
          aria-label="Outra cor"
          disabled={props.disabled}
          value={/^#[0-9a-f]{6}$/i.test(current) ? current : "#7c5cff"}
          onChange={(e) => props.onChange(e.currentTarget.value)}
          className="absolute inset-0 cursor-pointer opacity-0"
        />
      </label>
      <code className="w-16 text-small text-muted">{current}</code>
    </div>
  );
}

/** O arquivo de configurações da camada escolhida, editável (ADR-039). */
function JsonEditor(props: { settings: Settings; scope: SettingScope; initial: string; onDone(): void }): ReactElement {
  const [text, setText] = useState(props.initial);
  const [problems, setProblems] = useState<readonly (SettingProblem | { id: string; reason: string })[]>([]);
  useEffect(() => setText(props.initial), [props.initial]);
  const apply = () => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch (e) {
      setProblems([{ id: "JSON", reason: e instanceof Error ? e.message : "não é um JSON válido" }]);
      return;
    }
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      setProblems([{ id: "JSON", reason: "esperava um objeto { \"id\": valor }" }]);
      return;
    }
    const found = props.settings.applyLayer(props.scope, parsed as Record<string, unknown>);
    setProblems(found);
    if (found.length === 0) props.onDone();
  };
  return (
    <div className="flex h-full flex-col gap-2">
      <SectionTitle
        title={props.scope === "user" ? "Configurações do usuário (JSON)" : "Configurações deste Space (JSON)"}
        detail="Só o que difere do padrão. Configurações de plugins desativados ficam guardadas como estão."
      />
      <textarea
        aria-label="Configurações em JSON"
        spellCheck={false}
        value={text}
        onChange={(e) => setText(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            props.onDone();
          }
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) apply();
        }}
        className="min-h-64 flex-1 resize-none rounded-control border border-line bg-editor p-3 font-mono text-[13px] text-fg outline-none focus:border-accent"
      />
      {problems.length > 0 && (
        <ul role="alert" className="text-small text-danger">
          {problems.map((p) => (
            <li key={`${p.id}-${p.reason}`}>
              <code>{p.id}</code>: {p.reason}
            </li>
          ))}
        </ul>
      )}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={props.onDone} className="rounded-control px-3 py-1 text-muted hover:bg-hover hover:text-fg">
          Cancelar
        </button>
        <button type="button" onClick={apply} className="rounded-control bg-accent px-3 py-1 font-medium text-on-accent hover:opacity-90">
          Aplicar
        </button>
      </div>
    </div>
  );
}

/** Lista de atalhos, só para leitura por enquanto (ADR-039). */
function Shortcuts({ services }: { services: WorkbenchServices }): ReactElement {
  const [filter, setFilter] = useState("");
  const table = services.keybindings();
  const terms = fold(filter).split(/\s+/).filter(Boolean);
  const rows = services.host.commands
    .all()
    .map((c) => ({ command: c, key: table.keybindingFor(c.id) }))
    .filter((r) => terms.every((t) => fold(`${r.command.category ?? ""} ${r.command.title} ${r.key ?? ""}`).includes(t)))
    .sort((a, b) => Number(!a.key) - Number(!b.key) || a.command.title.localeCompare(b.command.title, "pt-BR"));
  return (
    <>
      <SectionTitle title="Atalhos" detail="Trocar um atalho chega num passo seguinte; por enquanto, a lista mostra o que há." />
      <input
        type="search"
        value={filter}
        onChange={(e) => setFilter(e.currentTarget.value)}
        aria-label="Filtrar atalhos"
        placeholder="Filtrar por comando ou tecla"
        className={`${INPUT} mb-2 w-full`}
      />
      <table className="w-full text-left">
        <tbody>
          {rows.map(({ command, key }) => (
            <tr key={command.id} className="border-b border-line last:border-b-0">
              <td className="py-1.5 pr-3 text-fg">
                {command.category && <span className="text-muted">{command.category}: </span>}
                {command.title}
              </td>
              <td className="py-1.5 text-right">
                {key ? (
                  <kbd className="rounded-control border border-line bg-panel px-1.5 py-0.5 font-ui text-small text-muted">
                    {formatKeybinding(key, services.isMac)}
                  </kbd>
                ) : (
                  <span className="text-small text-faint">—</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

function Plugins(props: { services: WorkbenchServices; scope: SettingScope; rows: SettingDefinition[] }): ReactElement {
  const { host, settings } = props.services;
  const list = host.list();
  const enabled = settings.get<string[]>("plugins.enabled");
  const restricted = settings.get<boolean>("plugins.restrictedMode");
  const STATES: Record<string, string> = {
    active: "Ativo",
    inactive: "Desativado",
    failed: "Falhou ao ativar",
    incompatible: "Incompatível com esta versão",
    invalid: "Manifesto inválido",
  };
  return (
    <>
      <SectionTitle title="Plugins" detail="Os do MORPHÈA rodam sempre. Os da comunidade rodam com o modo restrito desligado e ativados neste Space." />
      <ul aria-label="Plugins instalados" className="mb-6">
        {list.map((p) => {
          const builtIn = p.builtIn;
          const m = p.manifest;
          const on = builtIn || enabled.includes(m.id);
          return (
            <li key={m.id} className="flex items-center gap-3 border-b border-line py-2.5 last:border-b-0">
              <div className="min-w-0 flex-1">
                <div className="text-fg">
                  {m.name}
                  <span className="ml-2 text-small text-faint">{m.version}</span>
                  <span className="ml-2 text-small text-faint">{builtIn ? "do MORPHÈA" : "da comunidade"}</span>
                </div>
                {m.description && <p className="text-small text-muted">{m.description}</p>}
                <p className="text-small text-faint">
                  {m.id} · {STATES[p.state] ?? p.state}
                  {!builtIn && restricted && " · bloqueado pelo modo restrito"}
                </p>
              </div>
              {!builtIn && (
                <button
                  type="button"
                  role="switch"
                  aria-checked={on}
                  aria-label={`Ativar ${m.name} neste Space`}
                  onClick={() =>
                    settings.set("plugins.enabled", on ? enabled.filter((id) => id !== m.id) : [...enabled, m.id], "space")
                  }
                  className={`relative h-5 w-9 rounded-full ${on ? "bg-accent" : "bg-line-strong"}`}
                >
                  <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow ${on ? "left-[18px]" : "left-0.5"}`} />
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {props.rows
        .filter((d) => d.id !== "plugins.enabled")
        .map((d) => (
          <SettingRow key={d.id} settings={settings} definition={d} scope={props.scope} />
        ))}
    </>
  );
}

function About({ services }: { services: WorkbenchServices }): ReactElement {
  return (
    <>
      <SectionTitle title="Sobre" />
      <dl className="grid grid-cols-[12rem_1fr] gap-y-1.5 text-fg">
        <dt className="text-muted">App</dt>
        <dd>MORPHÈA</dd>
        <dt className="text-muted">API de plugins</dt>
        <dd>{PLUGIN_API_VERSION}</dd>
        <dt className="text-muted">Space aberto</dt>
        <dd>{services.session.name}</dd>
        <dt className="text-muted">Plugins</dt>
        <dd>{services.host.list().length}</dd>
      </dl>
    </>
  );
}
