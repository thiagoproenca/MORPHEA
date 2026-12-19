import { expect, test, type Page } from "@playwright/test";
import { chooseTheme, createSpace, editor, newDocument, openDocument, reopen, tab, treeItem, waitSaved } from "./helpers";

/** M1 passo 2: a Página, documento em blocos (BlockNote). */

function blocks(page: Page, name: string) {
  return editor(page, name).locator("[data-content-type]");
}

test("atalhos de Markdown viram blocos, e tudo volta depois de recarregar", async ({ page }) => {
  await page.goto("/");
  await createSpace(page, "Faculdade");
  await newDocument(page, "Banco de Dados");
  await openDocument(page, "Banco de Dados");
  const box = editor(page, "Banco de Dados");
  await box.click();
  await page.keyboard.type("# Modelagem");
  await page.keyboard.press("Enter");
  await page.keyboard.type("- Entidades");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Relacionamentos");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter"); // sai da lista
  await page.keyboard.type("> Normalizar até a 3FN");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter"); // sai da citação, se ela continuar
  await page.keyboard.type("[] Revisar a prova");
  await expect(box.locator("[data-content-type='heading']")).toHaveText("Modelagem");
  await expect(box.locator("[data-content-type='bulletListItem']")).toHaveText(["Entidades", "Relacionamentos"]);
  await expect(box.locator("[data-content-type='quote']")).toHaveText("Normalizar até a 3FN");
  await expect(box.locator("[data-content-type='checkListItem']")).toHaveText("Revisar a prova");
  await waitSaved(page);

  await page.reload();
  await reopen(page, "Faculdade");
  await expect(tab(page, "Banco de Dados")).toBeVisible();
  await expect(blocks(page, "Banco de Dados").first()).toHaveAttribute("data-content-type", "heading");
  await expect(editor(page, "Banco de Dados").locator("[data-content-type='heading']")).toHaveText("Modelagem");
  await expect(editor(page, "Banco de Dados").locator("[data-content-type='checkListItem']")).toHaveText("Revisar a prova");
});

test("o menu “/” está em português, cria tabela e não oferece mídia por enquanto", async ({ page }) => {
  await page.goto("/");
  await createSpace(page, "Faculdade");
  await newDocument(page, "Consultas");
  await openDocument(page, "Consultas");
  const box = editor(page, "Consultas");
  await box.click();
  await page.keyboard.type("/");
  const menu = page.locator(".bn-suggestion-menu");
  await expect(menu).toBeVisible();
  await expect(menu.getByText("Lista de verificação")).toBeVisible();
  await expect(menu.getByText("Imagem", { exact: true })).toHaveCount(0);
  await page.keyboard.type("Tabela");
  await page.keyboard.press("Enter");
  await expect(box.locator("table")).toBeVisible();
});

test("abrir uma Página vazia em prévia não fixa a aba sozinho", async ({ page }) => {
  await page.goto("/");
  await createSpace(page, "Faculdade");
  await newDocument(page, "Rascunho");
  await treeItem(page, "Rascunho").click();
  const preview = page.locator(".dv-tab [data-preview='true']", { hasText: "Rascunho" });
  await expect(preview).toBeVisible();
  await expect(editor(page, "Rascunho")).toBeVisible();
  await page.waitForTimeout(800);
  await expect(preview).toBeVisible();
  await editor(page, "Rascunho").click();
  await page.keyboard.type("a");
  await expect(preview).toHaveCount(0);
});

test("a Página segue o tema escuro do app", async ({ page }) => {
  await page.goto("/");
  await createSpace(page, "Noturno", "Escuro");
  await newDocument(page, "Ideias");
  await openDocument(page, "Ideias");
  // O editor é baixado sob demanda: espera ele aparecer antes de medir.
  await expect(editor(page, "Ideias")).toBeVisible();
  // As cores da Página vêm dos tokens: o fundo e o texto do editor batem com os do app.
  const colors = await page.evaluate(() => {
    const probe = document.createElement("div");
    probe.style.background = "var(--mo-bg-editor)";
    probe.style.color = "var(--mo-text)";
    document.body.appendChild(probe);
    const want = getComputedStyle(probe);
    const editorEl = document.querySelector(".mo-page .bn-editor") as HTMLElement;
    const got = getComputedStyle(editorEl);
    const result = { want: [want.backgroundColor, want.color], got: [got.backgroundColor, got.color] };
    probe.remove();
    return result;
  });
  expect(colors.got).toEqual(colors.want);
  await expect(page.locator(".mo-page .bn-container")).toHaveAttribute("data-color-scheme", "dark");
  // O item ativo do menu "/" usa o fundo de seleção do tema, não o azul da ariakit.
  await editor(page, "Ideias").click();
  await page.keyboard.type("/");
  const active = page.locator(".bn-suggestion-menu [data-active-item], .bn-suggestion-menu [aria-selected='true']").first();
  await expect(active).toBeVisible();
  expect(await active.evaluate((el) => getComputedStyle(el).backgroundColor)).not.toBe("rgb(0, 122, 204)");
});

test("a demonstração traz Páginas com conteúdo e uma Nota de texto puro", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Demonstração/ }).click();
  await chooseTheme(page, "Claro");
  await treeItem(page, "Banco de Dados").click(); // abre o projeto
  await openDocument(page, "Resumo de normalização");
  const resumo = editor(page, "Resumo de normalização");
  await expect(resumo.locator("[data-content-type='heading']").first()).toHaveText("Formas normais");
  await expect(resumo.locator("table")).toContainText("3FN");
  await openDocument(page, "Ideias soltas");
  await expect(editor(page, "Ideias soltas")).toHaveValue(/texto puro/);
});

test("Nova nota: botão do Explorador (dentro da pasta selecionada) e comando da paleta", async ({ page }) => {
  await page.goto("/");
  await createSpace(page, "Faculdade");
  await page.getByRole("button", { name: "Nova pasta" }).first().click();
  await page.getByLabel("Novo nome").fill("Provas");
  await page.getByLabel("Novo nome").press("Enter");
  await treeItem(page, "Provas").click();
  await page.getByRole("button", { name: "Nova nota" }).first().click();
  await page.getByLabel("Novo nome").fill("Rascunho");
  await page.getByLabel("Novo nome").press("Enter");
  await expect(treeItem(page, "Rascunho")).toHaveAttribute("aria-level", "2");
  await openDocument(page, "Rascunho");
  // Nota é texto puro: a caixa de texto aceita valor direto.
  await expect(editor(page, "Rascunho")).toHaveValue("");

  await page.keyboard.press("ControlOrMeta+P");
  await page.keyboard.type(">nova nota");
  await page.keyboard.press("Enter");
  await expect(page.locator(".dv-tab", { hasText: "Sem título" })).toBeVisible();
  await expect(editor(page, "Sem título")).toHaveValue("");
});
