import { expect, test } from "@playwright/test";
import { createSpace, editor, newDocument, openDocument, reopen, treeItem, waitSaved } from "./helpers";

/** M1 passo 7b: menu Opções do documento e visibilidade das propriedades (ADR-038). */

const options = (page: import("@playwright/test").Page) => page.getByRole("button", { name: "Opções do documento" });
const option = (page: import("@playwright/test").Page, name: string) =>
  page.getByRole("menuitemcheckbox", { name, exact: true });

test("visual e bloqueio pelo menu …, guardados no documento", async ({ page }) => {
  await page.goto("/");
  await createSpace(page, "Faculdade");
  await newDocument(page, "Aula");
  await openDocument(page, "Aula");
  await editor(page, "Aula").click();
  await page.keyboard.type("conteúdo");

  await options(page).click();
  await option(page, "Largura total").click();
  await options(page).click();
  await option(page, "Fonte mono").click();
  await options(page).click();
  await expect(option(page, "Largura total")).toHaveAttribute("aria-checked", "true");
  await expect(option(page, "Fonte mono")).toHaveAttribute("aria-checked", "true");
  await expect(option(page, "Fonte padrão")).toHaveAttribute("aria-checked", "false");
  await option(page, "Bloquear edição").click();

  // Bloqueado: título e conteúdo só para leitura; o aviso desbloqueia.
  const title = page.getByRole("textbox", { name: "Título" });
  await expect(title).toHaveAttribute("readonly", "");
  await expect(editor(page, "Aula")).toHaveAttribute("contenteditable", "false");
  await waitSaved(page);

  await page.reload();
  await reopen(page, "Faculdade");
  await openDocument(page, "Aula");
  await expect(page.getByRole("button", { name: /Bloqueado/ })).toBeVisible();
  await page.getByRole("button", { name: /Bloqueado/ }).click();
  await expect(editor(page, "Aula")).toHaveAttribute("contenteditable", "true");
  await options(page).click();
  await expect(option(page, "Largura total")).toHaveAttribute("aria-checked", "true");
  await expect(option(page, "Fonte mono")).toHaveAttribute("aria-checked", "true");
});

test("Criado em e propriedades fixadas aparecem sob o título em todo o Space; ocultas ficam atrás de 'mostrar'", async ({
  page,
}) => {
  await page.goto("/");
  await createSpace(page, "Faculdade");
  await newDocument(page, "Outra");
  await newDocument(page, "Aula");
  await openDocument(page, "Aula");
  await options(page).click();
  await option(page, "Mostrar Criado em").click();
  const pinned = page.getByRole("group", { name: "Propriedades sempre visíveis" });
  await expect(pinned.getByText("Criado em")).toBeVisible();

  // Propriedade comum: fixar e depois ocultar pelo menu do tipo.
  await page.getByRole("button", { name: "Adicionar propriedade" }).click();
  await page.getByLabel("Nome da nova propriedade").fill("status");
  await page.getByLabel("Nome da nova propriedade").press("Enter");
  await page.getByRole("button", { name: /^Tipo de “status”/ }).click();
  await page.getByRole("menuitemcheckbox", { name: "Sempre visível" }).click();
  await expect(pinned.getByLabel("status", { exact: true })).toBeVisible();

  // Vale para o Space: outro documento também mostra Criado em sob o título.
  await openDocument(page, "Outra");
  await expect(page.getByRole("group", { name: "Propriedades sempre visíveis" }).getByText("Criado em")).toBeVisible();

  await openDocument(page, "Aula");
  await page.getByRole("button", { name: /^Tipo de “status”/ }).click();
  await page.getByRole("menuitemcheckbox", { name: "Oculta" }).click();
  await expect(pinned.getByLabel("status", { exact: true })).toHaveCount(0);
  const show = page.getByRole("button", { name: /Mostrar \d+ ocultas?/ });
  await show.click();
  await expect(page.getByRole("region", { name: "Propriedades" }).getByLabel("status", { exact: true })).toBeVisible();
});

test("projeto e pasta não têm ícone; documento troca o ícone pelo Explorador", async ({ page }) => {
  await page.goto("/");
  await createSpace(page, "Faculdade");
  await newDocument(page, "Resumo");
  await treeItem(page, "Resumo").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Adicionar ícone…" }).click();
  const picker = page.getByRole("dialog", { name: "Escolher ícone" });
  await picker.getByRole("searchbox", { name: "Buscar emoji" }).fill("livros");
  await picker.getByRole("option", { name: "livros", exact: true }).click();
  await expect(treeItem(page, "Resumo")).toContainText("📚");

  await page.getByRole("button", { name: "Novo projeto" }).click();
  await page.keyboard.type("BD");
  await page.keyboard.press("Enter");
  await treeItem(page, "BD").click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: /ícone/ })).toHaveCount(0);
});
