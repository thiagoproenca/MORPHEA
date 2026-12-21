import { start } from "@morphea/app";
import { openUrl } from "@tauri-apps/plugin-opener";
import { desktopPlatform } from "./platform";
import "./styles.css";

// A janela do app não abre outras: links externos (o "Abrir" do link de uma
// Página, um <a target="_blank">) vão para o navegador do sistema (ADR-042).
const external = (url: string | URL | undefined) => {
  const href = String(url ?? "");
  if (/^https?:\/\//i.test(href)) void openUrl(href);
};
window.open = (url?: string | URL) => {
  external(url);
  return null;
};
document.addEventListener(
  "click",
  (event) => {
    const anchor = (event.target as Element | null)?.closest?.("a[href]");
    if (!(anchor instanceof HTMLAnchorElement) || !/^https?:/i.test(anchor.href)) return;
    if (anchor.target !== "_blank" && !event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    external(anchor.href);
  },
  true,
);

start(desktopPlatform, document.getElementById("root") as HTMLElement);
