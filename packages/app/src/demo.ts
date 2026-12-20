import type { SpaceTree } from "@morphea/core";
import type { PluginHost } from "@morphea/plugin-api";

/** Conteúdo inicial de um documento da demonstração. */
export type DemoContent =
  | { readonly kind: "page"; readonly markdown: string }
  | { readonly kind: "text"; readonly text: string };

/**
 * Árvore de exemplo da demonstração, seguindo o exemplo da especificação:
 * no Space "Faculdade", cada disciplina é um projeto. Os documentos são
 * Páginas; "Ideias soltas" é uma Nota, para mostrar os dois tipos.
 */
export function seedDemo(tree: SpaceTree, host: PluginHost): Map<string, DemoContent> {
  const content = new Map<string, DemoContent>();
  const fallback = host.documentTypes.all()[0]?.id ?? "page";
  const pageType = host.documentTypes.get("page") ? "page" : fallback;
  const textType = host.documentTypes.get("text") ? "text" : fallback;
  const page = (name: string, parentId: string | null = null, markdown?: string) => {
    const node = tree.createDocument({ name, docType: pageType, parentId });
    if (markdown && pageType === "page") content.set(node.id, { kind: "page", markdown });
    return node;
  };

  const bd = tree.createStructure({ kind: "project", name: "Banco de Dados" });
  const bdNote = tree.attachNote(bd.id, { docType: pageType });
  if (pageType === "page") {
    content.set(bdNote.id, {
      kind: "page",
      markdown: [
        "Semestre 2026/2.",
        "Esta é a página associada do projeto. O botão » no fim da linha de “Banco de Dados” abre esta página; numa pasta ou projeto sem página, o botão + cria uma.",
        "## Provas",
        "- P1 (modelagem): 18/09\n- P2 (SQL): 06/11",
        "## Para fazer",
        "- [x] Escolher o tema do trabalho final\n- [ ] Entregar o diagrama ER\n- [ ] Revisar normalização antes da P1",
        "> Trabalho final: entrega em 27/11.",
      ].join("\n\n"),
    });
  }
  const provas = tree.createStructure({ kind: "folder", name: "Provas", parentId: bd.id });
  page("P1 — modelagem", provas.id);
  page(
    "P2 — SQL",
    provas.id,
    "Consultas que costumam cair:\n\n```sql\nSELECT a.nome, COUNT(*) AS disciplinas\nFROM aluno a\nJOIN matricula m ON m.aluno_id = a.id\nGROUP BY a.nome;\n```",
  );
  const trabalho = tree.createStructure({ kind: "project", name: "Trabalho final", parentId: bd.id });
  page("Proposta", trabalho.id);
  page("Diagrama ER", trabalho.id);
  const resumo = page(
    "Resumo de normalização",
    bd.id,
    [
      "## Formas normais",
      "| Forma | Regra |\n| --- | --- |\n| 1FN | Valores atômicos, sem grupos repetidos |\n| 2FN | 1FN e nada depende só de parte da chave |\n| 3FN | 2FN e nada depende de atributo que não seja chave |",
      "Digite **/** numa linha vazia para ver os blocos, ou use os atalhos de Markdown: **#** para título, **-** para lista, **[]** para tarefa.",
      "Dica: Ctrl+Shift+D insere a data de hoje (plugin de exemplo).",
    ].join("\n\n"),
  );
  tree.setIcon(resumo.id, "emoji:📘");

  const calc = tree.createStructure({ kind: "project", name: "Cálculo II" });
  tree.setIcon(page("Integrais por partes", calc.id).id, "lucide:sigma");
  page("Lista 3", calc.id);

  const arquivo = tree.createStructure({ kind: "folder", name: "Arquivo" });
  page("Semestre passado", arquivo.id);

  const ideias = tree.createDocument({ name: "Ideias soltas", docType: textType });
  content.set(ideias.id, {
    kind: "text",
    text: "Esta é uma Nota: texto puro, sem formatação, como um .txt.\n\nPara blocos, títulos e listas, crie uma Página.\n\nTudo o que você escreve aqui fica só na memória da demonstração.",
  });
  tree.attachNote(null, { name: "Início", docType: pageType });
  return content;
}
