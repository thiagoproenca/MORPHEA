import { expect, test } from "@playwright/test";
import { createSpace, editor, newDocument, newNote, openDocument, reopen, tab, waitSaved, write } from "./helpers";

/** M1 passo 5: busca no Space (ADR-029). */

test("Ctrl+Shift+F busca no texto de Páginas e Notas, sem acento, com trecho destacado; Enter abre", async ({ page }) => {
  await page.goto("/");
  await createSpace(page, "Faculdade");
  await newDocument(page, "P2 — SQL");
  await openDocument(page, "P2 — SQL");
  await editor(page, "P2 — SQL").click();
  await page.keyboard.type("# Consultas\nSubconsultas correlacionadas e normalização");
  await newNote(page, "Rascunho");
  await openDocument(page, "Rascunho");
  await write(page, "Rascunho", "Revisar a Normalização até a 3FN");
  await waitSaved(page);

  await page.keyboard.press("ControlOrMeta+Shift+F");
  const box = page.getByRole("searchbox", { name: "Buscar no Space" });
  await expect(box).toBeFocused();
  await box.fill("normalizacao");
  const results = page.getByRole("list", { name: "Resultados da busca" });
  await expect(page.getByRole("status").filter({ hasText: "2 documentos" })).toBeVisible();
  await expect(results.locator("mark").first()).toHaveText(/normaliza/i);

  await box.fill("subcons");
  await expect(results.getByRole("button")).toHaveCount(1);
  await box.press("Enter");
  await expect(tab(page, "P2 — SQL")).toBeVisible();
});

test("a busca é refeita a partir do disco ao reabrir o Space e ignora a lixeira", async ({ page }) => {
  await page.goto("/");
  await createSpace(page, "Faculdade");
  await newNote(page, "Cálculo");
  await openDocument(page, "Cálculo");
  await write(page, "Cálculo", "Integrais por partes");
  await newNote(page, "Velha");
  await openDocument(page, "Velha");
  await write(page, "Velha", "Integrais antigas");
  await waitSaved(page);
  await page.reload();
  await reopen(page, "Faculdade");

  await page.keyboard.press("ControlOrMeta+Shift+F");
  const box = page.getByRole("searchbox", { name: "Buscar no Space" });
  await box.fill("integrais");
  await expect(page.getByRole("status").filter({ hasText: "2 documentos" })).toBeVisible();

  await page.getByRole("button", { name: "Explorador" }).click();
  await page.getByRole("treeitem", { name: /^Velha/ }).click();
  await page.keyboard.press("Delete");
  await page.keyboard.press("ControlOrMeta+Shift+F");
  await expect(page.getByRole("status").filter({ hasText: "1 documento" })).toBeVisible();
});
