import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";

/**
 * Os testes do adaptador rodam num Chromium de verdade: a File System Access
 * API, o armazenamento privado do navegador (OPFS) e o IndexedDB não existem no Node.
 * CHROME_PATH usa um Chrome já instalado; sem ele, o do Playwright
 * (`pnpm exec playwright install chromium`).
 */
export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    browser: {
      enabled: true,
      headless: true,
      provider: playwright({
        launchOptions: process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {},
      }),
      instances: [{ browser: "chromium" }],
    },
  },
});
