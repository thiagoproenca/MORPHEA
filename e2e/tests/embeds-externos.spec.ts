import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { strFromU8, unzipSync } from "fflate";
import { createSpace, editor, newDocument, openDocument, reopen, waitSaved } from "./helpers";

/** M1 passo 9c: sites, vídeos e mapas na Página (ADR-042). Sem rede no CI: confere o quadro, não o site. */

async function slash(page: Page, doc: string, what: string, title: string) {
  // No último parágrafo: no meio do editor pode estar o quadro de um site.
  await editor(page, doc).locator('[data-content-type="paragraph"]').last().click();
  await page.keyboard.type(`/${what}`);
  await page.getByRole("option", { name: new RegExp(title) }).click();
}

test("vídeo do YouTube embutido, troca para cartão e volta depois de recarregar; cartão de site; exportação", async ({ page }) => {
  const blocked: string[] = [];
  page.on("console", (m) => m.text().includes("Content Security Policy") && blocked.push(m.text()));
  await page.goto("/");
  await createSpace(page, "Faculdade");
  await newDocument(page, "Aula");
  await openDocument(page, "Aula");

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
  await page.getByRole("button", { name: "Mostrar a página aqui" }).click();
  await expect(frame).toBeVisible();

  await slash(page, "Aula", "cartao", "Cartão de link");
  await page.getByLabel("Endereço para embutir").fill("pt.wikipedia.org/wiki/SQL");
  await page.getByRole("button", { name: "Cartão", exact: true }).click();
  await expect(page.getByRole("button", { name: /pt\.wikipedia\.org/ })).toBeVisible();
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
