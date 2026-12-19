import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

/**
 * Frontend do app desktop. A política de segurança de conteúdo (CSP) fica no
 * tauri.conf.json, que o Tauri aplica e completa com o canal do app (ipc:).
 */
export default defineConfig({
  base: "./",
  plugins: [react(), tailwindcss()],
  clearScreen: false,
  server: { port: 5174, strictPort: true },
  build: { target: "es2022", sourcemap: false },
});
