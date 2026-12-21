import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { strFromU8, unzipSync } from "fflate";
import { createSpace, editor, newDocument, openDocument, reopen, waitSaved } from "./helpers";

/** M1 passo 9c: sites, vídeos e mapas na Página (ADR-042). Sem rede no CI: confere o quadro, não o site. */

/** Digita no cursor atual: depois de confirmar um endereço, ele já está na linha de baixo. */
async function slash(page: Page, doc: string, what: string, title: string) {
  await page.keyboard.type(`/${what}`);
  await expect(editor(page, doc).getByText(`/${what}`)).toBeVisible();
  await page.getByRole("option", { name: new RegExp(title) }).click();
}

test("vídeo do YouTube embutido, troca para cartão e volta depois de recarregar; cartão de site; exportação", async ({ page }) => {
  const blocked: string[] = [];
  page.on("console", (m) => m.text().includes("Content Security Policy") && blocked.push(m.text()));
  await page.goto("/");
  await createSpace(page, "Faculdade");
  await newDocument(page, "Aula");
  await openDocument(page, "Aula");
  await editor(page, "Aula").click();

  await slash(page, "Aula", "cartao", "Cartão de link");
  await page.getByLabel("Endereço para embutir").fill("pt.wikipedia.org/wiki/SQL");
  await page.getByRole("button", { name: "Cartão", exact: true }).click();
  await expect(page.getByRole("button", { name: /pt\.wikipedia\.org/ })).toBeVisible();

  // O cursor desceu para a linha de baixo do cartão, como no Notion.
  await slash(page, "Aula", "video", "Site, vídeo ou mapa");
  const address = page.getByLabel("Endereço para embutir");
  await address.fill("javascript:alert(1)");
  await address.press("Enter");
  await expect(page.getByText("Use um endereço da web (https://…)")).toBeVisible();
  await address.fill("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=90");
  await address.press("Enter");
  const frame = page.locator('iframe[title^="YouTube"]');
  await expect(frame).toHaveAttribute("src", "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?start=90");
  await expect(frame).toHaveAttribute("sandbox", /allow-scripts/);

  await page.getByRole("button", { name: "Mostrar como cartão" }).click();
  await expect(page.getByRole("button", { name: /youtube\.com/ })).toBeVisible();
  await page.locator(".mo-web-card", { hasText: "youtube.com" }).getByRole("button", { name: "Mostrar a página aqui" }).click();
  await expect(frame).toBeVisible();

  await waitSaved(page);
  expect(blocked).toEqual([]);

  await page.reload();
  await reopen(page, "Faculdade");
  await openDocument(page, "Aula");
  await expect(page.locator('iframe[title^="YouTube"]')).toBeVisible();
  await expect(page.getByRole("button", { name: /pt\.wikipedia\.org/ })).toBeVisible();

  const download = page.waitForEvent("download");
  await page.keyboard.press("ControlOrMeta+Shift+P");
  await page.keyboard.type("exportar space em markdown");
  await page.keyboard.press("Enter");
  const files = unzipSync(await readFile(await (await download).path()));
  const md = strFromU8(files["Faculdade/Aula.md"] as Uint8Array);
  expect(md).toContain("![](https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=90)");
  expect(md).toContain("[pt.wikipedia.org](https://pt.wikipedia.org/wiki/SQL)");
});

test("endereço da web digitado: ![[https://…]], ![](https://…) e o menu do ![[ embutem o site; [[https://…]] vira link para ele", async ({ page }) => {
  await page.goto("/");
  await createSpace(page, "Faculdade");
  await newDocument(page, "Aula");
  await openDocument(page, "Aula");
  await editor(page, "Aula").click();

  await page.keyboard.type("![[https://www.youtube.com/watch?v=dQw4w9WgXcQ]]");
  await expect(editor(page, "Aula").locator('iframe[src="https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"]')).toBeVisible();
  await expect(editor(page, "Aula")).not.toContainText("![[");

  await page.keyboard.type("![](https://vimeo.com/76979871)");
  await expect(editor(page, "Aula").locator('iframe[src^="https://player.vimeo.com/video/76979871"]')).toBeVisible();

  // Pelo menu, colando o endereço: a opção é o site, não uma página com esse nome.
  await page.keyboard.type("![[");
  await page.keyboard.insertText("https://www.openstreetmap.org/#map=15/-23.5/-46.6");
  await expect(page.getByRole("option")).toHaveCount(1);
  await page.getByRole("option", { name: /Embutir “openstreetmap.org”/ }).click();
  await expect(editor(page, "Aula").locator('iframe[src^="https://www.openstreetmap.org/export/embed.html"]')).toBeVisible();

  await page.keyboard.type("ver [[https://pt.wikipedia.org/wiki/SQL|SQL na Wikipédia]] depois");
  const link = editor(page, "Aula").locator('a[href="https://pt.wikipedia.org/wiki/SQL"]');
  await expect(link).toHaveText("SQL na Wikipédia");
  await expect(editor(page, "Aula")).toContainText("ver SQL na Wikipédia depois");
  // Nenhuma página nova foi criada com o endereço como nome.
  await expect(page.getByRole("treeitem")).toHaveCount(1);
});
