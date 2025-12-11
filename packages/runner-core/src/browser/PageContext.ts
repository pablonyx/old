import { Page, BrowserContext } from 'playwright-core';
import { ElementFinder } from './ElementFinder';

export interface PageContextOptions {
  log?: (level: string, message: string, data?: any) => void;
  variables?: Record<string, any>;
}

export class PageContext {
  public elementFinder: ElementFinder;
  public variables: Record<string, any>;
  public log: (level: string, message: string, data?: any) => void;

  constructor(
    public page: Page,
    public context: BrowserContext,
    options: PageContextOptions = {}
  ) {
    this.elementFinder = new ElementFinder(page);
    this.variables = options.variables || {};
    this.log = options.log || console.log;
  }

  resolveTemplate(text: string): string {
    return text.replace(/\{\{(\w+)\}\}/g, (_, key) => this.variables[key] || '');
  }

  updateVariables(vars: Record<string, any>): void {
    this.variables = { ...this.variables, ...vars };
  }

  async navigate(url: string, options?: any): Promise<void> {
    const resolvedUrl = this.resolveTemplate(url);
    this.log('info', 'Navigating to URL', { url: resolvedUrl });
    await this.page.goto(resolvedUrl, options);
  }

  async screenshot(options?: any): Promise<Buffer> {
    return await this.page.screenshot(options);
  }

  async waitForSelector(selector: string, options?: any): Promise<void> {
    const resolvedSelector = this.resolveTemplate(selector);
    await this.page.waitForSelector(resolvedSelector, options);
  }

  async evaluate(fn: any, ...args: any[]): Promise<any> {
    return await this.page.evaluate(fn, ...args);
  }

  getUrl(): string {
    return this.page.url();
  }
}
