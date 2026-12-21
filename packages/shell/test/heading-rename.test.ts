import { MemoryTreeStore, Settings, SpaceTree, type SaveState } from "@morphea/core";
import { PluginHost, Y, type DocumentTypeDefinition, type LinkRef, type Workspace } from "@morphea/plugin-api";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HEADING_RENAME_DELAY, LinkIndex, type HeadingRenameReport } from "../src/knowledge/link-index";
import type { SpaceSession } from "../src/session";

/**
 * Tipo de teste: títulos num Y.Array "h" de [id, texto]; links num Y.Array
 * "links" de [target, name, heading].
 */
const type: DocumentTypeDefinition = {
  id: "page",
  title: "Página",
  icon: "file-text",
  mount: () => ({ dispose() {} }),
  index: (doc) => {
    const h = doc.getArray<[string, string]>("h").toArray();
    return {
      text: "",
      headings: h.map(([, t]) => t),
      headingIds: h.map(([id]) => id),
      links: doc
        .getArray<[string, string, string]>("links")
        .toArray()
        .filter(([target, name]) => target || name)
        .map(([target, name, heading]) => ({ ...(target ? { target } : {}), name, ...(heading ? { heading } : {}) })),
    };
  },
  renameHeadingLinks: (doc, rename) => {
    const arr = doc.getArray<[string, string, string]>("links");
    let changed = 0;
    doc.transact(() => {
      arr.toArray().forEach(([target, name, heading], i) => {
        const link: LinkRef = { ...(target ? { target } : {}), name, heading };
        if (heading.toLowerCase() !== rename.from.toLowerCase() || !rename.matches(link)) return;
        arr.delete(i, 1);
        arr.insert(i, [[target, name, rename.to]]);
        changed++;
      });
    });
    return changed;
  },
};

function setup() {
  let n = 0;
  const tree = new SpaceTree(new MemoryTreeStore(), { newId: () => `n${++n}` });
  const docs = new Map<string, Y.Doc>();
  const docOf = (id: string) => {
    let doc = docs.get(id);
    if (!doc) docs.set(id, (doc = new Y.Doc()));
    return doc;
  };
  const session = {
    id: "s",
    name: "S",
    color: null,
    tree,
    files: undefined as never,
    saveState: "saved" as SaveState,
    onSaveState: () => () => undefined,
    openDocument: async (id: string) => ({ doc: docOf(id), release: async () => undefined }),
    flush: async () => undefined,
  };
  const host = new PluginHost({ settings: new Settings(), workspace: {} as Workspace });
  host.documentTypes.register(type);
  return { tree, session: session as SpaceSession, host, docOf };
}

const setHeading = (doc: Y.Doc, i: number, text: string) => {
  const h = doc.getArray<[string, string]>("h");
  const [id] = h.get(i);
  doc.transact(() => {
    h.delete(i, 1);
    h.insert(i, [[id, text]]);
  });
};
const headingsOfLinks = (doc: Y.Doc) => doc.getArray<[string, string, string]>("links").toArray().map(([, , h]) => h);

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("Renomear um título atualiza os links (ADR-045)", () => {
  it("espera o título parar de mudar, troca nos outros documentos e no próprio, e só onde aponta para ele", async () => {
    const { tree, session, host, docOf } = setup();
    const aula = tree.createDocument({ name: "Aula", docType: "page" });
    const resumo = tree.createDocument({ name: "Resumo", docType: "page" });
    const outra = tree.createDocument({ name: "Outra", docType: "page" });
    docOf(aula.id).getArray("h").push([["b1", "Introdução"], ["b2", "Métodos"]]);
    docOf(aula.id).getArray("links").push([["", "", "Introdução"]]);
    docOf(resumo.id).getArray("links").push([[aula.id, "Aula", "Introdução"], ["", "aula", "Introdução"], [outra.id, "Outra", "Introdução"]]);
    docOf(outra.id).getArray("h").push([["c1", "Introdução"]]);
    const index = new LinkIndex(session, host);
    await index.start();
    const reports: HeadingRenameReport[] = [];
    index.onHeadingRenamed = (r) => reports.push(r);

    // Digitando: "Introdução" → "Visão" → "Visão geral". Uma atualização só, do texto de antes.
    setHeading(docOf(aula.id), 0, "Visão");
    index.indexDoc(aula.id, docOf(aula.id));
    await vi.advanceTimersByTimeAsync(HEADING_RENAME_DELAY / 2);
    setHeading(docOf(aula.id), 0, "Visão geral");
    index.indexDoc(aula.id, docOf(aula.id));
    await vi.advanceTimersByTimeAsync(HEADING_RENAME_DELAY);
    await index.idle();

    expect(headingsOfLinks(docOf(resumo.id))).toEqual(["Visão geral", "Visão geral", "Introdução"]);
    expect(headingsOfLinks(docOf(aula.id))).toEqual(["Visão geral"]);
    expect(reports).toEqual([{ from: "Introdução", to: "Visão geral", links: 3 }]);
    expect(index.linksFrom(resumo.id)[0]).toMatchObject({ heading: "Visão geral" });
    index.dispose();
  });

  it("não mexe quando o título fica vazio, só muda maiúsculas ou outro título ainda tem o texto antigo", async () => {
    const { tree, session, host, docOf } = setup();
    const aula = tree.createDocument({ name: "Aula", docType: "page" });
    const resumo = tree.createDocument({ name: "Resumo", docType: "page" });
    docOf(aula.id).getArray("h").push([["b1", "Revisão"], ["b2", "Revisão"]]);
    docOf(resumo.id).getArray("links").push([[aula.id, "Aula", "Revisão"]]);
    const index = new LinkIndex(session, host);
    await index.start();

    setHeading(docOf(aula.id), 0, "");
    index.indexDoc(aula.id, docOf(aula.id));
    setHeading(docOf(aula.id), 0, "REVISÃO");
    index.indexDoc(aula.id, docOf(aula.id));
    await vi.advanceTimersByTimeAsync(HEADING_RENAME_DELAY * 2);
    expect(headingsOfLinks(docOf(resumo.id))).toEqual(["Revisão"]);

    // O segundo título ainda se chama "Revisão": o link continua valendo para ele.
    setHeading(docOf(aula.id), 0, "Prova");
    index.indexDoc(aula.id, docOf(aula.id));
    await vi.advanceTimersByTimeAsync(HEADING_RENAME_DELAY * 2);
    await index.idle();
    expect(headingsOfLinks(docOf(resumo.id))).toEqual(["Revisão"]);
    index.dispose();
  });

  it("junta os blocos apontados por [[Nome#^id]], para a exportação (ADR-046)", async () => {
    const { tree, session, host, docOf } = setup();
    const sql = tree.createDocument({ name: "SQL", docType: "page" });
    const resumo = tree.createDocument({ name: "Resumo", docType: "page" });
    docOf(resumo.id).getArray("links").push([[sql.id, "SQL", "^b7"], [sql.id, "SQL", "Joins"]]);
    const index = new LinkIndex(session, host);
    await index.start();
    expect([...index.blockRefs()]).toEqual(["b7"]);
    index.dispose();
  });
});
