import { expect, test, type Page } from "@playwright/test";
import { createSpace, reopen } from "./helpers";

/** M1 passo 7c: tela de Configurações (ADR-039). */

const dialog = (page: Page) => page.getByRole("dialog", { name: "Configurações" });
const accent = (page: Page) =>
  page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--mo-accent").trim().toLowerCase());

test("engrenagem e Ctrl+, abrem; Esc fecha; a cor de destaque muda na hora e fica", async ({ page }) => {
  await page.goto("/");
  await createSpace(page, "Faculdade");
  await page.getByRole("navigation", { name: "Vistas da lateral esquerda" }).getByRole("button", { name: "Configurações" }).click();
  await expect(dialog(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toBeHidden();

  await page.keyboard.press("ControlOrMeta+,");
  await expect(dialog(page)).toBeVisible();
  await dialog(page).getByRole("radiogroup", { name: "Cor de destaque" }).getByRole("radio", { name: "Verde", exact: true }).click();
  await expect.poll(() => accent(page)).toBe("#22c55e");
  await expect(dialog(page).locator('[data-setting="appearance.accentColor"]')).toContainText("alterada");
  await page.keyboard.press("Escape");

  await page.reload();
  await reopen(page, "Faculdade");
  await expect.poll(() => accent(page)).toBe("#22c55e");
  await page.keyboard.press("ControlOrMeta+,");
  await dialog(page).getByRole("button", { name: "Restaurar “Cor de destaque”" }).click();
  await expect.poll(() => accent(page)).toBe("#7c5cff");
});

test("Este Space sobrescreve o usuário só neste Space; a busca acha em qualquer seção", async ({ page }) => {
  await page.goto("/");
  await createSpace(page, "Faculdade");
  await page.keyboard.press("ControlOrMeta+,");
  await dialog(page).getByRole("radio", { name: "Este Space" }).click();
  await dialog(page).getByRole("radiogroup", { name: "Cor de destaque" }).getByRole("radio", { name: "Rosa" }).click();
  await expect.poll(() => accent(page)).toBe("#ec4899");
  await dialog(page).getByRole("radio", { name: "Usuário" }).click();
  await expect(dialog(page).locator('[data-setting="appearance.accentColor"]')).toContainText("Este Space usa outro valor");

  await dialog(page).getByRole("searchbox", { name: "Buscar configurações" }).fill("formato data");
  await expect(dialog(page).getByText("Formato da data")).toBeVisible();
  await expect(dialog(page).locator('[data-setting="appearance.accentColor"]')).toHaveCount(0);
});

test("JSON: valor inválido mostra o problema e não muda nada; válido aplica", async ({ page }) => {
  await page.goto("/");
  await createSpace(page, "Faculdade");
  await page.keyboard.press("ControlOrMeta+,");
  await dialog(page).getByRole("button", { name: "JSON" }).click();
  const json = dialog(page).getByRole("textbox", { name: "Configurações em JSON" });
  await json.fill('{ "appearance.accentColor": "verde" }');
  await dialog(page).getByRole("button", { name: "Aplicar" }).click();
  await expect(dialog(page).getByRole("alert")).toContainText("appearance.accentColor");
  await expect.poll(() => accent(page)).toBe("#7c5cff");

  await json.fill('{ "appearance.accentColor": "#3b82f6", "appearance.density": "compact" }');
  await dialog(page).getByRole("button", { name: "Aplicar" }).click();
  await expect.poll(() => accent(page)).toBe("#3b82f6");
  await expect(dialog(page).getByRole("combobox", { name: "Densidade" })).toHaveValue("compact");
});

test("Atalhos lista os comandos com tecla; Disposição da janela abre a seção certa", async ({ page }) => {
  await page.goto("/");
  await createSpace(page, "Faculdade");
  await page.keyboard.press("ControlOrMeta+,");
  await dialog(page).getByRole("button", { name: "Atalhos" }).click();
  await dialog(page).getByRole("searchbox", { name: "Filtrar atalhos" }).fill("configurações");
  await expect(dialog(page).getByRole("row", { name: /Abrir configurações/ })).toContainText("Ctrl+,");
  await page.keyboard.press("Escape");

  await page.keyboard.press("ControlOrMeta+Shift+P");
  await page.keyboard.type("disposição da janela");
  await page.keyboard.press("Enter");
  await expect(dialog(page).getByRole("heading", { name: "Disposição da janela" })).toBeVisible();
});
