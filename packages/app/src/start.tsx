import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { boot } from "./boot";
import type { Platform } from "./platform";

/** Inicia o app na página: configurações, aparência e plugins, depois a escolha de Space. */
export function start(platform: Platform, container: HTMLElement): void {
  const root = createRoot(container);
  boot(platform).then(
    (app) =>
      root.render(
        <StrictMode>
          <App app={app} />
        </StrictMode>,
      ),
    (error: unknown) => {
      console.error(error);
      root.render(
        <div style={{ padding: 24, fontFamily: "system-ui" }}>
          <h1>O MORPHÈA não conseguiu iniciar</h1>
          <pre style={{ whiteSpace: "pre-wrap" }}>{String(error)}</pre>
        </div>,
      );
    },
  );
}
