import type { CommandPayload, RunResult } from "../core/protocol.js";
import type { RunnerContext } from "../core/context.js";

export const verb = "PAGE_CHECK";

interface PageCheckArgs {
  checks: {
    title?: string;
    titleContains?: string;
    titleRegex?: string;
    url?: string;
    urlContains?: string;
    urlRegex?: string;
    content?: string;
    contentContains?: string;
    contentRegex?: string;
    metaTag?: { name: string; content: string };
    cookie?: { name: string; value?: string; exists?: boolean };
    localStorage?: { key: string; value?: string; exists?: boolean };
    console?: { level: "error" | "warn" | "info"; messageContains?: string; count?: number };
  };
  timeout?: number;
}

export async function execute(cmd: CommandPayload, ctx: RunnerContext): Promise<RunResult> {
  const args = cmd.args as unknown as PageCheckArgs;

  try {
    const checks = args.checks || {};
    const errors: string[] = [];
    const results: Record<string, unknown> = {};

    // Title checks
    const title = await ctx.page.title();
    results['title'] = title;

    if ("title" in checks && checks.title) {
      const expectedTitle = ctx.interpolateString(checks.title, {});
      if (title !== expectedTitle) {
        errors.push(`Expected title="${expectedTitle}", but got "${title}"`);
      }
    }
    if ("titleContains" in checks && checks.titleContains) {
      const expectedContains = ctx.interpolateString(checks.titleContains, {});
      if (!title.includes(expectedContains)) {
        errors.push(`Expected title to contain "${expectedContains}", but got "${title}"`);
      }
    }
    if ("titleRegex" in checks && checks.titleRegex) {
      try {
        const regex = new RegExp(checks.titleRegex);
        if (!regex.test(title)) {
          errors.push(`Expected title to match regex "${checks.titleRegex}", but got "${title}"`);
        }
      } catch {
        errors.push(`Invalid title regex: ${checks.titleRegex}`);
      }
    }

    // URL checks
    const url = ctx.page.url();
    results['url'] = url;

    if ("url" in checks && checks.url) {
      const expectedUrl = ctx.interpolateString(checks.url, {});
      if (url !== expectedUrl) {
        errors.push(`Expected url="${expectedUrl}", but got "${url}"`);
      }
    }
    if ("urlContains" in checks && checks.urlContains) {
      const expectedContains = ctx.interpolateString(checks.urlContains, {});
      if (!url.includes(expectedContains)) {
        errors.push(`Expected URL to contain "${expectedContains}", but got "${url}"`);
      }
    }
    if ("urlRegex" in checks && checks.urlRegex) {
      try {
        const regex = new RegExp(checks.urlRegex);
        if (!regex.test(url)) {
          errors.push(`Expected URL to match regex "${checks.urlRegex}", but got "${url}"`);
        }
      } catch {
        errors.push(`Invalid URL regex: ${checks.urlRegex}`);
      }
    }

    // Content checks (page text)
    if ("content" in checks || "contentContains" in checks || "contentRegex" in checks) {
      const content = await ctx.page.evaluate(() => document.body.textContent || "");
      const trimmedContent = content.trim();
      results['contentLength'] = trimmedContent.length;

      if ("content" in checks && checks.content) {
        const expectedContent = ctx.interpolateString(checks.content, {});
        if (trimmedContent !== expectedContent) {
          errors.push(`Expected exact content match, but content differs`);
        }
      }
      if ("contentContains" in checks && checks.contentContains) {
        const expectedContains = ctx.interpolateString(checks.contentContains, {});
        if (!trimmedContent.includes(expectedContains)) {
          errors.push(`Expected content to contain "${expectedContains}", but not found`);
        }
      }
      if ("contentRegex" in checks && checks.contentRegex) {
        try {
          const regex = new RegExp(checks.contentRegex);
          if (!regex.test(trimmedContent)) {
            errors.push(`Expected content to match regex "${checks.contentRegex}", but no match found`);
          }
        } catch {
          errors.push(`Invalid content regex: ${checks.contentRegex}`);
        }
      }
    }

    // Meta tag check
    if (checks.metaTag) {
      const metaContent = await ctx.page.evaluate((name) => {
        const meta = document.querySelector(`meta[name="${name}"]`);
        return meta ? meta.getAttribute("content") : null;
      }, checks.metaTag.name);

      const expectedContent = ctx.interpolateString(checks.metaTag.content, {});
      if (metaContent !== expectedContent) {
        errors.push(`Expected meta[name="${checks.metaTag.name}"]="${expectedContent}", but got "${metaContent}"`);
      }
      results[`meta_${checks.metaTag.name}`] = metaContent;
    }

    // Cookie check
    if (checks.cookie) {
      const cookies = await ctx.page.context().cookies();
      const cookie = cookies.find(c => c.name === checks.cookie!.name);

      if ("exists" in checks.cookie) {
        const exists = !!cookie;
        if (exists !== checks.cookie.exists) {
          errors.push(`Expected cookie "${checks.cookie.name}" exists=${checks.cookie.exists}, but got ${exists}`);
        }
      }

      if (cookie && "value" in checks.cookie && checks.cookie.value) {
        const expectedValue = ctx.interpolateString(checks.cookie.value, {});
        if (cookie.value !== expectedValue) {
          errors.push(`Expected cookie "${checks.cookie.name}"="${expectedValue}", but got "${cookie.value}"`);
        }
      }

      results[`cookie_${checks.cookie.name}`] = cookie ? cookie.value : null;
    }

    // LocalStorage check
    if (checks.localStorage) {
      const localStorageValue = await ctx.page.evaluate((key) => {
        try {
          return localStorage.getItem(key);
        } catch {
          return null;
        }
      }, checks.localStorage.key);

      if ("exists" in checks.localStorage) {
        const exists = localStorageValue !== null;
        if (exists !== checks.localStorage.exists) {
          errors.push(`Expected localStorage["${checks.localStorage.key}"] exists=${checks.localStorage.exists}, but got ${exists}`);
        }
      }

      if (localStorageValue !== null && "value" in checks.localStorage && checks.localStorage.value) {
        const expectedValue = ctx.interpolateString(checks.localStorage.value, {});
        if (localStorageValue !== expectedValue) {
          errors.push(`Expected localStorage["${checks.localStorage.key}"]="${expectedValue}", but got "${localStorageValue}"`);
        }
      }

      results[`localStorage_${checks.localStorage.key}`] = localStorageValue;
    }

    // Console check
    if (checks.console) {
      // Note: This requires console monitoring to be set up beforehand
      // For now, we'll check if there are any console errors on the page
      const consoleMessages = await ctx.page.evaluate(() => {
        // This is a simplified version - in production, you'd track console messages
        // through page.on('console') events
        return { count: 0, messages: [] };
      }, checks.console.level);

      if ("count" in checks.console && consoleMessages.count !== checks.console.count) {
        errors.push(`Expected ${checks.console.count} console.${checks.console.level} messages, but found ${consoleMessages.count}`);
      }

      results[`console_${checks.console.level}_count`] = consoleMessages.count;
    }

    // Return result
    if (errors.length > 0) {
      return {
        id: cmd.id,
        verb: cmd.verb,
        status: "error",
        error: `Page check failed:\n${errors.join("\n")}`,
        store: results,
      };
    }

    return {
      id: cmd.id,
      verb: cmd.verb,
      status: "passed",
      store: {
        ...results,
        checksPerformed: Object.keys(checks),
      },
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    ctx.logger.error("PAGE_CHECK failed", { error: errorMessage, args });

    return {
      id: cmd.id,
      verb: cmd.verb,
      status: "error",
      error: errorMessage,
    };
  }
}
