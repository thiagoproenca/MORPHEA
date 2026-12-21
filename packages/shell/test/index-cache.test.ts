import { MemoryTreeStore, Settings, SpaceTree, type SaveState } from "@morphea/core";
import { PluginHost, Y, type DocumentTypeDefinition, type Workspace } from "@morphea/plugin-api";
import { describe, expect, it, vi } from "vitest";
import { IndexCache, indexSignature, type IndexCacheFile } from "../src/knowledge/index-cache";
import { LinkIndex } from "../src/knowledge/link-index";
import type { SpaceSession } from "../src/session";

async function sha(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes.slice().buffer);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

class MemoryFile implements IndexCacheFile {
  data: Uint8Array | null = null;
  writes = 0;
  read = async () => this.data;
  write = async (data: Uint8Array) => {
    this.data = data.slice();
    this.writes++;
  };
}

/**
 * Space de teste com documentos gravados como bytes, como no disco: `peek`
 * dá o hash e lê; aberto, o documento vive num Y.Doc e grava ao liberar.
 */
function setup() {
  let n = 0;
  const tree = new SpaceTree(new MemoryTreeStore(), { newId: () => `n${++n}` });
  const files = new Map<string, Uint8Array>();
  const open = new Map<string, Y.Doc>();
  const reads = { index: 0 };
  const type: DocumentTypeDefinition = {
    id: "page",
    title: "Página",
    icon: "file-text",
    mount: () => ({ dispose() {} }),
    index: (doc) => {
      reads.index++;
      const text = doc.getText("t").toString();
      return { text, headings: text ? [text] : [], links: text ? [{ name: text }] : [] };
    },
  };
  const write = (id: string, text: string) => {
    const doc = new Y.Doc();
    doc.getText("t").insert(0, text);
    files.set(id, Y.encodeStateAsUpdate(doc));
  };
  const session = {
    id: "s",
    name: "S",
    color: null,
    tree,
    files: undefined as never,
    saveState: "saved" as SaveState,
    onSaveState: () => () => undefined,
    openDocument: async (id: string) => {
      let doc = open.get(id);
      if (!doc) {
        doc = new Y.Doc();
        const bytes = files.get(id);
        if (bytes) Y.applyUpdate(doc, bytes);
        open.set(id, doc);
      }
      const live = doc;
      return {
        doc: live,
        release: async () => {
          files.set(id, Y.encodeStateAsUpdate(live));
          open.delete(id);
        },
      };
    },
    peekDocument: async (id: string) => {
      if (open.has(id)) return null;
      const bytes = files.get(id) ?? new Uint8Array();
      return {
        hash: await sha(bytes),
        load: () => {
          const doc = new Y.Doc();
          if (bytes.length) Y.applyUpdate(doc, bytes);
          return doc;
        },
      };
    },
    flush: async () => undefined,
  } satisfies Partial<SpaceSession>;
  const host = new PluginHost({ settings: new Settings(), workspace: {} as Workspace });
  host.documentTypes.register(type);
  return { tree, session: session as unknown as SpaceSession, host, files, write, reads };
}

describe("Cache do índice (ADR-044)", () => {
  it("na segunda abertura não decodifica o que não mudou; relê o que mudou por fora", async () => {
    const { tree, session, host, write, reads } = setup();
    const a = tree.createDocument({ name: "A", docType: "page" });
    const b = tree.createDocument({ name: "B", docType: "page" });
    write(a.id, "Alfa");
    write(b.id, "Beta");
    const file = new MemoryFile();

    const first = new LinkIndex(session, host, new IndexCache(file, "sig"));
    await first.start();
    first.dispose();
    await vi.waitFor(() => expect(file.writes).toBe(1));
    expect(reads.index).toBe(2);

    // B mudou por fora (outro computador, sincronização): só ele é lido de novo.
    write(b.id, "Beta 2");
    const second = new LinkIndex(session, host, new IndexCache(file, "sig"));
    await second.start();
    expect(reads.index).toBe(3);
    expect(second.headingsOf(a.id)).toEqual(["Alfa"]);
    expect(second.headingsOf(b.id)).toEqual(["Beta 2"]);
    expect(second.linksFrom(a.id)).toEqual([{ name: "Alfa" }]);
    second.dispose();
  });

  it("o que foi lido do documento aberto vale na próxima abertura, depois de gravado", async () => {
    const { tree, session, host, write, reads } = setup();
    const a = tree.createDocument({ name: "A", docType: "page" });
    write(a.id, "Antes");
    const file = new MemoryFile();
    const index = new LinkIndex(session, host, new IndexCache(file, "sig"));
    await index.start();
    const handle = await session.openDocument(a.id);
    handle.doc.getText("t").insert(5, " e depois");
    index.indexDoc(a.id, handle.doc);
    await handle.release();
    index.dispose();
    await vi.waitFor(() => expect(JSON.parse(new TextDecoder().decode(file.data as Uint8Array)).docs[a.id].content.text).toBe("Antes e depois"));
    const before = reads.index;

    const again = new LinkIndex(session, host, new IndexCache(file, "sig"));
    await again.start();
    expect(reads.index).toBe(before);
    expect(again.headingsOf(a.id)).toEqual(["Antes e depois"]);
    again.dispose();
  });

  it("outros plugins, outro tipo, arquivo estragado ou apagado: lê de novo; apagados saem do cache", async () => {
    const { tree, session, host, write, reads } = setup();
    const a = tree.createDocument({ name: "A", docType: "page" });
    const gone = tree.createDocument({ name: "Some", docType: "page" });
    write(a.id, "Alfa");
    write(gone.id, "Some");
    const file = new MemoryFile();
    const first = new LinkIndex(session, host, new IndexCache(file, "sig"));
    await first.start();
    tree.moveToTrash(gone.id);
    tree.purge(gone.id);
    first.dispose();
    await vi.waitFor(() => expect(file.writes).toBeGreaterThan(0));
    const saved = JSON.parse(new TextDecoder().decode(file.data as Uint8Array));
    expect(Object.keys(saved.docs)).toEqual([a.id]);

    reads.index = 0;
    const other = new LinkIndex(session, host, new IndexCache(file, "outra assinatura"));
    await other.start();
    expect(reads.index).toBe(1);
    other.dispose();

    file.data = new TextEncoder().encode("{ quebrado");
    reads.index = 0;
    const broken = new LinkIndex(session, host, new IndexCache(file, "sig"));
    await broken.start();
    expect(reads.index).toBe(1);
    expect(broken.headingsOf(a.id)).toEqual(["Alfa"]);
    broken.dispose();

    const cache = new IndexCache(undefined, "sig");
    cache.set(a.id, "h", "page", { text: "x" });
    expect(cache.get(a.id, "h", "page")).toEqual({ text: "x" });
    expect(cache.get(a.id, "h", "text")).toBeUndefined();
    expect(cache.get(a.id, "outro", "page")).toBeUndefined();
  });

  it("guarda e lê os títulos com identidade e os blocos (ADR-045, ADR-046)", async () => {
    const file = new MemoryFile();
    const cache = new IndexCache(file, "sig");
    const content = {
      text: "Joins\nNormalização",
      headings: ["Joins"],
      headingIds: ["b1"],
      blocks: [
        { id: "b1", text: "Joins" },
        { id: "b2", text: "Normalização" },
      ],
      links: [{ target: "x", name: "X", heading: "^b9" }],
    };
    cache.set("d", "h", "page", content);
    await cache.flush();
    const again = new IndexCache(file, "sig");
    await again.load();
    expect(again.get("d", "h", "page")).toEqual(content);
  });

  it("a assinatura muda com os plugins ativos e suas versões", async () => {
    const host = new PluginHost({ settings: new Settings(), workspace: {} as Workspace });
    const empty = indexSignature(host);
    await host.add({ manifest: { id: "nota", name: "Nota", version: "1.0.0", minApiVersion: "0.2.0" }, activate() {} }, { builtIn: true });
    expect(indexSignature(host)).not.toBe(empty);
    expect(indexSignature(host)).toContain("nota@1.0.0");
  });
});
