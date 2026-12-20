import { MemoryTreeStore, Settings, SpaceTree, type SaveState } from "@morphea/core";
import { PluginHost, Y, type DocumentTypeDefinition, type Workspace } from "@morphea/plugin-api";
import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { documentMarkdown, exportSpace } from "../src/export/export";
import { frontmatter } from "../src/export/frontmatter";
import { buildExportPlan, safeName } from "../src/export/plan";
import type { SpaceSession } from "../src/session";

/** Tipo de teste: o texto de "t" e, numa linha, os links de "links" como o app manda escrever. */
const pageType: DocumentTypeDefinition = {
  id: "page",
  title: "Página",
  icon: "file-text",
  mount: () => ({ dispose() {} }),
  exporter: {
    extension: "md",
    mimeType: "text/markdown",
    run: (doc, _node, context) => {
      const links = doc.getArray<[string, string]>("links").toArray();
      const text = links.map(([target, name]) => `[[${context?.linkText(target ? { target, name } : { name }) ?? name}]]`);
      const files = doc.getArray<string>("assets").toArray().map((ref) => `![[${context?.attachment?.(ref) ?? "?"}]]`);
      return [doc.getText("t").toString(), ...text, ...files].filter(Boolean).join("\n") + "\n";
    },
  },
};
const drawing: DocumentTypeDefinition = { id: "drawing", title: "Desenho", icon: "pen", mount: () => ({ dispose() {} }) };

function setup(name = "Faculdade") {
  let n = 0;
  let time = 1000;
  const tree = new SpaceTree(new MemoryTreeStore(), { newId: () => `n${++n}`, now: () => (time += 10) });
  const docs = new Map<string, Y.Doc>();
  const docOf = (id: string) => {
    let doc = docs.get(id);
    if (!doc) docs.set(id, (doc = new Y.Doc()));
    return doc;
  };
  const session = {
    id: "s",
    name,
    color: null,
    tree,
    files: undefined as never,
    saveState: "saved" as SaveState,
    onSaveState: () => () => undefined,
    openDocument: async (id: string) => ({ doc: docOf(id), release: async () => undefined }),
    flush: async () => undefined,
    assets: {
      put: async () => "",
      read: async (hash: string) => new TextEncoder().encode(`bytes de ${hash.slice(0, 4)}`),
      info: (hash: string) =>
        hash.startsWith("a") ? { name: "foto.png", mime: "image/png", size: 1 } : hash.startsWith("b") ? { name: "foto.png", mime: "image/png", size: 2 } : null,
    },
  };
  const host = new PluginHost({ settings: new Settings(), workspace: {} as Workspace });
  host.documentTypes.register(pageType);
  host.documentTypes.register(drawing);
  return { tree, session: session as SpaceSession, host, docOf };
}

describe("nomes de arquivo", () => {
  it("troca o que o Windows e os [[links]] não aceitam", () => {
    expect(safeName('P1: SQL / "joins"?')).toBe("P1- SQL - -joins--");
    expect(safeName("Resumo #2 [final]")).toBe("Resumo -2 -final-");
    expect(safeName("con")).toBe("con_");
    expect(safeName("fim. ")).toBe("fim");
    expect(safeName("  ")).toBe("Sem nome");
  });
});

describe("plano da exportação", () => {
  it("pastas para estruturas, página associada dentro da pasta, repetidos com (2)", () => {
    const { tree, host } = setup();
    const bd = tree.createStructure({ kind: "project", name: "Banco de Dados" });
    tree.attachNote(bd.id, { name: "Sobre", docType: "page" });
    const a = tree.createDocument({ name: "Banco de Dados", docType: "page", parentId: bd.id });
    const b = tree.createDocument({ name: "aula", docType: "page", parentId: bd.id });
    const c = tree.createDocument({ name: "Aula", docType: "page", parentId: bd.id });
    const space = tree.attachNote(null, { name: "Início", docType: "page" });
    const desenho = tree.createDocument({ name: "Esquema", docType: "drawing" });
    const lixo = tree.createDocument({ name: "Lixo", docType: "page" });
    tree.moveToTrash(lixo.id);

    const plan = buildExportPlan(tree.resolved(), host, "Faculdade");
    const note = tree.noteOf(bd.id);
    expect(Object.fromEntries([...plan.files].map(([id, p]) => [tree.get(id)?.name, p]))).toEqual({
      Início: "Faculdade.md",
      Sobre: "Banco de Dados/Banco de Dados.md",
      "Banco de Dados": "Banco de Dados/Banco de Dados (2).md",
      aula: "Banco de Dados/aula.md",
      Aula: "Banco de Dados/Aula (2).md",
    });
    expect(plan.files.get(note?.id ?? "")).toBe("Banco de Dados/Banco de Dados.md");
    expect([a, b, c, space].every((d) => plan.files.has(d.id))).toBe(true);
    expect(plan.skipped.map((s) => s.id)).toEqual([desenho.id]);
  });

  it("links pelo nome quando é único, pelo menor caminho quando não é", () => {
    const { tree, host } = setup();
    const bd = tree.createStructure({ kind: "project", name: "BD" });
    const calc = tree.createStructure({ kind: "project", name: "Cálculo" });
    const resumoBd = tree.createDocument({ name: "Resumo", docType: "page", parentId: bd.id });
    const resumoCalc = tree.createDocument({ name: "Resumo", docType: "page", parentId: calc.id });
    const unico = tree.createDocument({ name: "Prova: P1", docType: "page", parentId: bd.id });
    const { context } = buildExportPlan(tree.resolved(), host, "S");
    expect(context.linkText({ target: resumoBd.id, name: "Resumo" })).toBe("BD/Resumo");
    expect(context.linkText({ target: resumoCalc.id, name: "Resumo" })).toBe("Cálculo/Resumo");
    expect(context.linkText({ target: unico.id, name: "Prova: P1" })).toBe("Prova- P1");
    // Sem ID vale o nome, como no app; sem documento, fica o nome escrito.
    expect(context.linkText({ name: "prova: p1" })).toBe("Prova- P1");
    expect(context.linkText({ name: "Não existe" })).toBe("Não existe");
  });
});

describe("frontmatter", () => {
  const byName = { linkText: (l: { name: string }) => l.name };
  it("no formato do Obsidian, com aspas só quando precisa", () => {
    const types = new Map([
      ["prazo", "date"],
      ["assuntos", "tags"],
      ["professor", "link"],
      ["nota", "text"],
      ["vazia", "list"],
    ] as const);
    expect(
      frontmatter(
        {
          prazo: "2026-12-20",
          assuntos: ["sql", "joins"],
          professor: { target: "x", name: "Prof. Ana" },
          nota: "10: ótima",
          vazia: [],
          "sem tipo": "yes",
        },
        types,
        byName,
      ),
    ).toBe(
      [
        "---",
        "prazo: 2026-12-20",
        "assuntos:",
        "  - sql",
        "  - joins",
        'professor: "[[Prof. Ana]]"',
        'nota: "10: ótima"',
        "vazia: []",
        'sem tipo: "yes"',
        "---",
        "",
        "",
      ].join("\n"),
    );
    expect(frontmatter(undefined, new Map(), byName)).toBe("");
  });

  it("valor fora do tipo atual sai como texto", () => {
    expect(frontmatter({ prazo: "amanhã" }, new Map([["prazo", "date"]] as const), byName)).toBe(
      "---\nprazo: amanhã\n---\n\n",
    );
  });
});

describe("exportar o Space", () => {
  it("gera um .zip com a pasta do Space, frontmatter e links pelo caminho", async () => {
    const { tree, session, host, docOf } = setup();
    const bd = tree.createStructure({ kind: "project", name: "BD" });
    tree.setProperty(bd.id, "professor", "Ana", "text");
    tree.attachNote(bd.id, { name: "Sobre", docType: "page" });
    const resumo = tree.createDocument({ name: "Resumo", docType: "page", parentId: bd.id });
    const outro = tree.createDocument({ name: "Resumo", docType: "page" });
    const indice = tree.createDocument({ name: "Índice", docType: "page" });
    tree.setProperty(indice.id, "tags", ["inicio"], "tags");
    docOf(resumo.id).getText("t").insert(0, "Joins");
    docOf(indice.id).getArray<[string, string]>("links").push([[resumo.id, "Resumo"], ["", "Nada"]]);
    tree.createDocument({ name: "Esquema", docType: "drawing" });

    const result = await exportSpace(session, host);
    expect(result.fileName).toBe("Faculdade.zip");
    expect(result.documents).toBe(4);
    expect(result.skipped).toEqual(["Esquema"]);
    const files = Object.fromEntries(Object.entries(unzipSync(result.zip)).map(([p, b]) => [p, strFromU8(b)]));
    expect(Object.keys(files).sort()).toEqual([
      "Faculdade/BD/BD.md",
      "Faculdade/BD/Resumo.md",
      "Faculdade/Resumo.md",
      "Faculdade/Índice.md",
    ]);
    expect(files["Faculdade/BD/BD.md"]).toBe("---\nprofessor: Ana\n---\n\n\n");
    expect(files["Faculdade/Índice.md"]).toBe("---\ntags:\n  - inicio\n---\n\n[[BD/Resumo]]\n[[Nada]]\n");
    expect(outro.id).toBeTruthy();
    // A visão Markdown mostra o mesmo texto da exportação.
    expect(await documentMarkdown(session, host, indice.id)).toBe(files["Faculdade/Índice.md"]);
  });
});

describe("anexos na exportação (ADR-040)", () => {
  it("vão para anexos/ com o nome original, sem repetir; a capa entra no frontmatter", async () => {
    const { tree, session, host, docOf } = setup();
    const a = `asset:${"a".repeat(64)}`;
    const b = `asset:${"b".repeat(64)}`;
    const aula = tree.createDocument({ name: "Aula", docType: "page" });
    tree.setCover(aula.id, a);
    docOf(aula.id).getArray<string>("assets").push([a, b, a]);
    const result = await exportSpace(session, host);
    const files = Object.fromEntries(Object.entries(unzipSync(result.zip)).map(([p, d]) => [p, strFromU8(d)]));
    expect(Object.keys(files).sort()).toEqual([
      "Faculdade/Aula.md",
      "Faculdade/anexos/foto (2).png",
      "Faculdade/anexos/foto.png",
    ]);
    expect(files["Faculdade/Aula.md"]).toBe('---\ncover: "[[foto.png]]"\n---\n\n![[foto.png]]\n![[foto (2).png]]\n![[foto.png]]\n');
    expect(files["Faculdade/anexos/foto.png"]).toBe("bytes de aaaa");
  });
});

describe("arquivos do Space na exportação (ADR-040)", () => {
  it("saem como são, com o nome do item; o link leva a extensão", async () => {
    const { tree, session, host, docOf } = setup();
    host.documentTypes.register({
      id: "file",
      title: "Arquivo",
      icon: "file",
      mount: () => ({ dispose() {} }),
      importFile: { accepts: ["*/*"], write: () => undefined },
      exporter: {
        extension: "",
        mimeType: "application/octet-stream",
        run: async (doc, _node, context) => (await context?.readAttachment?.(doc.getText("ref").toString())) ?? new Uint8Array(),
      },
    });
    const pdf = tree.createDocument({ name: "relatorio.pdf", docType: "file" });
    tree.createDocument({ name: "relatorio.pdf", docType: "file" });
    docOf(pdf.id).getText("ref").insert(0, `asset:${"a".repeat(64)}`);
    const indice = tree.createDocument({ name: "Índice", docType: "page" });
    docOf(indice.id).getArray<[string, string]>("links").push([[pdf.id, "relatorio.pdf"]]);
    const result = await exportSpace(session, host);
    const files = Object.fromEntries(Object.entries(unzipSync(result.zip)).map(([p, d]) => [p, strFromU8(d)]));
    expect(Object.keys(files).sort()).toEqual(["Faculdade/relatorio (2).pdf", "Faculdade/relatorio.pdf", "Faculdade/Índice.md"]);
    expect(files["Faculdade/relatorio.pdf"]).toBe("bytes de aaaa");
    expect(files["Faculdade/Índice.md"]).toBe("[[relatorio.pdf]]\n");
  });
});
