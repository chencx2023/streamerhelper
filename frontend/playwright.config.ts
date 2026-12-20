import { defineConfig } from '@playwright/test';
import fs from 'fs';
import path from 'path';

function findChromiumExecutable(): string | undefined {
  if (process.env.PLAYWRIGHT_CHROME_PATH && fs.existsSync(process.env.PLAYWRIGHT_CHROME_PATH)) {
    return process.env.PLAYWRIGHT_CHROME_PATH;
  }
  const localApp = process.env.LOCALAPPDATA;
  if (localApp) {
    const msDir = path.join(localApp, 'ms-playwright');
    if (fs.existsSync(msDir)) {
      const dirs = fs.readdirSync(msDir).filter((d) => d.startsWith('chromium-')).sort().reverse();
      for (const d of dirs) {
        for (const sub of ['chrome-win64/chrome.exe', 'chrome-win/chrome.exe']) {
          const full = path.join(msDir, d, sub);
          if (fs.existsSync(full)) return full;
        }
      }
    }
  }
  const sysCandidates = [
    path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(process.env.LOCALAPPDATA || '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
  ];
  for (const c of sysCandidates) {
    if (c && fs.existsSync(c)) return c;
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
