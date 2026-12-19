import { Workbench } from "@morphea/shell";
import { useEffect, useState, type ReactElement } from "react";
import type { App as AppServices } from "./boot";
import type { OpenSpace } from "./spaces";
import { StartScreen } from "./StartScreen";

export function App({ app }: { app: AppServices }): ReactElement {
  const [open, setOpen] = useState<OpenSpace | null>(null);

  // Grava o que falta antes de a janela fechar.
  useEffect(() => {
    if (!open || open.kind === "demo") return;
    return app.platform.onClose({
      hasUnsaved: () => open.session.saveState !== "saved",
      flush: () => open.session.flush(),
      journal: () => open.journal(),
    });
  }, [open, app.platform]);

  if (!open) return <StartScreen app={app} onOpen={setOpen} />;
  return (
    <Workbench
      key={open.session.id}
      session={open.session}
      host={app.host}
      settings={app.settings}
      appearance={app.appearance}
      {...(app.platform.keybindingOverrides ? { keybindingOverrides: app.platform.keybindingOverrides } : {})}
      onWorkspace={app.bindWorkspace}
      onSwitchSpace={() => {
        const current = open;
        setOpen(null);
        void current.close();
      }}
    />
  );
}
