import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { strFromU8, unzipSync } from "fflate";
import { createSpace, editor, newDocument, openDocument, reopen, waitSaved } from "./helpers";

/** M1 passo 8a: anexos nas Páginas e capa (ADR-040). */

// Relativo a este arquivo: o CI roda os testes de dentro de e2e/.
const IMAGE = fileURLToPath(new URL("../fixtures/paisagem.png", import.meta.url));
const cover = (page: Page) => page.getByRole("img", { name: "Capa" });

test("capa: cor da galeria, imagem enviada que volta depois de recarregar, e remover", async ({ page }) => {
  await page.goto("/");
  await createSpace(page, "Faculdade");
  await newDocument(page, "Aula");
  await openDocument(page, "Aula");
  await page.getByRole("textbox", { name: "Título" }).hover();
  await page.getByRole("button", { name: "Adicionar capa" }).click();
  await page.getByRole("dialog", { name: "Escolher capa" }).getByRole("option", { name: "Oceano" }).click();
  await expect(cover(page)).toHaveAttribute("style", /linear-gradient/);

  await cover(page).hover();
  await page.getByRole("button", { name: "Trocar capa" }).click();
  await page.getByRole("tab", { name: "Enviar imagem" }).click();
  await page.getByLabel("Imagem da capa").setInputFiles(IMAGE);
  await expect(cover(page).locator("img")).toHaveAttribute("src", /^blob:/);
  await waitSaved(page);

  await page.reload();
  await reopen(page, "Faculdade");
  await openDocument(page, "Aula");
  await expect(cover(page).locator("img")).toHaveAttribute("src", /^blob:/);
  await cover(page).hover();
  await page.getByRole("button", { name: "Remover capa" }).click();
  await expect(cover(page)).toHaveCount(0);
});

test("bloco de imagem: envia, mostra, continua depois de recarregar e vai para anexos/ na exportação", async ({ page }) => {
  await page.goto("/");
  await createSpace(page, "Faculdade");
  await newDocument(page, "Aula");
  await openDocument(page, "Aula");
  await editor(page, "Aula").click();
  await page.keyboard.type("Modelo ER\n/imagem");
  await page.keyboard.press("Enter");
  await page.getByRole("tab", { name: "Enviar" }).click();
  await page.locator('.bn-panel input[type="file"]').setInputFiles(IMAGE);
  const image = editor(page, "Aula").locator("img");
  await expect(image).toHaveAttribute("src", /^blob:/);
  await waitSaved(page);

  await page.reload();
  await reopen(page, "Faculdade");
  await openDocument(page, "Aula");
  await expect(editor(page, "Aula").locator("img")).toHaveAttribute("src", /^blob:/);

  const download = page.waitForEvent("download");
  await page.keyboard.press("ControlOrMeta+Shift+P");
  await page.keyboard.type("exportar space em markdown");
  await page.keyboard.press("Enter");
  const files = unzipSync(await readFile(await (await download).path()));
  expect(Object.keys(files).sort()).toEqual(["Faculdade/Aula.md", "Faculdade/anexos/paisagem.png"]);
  expect(strFromU8(files["Faculdade/Aula.md"] as Uint8Array)).toBe("Modelo ER\n\n![[paisagem.png]]\n");
  expect(files["Faculdade/anexos/paisagem.png"]).toEqual(new Uint8Array(await readFile(IMAGE)));
});
