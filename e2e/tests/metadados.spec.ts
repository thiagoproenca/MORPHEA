import { expect, test, type Page } from "@playwright/test";
import { createSpace, newDocument, newNote, openDocument, reopen, tab, treeItem, waitSaved } from "./helpers";

/** M1 passo 4: Metadados — propriedades tipadas no item da árvore (ADR-030). */

function panel(page: Page) {
  return page.getByRole("region", { name: /^Propriedades/ });
}

async function addProperty(page: Page, name: string): Promise<void> {
  await page.getByRole("button", { name: /Adicionar propriedade/ }).first().click();
  const input = page.getByLabel("Nome da nova propriedade");
  await input.fill(name);
  await input.press("Enter");
}

async function setType(page: Page, name: string, type: string): Promise<void> {
  await page.getByRole("button", { name: new RegExp(`^Tipo de “${name}”`) }).click();
  await page.getByRole("menuitem", { name: type, exact: true }).click();
}

test("texto, data e tags num documento; o tipo vale para o Space; tudo volta depois de recarregar", async ({ page }) => {
  await page.goto("/");
  await createSpace(page, "Faculdade");
  await newDocument(page, "P1");
  await newNote(page, "P2");
  await openDocument(page, "P1");

  await addProperty(page, "status");
  await panel(page).getByLabel("status", { exact: true }).fill("em andamento");
  await panel(page).getByLabel("status", { exact: true }).press("Enter");

  await addProperty(page, "prazo");
  await setType(page, "prazo", "Data");
  await panel(page).getByLabel("prazo", { exact: true }).fill("2026-11-06");

  await addProperty(page, "assuntos");
  await setType(page, "assuntos", "Tags");
  const tags = panel(page).getByLabel("Adicionar em “assuntos”");
  await tags.fill("sql");
  await tags.press("Enter");
  await tags.fill("#er");
  await tags.press("Enter");
  await expect(panel(page).getByText("#sql")).toBeVisible();
  await expect(panel(page).getByText("#er")).toBeVisible();
  await waitSaved(page);

  // Numa Nota, "prazo" já é data: o tipo vale para o Space inteiro.
  await openDocument(page, "P2");
  await addProperty(page, "prazo");
  await expect(panel(page).getByRole("button", { name: "Tipo de “prazo”: Data" })).toBeVisible();

  await page.reload();
  await reopen(page, "Faculdade");
  await openDocument(page, "P1");
  await expect(panel(page).getByLabel("status", { exact: true })).toHaveValue("em andamento");
  await expect(panel(page).getByLabel("prazo", { exact: true })).toHaveValue("2026-11-06");
  await expect(panel(page).getByText("#sql")).toBeVisible();
});

test("mudar o tipo não apaga valores: o que não converte aparece como inválido", async ({ page }) => {
  await page.goto("/");
  await createSpace(page, "Faculdade");
  await newDocument(page, "P1");
  await openDocument(page, "P1");
  await addProperty(page, "entrega");
  await panel(page).getByLabel("entrega", { exact: true }).fill("amanhã");
  await panel(page).getByLabel("entrega", { exact: true }).press("Enter");
  await setType(page, "entrega", "Data");
  await expect(panel(page).getByText("não é um valor de data")).toBeVisible();
  await expect(panel(page).getByText("amanhã")).toBeVisible();
  await setType(page, "entrega", "Texto");
  await expect(panel(page).getByLabel("entrega", { exact: true })).toHaveValue("amanhã");
});

test("a página associada de um projeto mostra e edita as propriedades do projeto", async ({ page }) => {
  await page.goto("/");
  await createSpace(page, "Faculdade");
  await page.getByRole("button", { name: "Novo projeto" }).first().click();
  await page.getByLabel("Novo nome").fill("Banco de Dados");
  await page.getByLabel("Novo nome").press("Enter");
  await treeItem(page, "Banco de Dados").hover();
  await page.getByRole("button", { name: "Criar página associada a “Banco de Dados”" }).click();
  await expect(page.getByRole("button", { name: "Adicionar propriedade ao projeto" })).toBeVisible();
  await addProperty(page, "status");
  await expect(panel(page)).toContainText("Propriedades do projeto");
  await expect(panel(page)).toContainText("Banco de Dados");
  await panel(page).getByLabel("status", { exact: true }).fill("em andamento");
  await panel(page).getByLabel("status", { exact: true }).press("Enter");
  await waitSaved(page);
});

test("propriedade de link aponta para um documento e aparece nos backlinks", async ({ page }) => {
  await page.goto("/");
  await createSpace(page, "Faculdade");
  await newDocument(page, "Livro");
  await newDocument(page, "Resumo");
  await openDocument(page, "Resumo");
  await addProperty(page, "fonte");
  await setType(page, "fonte", "Link");
  const input = panel(page).getByLabel("fonte", { exact: true });
  await input.fill("Livro");
  await input.press("Enter");
  const link = panel(page).locator(".mo-property-link");
  await expect(link).toHaveText("Livro");
  await expect(link).toHaveAttribute("data-status", "ok");
  await link.click();
  await expect(tab(page, "Livro")).toBeVisible();
  await page.getByRole("button", { name: "Mostrar ou ocultar o painel direito" }).click();
  await expect(page.getByRole("complementary", { name: "Painel direito" }).getByRole("button", { name: /Resumo/ })).toBeVisible();
});
