import { expect, test } from "@playwright/test";
import { createSpace, editor, newNote, openDocument, reopen, tab, treeItem, waitSaved, write } from "./helpers";

/** M1 passo 1: excluir vai para a lixeira, e de lá volta com o conteúdo. */

test("excluir manda para a lixeira; desfazer traz de volta", async ({ page }) => {
  await page.goto("/");
  await createSpace(page, "Faculdade");
  await newNote(page, "Prova 1");
  await treeItem(page, "Prova 1").click();
  await page.keyboard.press("Delete");
  await expect(treeItem(page, "Prova 1")).toHaveCount(0);
  await page.getByRole("button", { name: "Desfazer" }).click();
  await expect(treeItem(page, "Prova 1")).toBeVisible();
});

test("restaurar da lixeira devolve o documento com o texto, mesmo depois de recarregar", async ({ page }) => {
  await page.goto("/");
  await createSpace(page, "Faculdade");
  await newNote(page, "Prova 1");
  await openDocument(page, "Prova 1");
  await write(page, "Prova 1", "Modelagem ER.");
  await waitSaved(page);

  await treeItem(page, "Prova 1").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Mover para a lixeira" }).click();
  await expect(treeItem(page, "Prova 1")).toHaveCount(0);
  await expect(tab(page, "Prova 1")).toHaveCount(0);
  await waitSaved(page);

  await page.reload();
  await reopen(page, "Faculdade");
  await page.getByRole("button", { name: "Lixeira" }).click();
  const lixeira = page.getByRole("list", { name: "Itens na lixeira" });
  await expect(lixeira.getByText("Prova 1")).toBeVisible();
  await lixeira.getByRole("button", { name: "Restaurar “Prova 1”" }).click();
  await expect(page.getByText("A lixeira está vazia")).toBeVisible();

  await page.getByRole("button", { name: "Explorador" }).click();
  await openDocument(page, "Prova 1");
  await expect(editor(page, "Prova 1")).toHaveValue("Modelagem ER.");
});

test("apagar de vez pede confirmação e tira o item da lixeira", async ({ page }) => {
  await page.goto("/");
  await createSpace(page, "Faculdade");
  await newNote(page, "Rascunho");
  await treeItem(page, "Rascunho").click();
  await page.keyboard.press("Delete");
  await page.getByRole("button", { name: "Lixeira" }).click();
  await page.getByRole("button", { name: "Apagar “Rascunho” de vez" }).click();
  await page.getByRole("button", { name: "Apagar de vez" }).click();
  await expect(page.getByText("A lixeira está vazia")).toBeVisible();
});

test("clique simples abre prévia sem tirar o foco do Explorador; editar fixa a aba", async ({ page }) => {
  await page.goto("/");
  await createSpace(page, "Faculdade");
  await newNote(page, "Prova 1");
  await treeItem(page, "Prova 1").click();
  const preview = page.locator(".dv-tab [data-preview='true']", { hasText: "Prova 1" });
  await expect(preview).toBeVisible();
  await expect(page.getByRole("tree", { name: /Projetos, pastas e documentos/ })).toBeFocused();
  await editor(page, "Prova 1").click();
  await page.keyboard.type("x");
  await expect(preview).toHaveCount(0);
  await expect(tab(page, "Prova 1")).toBeVisible();
});

test("o conteúdo da lixeira pode ser lido, sem editar, e restaurado pela faixa", async ({ page }) => {
  await page.goto("/");
  await createSpace(page, "Faculdade");
  await page.getByRole("button", { name: "Nova pasta" }).first().click();
  await page.getByLabel("Novo nome").fill("Provas");
  await page.getByLabel("Novo nome").press("Enter");
  await treeItem(page, "Provas").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Nova nota" }).click();
  await page.getByLabel("Novo nome").fill("P1");
  await page.getByLabel("Novo nome").press("Enter");
  await openDocument(page, "P1");
  await write(page, "P1", "Modelagem ER.");
  await waitSaved(page);
  await treeItem(page, "Provas").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Mover para a lixeira" }).click();

  await page.getByRole("button", { name: "Lixeira" }).click();
  const lixeira = page.getByRole("list", { name: "Itens na lixeira" });
  await lixeira.getByRole("button", { name: /Provas/ }).first().click(); // abre a pasta
  await lixeira.getByRole("button", { name: "P1" }).click();
  await expect(page.getByText("Este documento está na lixeira")).toBeVisible();
  await expect(editor(page, "P1")).toHaveValue("Modelagem ER.");
  await expect(editor(page, "P1")).not.toBeEditable();

  await page.getByRole("main").getByRole("button", { name: "Restaurar" }).click();
  await expect(page.getByText("Este documento está na lixeira")).toHaveCount(0);
  await expect(editor(page, "P1")).toBeEditable();
  await page.getByRole("button", { name: "Explorador" }).click();
  await expect(treeItem(page, "Provas")).toBeVisible();
});
