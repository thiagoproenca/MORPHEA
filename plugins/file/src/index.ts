import { definePlugin, type EditorContext, type EditorInstance } from "@morphea/plugin-api";
import { FILE_KEY, formatSize, iconFor, readFile, viewerFor, writeFile } from "./file";

export { FILE_KEY, readFile, viewerFor, writeFile } from "./file";

/** Texto grande demais para mostrar inteiro: o resto fica para salvar uma cópia. */
const TEXT_LIMIT = 512 * 1024;

/**
 * Visualizador de um arquivo do Space (ADR-040): PDF no leitor do navegador,
 * imagem, vídeo, áudio e texto; o resto ganha uma ficha com "Salvar uma
 * cópia". Só leitura: o arquivo é o que foi colocado no Space.
 */
export function mountFileViewer(container: HTMLElement, context: EditorContext): EditorInstance {
  const doc = container.ownerDocument;
  const root = doc.createElement("div");
  root.className = "mo-file";
  Object.assign(root.style, {
    display: "flex",
    flex: "1 0 auto",
    flexDirection: "column",
    alignItems: "center",
    gap: "var(--mo-space-3)",
    padding: "var(--mo-space-3) var(--mo-space-6) var(--mo-space-8)",
    color: "var(--mo-text)",
  });
  container.appendChild(root);
  let disposed = false;

  const render = () => {
    root.replaceChildren();
    const file = readFile(context.doc);
    if (!file) {
      root.append(message(doc, "Este arquivo está vazio ou foi gravado por outra versão."));
      return;
    }
    const viewer = viewerFor(file.mime, file.name);
    root.append(card(doc, context, file.name, file.mime, file.size, iconFor(viewer), file.ref));
    if (!context.assets) {
      root.append(message(doc, "Este Space não guarda anexos aqui."));
      return;
    }
    const assets = context.assets;
    void assets.url(file.ref).then(
      async (url) => {
        if (disposed) return;
        const view = await buildViewer(doc, viewer, url, file.name);
        if (!disposed && view) root.append(view);
      },
      () => !disposed && root.append(message(doc, "O arquivo não foi encontrado na pasta do Space.")),
    );
  };
  render();
  const map = context.doc.getMap(FILE_KEY);
  map.observe(render);

  return {
    dispose: () => {
      disposed = true;
      map.unobserve(render);
      root.remove();
    },
    focus: () => root.querySelector<HTMLElement>("button, video, audio, iframe")?.focus(),
  };
}

async function buildViewer(doc: Document, viewer: string, url: string, name: string): Promise<HTMLElement | null> {
  const fill = { width: "100%", maxWidth: "var(--mo-doc-width, 46rem)" };
  switch (viewer) {
    case "pdf": {
      // O leitor de PDF do navegador (Chromium, Firefox, WebView2).
      const frame = doc.createElement("iframe");
      frame.src = url;
      frame.title = name;
      Object.assign(frame.style, { ...fill, maxWidth: "none", height: "80vh", border: "1px solid var(--mo-border)", borderRadius: "var(--mo-radius-control)" });
      return frame;
    }
    case "image": {
      const img = doc.createElement("img");
      img.src = url;
      img.alt = name;
      Object.assign(img.style, { maxWidth: "100%", height: "auto", borderRadius: "var(--mo-radius-control)" });
      return img;
    }
    case "video":
    case "audio": {
      const media = doc.createElement(viewer);
      media.src = url;
      media.controls = true;
      media.setAttribute("aria-label", name);
      Object.assign(media.style, viewer === "video" ? { ...fill, maxWidth: "100%" } : fill);
      return media;
    }
    case "text": {
      const response = await fetch(url);
      const blob = await response.blob();
      const text = await blob.slice(0, TEXT_LIMIT).text();
      const pre = doc.createElement("pre");
      pre.textContent = blob.size > TEXT_LIMIT ? `${text}\n\n… (arquivo maior que 512 KB: salve uma cópia para ver o resto)` : text;
      pre.setAttribute("aria-label", `Conteúdo de ${name}`);
      Object.assign(pre.style, {
        ...fill,
        boxSizing: "border-box",
        margin: "0",
        padding: "var(--mo-space-4)",
        whiteSpace: "pre-wrap",
        overflowWrap: "anywhere",
        fontFamily: "var(--mo-font-mono)",
        fontSize: "13px",
        background: "var(--mo-bg-panel)",
        border: "1px solid var(--mo-border)",
        borderRadius: "var(--mo-radius-control)",
      });
      return pre;
    }
    default:
      return null;
  }
}

/** Ficha do arquivo: tipo, tamanho e "Salvar uma cópia". */
function card(
  doc: Document,
  context: EditorContext,
  name: string,
  mime: string,
  size: number,
  _icon: string,
  ref: string,
): HTMLElement {
  const box = doc.createElement("div");
  Object.assign(box.style, {
    display: "flex",
    alignItems: "center",
    gap: "var(--mo-space-3)",
    width: "100%",
    maxWidth: "var(--mo-doc-width, 46rem)",
    color: "var(--mo-text-muted)",
    fontSize: "var(--mo-font-size-small)",
  });
  const info = doc.createElement("span");
  info.style.flex = "1";
  info.textContent = `${mime || "arquivo"} · ${formatSize(size)}`;
  box.append(info);
  const download = context.assets?.download;
  if (download) {
    const button = doc.createElement("button");
    button.type = "button";
    button.textContent = "Salvar uma cópia";
    Object.assign(button.style, {
      padding: "var(--mo-space-1) var(--mo-space-3)",
      border: "1px solid var(--mo-border)",
      borderRadius: "var(--mo-radius-control)",
      background: "var(--mo-bg-panel)",
      color: "var(--mo-text)",
      font: "inherit",
      cursor: "pointer",
    });
    button.addEventListener("click", () => void download(ref, name));
    box.append(button);
  }
  return box;
}

function message(doc: Document, text: string): HTMLElement {
  const p = doc.createElement("p");
  p.textContent = text;
  Object.assign(p.style, { color: "var(--mo-text-muted)", margin: "var(--mo-space-6) 0" });
  return p;
}

export default definePlugin({
  manifest: {
    id: "file",
    name: "Arquivo",
    version: "0.1.0",
    minApiVersion: "0.2.6",
    description: "PDF, imagem, vídeo, áudio ou qualquer arquivo colocado no Space, com visualizador.",
    author: "MORPHÈA",
  },
  activate(context) {
    context.registerDocumentType({
      id: "file",
      title: "Arquivo",
      icon: "file",
      // Criado importando um arquivo, não do zero.
      createLabel: "Importar arquivo",
      mount: mountFileViewer,
      // `![[relatorio.pdf]]` numa Página: o mesmo visualizador (ADR-041).
      embed: (container, embedContext) => mountFileViewer(container, { ...embedContext, readOnly: true }),
      importFile: { accepts: ["*/*"], write: writeFile },
      // O arquivo sai como é, com o nome do documento (que já tem a extensão).
      exporter: {
        extension: "",
        mimeType: "application/octet-stream",
        run: async (doc, _node, exportContext) => {
          const file = readFile(doc);
          const bytes = file ? await exportContext?.readAttachment?.(file.ref) : null;
          return bytes ?? new Uint8Array();
        },
      },
      // O nome entra na busca pela árvore; o texto de dentro do PDF fica para depois.
      index: () => ({ text: "" }),
    });
  },
});
