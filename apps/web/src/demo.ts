import type { SpaceTree } from "@morphea/core";
import type { PluginHost } from "@morphea/plugin-api";

/**
 * Árvore de exemplo da demonstração, seguindo o exemplo da especificação:
 * no Space "Faculdade", cada disciplina é um projeto.
 */
export function seedDemo(tree: SpaceTree, host: PluginHost): void {
  const docType = (host.documentTypes.get("note") ?? host.documentTypes.all()[0])?.id ?? "note";
  const doc = (name: string, parentId: string | null = null) => tree.createDocument({ name, docType, parentId });

  const bd = tree.createStructure({ kind: "project", name: "Banco de Dados" });
  tree.attachNote(bd.id, { docType });
  const provas = tree.createStructure({ kind: "folder", name: "Provas", parentId: bd.id });
  doc("P1 — modelagem", provas.id);
  doc("P2 — SQL", provas.id);
  const trabalho = tree.createStructure({ kind: "project", name: "Trabalho final", parentId: bd.id });
  doc("Proposta", trabalho.id);
  doc("Diagrama ER", trabalho.id);
  doc("Resumo de normalização", bd.id);

  const calc = tree.createStructure({ kind: "project", name: "Cálculo II" });
  doc("Integrais por partes", calc.id);
  doc("Lista 3", calc.id);

  const arquivo = tree.createStructure({ kind: "folder", name: "Arquivo" });
  doc("Semestre passado", arquivo.id);

  doc("Ideias soltas");
  tree.attachNote(null, { name: "Início", docType });
}
