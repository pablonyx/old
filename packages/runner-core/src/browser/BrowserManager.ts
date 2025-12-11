import { Browser, BrowserContext, Page, LaunchOptions } from 'playwright-core';
import * as playwright from 'playwright-core';

export interface BrowserOptions extends LaunchOptions {
  type?: 'chromium' | 'firefox' | 'webkit';
  userDataDir?: string;
  viewport?: {
    width: number;
    height: number;
  };
  locale?: string;
  timezone?: string;
  geolocation?: {
    latitude: number;
    longitude: number;
    accuracy?: number;
  };
  extraHeaders?: Record<string, string>;
}

export class BrowserManager {
  private browser: Browser | null = null;
  private context: BrowserContext | null = null;
  private page: Page | null = null;

  constructor(private options: BrowserOptions = {}) {}

  async launch(): Promise<Page> {
    const browserType = this.options.type || 'chromium';

    // Prepare browser args with window size
    const defaultArgs = [
      '--window-size=1440,900',
      '--disable-blink-features=AutomationControlled',
    ];

    // Merge with user-provided args, ensuring window-size is not duplicated
    const userArgs = (this.options.args || []).filter(arg => !arg.startsWith('--window-size='));
    const browserArgs = [...defaultArgs, ...userArgs];

    // Launch browser
    this.browser = await playwright[browserType].launch({
      headless: this.options.headless ?? true,
      args: browserArgs,
      ...this.options,
    });

    // Create context with options
    const contextOptions: any = {
      viewport: this.options.viewport || { width: 1440, height: 900 },
      locale: this.options.locale,
      timezoneId: this.options.timezone,
      geolocation: this.options.geolocation,
      extraHTTPHeaders: this.options.extraHeaders,
    };

    if (this.options.userDataDir) {
      contextOptions.userDataDir = this.options.userDataDir;
    }

    this.context = await this.browser.newContext(contextOptions);
    this.page = await this.context.newPage();

    return this.page;
  }

  async close(): Promise<void> {
    if (this.page) {
      await this.page.close();
      this.page = null;
    }
    if (this.context) {
      await this.context.close();
      this.context = null;
    }
    if (this.browser) {
      await this.browser.close();
      this.browser = null;
    }
  }

  getPage(): Page | null {
    return this.page;
  }

  getContext(): BrowserContext | null {
    return this.context;
  }

  getBrowser(): Browser | null {
    return this.browser;
  }
}
