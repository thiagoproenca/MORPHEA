import { expect, test, type Page } from "@playwright/test";
import { createSpace, editor, newDocument, openDocument, reopen, tab, treeItem, waitSaved } from "./helpers";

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
