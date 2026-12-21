import { Y } from "@morphea/plugin-api";
import { describe, expect, it } from "vitest";
import { applyTextChange, transformIndex } from "../src/binding";
import plugin, { TEXT_KEY } from "../src/index";

function textWith(value: string): Y.Text {
  const doc = new Y.Doc();
  const text = doc.getText(TEXT_KEY);
  text.insert(0, value);
  return text;
}

describe("applyTextChange", () => {
  const cases: [string, string][] = [
    ["", "olá"],
    ["olá mundo", "olá, mundo"],
    ["olá mundo", "olá"],
    ["abc", "xyz"],
    ["aaa", "aaaa"],
    ["linha 1\nlinha 2", "linha 1\nlinha nova\nlinha 2"],
    ["emoji 😀 fim", "emoji 😃 fim"],
    ["😀😀", "😀"],
  ];
  for (const [before, after] of cases) {
    it(`${JSON.stringify(before)} → ${JSON.stringify(after)}`, () => {
      const text = textWith(before);
      applyTextChange(text, before, after);
      expect(text.toString()).toBe(after);
    });
  }

  it("gera uma única atualização por mudança", () => {
    const text = textWith("olá mundo");
    let updates = 0;
    text.doc?.on("update", () => updates++);
    applyTextChange(text, "olá mundo", "olá, querido mundo");
    expect(updates).toBe(1);
  });

  it("edições em dois computadores se juntam sem perder nada", () => {
    const a = textWith("começo fim");
    const b = new Y.Doc();
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a.doc as Y.Doc));
    const bText = b.getText(TEXT_KEY);
    applyTextChange(a, "começo fim", "começo meio fim");
    applyTextChange(bText, "começo fim", "começo fim!");
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a.doc as Y.Doc));
    Y.applyUpdate(a.doc as Y.Doc, Y.encodeStateAsUpdate(b));
    expect(a.toString()).toBe("começo meio fim!");
    expect(bText.toString()).toBe("começo meio fim!");
  });
});

describe("transformIndex", () => {
  it("cursor anda com inserções antes dele e fica parado com as depois", () => {
    expect(transformIndex(5, [{ insert: "abc" }])).toBe(8);
    expect(transformIndex(5, [{ retain: 7 }, { insert: "abc" }])).toBe(5);
    expect(transformIndex(5, [{ retain: 2 }, { delete: 2 }])).toBe(3);
    expect(transformIndex(5, [{ retain: 3 }, { delete: 10 }])).toBe(3);
  });
});

describe("Plugin Texto", () => {
  it("declara o tipo de documento pela API pública", () => {
    expect(plugin.manifest.id).toBe("text");
    const doc = new Y.Doc();
    doc.getText(TEXT_KEY).insert(0, "conteúdo");
    let exported: unknown;
    void plugin.activate({
      registerDocumentType: (type: { exporter?: { run(d: Y.Doc): unknown }; index?(d: Y.Doc): unknown }) => {
        exported = [type.exporter?.run(doc), type.index?.(doc)];
        return { dispose() {} };
      },
    } as never);
    expect(exported).toEqual(["conteúdo", { text: "conteúdo", headings: [], links: [], tags: [] }]);
  });
});
