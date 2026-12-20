import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { strFromU8, unzipSync } from "fflate";
import { createSpace, newDocument, openDocument, reopen, tab, treeItem, waitSaved } from "./helpers";

/** M1 passo 8b: arquivos do Space no Explorador, com visualizador (ADR-040). */

const fixture = (name: string) => fileURLToPath(new URL(`../fixtures/${name}`, import.meta.url));

/** Solta arquivos do computador sobre um elemento, como arrastar do sistema. */
async function dropFiles(page: Page, target: string, files: { name: string; type: string; path: string }[]) {
  const data = await Promise.all(files.map(async (f) => ({ ...f, bytes: [...(await readFile(f.path))] })));
  await page.evaluate(
    ({ selector, data }) => {
      const transfer = new DataTransfer();
      for (const f of data) transfer.items.add(new File([new Uint8Array(f.bytes)], f.name, { type: f.type }));
      const el = document.querySelector(selector) as HTMLElement;
      el.dispatchEvent(new DragEvent("dragover", { dataTransfer: transfer, bubbles: true, cancelable: true }));
      el.dispatchEvent(new DragEvent("drop", { dataTransfer: transfer, bubbles: true, cancelable: true }));
    },
    { selector: target, data },
  );
}

test("importar pelo menu do Explorador: o PDF vira item, abre no visualizador e continua depois de recarregar", async ({ page }) => {
  // O leitor de PDF, o vídeo e o texto precisam de exceções na política de segurança.
  const blocked: string[] = [];
  page.on("console", (m) => m.text().includes("Content Security Policy") && blocked.push(m.text()));
  await page.goto("/");
  await createSpace(page, "Faculdade");
  await newDocument(page, "Aula");
  await treeItem(page, "Aula").click({ button: "right" });
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("menuitem", { name: "Importar arquivo…" }).click();
  await (await chooser).setFiles(fixture("relatorio.pdf"));

  await expect(tab(page, "relatorio.pdf")).toBeVisible();
  await expect(treeItem(page, "relatorio.pdf")).toBeVisible();
  const viewer = page.frameLocator('iframe[title="relatorio.pdf"]');
  await expect(page.locator('iframe[title="relatorio.pdf"]')).toHaveAttribute("src", /^blob:/);
  await expect(page.getByText(/application\/pdf · 594 bytes/)).toBeVisible();
  expect(viewer).toBeTruthy();
  await waitSaved(page);

  await page.reload();
  await reopen(page, "Faculdade");
  await openDocument(page, "relatorio.pdf");
  await expect(page.locator('iframe[title="relatorio.pdf"]')).toHaveAttribute("src", /^blob:/);
  expect(blocked).toEqual([]);
  // Não é um tipo que se cria do zero.
  await treeItem(page, "Aula").click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: /Novo: Arquivo|Importar arquivo$/ })).toHaveCount(0);
});

test("arrastar do computador para uma pasta importa ali; imagem e texto têm visualizador; exportação leva os arquivos", async ({
  page,
}) => {
  await page.goto("/");
  await createSpace(page, "Faculdade");
  await page.getByRole("button", { name: "Nova pasta" }).click();
  await page.keyboard.type("Material");
  await page.keyboard.press("Enter");
  const folder = await treeItem(page, "Material").getAttribute("data-id");
  await dropFiles(page, `[data-id="${folder}"]`, [
    { name: "paisagem.png", type: "image/png", path: fixture("paisagem.png") },
    { name: "relatorio.pdf", type: "application/pdf", path: fixture("relatorio.pdf") },
  ]);
  await expect(treeItem(page, "paisagem.png")).toBeVisible();
  await expect(treeItem(page, "relatorio.pdf")).toBeVisible();

  await dropFiles(page, `[data-id="${folder}"]`, [
    { name: "notas.csv", type: "text/csv", path: fixture("notas.csv") },
  ]);
  await openDocument(page, "notas.csv");
  await expect(page.getByLabel("Conteúdo de notas.csv")).toContainText("Ana;9,5");

  await openDocument(page, "paisagem.png");
  await expect(page.getByRole("img", { name: "paisagem.png" })).toHaveAttribute("src", /^blob:/);
  await waitSaved(page);

  const download = page.waitForEvent("download");
  await page.keyboard.press("ControlOrMeta+Shift+P");
  await page.keyboard.type("exportar space em markdown");
  await page.keyboard.press("Enter");
  const files = unzipSync(await readFile(await (await download).path()));
  expect(Object.keys(files).sort()).toEqual([
    "Faculdade/Material/notas.csv",
    "Faculdade/Material/paisagem.png",
    "Faculdade/Material/relatorio.pdf",
  ]);
  expect(files["Faculdade/Material/relatorio.pdf"]).toEqual(new Uint8Array(await readFile(fixture("relatorio.pdf"))));
  expect(strFromU8(files["Faculdade/Material/relatorio.pdf"] as Uint8Array)).toContain("Relatorio de exemplo");
});
