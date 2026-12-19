import type { SpaceTree } from "@morphea/core";
import type { PluginHost } from "@morphea/plugin-api";

/**
 * Árvore de exemplo da demonstração, seguindo o exemplo da especificação:
 * no Space "Faculdade", cada disciplina é um projeto.
 */
export function seedDemo(tree: SpaceTree, host: PluginHost): Map<string, string> {
  const content = new Map<string, string>();
  const docType = (host.documentTypes.get("note") ?? host.documentTypes.all()[0])?.id ?? "note";
  const doc = (name: string, parentId: string | null = null) => tree.createDocument({ name, docType, parentId });

  const bd = tree.createStructure({ kind: "project", name: "Banco de Dados" });
  const bdNote = tree.attachNote(bd.id, { docType });
  content.set(
    bdNote.id,
    "Banco de Dados — 2026/2\n\nEsta é a nota associada do projeto. O botão » no fim da linha de “Banco de Dados” abre esta página; numa pasta ou projeto sem nota, o botão + cria uma.\n\nProvas\n- P1 (modelagem): 18/09\n- P2 (SQL): 06/11\n\nTrabalho final: entrega em 27/11.",
  );
  const provas = tree.createStructure({ kind: "folder", name: "Provas", parentId: bd.id });
  doc("P1 — modelagem", provas.id);
  doc("P2 — SQL", provas.id);
  const trabalho = tree.createStructure({ kind: "project", name: "Trabalho final", parentId: bd.id });
  doc("Proposta", trabalho.id);
  doc("Diagrama ER", trabalho.id);
  const resumo = doc("Resumo de normalização", bd.id);
  content.set(
    resumo.id,
    "Formas normais\n\n1FN: valores atômicos, sem grupos repetidos.\n2FN: 1FN e nenhum atributo depende só de parte da chave.\n3FN: 2FN e nenhum atributo depende de outro atributo que não seja chave.\n\nDica: use Ctrl+Shift+D para inserir a data de hoje (plugin de exemplo).",
  );

  const calc = tree.createStructure({ kind: "project", name: "Cálculo II" });
  doc("Integrais por partes", calc.id);
  doc("Lista 3", calc.id);

  const arquivo = tree.createStructure({ kind: "folder", name: "Arquivo" });
  doc("Semestre passado", arquivo.id);

  const ideias = doc("Ideias soltas");
  content.set(ideias.id, "Este é um documento de Texto, o tipo provisório do M0.\n\nTudo o que você escreve aqui fica só na memória da demonstração.");
  tree.attachNote(null, { name: "Início", docType });
  return content;
}
