import { expect, test, type Page } from "@playwright/test";
import { createSpace, editor, newDocument, newNote, openDocument, reopen, tab, treeItem, waitSaved } from "./helpers";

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

test("aliases: propriedade padrão sempre lista; [[apelido]] abre a página, pelo menu, digitado e no Ctrl+P (ADR-047)", async ({ page }) => {
  await page.goto("/");
  await createSpace(page, "Faculdade");
  await newDocument(page, "Banco de Dados");
  await newDocument(page, "Resumo");
  await openDocument(page, "Banco de Dados");

  // Sugerida ao adicionar, já como lista, e o tipo não muda.
  await page.getByRole("button", { name: /Adicionar propriedade/ }).first().click();
  await expect(page.locator("datalist option[value='aliases']")).toHaveCount(1);
  await page.getByLabel("Nome da nova propriedade").fill("aliases");
  await page.getByLabel("Nome da nova propriedade").press("Enter");
  const items = panel(page).getByLabel("Adicionar em “aliases”");
  await items.fill("BD");
  await items.press("Enter");
  await page.getByRole("button", { name: /^Tipo de “aliases”/ }).click();
  await expect(page.getByRole("menuitem", { name: "Texto", exact: true })).toBeDisabled();
  await page.keyboard.press("Escape");
  await waitSaved(page);

  // Pelo menu [[: o apelido aparece e o link mostra o apelido.
  await openDocument(page, "Resumo");
  await editor(page, "Resumo").click();
  await page.keyboard.type("ver [[bd");
  await page.getByRole("option", { name: /^BD.*Apelido de “Banco de Dados”/ }).click();
  const link = editor(page, "Resumo").getByRole("link", { name: "BD", exact: true });
  await expect(link).toBeVisible();
  // Digitado até fechar: também acha pelo apelido.
  await page.keyboard.type("e [[bd]]");
  await expect(editor(page, "Resumo").getByRole("link", { name: "bd", exact: true })).toBeVisible();
  await link.click();
  await expect(tab(page, "Banco de Dados")).toHaveClass(/dv-active-tab/);
  await expect(treeItem(page, "BD")).toHaveCount(0);

  // Ctrl+P acha pelo apelido e não oferece criar uma página com esse nome.
  await openDocument(page, "Resumo");
  await page.keyboard.press("ControlOrMeta+P");
  await page.keyboard.type("bd");
  await expect(page.getByRole("option").first()).toContainText("Apelido de “Banco de Dados”");
  await expect(page.getByRole("option", { name: /Criar página/ })).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(tab(page, "Banco de Dados")).toHaveClass(/dv-active-tab/);
});

test("aliases na página de um projeto valem para os links e o Ctrl+P (ADR-047)", async ({ page }) => {
  await page.goto("/");
  await createSpace(page, "Faculdade");
  await page.getByRole("button", { name: "Novo projeto" }).first().click();
  await page.getByLabel("Novo nome").fill("Banco de Dados");
  await page.getByLabel("Novo nome").press("Enter");
  await treeItem(page, "Banco de Dados").hover();
  await page.getByRole("button", { name: "Criar página associada a “Banco de Dados”" }).click();
  await addProperty(page, "aliases");
  const items = panel(page).getByLabel("Adicionar em “aliases”");
  await items.fill("BD");
  await items.press("Enter");
  await waitSaved(page);

  await newDocument(page, "Resumo");
  await openDocument(page, "Resumo");
  await editor(page, "Resumo").click();
  await page.keyboard.type("ver [[bd");
  await page.getByRole("option", { name: /^BD.*Apelido de “Banco de Dados”/ }).click();
  await page.keyboard.type("e [[BD]]");
  const typed = editor(page, "Resumo").getByRole("link", { name: "BD", exact: true }).last();
  await expect(typed).toHaveAttribute("data-status", "ok");
  await typed.click();
  await expect(page.getByRole("tab", { name: /Banco de Dados/ })).toHaveClass(/dv-active-tab/);

  await page.keyboard.press("ControlOrMeta+P");
  await page.keyboard.type("bd");
  await expect(page.getByRole("option").first()).toContainText("Apelido de “Banco de Dados”");
});
