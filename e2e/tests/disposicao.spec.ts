import { expect, test, type Page } from "@playwright/test";
import { createSpace, newDocument, openDocument, reopen, treeItem } from "./helpers";

/** Disposição da janela (ADR-036): barra de vistas em qualquer lugar, laterais fixas ou flutuantes, vistas livres. */

async function openLayout(page: Page) {
  await page.keyboard.press("ControlOrMeta+Shift+P");
  await page.keyboard.type("disposição da janela");
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Disposição da janela" });
  await expect(dialog).toBeVisible();
  return dialog;
}

const leftBar = (page: Page) => page.getByRole("navigation", { name: "Vistas da lateral esquerda" });
const leftPanel = (page: Page) => page.getByRole("complementary", { name: "Painel de Projetos" });

test("barra de vistas na borda da janela: fica fora da lateral e recolhe a lateral ao clicar na vista aberta", async ({ page }) => {
  await page.goto("/");
  await createSpace(page, "Faculdade");
  const dialog = await openLayout(page);
  await dialog.getByRole("radio", { name: "Na borda da janela" }).click();
  await dialog.getByRole("button", { name: "Pronto" }).click();

  const bar = await leftBar(page).boundingBox();
  const panel = await leftPanel(page).boundingBox();
  expect(bar && panel && bar.x + bar.width <= panel.x + 1).toBe(true);
  expect(bar && bar.height > bar.width).toBe(true); // vertical

  await leftBar(page).getByRole("button", { name: "Explorador" }).click();
  await expect(leftPanel(page)).toHaveCount(0);
  await leftBar(page).getByRole("button", { name: "Lixeira" }).click();
  await expect(leftPanel(page)).toBeVisible();
  await expect(page.getByText("A lixeira está vazia")).toBeVisible();
});

test("faixa em toda a largura, em cima: acima da lateral e dos editores", async ({ page }) => {
  await page.goto("/");
  await createSpace(page, "Faculdade");
  const dialog = await openLayout(page);
  await dialog.getByRole("radio", { name: "Faixa em cima, em toda a largura" }).click();
  await page.keyboard.press("Escape");
  const bar = await leftBar(page).boundingBox();
  const panel = await leftPanel(page).boundingBox();
  const editors = await page.getByRole("main", { name: "Editores" }).boundingBox();
  expect(bar && panel && editors && bar.y + bar.height <= panel.y + 1 && bar.y + bar.height <= editors.y + 1).toBe(true);
});

test("vistas livres: Backlinks vai para a esquerda e continua lá depois de recarregar", async ({ page }) => {
  await page.goto("/");
  await createSpace(page, "Faculdade");
  await newDocument(page, "P1");
  await openDocument(page, "P1");
  const dialog = await openLayout(page);
  await dialog.getByRole("radiogroup", { name: "Lateral de “Backlinks”" }).getByRole("radio", { name: "Esquerda" }).click();
  await dialog.getByRole("button", { name: "Pronto" }).click();
  await leftBar(page).getByRole("button", { name: "Backlinks" }).click();
  await expect(leftPanel(page).getByText("Nada aponta para “P1” ainda.")).toBeVisible();
  await leftBar(page).getByRole("button", { name: "Explorador" }).click();

  await page.reload();
  await reopen(page, "Faculdade");
  await expect(leftBar(page).getByRole("button", { name: "Backlinks" })).toBeVisible();

  // Restaurar volta tudo ao padrão.
  const again = await openLayout(page);
  await again.getByRole("button", { name: "Restaurar disposição padrão" }).click();
  await again.getByRole("button", { name: "Pronto" }).click();
  await expect(leftBar(page).getByRole("button", { name: "Backlinks" })).toHaveCount(0);
});

test("lateral flutuante: abre por cima dos editores, recolhe com Esc e ao clicar fora", async ({ page }) => {
  await page.goto("/");
  await createSpace(page, "Faculdade");
  await newDocument(page, "P1");
  const dialog = await openLayout(page);
  await dialog.getByRole("radiogroup", { name: "Lateral esquerda" }).getByRole("radio", { name: "Flutuante" }).click();
  await dialog.getByRole("button", { name: "Pronto" }).click();
  await expect(leftPanel(page)).toHaveAttribute("data-floating", "true");

  // Flutuante não empurra os editores: eles começam na borda da janela.
  const editors = await page.getByRole("main", { name: "Editores" }).boundingBox();
  expect(editors?.x).toBeLessThan(10);

  await page.keyboard.press("Escape");
  await expect(leftPanel(page)).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+B");
  await expect(leftPanel(page)).toBeVisible();
  await treeItem(page, "P1").click();
  await page.mouse.click(900, 400); // fora da lateral, sobre os editores
  await expect(leftPanel(page)).toHaveCount(0);
});

test("barra que quebra linha pode ser recolhida e expandida; o estado fica salvo", async ({ page }) => {
  await page.goto("/");
  await createSpace(page, "Faculdade");
  const dialog = await openLayout(page);
  await dialog.getByRole("radio", { name: "Faixa em cima, em toda a largura" }).click();
  await dialog.getByRole("radiogroup", { name: "Lateral de “Backlinks”" }).getByRole("radio", { name: "Esquerda" }).click();
  await dialog.getByRole("button", { name: "Pronto" }).click();

  // Janela bem estreita: a faixa (só com vistas da esquerda) não comporta as três numa linha.
  await page.setViewportSize({ width: 100, height: 700 });
  const bar = leftBar(page);
  await expect(bar.getByRole("button", { name: "Recolher a barra de vistas" })).toBeVisible();
  for (const v of ["Explorador", "Lixeira", "Backlinks"]) await expect(bar.getByRole("button", { name: v })).toBeVisible();

  await bar.getByRole("button", { name: "Recolher a barra de vistas" }).click();
  await expect(bar.getByRole("button", { name: /Mostrar todas as vistas \(\d ocultas?\)/ })).toBeVisible();
  await expect(bar.getByRole("button", { name: "Backlinks" })).toHaveCount(0);
  const collapsed = await bar.boundingBox();
  expect(collapsed && collapsed.height).toBeLessThan(40); // uma linha só

  await page.reload();
  await reopen(page, "Faculdade").catch(() => undefined);
  await expect(leftBar(page).getByRole("button", { name: /Mostrar todas as vistas/ })).toBeVisible();
  await leftBar(page).getByRole("button", { name: /Mostrar todas as vistas/ }).click();
  await expect(leftBar(page).getByRole("button", { name: "Backlinks" })).toBeVisible();
});
