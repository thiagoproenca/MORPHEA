// @vitest-environment jsdom
import { Y } from "@morphea/plugin-api";
import { describe, expect, it } from "vitest";
import { FRAGMENT_KEY, WIKILINK_TYPE } from "../src/keys";
import { pageToMarkdown } from "../src/markdown";
import { writeMarkdown } from "../src/seed";

async function roundTrip(markdown: string): Promise<string> {
  const doc = new Y.Doc();
  await writeMarkdown(doc, markdown);
  return pageToMarkdown(doc.getXmlFragment(FRAGMENT_KEY));
}

/** Uma Página com um parágrafo montado à mão: texto, wikilinks e marcas. */
function paragraph(parts: (string | { insert: string; attributes: Record<string, unknown> } | Record<string, string>)[]): Y.XmlFragment {
  const doc = new Y.Doc();
  const fragment = doc.getXmlFragment(FRAGMENT_KEY);
  const group = new Y.XmlElement("blockGroup");
  const container = new Y.XmlElement("blockContainer");
  const p = new Y.XmlElement("paragraph");
  fragment.insert(0, [group]);
  group.insert(0, [container]);
  container.insert(0, [p]);
  const children: (Y.XmlText | Y.XmlElement)[] = [];
  for (const part of parts) {
    if (typeof part === "string") children.push(new Y.XmlText(part));
    else if ("insert" in part) {
      const t = new Y.XmlText();
      children.push(t);
      p.insert(p.length, [t]);
      t.insert(0, part.insert as string, part.attributes);
      continue;
    } else {
      const link = new Y.XmlElement(WIKILINK_TYPE);
      for (const [k, v] of Object.entries(part)) link.setAttribute(k, v);
      children.push(link);
    }
    p.insert(p.length, [children.at(-1) as Y.XmlText | Y.XmlElement]);
  }
  return fragment;
}

describe("Página → Markdown", () => {
  it("devolve o Markdown que a escreveu, nos blocos que o Markdown tem", async () => {
    const source = [
      "# Banco de Dados",
      "",
      "Texto com **negrito**, *itálico*, ~~riscado~~, `código` e [um link](https://example.com).",
      "",
      "## Listas",
      "",
      "- um",
      "  - dentro",
      "- dois",
      "",
      "1. primeiro",
      "2. segundo",
      "",
      "- [x] feito",
      "- [ ] a fazer",
      "",
      "> citação",
      "",
      "```sql",
      "SELECT * FROM aluno;",
      "```",
      "",
      "| A | B |",
      "| --- | --- |",
      "| 1 | 2 |",
      "",
      "---",
      "",
    ].join("\n");
    expect(await roundTrip(source)).toBe(source);
  });

  it("escapa o que viraria formatação, e não escapa dentro de código", async () => {
    expect(await roundTrip("Preço \\*sem\\* desconto, snake\\_case e `a*b_c`\n")).toBe(
      "Preço \\*sem\\* desconto, snake\\_case e `a*b_c`\n",
    );
    expect(await roundTrip("\\# não é título\n")).toBe("\\# não é título\n");
    expect(await roundTrip("````\ncom ``` dentro\n````\n")).toBe("````\ncom ``` dentro\n````\n");
  });

  it("marcas que se sobrepõem abrem e fecham uma vez; espaço fica fora delas", () => {
    const fragment = paragraph([
      { insert: "tudo ", attributes: { bold: {} } },
      { insert: "junto", attributes: { bold: {}, italic: {} } },
      { insert: " fim", attributes: {} },
    ]);
    expect(pageToMarkdown(fragment)).toBe("**tudo *junto*** fim\n");
  });

  it("wikilinks pelo texto que o app indica, com o nome ou o apelido visível", () => {
    const fragment = paragraph([
      "Ver ",
      { type: "", target: "a1", name: "Aula 1", alias: "" },
      ", ",
      { target: "a2", name: "Resumo", alias: "o resumo" },
      " e ",
      { target: "", name: "Pendente", alias: "" },
    ]);
    const linkText = (link: { target?: string; name: string }) => (link.target === "a2" ? "BD/Resumo" : link.name);
    expect(pageToMarkdown(fragment, { linkText })).toBe("Ver [[Aula 1]], [[BD/Resumo|o resumo]] e [[Pendente]]\n");
    // Caminho no lugar do nome: o nome continua sendo o que aparece.
    const byPath = () => "Pasta/Aula 1";
    expect(pageToMarkdown(paragraph([{ target: "a1", name: "Aula 1", alias: "" }]), { linkText: byPath })).toBe(
      "[[Pasta/Aula 1|Aula 1]]\n",
    );
  });

  it("Página vazia vira texto vazio", () => {
    expect(pageToMarkdown(new Y.Doc().getXmlFragment(FRAGMENT_KEY))).toBe("");
  });
});

describe("anexos no Markdown (ADR-040)", () => {
  function media(type: string, attrs: Record<string, string>): Y.XmlFragment {
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment(FRAGMENT_KEY);
    const group = new Y.XmlElement("blockGroup");
    const container = new Y.XmlElement("blockContainer");
    const block = new Y.XmlElement(type);
    fragment.insert(0, [group]);
    group.insert(0, [container]);
    container.insert(0, [block]);
    for (const [k, v] of Object.entries(attrs)) block.setAttribute(k, v);
    return fragment;
  }
  const hash = "a".repeat(64);
  const context = { linkText: (l: { name: string }) => l.name, attachment: (ref: string) => (ref === `asset:${hash}` ? "foto.png" : null) };

  it("anexo do Space vira ![[nome]]; arquivo qualquer, [[nome]]; legenda em itálico embaixo", () => {
    expect(pageToMarkdown(media("image", { url: `asset:${hash}`, caption: "Diagrama ER" }), context)).toBe(
      "![[foto.png]]\n*Diagrama ER*\n",
    );
    expect(pageToMarkdown(media("file", { url: `asset:${hash}`, name: "foto.png" }), context)).toBe("[[foto.png]]\n");
    expect(pageToMarkdown(media("video", { url: `asset:${hash}` }), context)).toBe("![[foto.png]]\n");
  });

  it("endereço da web vira link de Markdown; bloco sem arquivo fica de fora", () => {
    expect(pageToMarkdown(media("image", { url: "https://x.org/a.png", caption: "Logo" }), context)).toBe(
      "![Logo](https://x.org/a.png)\n",
    );
    expect(pageToMarkdown(media("audio", { url: "https://x.org/a.mp3", name: "aula.mp3" }), context)).toBe(
      "[aula.mp3](https://x.org/a.mp3)\n",
    );
    expect(pageToMarkdown(media("image", { url: "" }), context)).toBe("");
  });
});

describe("links para títulos (API 0.2.5)", () => {
  it("[[alvo#Título|texto]] e [[#Título]] no Markdown", () => {
    const linkText = (l: { target?: string; name: string }) => (l.target === "a2" ? "BD/Resumo" : l.name);
    expect(
      pageToMarkdown(
        paragraph([
          { target: "a1", name: "Aula 1", heading: "Joins", alias: "" },
          " ",
          { target: "a2", name: "Resumo", heading: "Formas normais", alias: "FN" },
          " ",
          { target: "", name: "", heading: "Revisão", alias: "" },
        ]),
        { linkText },
      ),
    ).toBe("[[Aula 1#Joins]] [[BD/Resumo#Formas normais|FN]] [[#Revisão]]\n");
  });
});

describe("menu [[ com # (API 0.2.5)", () => {
  it("lista os títulos do documento escolhido, ou os desta página com # no começo", async () => {
    const { linkChoices } = await import("../src/link-menu");
    const docs = [
      { id: "a1", name: "Aula 1", docType: "page", path: "" },
      { id: "self", name: "Esta", docType: "page", path: "" },
    ];
    const headings = (id: string) => (id === "a1" ? ["Joins", "Junções externas", "Subconsultas"] : ["Revisão"]);
    expect(linkChoices(docs, "aula 1#jun", "self", headings).map((c) => [c.target, c.heading])).toEqual([
      ["a1", "Junções externas"],
    ]);
    expect(linkChoices(docs, "#", "self", headings)).toEqual([{ target: "", name: "", path: "", heading: "Revisão" }]);
    expect(linkChoices(docs, "Aula 1#Joins|ver", "self", headings)[0]).toMatchObject({ heading: "Joins", alias: "ver" });
    expect(linkChoices(docs, "Não existe#x", "self", headings)).toEqual([]);
  });
});

describe("embeds (ADR-041)", () => {
  function doc(blocks: [string, Record<string, string>, string?][]): Y.XmlFragment {
    const d = new Y.Doc();
    const fragment = d.getXmlFragment(FRAGMENT_KEY);
    const group = new Y.XmlElement("blockGroup");
    fragment.insert(0, [group]);
    blocks.forEach(([type, attrs, text], i) => {
      const container = new Y.XmlElement("blockContainer");
      const el = new Y.XmlElement(type);
      group.insert(i, [container]);
      container.insert(0, [el]);
      for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
      if (text) el.insert(0, [new Y.XmlText(text)]);
    });
    return fragment;
  }

  it("bloco de embed vira ![[Nome#Título]] e conta como link", async () => {
    const { pageText } = await import("../src/content");
    const fragment = doc([["embed", { target: "a1", name: "SQL", heading: "Joins" }]]);
    expect(pageToMarkdown(fragment, { linkText: (l) => l.name })).toBe("![[SQL#Joins]]\n");
    expect(pageText(fragment).links).toEqual([{ target: "a1", name: "SQL", heading: "Joins" }]);
  });

  it("seção: do título até o próximo de nível igual ou maior", async () => {
    const { sectionOf } = await import("../src/preview");
    const fragment = doc([
      ["heading", { level: "1" }, "Joins"],
      ["paragraph", {}, "inner"],
      ["heading", { level: "2" }, "Externas"],
      ["paragraph", {}, "left"],
      ["heading", { level: "1" }, "Subconsultas"],
      ["paragraph", {}, "fim"],
    ]);
    const group = fragment.toArray()[0] as Y.XmlElement;
    const blocks = group.toArray() as Y.XmlElement[];
    const text = (els: Y.XmlElement[] | null) => els?.map((b) => (b.toArray()[0] as Y.XmlElement).toString().replace(/<[^>]+>/g, ""));
    expect(text(sectionOf(blocks, "joins"))).toEqual(["Joins", "inner", "Externas", "left"]);
    expect(text(sectionOf(blocks, "Externas"))).toEqual(["Externas", "left"]);
    expect(sectionOf(blocks, "Não existe")).toBeNull();
  });
});

describe("embeds externos no Markdown (ADR-042)", () => {
  function web(attrs: Record<string, string>): Y.XmlFragment {
    const d = new Y.Doc();
    const fragment = d.getXmlFragment(FRAGMENT_KEY);
    const group = new Y.XmlElement("blockGroup");
    const container = new Y.XmlElement("blockContainer");
    const el = new Y.XmlElement("webEmbed");
    fragment.insert(0, [group]);
    group.insert(0, [container]);
    container.insert(0, [el]);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    return fragment;
  }
  const ctx = { linkText: (l: { name: string }) => l.name };

  it("YouTube como ![](link); outro embed como quadro; cartão como link", () => {
    expect(pageToMarkdown(web({ url: "https://youtu.be/dQw4w9WgXcQ", mode: "embed" }), ctx)).toBe("![](https://youtu.be/dQw4w9WgXcQ)\n");
    expect(pageToMarkdown(web({ url: "https://vimeo.com/76979871", mode: "embed" }), ctx)).toBe(
      '<iframe src="https://player.vimeo.com/video/76979871" width="100%" height="400" style="border: 0"></iframe>\n',
    );
    expect(pageToMarkdown(web({ url: "https://pt.wikipedia.org/wiki/SQL", mode: "card" }), ctx)).toBe(
      "[pt.wikipedia.org](https://pt.wikipedia.org/wiki/SQL)\n",
    );
    expect(pageToMarkdown(web({ url: "javascript:alert(1)", mode: "embed" }), ctx)).toBe("");
  });
});

describe("blocos apontados por [[Nome#^id]] (ADR-046)", () => {
  it("levam ^id no fim da linha; código e tabela, na linha de baixo; links para si mesmo também contam", async () => {
    const doc = new Y.Doc();
    await writeMarkdown(doc, "Primeiro parágrafo\n\n- item\n\n```\ncódigo\n```\n\nÚltimo");
    const fragment = doc.getXmlFragment(FRAGMENT_KEY);
    const ids: string[] = [];
    for (const el of fragment.createTreeWalker((n) => n instanceof Y.XmlElement && n.nodeName === "blockContainer")) {
      ids.push(String((el as Y.XmlElement).getAttribute("id")));
    }
    const [first, item, code, last] = ids as [string, string, string, string];
    // Um link desta página para o último bloco: `[[#^id]]`.
    const lastContainer = [...fragment.createTreeWalker((n) => n instanceof Y.XmlElement && n.getAttribute("id") === last)][0] as Y.XmlElement;
    const p = lastContainer.get(0) as Y.XmlElement;
    const link = new Y.XmlElement(WIKILINK_TYPE);
    p.insert(p.length, [link]);
    link.setAttribute("heading", `^${last}`);
    const md = pageToMarkdown(fragment, { linkText: (l) => l.name, blockRefs: new Set([first, item, code]) });
    expect(md).toBe(`Primeiro parágrafo ^${first}\n\n- item ^${item}\n\n\`\`\`\ncódigo\n\`\`\`\n\n^${code}\n\nÚltimo[[#^${last}]] ^${last}\n`);
  });
});
