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

test("renomear um título atualiza os links para ele, na Página, na Nota e no próprio documento (ADR-045)", async ({ page }) => {
  await page.goto("/");
  await createSpace(page, "Faculdade");
  await newDocument(page, "SQL");
  await openDocument(page, "SQL");
  await editor(page, "SQL").click();
  await page.keyboard.type("# Joins\ntexto\n");
  // Os títulos entram no índice com o salvamento.
  await waitSaved(page);
  await page.keyboard.type("volta para [[#joi");
  await page.getByRole("option", { name: /^Joins/ }).click();
  await waitSaved(page);

  await newDocument(page, "Resumo");
  await openDocument(page, "Resumo");
  await editor(page, "Resumo").click();
  await page.keyboard.type("ver [[SQL#joi");
  await page.getByRole("option", { name: /SQL › Joins/ }).click();
  await newNote(page, "Rascunho");
  await openDocument(page, "Rascunho");
  await write(page, "Rascunho", "[[SQL#Joins|junções]]");
  await waitSaved(page);

  // Edita o texto do título, letra a letra, no meio dele.
  await openDocument(page, "SQL");
  await editor(page, "SQL").getByRole("heading", { name: "Joins" }).click();
  await page.keyboard.press("End");
  await page.keyboard.type(" internos");
  await expect(page.getByText("3 links atualizados para o título “Joins internos”")).toBeVisible();
  await expect(editor(page, "SQL").getByRole("link", { name: "Joins internos" })).toBeVisible();

  await openDocument(page, "Resumo");
  await expect(editor(page, "Resumo").getByRole("link", { name: "SQL › Joins internos" })).toBeVisible();
  await openDocument(page, "Rascunho");
  await expect(editor(page, "Rascunho")).toHaveValue("[[SQL#Joins internos|junções]]");
});

test("[[Nome#^ lista os blocos; o link mostra o texto atual do bloco, abre nele e vira ^id no Markdown (ADR-046)", async ({ page }) => {
  await page.goto("/");
  await createSpace(page, "Faculdade");
  await newDocument(page, "SQL");
  await openDocument(page, "SQL");
  await editor(page, "SQL").click();
  await page.keyboard.type("# Joins\n");
  for (let i = 0; i < 25; i++) {
    await page.keyboard.insertText(`linha ${i}`);
    await page.keyboard.press("Enter");
  }
  await page.keyboard.type("Normalização até a 3FN");
  await waitSaved(page);

  await newDocument(page, "Resumo");
  await openDocument(page, "Resumo");
  await editor(page, "Resumo").click();
  await page.keyboard.type("ver [[SQL#^normaliza");
  await page.getByRole("option", { name: /SQL › “Normalização até a 3FN”/ }).click();
  const link = editor(page, "Resumo").getByRole("link", { name: "SQL › “Normalização até a 3FN”" });
  await expect(link).toBeVisible();

  await link.click();
  await expect(tab(page, "SQL")).toHaveClass(/dv-active-tab/);
  const block = editor(page, "SQL").getByText("Normalização até a 3FN");
  await expect(block).toBeInViewport();
  await expect(editor(page, "SQL").locator(".mo-block-flash")).toHaveCount(1);

  // O link acompanha o texto do bloco.
  await page.keyboard.type(" e BCNF");
  await expect(editor(page, "SQL")).toContainText("Normalização até a 3FN e BCNF");
  await waitSaved(page);
  await openDocument(page, "Resumo");
  await expect(editor(page, "Resumo").getByRole("link", { name: "SQL › “Normalização até a 3FN e BCNF”" })).toBeVisible();

  // No Markdown do SQL, o bloco apontado leva ^id no fim, como o Obsidian lê.
  await openDocument(page, "SQL");
  await page.getByRole("button", { name: "Visão Markdown" }).click();
  await expect(page.getByLabel("Markdown", { exact: true })).toContainText(/Normalização até a 3FN e BCNF \^[\w-]+/);
});
