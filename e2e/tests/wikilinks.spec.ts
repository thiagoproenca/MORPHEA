import { expect, test, type Page } from "@playwright/test";
import { createSpace, editor, newDocument, newNote, openDocument, reopen, tab, treeItem, waitSaved } from "./helpers";

/** M1 passo 3a: wikilinks na Página, backlinks e o caminho da lixeira (ADR-028). */

function link(page: Page, doc: string, name?: string) {
  const all = editor(page, doc).locator(".mo-wikilink");
  return name ? all.filter({ hasText: name }) : all;
}

/** Digita `[[texto` e escolhe a opção do menu. */
async function insertLink(page: Page, query: string, option: string | RegExp): Promise<void> {
  await page.keyboard.type(`[[${query}`);
  const menu = page.locator(".bn-suggestion-menu");
  await expect(menu).toBeVisible();
  await menu.getByText(option, { exact: typeof option === "string" }).first().click();
}

async function backlinks(page: Page) {
  await page.getByRole("button", { name: "Mostrar ou ocultar o painel direito" }).click();
  return page.getByRole("complementary", { name: "Painel direito" });
}

test("[[ cria link para outra página; seguir abre; renomear não quebra; backlinks mostram a origem", async ({ page }) => {
  await page.goto("/");
  await createSpace(page, "Faculdade");
  await newDocument(page, "Prova 1");
  await newDocument(page, "Resumo");
  await openDocument(page, "Resumo");
  await editor(page, "Resumo").click();
  await page.keyboard.type("Veja ");
  await insertLink(page, "prov", "Prova 1");
  await expect(link(page, "Resumo", "Prova 1")).toHaveAttribute("data-status", "ok");
  await waitSaved(page);

  await treeItem(page, "Prova 1").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Renomear" }).click();
  await page.getByLabel("Novo nome").fill("P1 — modelagem");
  await page.getByLabel("Novo nome").press("Enter");
  await expect(link(page, "Resumo", "P1 — modelagem")).toBeVisible();

  await link(page, "Resumo", "P1 — modelagem").click();
  await expect(tab(page, "P1 — modelagem")).toBeVisible();
  const panel = await backlinks(page);
  await expect(panel.getByRole("button", { name: /Resumo/ })).toBeVisible();

  // O índice é refeito a partir do disco ao reabrir o Space.
  await page.reload();
  await reopen(page, "Faculdade");
  await openDocument(page, "P1 — modelagem");
  const again = page.getByRole("complementary", { name: "Painel direito" });
  if (!(await again.isVisible())) await page.getByRole("button", { name: "Mostrar ou ocultar o painel direito" }).click();
  await expect(again.getByRole("button", { name: /Resumo/ })).toBeVisible();
});

test("link para página que não existe fica apagado; clicar cria a página na mesma pasta", async ({ page }) => {
  await page.goto("/");
  await createSpace(page, "Faculdade");
  await page.getByRole("button", { name: "Nova pasta" }).first().click();
  await page.getByLabel("Novo nome").fill("Provas");
  await page.getByLabel("Novo nome").press("Enter");
  await treeItem(page, "Provas").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Nova página" }).click();
  await page.getByLabel("Novo nome").fill("Agenda");
  await page.getByLabel("Novo nome").press("Enter");
  await openDocument(page, "Agenda");
  await editor(page, "Agenda").click();
  await insertLink(page, "Prova 3", /Link para “Prova 3”/);
  const pending = link(page, "Agenda", "Prova 3");
  await expect(pending).toHaveAttribute("data-status", "missing");

  await pending.click();
  await expect(tab(page, "Prova 3")).toBeVisible();
  await expect(treeItem(page, "Prova 3")).toHaveAttribute("aria-level", "2"); // dentro de Provas
  await tab(page, "Agenda").click();
  await expect(link(page, "Agenda", "Prova 3")).toHaveAttribute("data-status", "ok");
});

test("link para página na lixeira: restaurar, ou criar outra e escolher se os outros links vão junto", async ({ page }) => {
  await page.goto("/");
  await createSpace(page, "Faculdade");
  await newDocument(page, "Prova 1");
  await newDocument(page, "Resumo");
  await newDocument(page, "Plano");
  for (const doc of ["Resumo", "Plano"]) {
    await openDocument(page, doc);
    await editor(page, doc).click();
    await insertLink(page, "Prova 1", "Prova 1");
  }
  await waitSaved(page);

  // Na lixeira: o link fica riscado; clicar oferece restaurar.
  await treeItem(page, "Prova 1").click();
  await page.keyboard.press("Delete");
  await tab(page, "Resumo").click();
  await expect(link(page, "Resumo", "Prova 1")).toHaveAttribute("data-status", "trashed");
  await link(page, "Resumo", "Prova 1").click();
  await expect(page.getByText("“Prova 1” está na lixeira")).toBeVisible();
  await page.getByRole("button", { name: "Restaurar", exact: true }).click();
  await expect(tab(page, "Prova 1")).toBeVisible();
  await expect(treeItem(page, "Prova 1")).toBeVisible();

  // De novo na lixeira; agora cria outra e liga só este link.
  await treeItem(page, "Prova 1").click();
  await page.keyboard.press("Delete");
  await tab(page, "Resumo").click();
  await link(page, "Resumo", "Prova 1").click();
  await page.getByRole("button", { name: "Não restaurar" }).click();
  await expect(page.getByText("A página que está na lixeira deixa de estar ligada a este link.")).toBeVisible();
  await page.getByRole("button", { name: "Criar", exact: true }).click();
  await expect(page.getByText("Ligar também o outro link?")).toBeVisible();
  await page.getByRole("button", { name: "Só este" }).click();
  await expect(tab(page, "Prova 1")).toBeVisible();

  await tab(page, "Resumo").click();
  await expect(link(page, "Resumo", "Prova 1")).toHaveAttribute("data-status", "ok");
  await tab(page, "Plano").click();
  await expect(link(page, "Plano", "Prova 1")).toHaveAttribute("data-status", "trashed");
});

test("“Ligar todos” leva para a página nova também os links de documentos fechados", async ({ page }) => {
  await page.goto("/");
  await createSpace(page, "Faculdade");
  await newDocument(page, "Prova 1");
  await newDocument(page, "Resumo");
  await newDocument(page, "Plano");
  for (const doc of ["Plano", "Resumo"]) {
    await openDocument(page, doc);
    await editor(page, doc).click();
    await insertLink(page, "Prova 1", "Prova 1");
  }
  await waitSaved(page);
  await tab(page, "Plano").hover();
  await tab(page, "Plano").getByRole("button", { name: "Fechar aba" }).click();
  await expect(tab(page, "Plano")).toHaveCount(0);

  await treeItem(page, "Prova 1").click();
  await page.keyboard.press("Delete");
  await tab(page, "Resumo").click();
  await link(page, "Resumo", "Prova 1").click();
  await page.getByRole("button", { name: "Não restaurar" }).click();
  await page.getByRole("button", { name: "Criar", exact: true }).click();
  await page.getByRole("button", { name: "Ligar todos" }).click();
  await expect(page.getByText("2 links passaram para a página nova")).toBeVisible();
  await waitSaved(page);

  await page.reload();
  await reopen(page, "Faculdade");
  await openDocument(page, "Plano");
  await expect(link(page, "Plano", "Prova 1")).toHaveAttribute("data-status", "ok");
});

test("Nota: [[ sugere documentos, a etiqueta lembra o atalho e Ctrl+clique segue o link", async ({ page }) => {
  await page.goto("/");
  await createSpace(page, "Faculdade");
  await newDocument(page, "Prova 1");
  await newDocument(page, "Prova 2");
  await newNote(page, "Rascunho");
  await openDocument(page, "Rascunho");
  const box = editor(page, "Rascunho");
  await box.click();
  await page.keyboard.type("[[prova 1");
  const menu = page.getByRole("listbox", { name: "Documentos para o link" });
  await expect(menu.getByRole("option", { name: /Prova 1/ })).toBeVisible();
  await page.keyboard.press("Enter");
  await page.keyboard.type(" revisar\nDepois [[Prova 2]]");
  await expect(box).toHaveValue("[[Prova 1]] revisar\nDepois [[Prova 2]]");

  // Cursor dentro do link: a etiqueta mostra o alvo e o atalho.
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByRole("status").filter({ hasText: "Abrir “Prova 2”" })).toContainText(/(Ctrl|⌘)\+clique/);
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(tab(page, "Prova 2")).toBeVisible();

  // Ctrl+clique sobre o primeiro link (começo da primeira linha).
  await tab(page, "Rascunho").click();
  const start = await box.evaluate((el) => {
    const cs = getComputedStyle(el);
    return { x: parseFloat(cs.paddingLeft) + 20, y: parseFloat(cs.paddingTop) + 8 };
  });
  await box.click({ modifiers: ["ControlOrMeta"], position: start });
  await expect(tab(page, "Prova 1")).toBeVisible();
  const panel = await backlinks(page);
  await expect(panel.getByRole("button", { name: /Rascunho/ })).toBeVisible();
});

test("renomear uma página atualiza os [[links]] das Notas; na Página, [[Nome|texto]] mostra o texto", async ({ page }) => {
  await page.goto("/");
  await createSpace(page, "Faculdade");
  await newDocument(page, "Prova 1");
  await newDocument(page, "Resumo");
  await newNote(page, "Rascunho");
  await openDocument(page, "Rascunho");
  await editor(page, "Rascunho").click();
  await page.keyboard.type("Ver [[Prova 1]] e [[Prova 1|a primeira]].");
  await openDocument(page, "Resumo");
  await editor(page, "Resumo").click();
  await insertLink(page, "Prova 1|a primeira prova", /Prova 1, mostrando/);
  await expect(link(page, "Resumo", "a primeira prova")).toHaveAttribute("data-status", "ok");
  await waitSaved(page);

  await treeItem(page, "Prova 1").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Renomear" }).click();
  await page.getByLabel("Novo nome").fill("P1");
  await page.getByLabel("Novo nome").press("Enter");
  await expect(page.getByText(/2 links atualizados para “P1” em 1 documento/)).toBeVisible();
  await tab(page, "Rascunho").click();
  await expect(editor(page, "Rascunho")).toHaveValue("Ver [[P1]] e [[P1|a primeira]].");
  // O texto escolhido continua; o link segue apontando para a página renomeada.
  await tab(page, "Resumo").click();
  await expect(link(page, "Resumo", "a primeira prova")).toHaveAttribute("title", "Abrir “P1”");
});
