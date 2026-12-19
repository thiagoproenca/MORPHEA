import { FlaskConical, FolderOpen, Globe, HardDrive, Plus, X } from "lucide-react";
import { useCallback, useEffect, useState, type ReactElement, type ReactNode } from "react";
import type { App } from "./boot";
import type { RecentSpace } from "./platform";
import { openDemo, openLocation, type OpenSpace } from "./spaces";

/**
 * Escolha do Space, antes do Workbench. Mostra só o que a plataforma permite:
 * pasta do disco no desktop e no Chrome e Edge; armazenamento do navegador na
 * web; a demonstração sempre.
 */
export function StartScreen(props: { app: App; onOpen(space: OpenSpace): void }): ReactElement {
  const { app, onOpen } = props;
  const { platform } = app;
  const [recent, setRecent] = useState<RecentSpace[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [naming, setNaming] = useState(false);

  const loadRecent = useCallback(() => {
    if (app.canPersist) void platform.recent().then(setRecent, () => setRecent([]));
  }, [app.canPersist, platform]);
  useEffect(loadRecent, [loadRecent]);

  const run = async (action: () => Promise<OpenSpace | null>) => {
    setBusy(true);
    setError(null);
    try {
      const space = await action();
      if (space) onOpen(space);
    } catch (e) {
      // O Tauri devolve erros como texto, não como Error.
      const reason = e instanceof Error ? e.message : typeof e === "string" ? e : "";
      setError(reason ? `Não foi possível abrir o Space: ${reason}` : "Não foi possível abrir o Space");
    } finally {
      setBusy(false);
    }
  };

  const confirmCreate = (name: string) => platform.confirm(`A pasta “${name}” ainda não é um Space. Transformar em Space?`);
  const desktop = platform.id === "desktop";

  return (
    <div className="flex h-full items-center justify-center overflow-y-auto bg-frame p-6 font-ui text-ui text-fg">
      <div className="w-[min(520px,100%)]">
        <div className="mb-8 flex items-center gap-3">
          <img src="./favicon.svg" alt="" className="h-9 w-9" />
          <div>
            <h1 className="text-title font-semibold">MORPHÈA</h1>
            <p className="text-muted">Escrever, pensar no espaço e conectar, num Space de cada vez.</p>
          </div>
        </div>

        <div className="flex flex-col gap-2" aria-busy={busy}>
          {platform.pickFolder && (
            <Choice
              icon={<FolderOpen size={18} />}
              title={desktop ? "Abrir ou criar Space numa pasta" : "Abrir pasta como Space"}
              detail={
                desktop
                  ? "Escolha uma pasta existente ou crie uma vazia no seletor. Os arquivos ficam nela, como um cofre do Obsidian."
                  : "Os arquivos ficam no seu computador, como um cofre do Obsidian."
              }
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  const location = await platform.pickFolder?.();
                  return location ? openLocation(app, location, confirmCreate) : null;
                })
              }
            />
          )}
          {platform.createInBrowser &&
            app.canPersist &&
            (naming ? (
              <NewBrowserSpace
                onCancel={() => setNaming(false)}
                onCreate={(name) =>
                  void run(async () => {
                    const location = await platform.createInBrowser?.(name);
                    return location ? openLocation(app, location, async () => true, { name }) : null;
                  })
                }
              />
            ) : (
              <Choice
                icon={<Plus size={18} />}
                title="Criar Space no navegador"
                detail={platform.pickFolder ? "Fica guardado neste navegador, sem pasta no disco." : "Este navegador não abre pastas do disco; o Space fica guardado nele."}
                disabled={busy}
                onClick={() => setNaming(true)}
              />
            ))}
          <Choice
            icon={<FlaskConical size={18} />}
            title="Demonstração"
            detail="Um Space de exemplo em memória. Nada é salvo."
            disabled={busy}
            onClick={() => void run(() => openDemo(app))}
          />
        </div>

        {error && (
          <p role="alert" className="mt-4 text-danger">
            {error}
          </p>
        )}

        {recent.length > 0 && (
          <section className="mt-8">
            <h2 className="mb-2 text-small font-semibold uppercase tracking-wide text-muted">Recentes</h2>
            <ul className="flex flex-col">
              {recent.map((item) => (
                <li key={item.key} className="group flex items-center gap-1">
                  <button
                    type="button"
                    disabled={busy}
                    title={item.detail}
                    onClick={() =>
                      void run(async () => {
                        const location = await platform.reopen(item);
                        if (!location) {
                          setError(`Não foi possível abrir “${item.name}”. A pasta pode ter sido movida ou o acesso foi negado.`);
                          return null;
                        }
                        return openLocation(app, location, async () => false);
                      })
                    }
                    className="flex h-row min-w-0 flex-1 items-center gap-2 rounded-control px-2 text-left hover:bg-hover"
                  >
                    {item.kind === "disk" ? <HardDrive size={15} className="shrink-0 text-muted" /> : <Globe size={15} className="shrink-0 text-muted" />}
                    <span className="truncate">{item.name}</span>
                    <span className="ml-auto min-w-0 truncate text-small text-faint">{item.detail ?? (item.kind === "disk" ? "pasta" : "navegador")}</span>
                  </button>
                  <button
                    type="button"
                    aria-label={`Tirar “${item.name}” dos recentes`}
                    title="Tirar dos recentes (os arquivos não são apagados)"
                    disabled={busy}
                    onClick={() => void platform.forget(item.key).then(loadRecent)}
                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded-control text-faint opacity-0 hover:bg-hover hover:text-fg focus-visible:opacity-100 group-hover:opacity-100"
                  >
                    <X size={13} />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        {!app.canPersist && (
          <p className="mt-6 text-small text-muted">
            Este ambiente não deixa o app guardar nada (por exemplo, uma prévia dentro de outra página). Use a demonstração ou rode o MORPHÈA localmente.
          </p>
        )}
      </div>
    </div>
  );
}

function Choice(props: { icon: ReactNode; title: string; detail: string; disabled?: boolean; onClick(): void }): ReactElement {
  return (
    <button
      type="button"
      disabled={props.disabled}
      onClick={props.onClick}
      className="flex items-start gap-3 rounded-floating border border-line bg-panel p-4 text-left hover:border-line-strong hover:bg-hover disabled:opacity-60"
    >
      <span className="mt-0.5 text-accent">{props.icon}</span>
      <span>
        <span className="block font-medium">{props.title}</span>
        <span className="block text-muted">{props.detail}</span>
      </span>
    </button>
  );
}

function NewBrowserSpace(props: { onCreate(name: string): void; onCancel(): void }): ReactElement {
  const [name, setName] = useState("");
  return (
    <form
      className="flex items-center gap-2 rounded-floating border border-accent bg-panel p-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim()) props.onCreate(name.trim());
      }}
    >
      <input
        autoFocus
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => e.key === "Escape" && props.onCancel()}
        placeholder="Nome do Space, ex.: Faculdade"
        aria-label="Nome do Space"
        className="h-8 min-w-0 flex-1 rounded-control border border-line-strong bg-editor px-2 outline-none focus:border-accent"
      />
      <button type="submit" disabled={!name.trim()} className="h-8 rounded-control bg-accent px-3 font-medium text-on-accent hover:bg-accent-hover disabled:opacity-50">
        Criar
      </button>
    </form>
  );
}
