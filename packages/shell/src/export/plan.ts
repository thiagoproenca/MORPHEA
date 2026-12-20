import type { NodeId, ParentId, ResolvedTree, TreeNode } from "@morphea/core";
import type { ExportContext, LinkRef, PluginHost } from "@morphea/plugin-api";
import { resolveLink } from "../knowledge/links";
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
}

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

export function buildExportPlan(tree: ResolvedTree, host: PluginHost, spaceName: string): ExportPlan {
  const files = new Map<NodeId, string>();
  const skipped: TreeNode[] = [];
  const extensionOf = (node: TreeNode) => host.documentTypes.get(node.docType ?? "")?.exporter?.extension;

  const place = (node: TreeNode, dir: string, folder: Folder, base: string) => {
    const extension = extensionOf(node);
    if (!extension) {
      skipped.push(node);
      return;
    }
    files.set(node.id, `${dir}${folder.take(base, `.${extension}`)}.${extension}`);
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
  for (const [id, path] of files) stems.set(id, path.replace(/\.[^./]+$/, ""));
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

  const context: ExportContext = {
    linkText: (link: LinkRef) => {
      const resolved = resolveLink(tree, link);
      const id = resolved.status === "ok" ? resolved.id : undefined;
      return (id !== undefined ? linkPath(id) : undefined) ?? link.name;
    },
  };
  return { files, skipped, context };
}
