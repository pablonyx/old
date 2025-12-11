// Type declarations for playwright-extra
declare module 'playwright-extra' {
  import type { Browser, BrowserType, LaunchOptions } from 'playwright';

  export interface Plugin {
    name: string;
  }

  export interface EnhancedBrowserType extends BrowserType {
    use(plugin: Plugin): this;
    launch(options?: LaunchOptions): Promise<Browser>;
  }

  export function addExtra(browserType: BrowserType): EnhancedBrowserType;
}

declare module 'puppeteer-extra-plugin-stealth' {
  import type { Plugin } from 'playwright-extra';

  export default function StealthPlugin(): Plugin;
}
