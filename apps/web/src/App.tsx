import { Workbench } from "@morphea/shell";
import { useEffect, useState, type ReactElement } from "react";
import type { App as AppServices } from "./boot";
import type { OpenSpace } from "./spaces";
import { StartScreen } from "./StartScreen";

/**
 * No navegador, Ctrl+W, Ctrl+N e Ctrl+T são do próprio navegador e nem chegam
 * à página (Ctrl+W fecharia a aba inteira). A versão web troca esses atalhos.
 */
const WEB_KEYBINDINGS = {
  "workbench.closeTab": "Alt+W",
  "explorer.newDocument": "Alt+N",
};

export function App({ app }: { app: AppServices }): ReactElement {
  const [open, setOpen] = useState<OpenSpace | null>(null);

  // Avisa antes de sair com edições ainda não gravadas.
  useEffect(() => {
    if (!open) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (open.kind === "demo" || open.session.saveState === "saved") return;
      void open.session.flush();
      e.preventDefault();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [open]);

  if (!open) return <StartScreen app={app} onOpen={setOpen} />;
  return (
    <Workbench
      key={open.session.id}
      session={open.session}
      host={app.host}
      settings={app.settings}
      appearance={app.appearance}
      keybindingOverrides={WEB_KEYBINDINGS}
      onWorkspace={app.bindWorkspace}
      onSwitchSpace={() => {
        const current = open;
        setOpen(null);
        void current.close();
      }}
    />
  );
}
