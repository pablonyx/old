import puppeteer from 'puppeteer-core';
import { existsSync } from 'fs';
import { execSync } from 'child_process';
import os from 'os';

// Platform-specific Chrome paths
const CHROME_PATHS: Record<string, string[]> = {
  darwin: [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
  ],
  win32: [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  ],
  linux: [
    '/usr/bin/google-chrome-stable',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium-browser',
    '/usr/bin/chromium',
  ]
};

export async function findChrome(): Promise<string> {
  const platform = os.platform();
  const paths = CHROME_PATHS[platform] || CHROME_PATHS.linux;

  // Check common paths
  for (const path of paths) {
    if (existsSync(path)) {
      console.log(`[Browser] Found Chrome at: ${path}`);
      return path;
    }
  }

  // Try 'which' command
  try {
    const path = execSync('which chromium || which google-chrome || which chrome', {
      encoding: 'utf8'
    }).trim();
    if (path) {
      console.log(`[Browser] Found Chrome via which: ${path}`);
      return path;
    }
  } catch {}

  throw new Error(
    'Chrome/Chromium not found. Please install Chrome or set CHROME_PATH environment variable.'
  );
}

export async function launchBrowser(options: any) {
  return await puppeteer.launch({
    headless: options.headless || false,
    executablePath: options.executablePath,
    defaultViewport: { width: 1440, height: 900 },
    args: [
      '--window-size=1440,900',  // Ensure consistent window size
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--disable-web-security',  // Allow iframe embedding of localhost
      '--allow-insecure-localhost'
    ]
  });
}
