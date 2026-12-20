import { expect, type Page } from "@playwright/test";

/** Abre o app e cria um Space no armazenamento do navegador. */
export async function createSpace(page: Page, name: string, theme: "Claro" | "Escuro" | null = "Claro"): Promise<void> {
  if (!page.url().startsWith("http")) await page.goto("/");
  await page.getByRole("button", { name: /Criar Space no navegador/ }).click();
  await page.getByLabel("Nome do Space").fill(name);
  await page.getByRole("button", { name: "Criar", exact: true }).click();
  if (theme) await chooseTheme(page, theme);
  await expect(page.getByRole("tree", { name: /Projetos, pastas e documentos/ })).toBeVisible();
}

export async function chooseTheme(page: Page, theme: "Claro" | "Escuro"): Promise<void> {
  await page.getByRole("radio", { name: new RegExp(theme) }).click();
  await page.getByRole("button", { name: "Começar" }).click();
}

/** Cria uma Página (o tipo padrão) pelo Explorador e dá nome a ela. */
export async function newDocument(page: Page, name: string): Promise<void> {
  await explorerButton(page, "Nova página").click();
  await rename(page, name);
}

/** Cria uma Nota (texto puro) pelo botão do Explorador e dá nome a ela. */
export async function newNote(page: Page, name: string): Promise<void> {
  await explorerButton(page, "Nova nota").click();
  await rename(page, name);
}

/**
 * Botão da barra do Explorador. Na área vazia de editores há botões com o
 * mesmo nome, e num Space novo ela pode aparecer antes da lateral.
 */
function explorerButton(page: Page, name: string) {
  return page.getByRole("complementary", { name: "Painel de Projetos" }).getByRole("button", { name, exact: true });
}

async function rename(page: Page, name: string): Promise<void> {
  const input = page.getByLabel("Novo nome");
  await input.fill(name);
  await input.press("Enter");
  await expect(treeItem(page, name)).toBeVisible();
}

export function treeItem(page: Page, name: string) {
  return page.getByRole("treeitem", { name: new RegExp(`^${escape(name)}`) });
}

/** Abre o documento fixo (duplo clique), não como aba provisória. */
export async function openDocument(page: Page, name: string): Promise<void> {
  await treeItem(page, name).dblclick();
  await expect(tab(page, name)).toBeVisible();
}

export function tab(page: Page, name: string) {
  return page.locator(".dv-tab", { hasText: name });
}

/** Editor do documento da aba ativa do grupo `group` (0 = primeiro). */
export function editor(page: Page, name: string) {
  return page.getByRole("textbox", { name });
}

export async function write(page: Page, name: string, text: string): Promise<void> {
  const box = editor(page, name).first();
  await box.click();
  await box.press("ControlOrMeta+End");
  await box.pressSequentially(text);
}

export async function waitSaved(page: Page): Promise<void> {
  await expect(page.getByRole("status").filter({ hasText: /Salvo|Salvando|Erro/ })).toHaveText(/Salvo/);
}

export async function switchSpace(page: Page): Promise<void> {
  await page.getByTitle("Trocar de Space").click();
  await expect(page.getByRole("heading", { name: "MORPHÈA" })).toBeVisible();
}

export async function reopen(page: Page, name: string): Promise<void> {
  await page.getByRole("listitem").getByRole("button", { name: new RegExp(`^${escape(name)}`) }).click();
  await expect(page.getByRole("tree", { name: /Projetos, pastas e documentos/ })).toBeVisible();
}

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
