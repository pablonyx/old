import type { Page, Locator } from 'playwright';

declare module 'playwright' {
  interface Page {
    humanType(selector: string | Locator, text: string): Promise<void>;
    humanClick(selector: string | Locator): Promise<void>;
  }
}
