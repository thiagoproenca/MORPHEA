import { expect, test } from "@playwright/test";
import { createSpace, editor, newDocument, openDocument, reopen, tab, treeItem, waitSaved } from "./helpers";

/** M1 passo 7a: cabeçalho do documento — título e ícone (ADR-038). */

test("o título é o nome: editar renomeia; Esc desfaz; Enter vai para o conteúdo", async ({ page }) => {
  await page.goto("/");
  await createSpace(page, "Faculdade");
  await newDocument(page, "Rascunho");
  await openDocument(page, "Rascunho");
  const title = page.getByRole("textbox", { name: "Título" });
  await expect(title).toHaveValue("Rascunho");

  await title.fill("Ideias soltas");
  await title.press("Escape");
  await expect(title).toHaveValue("Rascunho");

  await title.fill("Banco de Dados — P2");
  await title.press("Enter");
  await expect(treeItem(page, "Banco de Dados — P2")).toBeVisible();
  await expect(tab(page, "Banco de Dados — P2")).toBeVisible();
  await page.keyboard.type("primeira linha");
  await expect(editor(page, "Banco de Dados — P2")).toContainText("primeira linha");

  // Título vazio não vale: volta o nome.
  await title.fill("   ");
  await title.blur();
  await expect(title).toHaveValue("Banco de Dados — P2");

  // Renomear pelo Explorador muda o título aberto.
  await treeItem(page, "Banco de Dados — P2").click();
  await page.keyboard.press("F2");
  await page.keyboard.type("P2");
  await page.keyboard.press("Enter");
  await expect(title).toHaveValue("P2");
});

test("ícone por emoji ou Lucide, no título, no Explorador e na aba; continua depois de reabrir", async ({ page }) => {
  await page.goto("/");
  await createSpace(page, "Faculdade");
  await newDocument(page, "Cálculo");
  await openDocument(page, "Cálculo");
  await page.getByRole("textbox", { name: "Título" }).hover();
  await page.getByRole("button", { name: "Adicionar ícone" }).click();
  const picker = page.getByRole("dialog", { name: "Escolher ícone" });
  await picker.getByRole("searchbox", { name: "Buscar emoji" }).fill("livros");
  await picker.getByRole("option", { name: "livros", exact: true }).click();
  await expect(picker).toBeHidden();
  await expect(page.getByRole("button", { name: "Trocar ícone" })).toContainText("📚");
  await expect(treeItem(page, "Cálculo")).toContainText("📚");
  await expect(tab(page, "Cálculo")).toContainText("📚");

  await page.getByRole("button", { name: "Trocar ícone" }).click();
  await picker.getByRole("tab", { name: "Ícones" }).click();
  await picker.getByRole("searchbox", { name: "Buscar ícone" }).fill("sigma");
  await picker.getByRole("option", { name: "sigma", exact: true }).click();
  await expect(page.getByRole("button", { name: "Trocar ícone" })).not.toContainText("📚");
  await waitSaved(page);

  await page.reload();
  await reopen(page, "Faculdade");
  await openDocument(page, "Cálculo");
  await expect(page.getByRole("button", { name: "Trocar ícone" }).locator("svg")).toBeVisible();
  await page.getByRole("button", { name: "Trocar ícone" }).click();
  await picker.getByRole("button", { name: "Remover" }).click();
  await expect(page.getByRole("button", { name: "Trocar ícone" })).toHaveCount(0);
});
