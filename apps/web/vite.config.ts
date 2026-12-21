import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

/**
 * Política de segurança de conteúdo (CSP) só no build: o modo de
 * desenvolvimento do Vite injeta scripts inline. Bloqueia qualquer busca na
 * rede que não seja do próprio app, reforçando a regra dos temas e snippets.
 * Exceções dos anexos (ADR-040): imagem, vídeo e áudio por link (https:, como
 * no Obsidian); anexos guardados aparecem por endereços blob:, inclusive o PDF
 * no leitor do navegador (frame-src) e o texto lido pelo visualizador (connect-src).
 * Sites, vídeos e mapas embutidos (ADR-042) entram em quadros https:, isolados.
 */
function contentSecurityPolicy(): Plugin {
  const policy = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "media-src 'self' blob: https:",
    "frame-src blob: https:",
    "font-src 'self' data:",
    "connect-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join("; ");
  return {
    name: "morphea-csp",
    apply: "build",
    transformIndexHtml: (html) =>
      html.replace("<head>", `<head>\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`),
  };
}

export default defineConfig({
  // Caminhos relativos: o mesmo build roda em qualquer pasta ou endereço.
  base: "./",
  plugins: [react(), tailwindcss(), contentSecurityPolicy()],
  build: { target: "es2022", sourcemap: true },
});
