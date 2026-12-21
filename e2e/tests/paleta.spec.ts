import { expect, test, type Page } from "@playwright/test";
import { createSpace, editor, newDocument, openDocument, reopen, tab, waitSaved } from "./helpers";

/** M1 passo 10: paleta de comandos e Abrir rápido. */

function palette(page: Page) {
  return page.getByRole("dialog");
}

function options(page: Page) {
  return palette(page).getByRole("option");
}

test("recentes primeiro, busca aproximada, criar página, títulos de todos os documentos e comandos usados por último", async ({ page }) => {
  await page.goto("/");
  await createSpace(page, "Faculdade");
  await newDocument(page, "Alfa");
  await newDocument(page, "Beta");
  await openDocument(page, "Alfa");
  await openDocument(page, "Beta");

  // Abrir rápido vazio: os abertos por último, sem o atual (Enter volta ao anterior).
  await page.keyboard.press("ControlOrMeta+P");
  await expect(options(page).first()).toContainText("Alfa");
  await expect(options(page).filter({ hasText: "Beta" })).toHaveCount(0);
  await page.keyboard.press("Escape");

  // Nome que não existe: "Criar página" no fim; Shift+Enter cria direto.
  await page.keyboard.press("ControlOrMeta+P");
  await page.keyboard.type("Delta");
  await expect(options(page).last()).toContainText("Criar página “Delta”");
  await page.keyboard.press("Shift+Enter");
  await expect(tab(page, "Delta")).toBeVisible();

  // Busca aproximada, com as letras destacadas.
  await page.keyboard.press("ControlOrMeta+P");
  await page.keyboard.type("dlt");
  await expect(options(page).first()).toContainText("Delta");
  await expect(options(page).first().locator(".text-accent")).toHaveCount(3);
  await expect(options(page).filter({ hasText: "Criar página" })).toHaveCount(1);
  await page.keyboard.press("Escape");

  // "#": títulos de todos os documentos.
  await editor(page, "Delta").click();
  await page.keyboard.type("# Objetivos da disciplina");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Texto.");
  await waitSaved(page);
  await openDocument(page, "Alfa");
  await expect(async () => {
    await page.keyboard.press("ControlOrMeta+P");
    await page.keyboard.type("#objdisc");
    await expect(options(page).first()).toContainText("Objetivos da disciplina", { timeout: 500 });
  }).toPass();
  await expect(options(page).first()).toContainText("Delta");
  await page.keyboard.press("Enter");
  await expect(tab(page, "Delta")).toHaveClass(/dv-active-tab/);

  // Comandos: os usados por último vêm primeiro, também depois de recarregar.
  await page.keyboard.press("ControlOrMeta+Shift+P");
  await page.keyboard.type("nova nota");
  await page.keyboard.press("Enter");
  await expect(tab(page, "Sem título")).toBeVisible();
  await page.keyboard.press("ControlOrMeta+Shift+P");
  await expect(palette(page).getByText("Usados recentemente")).toBeVisible();
  await expect(options(page).first()).toContainText("Explorador: Nova nota");
  await page.keyboard.press("Escape");
  await waitSaved(page);
  await page.waitForTimeout(700); // o layout grava com atraso

  await page.reload();
  await reopen(page, "Faculdade");
  await page.keyboard.press("ControlOrMeta+Shift+P");
  await expect(options(page).first()).toContainText("Explorador: Nova nota");
});
