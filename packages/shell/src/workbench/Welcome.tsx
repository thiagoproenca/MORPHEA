import { needsThemeChoice, type ThemeSetting } from "@morphea/core";
import { Monitor, Moon, Sun } from "lucide-react";
import { useEffect, useState, type ReactElement } from "react";
import { useServices, useSetting } from "./services";

const OPTIONS: { value: ThemeSetting; label: string; description: string; icon: ReactElement }[] = [
  { value: "light", label: "Claro", description: "Fundo claro o tempo todo", icon: <Sun size={18} /> },
  { value: "dark", label: "Escuro", description: "Fundo escuro o tempo todo", icon: <Moon size={18} /> },
  { value: "system", label: "Seguir o sistema", description: "Troca junto com o computador", icon: <Monitor size={18} /> },
];

/**
 * Boas-vindas no primeiro uso (Direção visual): escolher claro, escuro ou
 * seguir o sistema, com prévia ao vivo. Depois a opção fica nas configurações.
 */
export function Welcome(): ReactElement | null {
  const { settings, appearance } = useServices();
  useSetting("appearance.theme");
  const [choice, setChoice] = useState<ThemeSetting>("system");
  // Escolher "Seguir o sistema" grava o mesmo valor do padrão: nada muda em vigor
  // e o aviso de configuração não chega. Por isso a tela fecha pelo próprio clique.
  const [done, setDone] = useState(false);
  const open = !done && needsThemeChoice(settings);

  useEffect(() => {
    if (!open) return;
    appearance.preview(choice);
    return () => appearance.preview(null);
  }, [open, choice, appearance]);

  if (!open) return null;
  const confirm = () => {
    appearance.preview(null);
    settings.set("appearance.theme", choice, "user");
    setDone(true);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-scrim p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="mo-welcome-title"
        className="w-[min(560px,100%)] rounded-floating border border-line bg-elevated p-6 shadow-floating"
        onKeyDown={(e) => {
          if (e.key === "Enter") confirm();
        }}
      >
        <h1 id="mo-welcome-title" className="mb-1 text-title font-semibold">
          Boas-vindas ao MORPHÈA
        </h1>
        <p className="mb-5 text-muted">Escolha a aparência. A janela muda na hora; dá para trocar depois na paleta de comandos.</p>
        <div role="radiogroup" aria-label="Tema" className="mb-6 grid grid-cols-3 gap-3">
          {OPTIONS.map((option) => (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={choice === option.value}
              onClick={() => setChoice(option.value)}
              className={`flex flex-col gap-2 rounded-floating border p-2 text-left ${
                choice === option.value ? "border-accent outline outline-2 outline-accent" : "border-line hover:border-line-strong"
              }`}
            >
              <ThemeThumbnail value={option.value} />
              <span className="flex items-center gap-1.5 px-1 font-medium">
                {option.icon}
                {option.label}
              </span>
              <span className="px-1 pb-1 text-small text-muted">{option.description}</span>
            </button>
          ))}
        </div>
        <div className="flex justify-end">
          <button type="button" autoFocus onClick={confirm} className="h-9 rounded-control bg-accent px-4 font-medium text-on-accent hover:bg-accent-hover">
            Começar
          </button>
        </div>
      </div>
    </div>
  );
}

/** Miniatura de uma janela, desenhada com os tokens do tema que ela mostra. */
function ThemeThumbnail({ value }: { value: ThemeSetting }): ReactElement {
  const half = (scheme: "light" | "dark") => (
    <div data-theme-thumb={scheme} className="flex h-full flex-1 bg-frame">
      <div className="w-1/4 border-r border-line bg-panel p-1">
        <div className="mb-1 h-1 w-3/4 rounded-full bg-faint" />
        <div className="mb-1 h-1 w-1/2 rounded-full bg-faint" />
        <div className="h-1 w-2/3 rounded-full bg-accent" />
      </div>
      <div className="flex-1 bg-editor p-2">
        <div className="mb-1.5 h-1.5 w-2/3 rounded-full bg-fg" />
        <div className="mb-1 h-1 w-full rounded-full bg-faint" />
        <div className="h-1 w-5/6 rounded-full bg-faint" />
      </div>
    </div>
  );
  return (
    <div className="flex h-20 overflow-hidden rounded-control border border-line">
      {value === "system" ? (
        <>
          {half("light")}
          {half("dark")}
        </>
      ) : (
        half(value)
      )}
    </div>
  );
}
