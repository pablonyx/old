import { Page, ElementHandle } from 'playwright-core';

export interface FindElementOptions {
  timeout?: number;
  waitForSelector?: boolean;
  log?: (level: string, message: string, data?: any) => void;
}

export interface FindElementResult {
  found: boolean;
  element?: ElementHandle;
  selector: string;
  usedFallback: boolean;
  selectorType: 'primary' | 'fallback';
  error?: Error;
}

export class ElementFinder {
  constructor(private page: Page) {}

  async findElement(
    selector: string,
    cache?: { selectors?: string[] },
    options: FindElementOptions = {}
  ): Promise<FindElementResult> {
    const { timeout = 5000, waitForSelector = false, log = console.log } = options;

    // Try primary selector first
    try {
      log('debug', 'Trying primary selector', { selector });

      if (waitForSelector) {
        await this.page.waitForSelector(selector, { timeout: timeout / 2 });
      }

      const element = await this.page.$(selector);
      if (element) {
        log('debug', 'Found element with primary selector');
        return {
          found: true,
          element,
          selector,
          usedFallback: false,
          selectorType: 'primary',
        };
      }
    } catch (err) {
      log('debug', 'Primary selector failed', { error: err instanceof Error ? err.message : String(err) });
    }

    // Try fallback selectors from cache
    if (cache?.selectors && cache.selectors.length > 0) {
      log('debug', 'Trying fallback selectors', { count: cache.selectors.length });

      for (const fallbackSelector of cache.selectors) {
        try {
          const element = await this.page.$(fallbackSelector);
          if (element) {
            log('debug', 'Found element with fallback selector', { fallbackSelector });
            return {
              found: true,
              element,
              selector: fallbackSelector,
              usedFallback: true,
              selectorType: 'fallback',
            };
          }
        } catch (err) {
          log('debug', 'Fallback selector failed', {
            selector: fallbackSelector,
            error: err instanceof Error ? err.message : String(err)
          });
        }
      }
    }

    // Not found
    return {
      found: false,
      selector,
      usedFallback: false,
      selectorType: 'primary',
      error: new Error(`Element not found: ${selector}`),
    };
  }

  async isElementVisible(element: ElementHandle): Promise<boolean> {
    try {
      return await element.isVisible();
    } catch (err) {
      return false;
    }
  }

  async isElementEnabled(element: ElementHandle): Promise<boolean> {
    try {
      return await element.isEnabled();
    } catch (err) {
      return false;
    }
  }

  async getElementInfo(element: ElementHandle): Promise<any> {
    try {
      return await element.evaluate(el => {
        if (!el) return null;

        const rect = el.getBoundingClientRect();
        const computedStyle = (el.ownerDocument.defaultView || (el.ownerDocument as any).parentWindow).getComputedStyle(el);

        return {
          tagName: el.tagName.toLowerCase(),
          id: el.id || undefined,
          className: el.className || undefined,
          text: el.textContent?.trim().slice(0, 100),
          value: (el as any).value || undefined,
          placeholder: el.getAttribute('placeholder') || undefined,
          href: el.getAttribute('href') || undefined,
          type: el.getAttribute('type') || undefined,
          name: el.getAttribute('name') || undefined,
          ariaLabel: el.getAttribute('aria-label') || undefined,
          role: el.getAttribute('role') || undefined,
          disabled: (el as any).disabled || undefined,
          readonly: (el as any).readOnly || undefined,
          required: (el as any).required || undefined,
          checked: (el as any).checked || undefined,
          display: computedStyle.display,
          visibility: computedStyle.visibility,
          position: {
            x: rect.x,
            y: rect.y,
            width: rect.width,
            height: rect.height,
          },
          inViewport: rect.top >= 0 && rect.left >= 0 &&
                      rect.bottom <= (el.ownerDocument.defaultView?.innerHeight || 0) &&
                      rect.right <= (el.ownerDocument.defaultView?.innerWidth || 0),
        };
      });
    } catch (err) {
      return null;
    }
  }
}
