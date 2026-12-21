import { MemoryTreeStore, Settings, SpaceTree, type SaveState } from "@morphea/core";
import { PluginHost, Y, type DocumentTypeDefinition, type Workspace } from "@morphea/plugin-api";
import { describe, expect, it } from "vitest";
import { LinkIndex } from "../src/knowledge/link-index";
import { documentSummaries, resolveLink } from "../src/knowledge/links";
import type { SpaceSession } from "../src/session";

function makeTree() {
  let n = 0;
  let time = 1000;
  return new SpaceTree(new MemoryTreeStore(), { newId: () => `n${++n}`, now: () => (time += 10) });
}

describe("resolveLink", () => {
  it("pelo ID vale mesmo depois de renomear; na lixeira avisa; apagado de vez cai para o nome", () => {
    const tree = makeTree();
    const prova = tree.createDocument({ name: "Prova 1", docType: "page" });
    tree.rename(prova.id, "P1 — modelagem");
    expect(resolveLink(tree.resolved(), { target: prova.id, name: "Prova 1" })).toEqual({
      status: "ok",
      id: prova.id,
      name: "P1 — modelagem",
    });
    tree.moveToTrash(prova.id);
    expect(resolveLink(tree.resolved(), { target: prova.id, name: "Prova 1" }).status).toBe("trashed");
    tree.purge(prova.id);
    expect(resolveLink(tree.resolved(), { target: prova.id, name: "Prova 1" })).toEqual({ status: "missing", name: "Prova 1" });
    const nova = tree.createDocument({ name: "prova 1", docType: "page" });
    expect(resolveLink(tree.resolved(), { target: prova.id, name: "Prova 1" }).id).toBe(nova.id);
  });

  it("pelo nome, prefere quem está fora da lixeira", () => {
    const tree = makeTree();
    const velha = tree.createDocument({ name: "Ideias", docType: "page" });
    tree.moveToTrash(velha.id);
    expect(resolveLink(tree.resolved(), { name: " ideias " })).toMatchObject({ status: "trashed", id: velha.id });
    const nova = tree.createDocument({ name: "Ideias", docType: "page" });
    expect(resolveLink(tree.resolved(), { name: "Ideias" })).toMatchObject({ status: "ok", id: nova.id });
  });

  it("pelo apelido (aliases), depois do nome e antes da lixeira (ADR-047)", () => {
    const tree = makeTree();
    const bd = tree.createDocument({ name: "Banco de Dados", docType: "page" });
    tree.setProperty(bd.id, "aliases", ["BD", "SGBD"]);
    expect(resolveLink(tree.resolved(), { name: "bd" })).toEqual({ status: "ok", id: bd.id, name: "Banco de Dados" });
    expect(documentSummaries(tree.resolved())[0]).toMatchObject({ aliases: ["BD", "SGBD"] });
    // Um documento com o nome vence o apelido de outro.
    const outro = tree.createDocument({ name: "BD", docType: "page" });
    expect(resolveLink(tree.resolved(), { name: "BD" }).id).toBe(outro.id);
    // O apelido de um documento vivo vence um documento na lixeira com esse nome.
    tree.moveToTrash(outro.id);
    expect(resolveLink(tree.resolved(), { name: "BD" }).id).toBe(bd.id);
  });

  it("na página de um projeto, os apelidos são os do projeto, onde o painel os grava (ADR-030, ADR-047)", () => {
    const tree = makeTree();
    const projeto = tree.createStructure({ kind: "project", name: "Banco de Dados" });
    const pagina = tree.attachNote(projeto.id, { name: "Banco de Dados", docType: "page" });
    tree.setProperty(projeto.id, "aliases", ["BD"]);
    expect(resolveLink(tree.resolved(), { name: "BD" })).toMatchObject({ status: "ok", id: pagina.id });
    expect(documentSummaries(tree.resolved()).find((d) => d.id === pagina.id)?.aliases).toEqual(["BD"]);
  });

  it("lista só documentos fora da lixeira, com o caminho", () => {
    const tree = makeTree();
    const bd = tree.createStructure({ kind: "project", name: "Banco de Dados" });
    tree.createDocument({ name: "P1", docType: "page", parentId: bd.id });
    const lixo = tree.createDocument({ name: "Lixo", docType: "page" });
    tree.moveToTrash(lixo.id);
    expect(documentSummaries(tree.resolved()).map((d) => [d.name, d.path])).toEqual([["P1", "Banco de Dados"]]);
  });
});

/** Tipo de teste: os links ficam num Y.Array "links" como [target, name]. */
const linkType: DocumentTypeDefinition = {
  id: "page",
  title: "Página",
  icon: "file-text",
  mount: () => ({ dispose() {} }),
  index: (doc) => ({
    text: "",
    links: (doc.getArray<[string, string]>("links").toArray()).map(([target, name]) => (target ? { target, name } : { name })),
  }),
};

function setup() {
  const tree = makeTree();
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
  host.documentTypes.register(linkType);
  return { tree, session: session as SpaceSession, host, docOf };
}

describe("LinkIndex", () => {
  it("lê todos os documentos ao começar e conta backlinks", async () => {
    const { tree, session, host, docOf } = setup();
    const alvo = tree.createDocument({ name: "Prova 1", docType: "page" });
    const a = tree.createDocument({ name: "Resumo", docType: "page" });
    const b = tree.createDocument({ name: "Plano", docType: "page" });
    docOf(a.id).getArray("links").push([[alvo.id, "Prova 1"], [alvo.id, "Prova 1"]]);
    docOf(b.id).getArray("links").push([["", "prova 1"]]);
    const index = new LinkIndex(session, host);
    await index.start();
    expect(index.backlinks(alvo.id)).toEqual([
      { source: a.id, count: 2 },
      { source: b.id, count: 1 },
    ]);
    expect(index.explicitLinksTo(alvo.id)).toEqual([{ source: a.id, count: 2 }]);
    // Quem está na lixeira não aparece como backlink.
    tree.moveToTrash(b.id);
    expect(index.backlinks(alvo.id)).toEqual([{ source: a.id, count: 2 }]);
    index.dispose();
  });

  it("acompanha a edição de um documento aberto", async () => {
    const { tree, session, host, docOf } = setup();
    const alvo = tree.createDocument({ name: "Alvo", docType: "page" });
    const a = tree.createDocument({ name: "A", docType: "page" });
    const index = new LinkIndex(session, host);
    await index.start();
    let changes = 0;
    index.onChange(() => changes++);
    const stop = index.watch(a.id, docOf(a.id));
    docOf(a.id).getArray("links").push([[alvo.id, "Alvo"]]);
    expect(index.backlinks(alvo.id)).toEqual([]);
    stop(); // fechar a aba relê na hora o que estava pendente
    expect(index.backlinks(alvo.id)).toEqual([{ source: a.id, count: 1 }]);
    expect(changes).toBeGreaterThan(0);
    index.dispose();
  });
});

describe("LinkIndex: renomear", () => {
  it("links pelo nome antigo são atualizados; se outro documento ainda tem o nome, nada muda", async () => {
    const { tree, session, host, docOf } = setup();
    const renamed: string[][] = [];
    host.documentTypes.register({
      ...linkType,
      id: "note",
      renameLinks: (doc, { from, to }) => {
        const arr = doc.getArray<[string, string]>("links");
        const all = arr.toArray();
        const hit = all.filter(([t, n]) => !t && n.toLowerCase() === from.toLowerCase()).length;
        if (hit) {
          arr.delete(0, arr.length);
          arr.push(all.map(([t, n]) => (!t && n.toLowerCase() === from.toLowerCase() ? [t, to] : [t, n])));
        }
        return hit;
      },
    });
    const alvo = tree.createDocument({ name: "Prova 1", docType: "page" });
    const nota = tree.createDocument({ name: "Nota", docType: "note" });
    docOf(nota.id).getArray("links").push([["", "Prova 1"]]);
    const index = new LinkIndex(session, host);
    index.onRenamed = (r) => renamed.push([r.from, r.to, String(r.links)]);
    await index.start();

    tree.rename(alvo.id, "P1");
    await index.idle();
    expect(docOf(nota.id).getArray("links").toArray()).toEqual([["", "P1"]]);
    expect(renamed).toEqual([["Prova 1", "P1", "1"]]);
    expect(index.backlinks(alvo.id)).toEqual([{ source: nota.id, count: 1 }]);

    // Outro documento com o mesmo nome: os links continuam com ele.
    tree.createDocument({ name: "P1", docType: "page" });
    tree.rename(alvo.id, "P1 — modelagem");
    await index.idle();
    expect(docOf(nota.id).getArray("links").toArray()).toEqual([["", "P1"]]);
    index.dispose();
  });
});

describe("LinkIndex: propriedades de link", () => {
  it("contam nos backlinks, inclusive vindas de um projeto, e seguem a renomeação", async () => {
    const { tree, session, host } = setup();
    const alvo = tree.createDocument({ name: "Livro", docType: "page" });
    const bd = tree.createStructure({ kind: "project", name: "Banco de Dados" });
    tree.setProperty(bd.id, "fonte", { target: alvo.id, name: "Livro" });
    const doc = tree.createDocument({ name: "Resumo", docType: "page" });
    tree.setProperty(doc.id, "ver", { name: "Apostila" }, "link");
    const apostila = tree.createDocument({ name: "Apostila", docType: "page" });
    const index = new LinkIndex(session, host);
    await index.start();
    expect(index.backlinks(alvo.id)).toEqual([{ source: bd.id, count: 1 }]);
    expect(index.explicitLinksTo(alvo.id)).toEqual([{ source: bd.id, count: 1 }]);
    // Link pendente pelo nome: vale enquanto o nome bate, e ganha o ID ao renomear.
    expect(index.backlinks(apostila.id)).toEqual([{ source: doc.id, count: 1 }]);
    tree.rename(apostila.id, "Apostila 2026");
    await index.idle();
    expect(tree.get(doc.id)?.properties?.ver).toEqual({ target: apostila.id, name: "Apostila 2026" });
    expect(index.backlinks(apostila.id)).toEqual([{ source: doc.id, count: 1 }]);
    index.dispose();
  });
});
