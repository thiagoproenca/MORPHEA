import { Workbench } from "@morphea/shell";
import { useEffect, useState, type ReactElement } from "react";
import type { App as AppServices } from "./boot";
import type { OpenSpace } from "./spaces";
import { StartScreen } from "./StartScreen";

export function App({ app }: { app: AppServices }): ReactElement {
  const [open, setOpen] = useState<OpenSpace | null>(null);

  // Grava o que falta antes de a janela fechar: o Space aberto (a demonstração
  // não grava nada) e as configurações do usuário, como o tema escolhido.
  useEffect(() => {
    const space = open && open.kind !== "demo" ? open : null;
    return app.platform.onClose({
      hasUnsaved: () => (space?.hasUnsaved() ?? false) || app.userSettings.pending,
      flush: async () => {
        await Promise.all([space?.flush(), app.userSettings.idle()]);
      },
      // As configurações já vão para a cópia de segurança a cada mudança.
      journal: () => space?.journal() ?? true,
    });
  }, [open, app]);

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
      {...(app.platform.saveFile ? { saveFile: app.platform.saveFile } : {})}
      {...(app.platform.openExternal ? { openExternal: app.platform.openExternal } : {})}
      onSwitchSpace={() => {
        const current = open;
        setOpen(null);
        void current.close();
      }}
    />
  );
}
