import { expect, test } from "@playwright/test";
import {
  chooseTheme,
  createSpace,
  editor,
  newDocument,
  openDocument,
  reopen,
  switchSpace,
  tab,
  treeItem,
  waitSaved,
  write,
} from "./helpers";

/** Portão do M0: trocar de Space restaura as abas e nada se perde ao recarregar. */

test("nada se perde ao recarregar: árvore, abas e texto voltam", async ({ page }) => {
  await page.goto("/");
  await createSpace(page, "Faculdade");
  await newDocument(page, "Prova 1");
  await openDocument(page, "Prova 1");
  await write(page, "Prova 1", "Modelagem ER e normalização.");
  await waitSaved(page);

  await page.reload();
  await reopen(page, "Faculdade");
  await expect(treeItem(page, "Prova 1")).toBeVisible();
  await expect(tab(page, "Prova 1")).toBeVisible();
  await expect(editor(page, "Prova 1")).toHaveValue("Modelagem ER e normalização.");
});

test("recarregar logo depois de digitar também não perde nada", async ({ page }) => {
  await page.goto("/");
  await createSpace(page, "Rascunhos");
  await newDocument(page, "Ideia");
  await openDocument(page, "Ideia");
  await waitSaved(page);
  // O navegador pergunta se quer sair com edições pendentes: a pessoa confirma.
  page.on("dialog", (dialog) => void dialog.accept());
  await write(page, "Ideia", "Escrito e recarregado na hora.");
  await page.reload();
  await reopen(page, "Rascunhos");
  await expect(editor(page, "Ideia")).toHaveValue("Escrito e recarregado na hora.");
});

test("trocar de Space restaura as abas e as divisões de cada um", async ({ page }) => {
  await page.goto("/");
  await createSpace(page, "Faculdade");
  await newDocument(page, "Cálculo");
  await newDocument(page, "Banco de Dados");
  await openDocument(page, "Cálculo");
  await openDocument(page, "Banco de Dados");
  await write(page, "Banco de Dados", "SQL");
  await page.keyboard.press("ControlOrMeta+\\"); // divide: Banco de Dados nos dois lados
  await expect(page.locator(".dv-groupview")).toHaveCount(2);
  await waitSaved(page);

  await switchSpace(page);
  await page.getByRole("button", { name: /Criar Space no navegador/ }).click();
  await page.getByLabel("Nome do Space").fill("Trabalho");
  await page.getByRole("button", { name: "Criar", exact: true }).click();
  await expect(page.getByText("Boas-vindas ao MORPHÈA")).toHaveCount(0); // o tema já foi escolhido
  await newDocument(page, "Reunião");
  await openDocument(page, "Reunião");
  await expect(page.locator(".dv-tab")).toHaveCount(1);
  await waitSaved(page);

  await switchSpace(page);
  await reopen(page, "Faculdade");
  await expect(page.locator(".dv-groupview")).toHaveCount(2);
  await expect(tab(page, "Cálculo")).toHaveCount(1);
  await expect(tab(page, "Banco de Dados")).toHaveCount(2);
  await expect(editor(page, "Banco de Dados").first()).toHaveValue("SQL");
  await expect(tab(page, "Reunião")).toHaveCount(0);

  await switchSpace(page);
  await reopen(page, "Trabalho");
  await expect(page.locator(".dv-tab")).toHaveText(["Reunião"]);
});

test("pastas abertas e largura do painel voltam com o Space", async ({ page }) => {
  await page.goto("/");
  await createSpace(page, "Faculdade");
  await page.getByRole("button", { name: "Nova pasta" }).first().click();
  await page.getByLabel("Novo nome").fill("Provas");
  await page.getByLabel("Novo nome").press("Enter");
  await treeItem(page, "Provas").click(); // abre a pasta
  await expect(treeItem(page, "Provas")).toHaveAttribute("aria-expanded", "true");
  const separator = page.getByRole("separator", { name: "Ajustar largura do painel" });
  await separator.focus();
  for (let i = 0; i < 4; i++) await separator.press("ArrowRight");
  const width = await separator.getAttribute("aria-valuenow");
  await waitSaved(page);
  await page.waitForTimeout(1200); // o layout é gravado 800 ms depois da última mudança

  await page.reload();
  await reopen(page, "Faculdade");
  await expect(treeItem(page, "Provas")).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("separator", { name: "Ajustar largura do painel" })).toHaveAttribute("aria-valuenow", width ?? "");
});

test("tema escolhido no primeiro uso vale depois de recarregar", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Demonstração/ }).click();
  await expect(page.getByText("Boas-vindas ao MORPHÈA")).toBeVisible();
  await chooseTheme(page, "Escuro");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.getByRole("button", { name: /Demonstração/ }).click();
  await expect(treeItem(page, "Banco de Dados")).toBeVisible();
  await expect(page.getByText("Boas-vindas ao MORPHÈA")).toHaveCount(0);
});

test("um Space com arquivo corrompido não abre e não é sobrescrito", async ({ page }) => {
  await page.goto("/");
  await createSpace(page, "Frágil");
  await waitSaved(page);
  await switchSpace(page);
  // Estraga o space.yjs direto no armazenamento do navegador.
  const garbage = await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const spaces = await root.getDirectoryHandle("spaces");
    for await (const [, handle] of (spaces as unknown as { entries(): AsyncIterable<[string, FileSystemDirectoryHandle]> }).entries()) {
      const file = await handle.getFileHandle("space.yjs");
      const writable = await file.createWritable();
      await writable.write(new Uint8Array([255, 1, 2, 3]));
      await writable.close();
    }
    return [255, 1, 2, 3];
  });
  await page.getByRole("listitem").getByRole("button", { name: /^Frágil/ }).click();
  await expect(page.getByRole("alert")).toContainText("Não foi possível abrir o Space");
  const after = await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const spaces = await root.getDirectoryHandle("spaces");
    for await (const [, handle] of (spaces as unknown as { entries(): AsyncIterable<[string, FileSystemDirectoryHandle]> }).entries()) {
      const file = await (await handle.getFileHandle("space.yjs")).getFile();
      return [...new Uint8Array(await file.arrayBuffer())];
    }
    return [];
  });
  expect(after).toEqual(garbage);
});
