import { test as base, expect, type BrowserContext } from "@playwright/test";

const MARKER = "CSP violation:";

async function watch(context: BrowserContext, violations: string[]) {
  context.on("console", (message) => {
    if (message.text().startsWith(MARKER)) violations.push(message.text());
  });
  await context.addInitScript((marker) => {
    document.addEventListener("securitypolicyviolation", (event) => {
      console.error(marker, event.violatedDirective, event.blockedURI);
    });
  }, MARKER);
}

/**
 * Playwright's `test`, failing whenever a page breaks the Content Security
 * Policy. Only the built app sends one, so this is where it gets checked.
 */
export const test = base.extend<{ cspGuard: undefined }>({
  cspGuard: [
    async ({ browser }, use) => {
      const violations: string[] = [];
      // Covers the built-in context and any a test opens itself.
      const newContext = browser.newContext.bind(browser);
      browser.newContext = async (options) => {
        const context = await newContext(options);
        await watch(context, violations);
        return context;
      };
      await use(undefined);
      browser.newContext = newContext;
      expect(violations, "Content Security Policy violations").toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
