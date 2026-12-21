import { expect, test, type Page } from "@playwright/test";
import { createSpace, editor, newDocument, newNote, openDocument, tab, waitSaved, write } from "./helpers";

/** M1 passo 9a: links para títulos, `[[Nome#Título]]` e `[[#Título]]` (API 0.2.5). */

async function longPage(page: Page, name: string) {
  await newDocument(page, name);
  await openDocument(page, name);
  await editor(page, name).click();
  await page.keyboard.type("# Joins\n");
  // Texto de cada linha de uma vez (sem digitar tecla por tecla): a página fica longa.
  for (let i = 0; i < 25; i++) {
    await page.keyboard.insertText(`linha ${i}`);
    await page.keyboard.press("Enter");
  }
  await page.keyboard.type("# Subconsultas\nfim");
  // Os títulos entram no índice com o salvamento.
  await waitSaved(page);
}

test("na Página: [[Nome# lista os títulos; o link mostra Nome › Título e abre rolado até ele", async ({ page }) => {
  await page.goto("/");
  await createSpace(page, "Faculdade");
  await longPage(page, "SQL");
  await newDocument(page, "Resumo");
  await openDocument(page, "Resumo");
  await editor(page, "Resumo").click();
  await page.keyboard.type("ver [[SQL#sub");
  await page.getByRole("option", { name: /SQL › Subconsultas/ }).click();
  const link = editor(page, "Resumo").getByRole("link", { name: "SQL › Subconsultas" });
  await expect(link).toBeVisible();

  await link.click();
  await expect(tab(page, "SQL")).toBeVisible();
  await expect(editor(page, "SQL").getByRole("heading", { name: "Subconsultas" })).toBeInViewport();

  // [[#Título]]: um título da própria página.
  await editor(page, "SQL").getByText("fim").click();
  await page.keyboard.press("End");
  await page.keyboard.type(" volta para [[#joi");
  await page.getByRole("option", { name: /^Joins/ }).click();
  await editor(page, "SQL").getByRole("link", { name: "Joins" }).click();
  await expect(editor(page, "SQL").getByRole("heading", { name: "Joins" })).toBeInViewport();
});

test("na Nota: Ctrl+clique em [[Nome#Título]] abre no título; título que não existe avisa", async ({ page }) => {
  await page.goto("/");
  await createSpace(page, "Faculdade");
  await longPage(page, "SQL");
  await newNote(page, "Rascunho");
  await openDocument(page, "Rascunho");
  await write(page, "Rascunho", "[[SQL#Subconsultas]] e [[SQL#Inexistente]]");

  const area = editor(page, "Rascunho");
  await area.click();
  await page.keyboard.press("Home");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(tab(page, "SQL")).toBeVisible();
  await expect(editor(page, "SQL").getByRole("heading", { name: "Subconsultas" })).toBeInViewport();

  await openDocument(page, "Rascunho");
  await area.click();
  await page.keyboard.press("End");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(page.getByText("Não há o título “Inexistente” em “SQL”")).toBeVisible();
});
