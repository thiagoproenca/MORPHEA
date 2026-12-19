import { defineConfig, devices } from "@playwright/test";

/**
 * Portão do M0 (roadmap): "trocar de Space restaura as abas e nada se perde ao
 * recarregar", testado na versão web já compilada, como o usuário a recebe.
 *
 * Chromium e Firefox: o Firefox não abre pastas do disco, então ali o Space
 * fica no armazenamento do navegador, o caminho que os testes usam nos dois.
 * CHROME_PATH usa um Chrome já instalado; sem ele, o do Playwright.
 */
const chrome = process.env.CHROME_PATH;

export default defineConfig({
  testDir: "./tests",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: "http://localhost:4173",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"], ...(chrome ? { launchOptions: { executablePath: chrome } } : {}) },
    },
    ...(process.env.E2E_FIREFOX === "0" ? [] : [{ name: "firefox", use: { ...devices["Desktop Firefox"] } }]),
  ],
  webServer: {
    command: "pnpm --filter @morphea/web exec vite preview --port 4173 --strictPort",
    url: "http://localhost:4173",
    reuseExistingServer: !process.env.CI,
  },
});
