import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { boot } from "./boot";
import "./styles.css";

const root = createRoot(document.getElementById("root") as HTMLElement);

boot().then(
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
