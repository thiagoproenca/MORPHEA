import { supportsFolderAccess, type RememberedFolder } from "@morphea/store-web";
import { FlaskConical, FolderOpen, Globe, HardDrive, Plus } from "lucide-react";
import { useEffect, useState, type ReactElement, type ReactNode } from "react";
import type { App } from "./boot";
import { createBrowserSpace, openDemo, openDiskFolder, registry, reopen, type OpenSpace } from "./spaces";

/**
 * Escolha do Space, antes do Workbench. Mostra só o que o navegador permite:
 * pasta do disco no Chrome e no Edge; armazenamento do navegador quando ele
 * existe; a demonstração sempre.
 */
export function StartScreen(props: { app: App; onOpen(space: OpenSpace): void }): ReactElement {
  const { app, onOpen } = props;
  const [recent, setRecent] = useState<RememberedFolder[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [naming, setNaming] = useState(false);
  // Dentro de outra página (iframe), o navegador bloqueia o seletor de pastas.
  const folderAccess = supportsFolderAccess() && window.self === window.top;
  const browserStorage = app.userStorage !== null;

  useEffect(() => {
    if (browserStorage) void registry.list().then(setRecent, () => setRecent([]));
  }, [browserStorage]);

  const run = async (action: () => Promise<OpenSpace | null>) => {
    setBusy(true);
    setError(null);
    try {
      const space = await action();
      if (space) onOpen(space);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível abrir o Space");
    } finally {
      setBusy(false);
    }
  };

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
          {folderAccess && (
            <Choice
              icon={<FolderOpen size={18} />}
              title="Abrir pasta como Space"
              detail="Os arquivos ficam no seu computador, como um cofre do Obsidian."
              disabled={busy}
              onClick={() => void run(() => openDiskFolder(app, (name) => Promise.resolve(window.confirm(`A pasta “${name}” ainda não é um Space. Transformar em Space?`))))}
            />
          )}
          {browserStorage &&
            (naming ? (
              <NewBrowserSpace onCancel={() => setNaming(false)} onCreate={(name) => void run(() => createBrowserSpace(app, name))} />
            ) : (
              <Choice
                icon={<Plus size={18} />}
                title="Criar Space no navegador"
                detail={folderAccess ? "Fica guardado neste navegador, sem pasta no disco." : "Este navegador não abre pastas do disco; o Space fica guardado nele."}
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
              {recent.map((folder) => (
                <li key={folder.key}>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void run(() => reopen(app, folder))}
                    className="flex h-row w-full items-center gap-2 rounded-control px-2 text-left hover:bg-hover"
                  >
                    {folder.kind === "disk" ? <HardDrive size={15} className="text-muted" /> : <Globe size={15} className="text-muted" />}
                    <span className="flex-1 truncate">{folder.name}</span>
                    <span className="text-small text-faint">{folder.kind === "disk" ? "pasta" : "navegador"}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        {!browserStorage && (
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
