import { type NodeId, type ResolvedTree } from "@morphea/core";
import type { PluginHost } from "@morphea/plugin-api";
import { strToU8, zipSync, type Zippable } from "fflate";
import { metadataOwner } from "../metadata/Metadata";
import type { SpaceSession } from "../session";
import { frontmatter } from "./frontmatter";
import { ATTACHMENTS_DIR, buildExportPlan, safeName, type ExportPlan } from "./plan";

/** Conteúdo de um documento exportado; Markdown já com o frontmatter. */
export async function exportDocument(
  session: SpaceSession,
  host: PluginHost,
  tree: ResolvedTree,
  plan: ExportPlan,
  id: NodeId,
): Promise<string | Uint8Array | null> {
  const node = tree.nodes.get(id);
  const exporter = host.documentTypes.get(node?.docType ?? "")?.exporter;
  if (!node || !exporter) return null;
  const handle = await session.openDocument(id);
  try {
    const body = await exporter.run(handle.doc, node, plan.context);
    if (typeof body !== "string" || exporter.extension !== "md") return body;
    // A página associada mostra as propriedades da estrutura (ADR-030).
    const owner = tree.nodes.get(metadataOwner(tree, id));
    // Capa com imagem: o arquivo vai para anexos/ (ADR-040). Cor não tem como ir.
    const cover = node.cover ? plan.context.attachment?.(node.cover) : null;
    const extra = cover ? [`cover: ${JSON.stringify(`[[${cover}]]`)}`] : [];
    return frontmatter(owner?.properties, session.tree.propertyTypes(), plan.context, extra) + body;
  } finally {
    await handle.release();
  }
}

/** Um documento sozinho, para a visão Markdown: com os links como na exportação. */
export async function documentMarkdown(
  session: SpaceSession,
  host: PluginHost,
  id: NodeId,
  blockRefs?: ReadonlySet<string>,
): Promise<string | null> {
  const tree = session.tree.resolved();
  const plan = buildExportPlan(tree, host, session.name, session.assets, blockRefs);
  const out = await exportDocument(session, host, tree, plan, id);
  return typeof out === "string" ? out : null;
}

export interface SpaceExport {
  readonly fileName: string;
  readonly zip: Uint8Array;
  readonly documents: number;
  /** Documentos que ficaram de fora: sem exportador ou ilegíveis. */
  readonly skipped: readonly string[];
}

/**
 * O Space inteiro num .zip: uma pasta com o nome do Space e, dentro, as
 * pastas e arquivos que o Obsidian abre como um cofre (ADR-037).
 */
export async function exportSpace(session: SpaceSession, host: PluginHost, blockRefs?: ReadonlySet<string>): Promise<SpaceExport> {
  const tree = session.tree.resolved();
  const root = safeName(session.name);
  const plan = buildExportPlan(tree, host, session.name, session.assets, blockRefs);
  const files: Zippable = {};
  const skipped = plan.skipped.map((n) => n.name);
  let documents = 0;
  for (const [id, path] of plan.files) {
    try {
      const content = await exportDocument(session, host, tree, plan, id);
      if (content === null) continue;
      files[`${root}/${path}`] = typeof content === "string" ? strToU8(content) : content;
      documents++;
    } catch {
      skipped.push(tree.nodes.get(id)?.name ?? id);
    }
  }
  // Os anexos citados pelos documentos exportados, com o nome original.
  for (const [hash, name] of plan.attachments) {
    const bytes = await session.assets?.read(hash);
    if (bytes) files[`${root}/${ATTACHMENTS_DIR}/${name}`] = bytes;
    else skipped.push(name);
  }
  if (documents === 0) files[`${root}/`] = {};
  return { fileName: `${root}.zip`, zip: zipSync(files, { level: 6 }), documents, skipped };
}
