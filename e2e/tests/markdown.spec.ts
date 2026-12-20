import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { strFromU8, unzipSync } from "fflate";
import { createSpace, editor, newDocument, newNote, openDocument, waitSaved, write } from "./helpers";

/** M1 passo 6: visão Markdown das Páginas e exportação do Space (ADR-037). */

test("a Página mostra o Markdown da exportação, com propriedades e links; o editor volta como estava", async ({ page }) => {
  await page.goto("/");
  await createSpace(page, "Faculdade");
  await newDocument(page, "Resumo");
  await newDocument(page, "P2 — SQL");
  await openDocument(page, "P2 — SQL");
  await page.getByRole("button", { name: /Adicionar propriedade/ }).first().click();
  await page.getByLabel("Nome da nova propriedade").fill("status");
  await page.getByLabel("Nome da nova propriedade").press("Enter");
  const status = page.getByRole("region", { name: /^Propriedades/ }).getByLabel("status", { exact: true });
  await status.fill("revisar");
  await status.press("Enter");
  await editor(page, "P2 — SQL").click();
  await page.keyboard.type("# Consultas\nUse **JOIN** e veja [[Resu");
  await page.getByRole("option", { name: /Resumo/ }).first().click();
  await waitSaved(page);

  const toggle = page.getByRole("button", { name: "Visão Markdown" });
  await toggle.click();
  const markdown = page.getByLabel("Markdown", { exact: true });
  await expect(markdown).toContainText("---\nstatus: revisar\n---");
  await expect(markdown).toContainText("# Consultas");
  await expect(markdown).toContainText("Use **JOIN** e veja [[Resumo]]");
  await expect(toggle).toHaveAttribute("aria-pressed", "true");

  // Ctrl+Shift+M volta para a página, com o texto onde estava.
  await page.keyboard.press("ControlOrMeta+Shift+M");
  await expect(markdown).toBeHidden();
  await expect(editor(page, "P2 — SQL")).toContainText("Consultas");
});

test("a Nota não tem visão Markdown: ela já é texto", async ({ page }) => {
  await page.goto("/");
  await createSpace(page, "Faculdade");
  await newNote(page, "Rascunho");
  await openDocument(page, "Rascunho");
  await write(page, "Rascunho", "texto");
  await expect(page.getByRole("button", { name: "Visão Markdown" })).toHaveCount(0);
});

test("exportar o Space baixa um .zip que o Obsidian abre como cofre", async ({ page }) => {
  await page.goto("/");
  await createSpace(page, "Faculdade");
  await newDocument(page, "Aula 1");
  await openDocument(page, "Aula 1");
  await editor(page, "Aula 1").click();
  await page.keyboard.type("## Modelo ER\n- entidade\n- relação");
  await newNote(page, "Rascunho");
  await openDocument(page, "Rascunho");
  await write(page, "Rascunho", "ver [[Aula 1]]");
  await waitSaved(page);

  const download = page.waitForEvent("download");
  await page.keyboard.press("ControlOrMeta+Shift+P");
  await page.keyboard.type("exportar space em markdown");
  await page.keyboard.press("Enter");
  const file = await download;
  expect(file.suggestedFilename()).toBe("Faculdade.zip");
  await expect(page.getByText(/2 documentos exportados/)).toBeVisible();

  const files = unzipSync(await readFile(await file.path()));
  const text = Object.fromEntries(Object.entries(files).map(([p, b]) => [p, strFromU8(b)]));
  expect(Object.keys(text).sort()).toEqual(["Faculdade/Aula 1.md", "Faculdade/Rascunho.md"]);
  expect(text["Faculdade/Aula 1.md"]).toBe("## Modelo ER\n\n- entidade\n- relação\n");
  expect(text["Faculdade/Rascunho.md"]).toBe("ver [[Aula 1]]");
});
