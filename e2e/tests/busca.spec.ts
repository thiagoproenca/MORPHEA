import { expect, test } from "@playwright/test";
import { createSpace, editor, newDocument, newNote, openDocument, reopen, tab, waitSaved, write } from "./helpers";

/** M1 passo 5: busca no Space (ADR-029). */

test("Ctrl+Shift+F busca no texto de Páginas e Notas, sem acento, com trecho destacado; Enter abre", async ({ page }) => {
  await page.goto("/");
  await createSpace(page, "Faculdade");
  await newDocument(page, "P2 — SQL");
  await openDocument(page, "P2 — SQL");
  await editor(page, "P2 — SQL").click();
  await page.keyboard.type("# Consultas\nSubconsultas correlacionadas e normalização");
  await newNote(page, "Rascunho");
  await openDocument(page, "Rascunho");
  await write(page, "Rascunho", "Revisar a Normalização até a 3FN");
  await waitSaved(page);

  await page.keyboard.press("ControlOrMeta+Shift+F");
  const box = page.getByRole("searchbox", { name: "Buscar no Space" });
  await expect(box).toBeFocused();
  await box.fill("normalizacao");
  const results = page.getByRole("list", { name: "Resultados da busca" });
  await expect(page.getByRole("status").filter({ hasText: "2 documentos" })).toBeVisible();
  await expect(results.locator("mark").first()).toHaveText(/normaliza/i);

  await box.fill("subcons");
  await expect(results.getByRole("button")).toHaveCount(1);
  await box.press("Enter");
  await expect(tab(page, "P2 — SQL")).toBeVisible();
});

test("a busca é refeita a partir do disco ao reabrir o Space e ignora a lixeira", async ({ page }) => {
  await page.goto("/");
  await createSpace(page, "Faculdade");
  await newNote(page, "Cálculo");
  await openDocument(page, "Cálculo");
  await write(page, "Cálculo", "Integrais por partes");
  await newNote(page, "Velha");
  await openDocument(page, "Velha");
  await write(page, "Velha", "Integrais antigas");
  await waitSaved(page);
  await page.reload();
  await reopen(page, "Faculdade");

  await page.keyboard.press("ControlOrMeta+Shift+F");
  const box = page.getByRole("searchbox", { name: "Buscar no Space" });
  await box.fill("integrais");
  await expect(page.getByRole("status").filter({ hasText: "2 documentos" })).toBeVisible();

  await page.getByRole("button", { name: "Explorador" }).click();
  await page.getByRole("treeitem", { name: /^Velha/ }).click();
  await page.keyboard.press("Delete");
  await page.keyboard.press("ControlOrMeta+Shift+F");
  await expect(page.getByRole("status").filter({ hasText: "1 documento" })).toBeVisible();
});

/** Conteúdo do cache do índice no armazenamento do navegador (ADR-044); "" se ainda não existe. */
async function indexCacheText(page: import("@playwright/test").Page): Promise<string> {
  return page.evaluate(async () => {
    try {
      const root = await navigator.storage.getDirectory();
      const dir = await (await root.getDirectoryHandle("morphea-cache")).getDirectoryHandle("indices");
      let text = "";
      for await (const handle of (dir as unknown as { values(): AsyncIterable<FileSystemFileHandle> }).values()) {
        text += await (await handle.getFile()).text();
      }
      return text;
    } catch {
      return "";
    }
  });
}

test("o índice fica em cache fora do Space e acompanha as edições entre aberturas (ADR-044)", async ({ page }) => {
  await page.goto("/");
  await createSpace(page, "Faculdade");
  await newNote(page, "Biologia");
  await openDocument(page, "Biologia");
  await write(page, "Biologia", "Fotossíntese na folha");
  await waitSaved(page);
  // Sem abas abertas, a próxima abertura lê o índice do cache em vez dos documentos.
  await page.keyboard.press("ControlOrMeta+Shift+P");
  await page.keyboard.type("fechar todas as abas");
  await page.keyboard.press("Enter");
  await expect.poll(() => indexCacheText(page), { timeout: 10_000 }).toContain("Fotossíntese na folha");

  await page.reload();
  await reopen(page, "Faculdade");
  await page.keyboard.press("ControlOrMeta+Shift+F");
  const box = page.getByRole("searchbox", { name: "Buscar no Space" });
  await box.fill("fotossintese");
  await expect(page.getByRole("status").filter({ hasText: "1 documento" })).toBeVisible();

  // Editado: o cache passa a ter o texto novo, e a busca depois de recarregar também.
  await page.getByRole("button", { name: "Explorador" }).click();
  await openDocument(page, "Biologia");
  await editor(page, "Biologia").click();
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.type("Clorofila e luz");
  await waitSaved(page);
  await page.keyboard.press("ControlOrMeta+Shift+P");
  await page.keyboard.type("fechar todas as abas");
  await page.keyboard.press("Enter");
  await expect.poll(() => indexCacheText(page), { timeout: 10_000 }).toContain("Clorofila e luz");

  await page.reload();
  await reopen(page, "Faculdade");
  await page.keyboard.press("ControlOrMeta+Shift+F");
  await box.fill("clorofila");
  await expect(page.getByRole("status").filter({ hasText: "1 documento" })).toBeVisible();
  await box.fill("fotossintese");
  await expect(page.getByRole("list", { name: "Resultados da busca" }).getByRole("button")).toHaveCount(0);
});

test("tags: #tag no texto e a propriedade tags marcam o documento; clicar numa tag busca por ela (ADR-048)", async ({ page }) => {
  await page.goto("/");
  await createSpace(page, "Faculdade");
  await newDocument(page, "Aula 1");
  await openDocument(page, "Aula 1");
  await editor(page, "Aula 1").click();
  await page.keyboard.type("Joins e #sql/joins no texto, e código abaixo");
  await waitSaved(page);
  const pill = editor(page, "Aula 1").locator(".mo-tag", { hasText: "#sql/joins" });
  await expect(pill).toBeVisible();

  // A propriedade tags sugere as tags já escritas no Space.
  await newDocument(page, "Aula 2");
  await openDocument(page, "Aula 2");
  await page.getByRole("button", { name: /Adicionar propriedade/ }).first().click();
  await page.getByLabel("Nome da nova propriedade").fill("tags");
  await page.getByLabel("Nome da nova propriedade").press("Enter");
  await expect(page.locator("datalist option[value='sql/joins']")).toHaveCount(1);
  const tags = page.getByLabel("Adicionar em “tags”");
  await tags.fill("SQL");
  await tags.press("Enter");
  await waitSaved(page);

  // Clicar na tag do texto abre a busca por ela, com as tags de dentro.
  await openDocument(page, "Aula 1");
  await editor(page, "Aula 1").locator(".mo-tag").click();
  const box = page.getByRole("searchbox", { name: "Buscar no Space" });
  await expect(box).toHaveValue("tag:sql/joins");
  await expect(page.getByRole("status").filter({ hasText: "1 documento" })).toBeVisible();
  await box.fill("#sql");
  await expect(page.getByRole("status").filter({ hasText: "2 documentos" })).toBeVisible();

  // Clicar na tag da propriedade também busca.
  await page.getByRole("button", { name: "Explorador" }).click();
  await openDocument(page, "Aula 2");
  await page.getByRole("button", { name: "#SQL" }).click();
  await expect(box).toHaveValue("tag:SQL");
  await expect(page.getByRole("status").filter({ hasText: "2 documentos" })).toBeVisible();
});
