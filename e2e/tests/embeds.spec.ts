import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { createSpace, editor, newDocument, openDocument, reopen, tab, treeItem, waitSaved } from "./helpers";

/** M1 passo 9b: embeds `![[Nome]]` e `![[Nome#Título]]` (ADR-041). */

const embed = (page: Page, doc: string, label: string) => editor(page, doc).getByRole("group", { name: `Embutido: ${label}` });

async function sqlPage(page: Page) {
  await newDocument(page, "SQL");
  await openDocument(page, "SQL");
  await editor(page, "SQL").click();
  await page.keyboard.type("# Joins\nUse INNER JOIN para cruzar.\n# Subconsultas\nfim");
  await waitSaved(page);
}

test("![[Nome#Título]] mostra a seção, acompanha edições e o nome abre o documento", async ({ page }) => {
  await page.goto("/");
  await createSpace(page, "Faculdade");
  await sqlPage(page);
  await newDocument(page, "Resumo");
  await openDocument(page, "Resumo");
  await editor(page, "Resumo").click();
  await page.keyboard.type("Antes\n![[SQL#jo");
  await page.getByRole("option", { name: /Embutir “SQL › Joins”/ }).click();
  await page.keyboard.type("depois");

  const box = embed(page, "Resumo", "SQL › Joins");
  await expect(box).toContainText("Use INNER JOIN para cruzar.");
  await expect(box).not.toContainText("fim");
  await expect(editor(page, "Resumo")).toContainText("depois");

  // Editar a origem atualiza o embed.
  await openDocument(page, "SQL");
  await editor(page, "SQL").getByText("Use INNER JOIN para cruzar.").click();
  await page.keyboard.press("End");
  await page.keyboard.type(" Ou LEFT JOIN.");
  await openDocument(page, "Resumo");
  await expect(box).toContainText("Ou LEFT JOIN.");

  // Renomear muda o cabeçalho; clicar nele abre o documento no título.
  await treeItem(page, "SQL").click();
  await page.keyboard.press("F2");
  await page.keyboard.type("Consultas SQL");
  await page.keyboard.press("Enter");
  await openDocument(page, "Resumo");
  const renamed = embed(page, "Resumo", "Consultas SQL › Joins");
  await expect(renamed).toBeVisible();
  await renamed.getByRole("button", { name: "Consultas SQL › Joins" }).click();
  await expect(tab(page, "Consultas SQL")).toBeVisible();
});

test("embeds de arquivo do Space, de documento que não existe e da própria página", async ({ page }) => {
  await page.goto("/");
  await createSpace(page, "Faculdade");
  await newDocument(page, "Resumo");
  await treeItem(page, "Resumo").click({ button: "right" });
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("menuitem", { name: "Importar arquivo…" }).click();
  await (await chooser).setFiles(fileURLToPath(new URL("../fixtures/paisagem.png", import.meta.url)));
  await expect(tab(page, "paisagem.png")).toBeVisible();

  await openDocument(page, "Resumo");
  await editor(page, "Resumo").click();
  await page.keyboard.type("![[paisa");
  await page.getByRole("option", { name: /Embutir “paisagem.png”/ }).click();
  await expect(embed(page, "Resumo", "paisagem.png").getByRole("img", { name: "paisagem.png" })).toHaveAttribute("src", /^blob:/);

  await page.keyboard.type("![[Prova final");
  await page.getByRole("option", { name: /Embutir “Prova final”/ }).click();
  await expect(embed(page, "Resumo", "Prova final")).toContainText("ainda não existe");

  await page.keyboard.type("![[Resum");
  await expect(page.getByRole("option", { name: /Embutir “Resumo”/ })).toHaveCount(0);
});

test("![[Nome]] e [[Nome]] digitados até fechar os colchetes viram embed e link, como no Obsidian", async ({ page }) => {
  await page.goto("/");
  await createSpace(page, "Faculdade");
  await sqlPage(page);
  await newDocument(page, "Resumo");
  await openDocument(page, "Resumo");
  await editor(page, "Resumo").click();

  // Digitando o nome inteiro, sem escolher no menu.
  await page.keyboard.type("![[sql#joins]]");
  await expect(embed(page, "Resumo", "SQL › Joins")).toContainText("Use INNER JOIN para cruzar.");
  await expect(editor(page, "Resumo")).not.toContainText("![[");

  // No meio de uma frase: o link entra no lugar do texto e dá para continuar escrevendo.
  await page.keyboard.type("ver [[SQL|a aula]] depois");
  await expect(editor(page, "Resumo").getByRole("link", { name: "a aula" })).toBeVisible();
  await expect(editor(page, "Resumo")).toContainText("ver a aula depois");

  // Nome que ainda não existe: link pendente, que cria a página ao clicar.
  await page.keyboard.press("Enter");
  await page.keyboard.type("[[Prova final]]");
  const pending = editor(page, "Resumo").getByRole("link", { name: "Prova final" });
  await expect(pending).toBeVisible();
  await waitSaved(page);
  await page.reload();
  await reopen(page, "Faculdade");
  await expect(embed(page, "Resumo", "SQL › Joins")).toBeVisible();
  await expect(editor(page, "Resumo").getByRole("link", { name: "a aula" })).toBeVisible();
});
