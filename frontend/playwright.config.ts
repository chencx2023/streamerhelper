import { defineConfig } from '@playwright/test';
import fs from 'fs';
import path from 'path';

function findChromiumExecutable(): string | undefined {
  if (process.env.PLAYWRIGHT_CHROME_PATH && fs.existsSync(process.env.PLAYWRIGHT_CHROME_PATH)) {
    return process.env.PLAYWRIGHT_CHROME_PATH;
  }
  const localApp = process.env.LOCALAPPDATA;
  if (!localApp) return undefined;
  const msDir = path.join(localApp, 'ms-playwright');
  if (!fs.existsSync(msDir)) return undefined;
  const dirs = fs.readdirSync(msDir).filter((d) => d.startsWith('chromium-')).sort().reverse();
  for (const d of dirs) {
    for (const sub of ['chrome-win64/chrome.exe', 'chrome-win/chrome.exe']) {
      const full = path.join(msDir, d, sub);
      if (fs.existsSync(full)) return full;
    }
  }
  return undefined;
}

const executablePath = findChromiumExecutable();

export default defineConfig({
  testDir: './e2e',
  timeout: 45_000,
  retries: 0,
  use: {
    baseURL: process.env.E2E_BASE_URL || 'http://127.0.0.1:3000',
    headless: true,
    viewport: { width: 1280, height: 800 },
    launchOptions: executablePath ? { executablePath } : undefined,
  },
  reporter: [['list']],
});
