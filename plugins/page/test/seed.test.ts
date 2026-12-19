// @vitest-environment jsdom
import { Y } from "@morphea/plugin-api";
import { describe, expect, it } from "vitest";
import { pageText } from "../src/content";
import { FRAGMENT_KEY } from "../src/schema";
import { writeMarkdown } from "../src/seed";

describe("writeMarkdown", () => {
  it("transforma Markdown em blocos da Página", async () => {
    const doc = new Y.Doc();
    await writeMarkdown(doc, "# Provas\n\n- P1: 18/09\n- P2: 06/11\n\n- [ ] Revisar SQL\n\n> Estude junto");
    const { lines, headings } = pageText(doc.getXmlFragment(FRAGMENT_KEY));
    expect(headings).toEqual(["Provas"]);
    expect(lines).toEqual(["Provas", "P1: 18/09", "P2: 06/11", "Revisar SQL", "Estude junto"]);
    const xml = doc.getXmlFragment(FRAGMENT_KEY).toString().toLowerCase();
    expect(xml).toContain("<checklistitem");
    expect(xml).toContain("<quote");
  });

  it("não escreve por cima de uma Página com conteúdo", async () => {
    const doc = new Y.Doc();
    await writeMarkdown(doc, "Olá");
    await expect(writeMarkdown(doc, "De novo")).rejects.toThrow();
  });
});
