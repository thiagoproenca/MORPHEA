import type { NodeId, ParentId, ResolvedTree, TreeNode } from "@morphea/core";
import type { ExportContext, LinkRef, PluginHost } from "@morphea/plugin-api";
import { assetHash } from "../assets/assets";
import { resolveLink } from "../knowledge/links";
import type { SessionAssets } from "../session";
import { fold } from "../knowledge/search-index";

/**
 * Onde cada item do Space vai parar na exportação (ADR-037): estruturas viram
 * pastas, documentos viram arquivos, e a página associada de uma estrutura
 * fica dentro da pasta com o mesmo nome dela, como as "folder notes" do
 * Obsidian. Nomes que o Windows ou o Obsidian não aceitam são trocados, e
 * nomes repetidos na mesma pasta ganham " (2)".
 */
export interface ExportPlan {
  /** Caminho de cada documento exportado, relativo à pasta do Space, com extensão. */
  readonly files: ReadonlyMap<NodeId, string>;
  /** Documentos sem exportador (tipo de plugin desativado, por exemplo). */
  readonly skipped: readonly TreeNode[];
  /** Os wikilinks escritos como o Obsidian os acha: nome, ou caminho quando há outro igual. */
  readonly context: ExportContext;
  /**
   * Anexos citados até agora na exportação: hash → nome do arquivo em
   * anexos/ (ADR-040). Preenchido enquanto os documentos são exportados.
   */
  readonly attachments: ReadonlyMap<string, string>;
}

/** Pasta dos anexos dentro da pasta do Space exportada. */
export const ATTACHMENTS_DIR = "anexos";

/** Caracteres que o Windows não aceita em nomes, e os que quebram um `[[link]]`. */
const INVALID = /[\\/:*?"<>|#^[\]\u0000-\u001f]/g;
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i;

export function safeName(name: string): string {
  let safe = name.replace(INVALID, "-").replace(/[. ]+$/, "").trim();
  if (safe === "") safe = "Sem nome";
  if (RESERVED.test(safe)) safe = `${safe}_`;
  // Longe do limite de 255 bytes por nome, deixando espaço para " (2)" e a extensão.
  return safe.length > 120 ? safe.slice(0, 120).trimEnd() : safe;
}

/** Nomes já usados numa pasta, sem diferença de maiúsculas (o Windows não diferencia). */
class Folder {
  private readonly used = new Set<string>();

  take(base: string, extension = ""): string {
    for (let n = 1; ; n++) {
      const name = n === 1 ? base : `${base} (${n})`;
      const key = `${name}${extension}`.toLocaleLowerCase("pt-BR");
      if (this.used.has(key)) continue;
      this.used.add(key);
      return name;
    }
  }
}

export function buildExportPlan(
  tree: ResolvedTree,
  host: PluginHost,
  spaceName: string,
  assets?: SessionAssets,
  blockRefs?: ReadonlySet<string>,
): ExportPlan {
  const files = new Map<NodeId, string>();
  const skipped: TreeNode[] = [];
  const extensionOf = (node: TreeNode) => host.documentTypes.get(node.docType ?? "")?.exporter?.extension;

  const place = (node: TreeNode, dir: string, folder: Folder, base: string) => {
    let extension = extensionOf(node);
    if (extension === undefined) {
      skipped.push(node);
      return;
    }
    // Extensão vazia: o nome já traz a dele ("relatorio.pdf", ADR-040).
    if (extension === "") {
      const dot = base.lastIndexOf(".");
      if (dot > 0) {
        extension = base.slice(dot + 1);
        base = base.slice(0, dot);
      }
    }
    const suffix = extension ? `.${extension}` : "";
    files.set(node.id, `${dir}${folder.take(base, suffix)}${suffix}`);
  };

  const walk = (parent: ParentId, dir: string, folderName: string) => {
    const folder = new Folder();
    // A página associada fica com o nome da pasta, antes de qualquer outro item.
    const noteId = tree.noteOf.get(parent);
    const note = noteId === undefined ? undefined : tree.nodes.get(noteId);
    if (note && !tree.trashed.has(note.id)) place(note, dir, folder, folderName);
    for (const child of tree.childrenOf.get(parent) ?? []) {
      if (tree.trashed.has(child.id)) continue;
      if (child.kind === "document") place(child, dir, folder, safeName(child.name));
      else {
        const name = folder.take(safeName(child.name));
        walk(child.id, `${dir}${name}/`, name);
      }
    }
  };
  walk(null, "", safeName(spaceName));

  // Para cada arquivo, o caminho sem extensão, para os links.
  const stems = new Map<NodeId, string>();
  // No Obsidian só o .md vale sem extensão no [[link]]; os outros levam a dela.
  for (const [id, path] of files) stems.set(id, path.replace(/\.md$/, ""));
  const allStems = [...stems.values()].map(fold);
  const shortest = new Map<NodeId, string>();
  const linkPath = (id: NodeId): string | undefined => {
    const cached = shortest.get(id);
    if (cached !== undefined) return cached;
    const stem = stems.get(id);
    if (stem === undefined) return undefined;
    const parts = stem.split("/");
    let chosen = stem;
    for (let n = 1; n < parts.length; n++) {
      const suffix = parts.slice(-n).join("/");
      const key = fold(suffix);
      const matches = allStems.filter((s) => s === key || s.endsWith(`/${key}`)).length;
      if (matches === 1) {
        chosen = suffix;
        break;
      }
    }
    shortest.set(id, chosen);
    return chosen;
  };

  // Anexos: nome original, sem repetir dentro de anexos/ (o Obsidian acha pelo nome).
  const attachments = new Map<string, string>();
  const attachmentFolder = new Folder();
  const context: ExportContext = {
    ...(blockRefs ? { blockRefs } : {}),
    linkText: (link: LinkRef) => {
      const resolved = resolveLink(tree, link);
      const id = resolved.status === "ok" ? resolved.id : undefined;
      return (id !== undefined ? linkPath(id) : undefined) ?? link.name;
    },
    readAttachment: async (ref: string) => {
      const hash = assetHash(ref);
      return hash ? ((await assets?.read(hash)) ?? null) : null;
    },
    attachment: (ref: string) => {
      const hash = assetHash(ref);
      const info = hash ? assets?.info(hash) : null;
      if (!hash || !info) return null;
      const known = attachments.get(hash);
      if (known) return known;
      const dot = info.name.lastIndexOf(".");
      const extension = dot > 0 ? safeName(info.name.slice(dot + 1)).replace(/\s/g, "") : "";
      const base = safeName(dot > 0 ? info.name.slice(0, dot) : info.name);
      const name = `${attachmentFolder.take(base, extension ? `.${extension}` : "")}${extension ? `.${extension}` : ""}`;
      attachments.set(hash, name);
      return name;
    },
  };
  return { files, skipped, context, attachments };
}
