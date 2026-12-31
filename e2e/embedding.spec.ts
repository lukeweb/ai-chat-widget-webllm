// Browser tests of the built widget in host pages (tasks.md 5.2, design decision 8).
// There is no GPU: the page gets a fake adapter, and everything that leaves localhost is aborted, so
// no model is ever downloaded. The request for the model configuration proves that the worker started
// and received its first message.
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { expect, test, type BrowserContext, type Page } from "@playwright/test";

const NONCE = "ZTJlLW5vbmNl";
// The first file WebLLM asks for. The model name is a build setting, so it is not fixed here.
const MODEL_CONFIG =
  /^https:\/\/huggingface\.co\/mlc-ai\/[^/]+\/resolve\/main\/mlc-chat-config\.json$/;
// Not in any policy used here: a fetch of it must be reported, which shows that reports are seen.
const FORBIDDEN = "http://127.0.0.1:9/not-allowed";
const DEFAULT_ACCENT = "rgb(37, 99, 235)";

/** The README's policy for a widget on another origin, with the nonce form of style-src. */
const crossOriginPolicy = (widget: string): string =>
  [
    // Stricter than the README, so that a directive missing from its table shows up as a violation.
    "default-src 'none'",
    `script-src ${widget} 'wasm-unsafe-eval'`,
    `worker-src blob: ${widget}`,
    `style-src 'nonce-${NONCE}'`,
    // The pages set no content file, so only the model hosts remain.
    "connect-src https://huggingface.co https://raw.githubusercontent.com",
  ].join("; ");

const SAME_ORIGIN_POLICY = [
  "default-src 'none'",
  "script-src 'self'",
  "worker-src 'self'",
  `style-src 'nonce-${NONCE}'`,
  "connect-src 'self'",
].join("; ");

const hostPage = (body: string): string =>
  `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Host page</title></head>` +
  `<body>${body}</body></html>`;

const widgetScript = (src: string, attributes = ""): string =>
  `<script type="module" src="${src}" data-ai-chat-widget nonce="${NONCE}" ${attributes}></script>`;

interface Observed {
  /** Requests that left localhost, all aborted. */
  external: string[];
  /** securitypolicyviolation events of the page. */
  violations: string[];
  /** Console messages about the policy, from the page and, where Chromium reports them, workers. */
  policyMessages: string[];
  /** Lets the held request for the model configuration be aborted. */
  releaseModelRequest: () => void;
}

const observe = async (context: BrowserContext, page: Page): Promise<Observed> => {
  let releaseModelRequest!: () => void;
  const released = new Promise<void>((resolve) => {
    releaseModelRequest = resolve;
  });
  const observed: Observed = {
    external: [],
    violations: [],
    policyMessages: [],
    releaseModelRequest,
  };

  // Also covers requests of workers.
  await context.route(
    (url) => url.hostname !== "localhost",
    async (route) => {
      const url = route.request().url();
      observed.external.push(url);
      // The engine ends the worker on the error, so the answer waits until the test has seen it.
      if (MODEL_CONFIG.test(url)) {
        await released;
      }
      await route.abort();
    }
  );
  page.on("console", (message) => {
    if (/content security policy/i.test(message.text())) {
      observed.policyMessages.push(message.text());
    }
  });
  await page.exposeFunction("reportViolation", (violation: string) => {
    observed.violations.push(violation);
  });
  // Init scripts are not subject to the page's policy.
  await page.addInitScript(() => {
    // The Node project that checks this file has no DOM types.
    const scope = globalThis as unknown as {
      reportViolation: (violation: string) => void;
      addEventListener(
        type: "securitypolicyviolation",
        listener: (event: { effectiveDirective: string; blockedURI: string }) => void,
        capture: boolean
      ): void;
    };
    scope.addEventListener(
      "securitypolicyviolation",
      (event) => scope.reportViolation(`${event.effectiveDirective} ${event.blockedURI}`),
      true
    );
    Object.defineProperty(navigator, "gpu", {
      configurable: true,
      value: { requestAdapter: async () => ({}) },
    });
  });

  return observed;
};

/** CSP reports of the only worker, also those made before this call. */
const workerViolations = (page: Page): Promise<string[]> =>
  page.workers()[0].evaluate(() => {
    const { ReportingObserver } = globalThis as unknown as {
      ReportingObserver: new (
        callback: () => void,
        options: { types: string[]; buffered: boolean }
      ) => {
        observe(): void;
        takeRecords(): { body: { effectiveDirective: string; blockedURL: string } }[];
        disconnect(): void;
      };
    };
    const observer = new ReportingObserver(() => {}, { types: ["csp-violation"], buffered: true });
    observer.observe();
    const reports = observer.takeRecords();
    observer.disconnect();
    return reports.map(({ body }) => `${body.effectiveDirective} ${body.blockedURL}`);
  });

const expectStyledLauncher = async (page: Page, name = "Open chat"): Promise<void> => {
  const launcher = page.getByRole("button", { name, exact: true });
  await expect(launcher).toBeVisible();
  // These values come only from the component's <style>, which the policy blocks without the nonce.
  await expect(launcher).toHaveCSS("width", "56px");
  await expect(launcher).toHaveCSS("border-radius", "50%");
  await expect(launcher).toHaveCSS("background-color", DEFAULT_ACCENT);
};

/**
 * Opens the chat, inspects the worker while its request for the model is held, then lets the request
 * fail and waits until the worker has answered the failure.
 */
const openChatAndExpectModelRequest = async (
  page: Page,
  observed: Observed,
  inspectWorker: () => Promise<void>
): Promise<void> => {
  try {
    await page.getByRole("button", { name: "Open chat", exact: true }).click();
    await expect.poll(() => observed.external[0]).toMatch(MODEL_CONFIG);
    expect(page.workers()).toHaveLength(1);
    await inspectWorker();
  } finally {
    observed.releaseModelRequest();
  }
  // The aborted request comes back from the worker as an error: the round trip is complete.
  await expect(page.getByRole("button", { name: "Retry" })).toBeVisible();
  // Showing the error must not break the policy either. A test's own forbidden fetch is expected.
  expect(observed.violations).toEqual([]);
  expect(observed.policyMessages.filter((message) => !message.includes(FORBIDDEN))).toEqual([]);
};

const expectNoViolations = async (page: Page, observed: Observed): Promise<void> => {
  expect(await workerViolations(page)).toEqual([]);
  expect(observed.violations).toEqual([]);
  expect(observed.policyMessages).toEqual([]);
};

/** Shows that the collectors are not empty merely because they cannot see anything. */
const expectPageViolationsAreSeen = async (page: Page, observed: Observed): Promise<void> => {
  await page.evaluate((url) => fetch(url).catch(() => {}), FORBIDDEN);
  await expect.poll(() => observed.violations).toContain(`connect-src ${FORBIDDEN}`);
  await expect.poll(() => observed.policyMessages.length).toBeGreaterThan(0);
};

test.describe("widget on another origin than the page", () => {
  let server: Server;
  let host: string;
  let widget: string;
  let body: string;

  test.beforeAll(async () => {
    widget = new URL(test.info().project.use.baseURL!).origin;
    server = createServer((request, response) => {
      if (request.url !== "/") {
        response.writeHead(404).end();
        return;
      }
      response.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Content-Security-Policy": crossOriginPolicy(widget),
      });
      response.end(hostPage(body));
    });
    await new Promise<void>((resolve) => server.listen(0, "localhost", resolve));
    host = `http://localhost:${(server.address() as AddressInfo).port}`;
  });

  test.afterAll(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  test("E1: has its styles and starts the worker under the documented policy", async ({
    context,
    page,
  }) => {
    const observed = await observe(context, page);
    body = widgetScript(`${widget}/widget.js`);
    await page.goto(host);

    await expectStyledLauncher(page);
    await openChatAndExpectModelRequest(page, observed, async () => {
      // The blob wrapper, which makes the worker inherit the page's policy.
      expect(page.workers()[0].url()).toMatch(new RegExp(`^blob:${host}/`));
      await expectNoViolations(page, observed);

      await page.workers()[0].evaluate((url) => fetch(url).catch(() => {}), FORBIDDEN);
      await expect.poll(() => workerViolations(page)).toContain(`connect-src ${FORBIDDEN}`);
    });
    await expectPageViolationsAreSeen(page, observed);
  });

  test("E5: keeps the settings of the page's element and still applies the nonce", async ({
    context,
    page,
  }) => {
    const observed = await observe(context, page);
    body =
      "<ai-chat-widget></ai-chat-widget>" +
      widgetScript(`${widget}/widget.js`, 'data-lang="pl"');
    await page.goto(host);

    // English from <html lang>: data-lang="pl" of the script would give Polish labels.
    await expectStyledLauncher(page);
    await expect(page.locator("ai-chat-widget")).toHaveCount(1);
    await expect(page.locator("ai-chat-widget")).not.toHaveAttribute("lang");
    expect(observed.violations).toEqual([]);
    expect(observed.policyMessages).toEqual([]);
  });
});

test.describe("widget on the page's own origin", () => {
  // A host page on the preview server's origin, with the policy the server would send.
  const serveHostPage = async (page: Page, body: string): Promise<void> => {
    await page.route("**/host.html", (route) =>
      route.fulfill({
        contentType: "text/html; charset=utf-8",
        headers: { "Content-Security-Policy": SAME_ORIGIN_POLICY },
        body: hostPage(body),
      })
    );
  };

  const expectDirectWorker = (page: Page, baseURL: string): void => {
    expect(page.workers()[0].url()).toMatch(
      new RegExp(`^${new URL(baseURL).origin}/assets/aiEngine\\.worker-[\\w-]+\\.js$`)
    );
  };

  test("E2: starts the worker from its file without blob: in worker-src", async ({
    context,
    page,
    baseURL,
  }) => {
    const observed = await observe(context, page);
    await serveHostPage(page, widgetScript("./widget.js"));
    await page.goto("/host.html");

    await expectStyledLauncher(page);
    await openChatAndExpectModelRequest(page, observed, async () => {
      expectDirectWorker(page, baseURL!);
      await expectNoViolations(page, observed);
    });
    await expectPageViolationsAreSeen(page, observed);
  });

  test("E3: is not misled by a page variable named origin", async ({ context, page, baseURL }) => {
    const observed = await observe(context, page);
    // A classic script of the page, served as a file because the policy forbids inline scripts.
    await page.route("**/page-variable.js", (route) =>
      route.fulfill({ contentType: "text/javascript", body: 'var origin = "Warsaw";' })
    );
    await serveHostPage(
      page,
      '<script src="./page-variable.js"></script>' + widgetScript("./widget.js")
    );
    await page.goto("/host.html");
    expect(await page.evaluate("self.origin")).toBe("Warsaw");

    await expectStyledLauncher(page);
    await openChatAndExpectModelRequest(page, observed, async () => {
      expectDirectWorker(page, baseURL!);
      await expectNoViolations(page, observed);
    });
  });
});

test("E4: the demo page has one widget with the page's accent colour and language", async ({
  context,
  page,
}) => {
  await observe(context, page);
  await page.goto("/");

  const launcher = page.getByRole("button", { name: "Open chat", exact: true });
  // #0f766e, set by the demo page as --aiw-accent.
  await expect(launcher).toHaveCSS("background-color", "rgb(15, 118, 110)");
  await expect(page.locator("ai-chat-widget")).toHaveCount(1);
  await expect(page.locator("ai-chat-widget")).toHaveAttribute("lang", "en");
  await expect(launcher).toHaveCount(1);
});
