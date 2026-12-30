import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import ts from "typescript";

const PAGE_ORIGIN = "https://host.example";
const PAGE_HREF = `${PAGE_ORIGIN}/page`;
const WRAPPER = "blob:wrapper";

describe("createEngineWorker security", () => {
  const originalWorker = Object.getOwnPropertyDescriptor(globalThis, "Worker");
  const originalSelf = Object.getOwnPropertyDescriptor(globalThis, "self");

  let construct: jest.Mock<(scriptURL: string | URL, options?: WorkerOptions) => Worker>;
  let blobs: Blob[];

  beforeEach(() => {
    construct = jest.fn<(scriptURL: string | URL, options?: WorkerOptions) => Worker>(
      () => ({}) as Worker
    );
    Object.defineProperty(globalThis, "Worker", { configurable: true, value: construct });
    blobs = [];
    jest.spyOn(URL, "createObjectURL").mockImplementation((object) => {
      blobs.push(object as Blob);
      return WRAPPER;
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.resetModules();
    for (const [name, descriptor] of [
      ["Worker", originalWorker],
      ["self", originalSelf],
    ] as const) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  });

  const start = async (workerUrl: string, href = PAGE_HREF, origin = PAGE_ORIGIN) => {
    Object.defineProperty(globalThis, "self", {
      configurable: true,
      value: { location: { href, origin: new URL(href).origin }, origin },
    });
    jest.resetModules();
    jest.doMock("../mocks/workerUrlMock", () => ({ __esModule: true, default: workerUrl }));
    (await import("@/services/engineWorker")).createEngineWorker();
  };

  const blobContent = async () => {
    expect(construct.mock.calls).toEqual([[WRAPPER, { type: "module" }]]);
    expect(blobs).toHaveLength(1);
    return (await blobs.at(0)?.text()) ?? "";
  };

  /** Parses the blob as JavaScript and returns the specifier of its only statement. */
  const onlyImportSpecifier = (code: string) => {
    const { diagnostics } = ts.transpileModule(code, {
      reportDiagnostics: true,
      fileName: "wrapper.js",
      compilerOptions: { allowJs: true, target: ts.ScriptTarget.ESNext },
    });
    expect(diagnostics).toEqual([]);
    const source = ts.createSourceFile("wrapper.js", code, ts.ScriptTarget.ESNext, true);
    expect(source.statements.map((statement) => ts.SyntaxKind[statement.kind])).toEqual([
      "ImportDeclaration",
    ]);
    const statement = source.statements[0] as ts.ImportDeclaration;
    expect(statement.importClause).toBeUndefined();
    expect(ts.isStringLiteral(statement.moduleSpecifier)).toBe(true);
    return (statement.moduleSpecifier as ts.StringLiteral).text;
  };

  // S1. `new URL()` encodes or removes some of these characters; others (a single
  // quote or `*/` in a path, a backslash in a query) reach the blob unchanged.
  it.each([
    ["double quotes in the path", '/a/worker";alert(1);//.js'],
    ["double quotes in the query", '/worker.js?v=";alert(1);//'],
    ["single quotes in the path", "/a/worker';alert(1);//.js"],
    ["single quotes in the query", "/worker.js?v=';alert(1);//"],
    ["backslashes in the path", "/a\\b\\worker.js\\"],
    ["a trailing backslash in the query", "/worker.js?v=\\"],
    ["escape sequences in the query", "/worker.js?v=\\u0022\\x27\\n\\0"],
    ["line breaks in the path", "/a\r\n;alert(1)//\n/worker.js"],
    ["line breaks in the query", "/worker.js?v=1\r\n;alert(1)//"],
    ["Unicode line separators", "/a\u2028alert(1)/worker.js?v=\u2029alert(2)"],
    ["a comment end in the path", "/a*/alert(1);/*/worker.js"],
    ["a comment end in the query", "/worker.js?v=*/alert(1);/*"],
    ["a template expression", "/a`${alert(1)}`/worker.js?v=`${alert(2)}`"],
  ])("S1: keeps one import of the resolved address with %s", async (_name, path) => {
    const workerUrl = `https://cdn.example${path}`;

    await start(workerUrl);

    expect(onlyImportSpecifier(await blobContent())).toBe(new URL(workerUrl).href);
  });

  it.each([
    ["another scheme", "http://host.example/assets/worker.js"],
    ["another port", "https://host.example:8443/assets/worker.js"],
    ["a host that starts with the page's host", "https://host.example.evil.test/worker.js"],
    ["a host that ends with the page's host", "https://evil-host.example/worker.js"],
    ["a subdomain of the page's host", "https://cdn.host.example/worker.js"],
    ["the page's origin as user info", "https://host.example@evil.test/worker.js"],
    ["the page's origin in the path", "https://evil.test/https://host.example/worker.js"],
    ["the page's origin in the query", "https://evil.test/worker.js?o=https://host.example"],
    ["a protocol-relative address", "//evil.test/worker.js"],
  ])("S2: uses the blob branch for %s", async (_name, workerUrl) => {
    await start(workerUrl);

    expect(onlyImportSpecifier(await blobContent())).toBe(new URL(workerUrl, PAGE_HREF).href);
  });

  it("S2: compares origins, so letter case and a default port do not make one differ", async () => {
    await start("HTTPS://HOST.example:443/assets/worker.js");

    expect(construct.mock.calls).toEqual([
      ["https://host.example/assets/worker.js", { type: "module" }],
    ]);
    expect(blobs).toHaveLength(0);
  });

  it.each([
    ["an absolute address on the location's origin", `${PAGE_ORIGIN}/assets/worker.js`],
    ["a root-relative address", "/assets/worker.js"],
  ])("S3: uses the blob branch in an opaque origin with %s", async (_name, workerUrl) => {
    await start(workerUrl, PAGE_HREF, "null");

    expect(onlyImportSpecifier(await blobContent())).toBe(`${PAGE_ORIGIN}/assets/worker.js`);
  });

  it.each([
    ["a cross-origin address", "https://cdn.example/assets/worker.js", PAGE_ORIGIN],
    ["a root-relative address in an opaque origin", "/assets/worker.js", "null"],
  ])("S4: puts no page path, query or fragment in the blob for %s", async (_name, url, origin) => {
    const href = `${PAGE_ORIGIN}/private-path/page?session=fake-query#fake-fragment`;

    await start(url, href, origin);

    const code = await blobContent();
    expect(onlyImportSpecifier(code)).toBe(new URL(url, href).href);
    expect(code).not.toMatch(/private-path|session|fake-query|fake-fragment/);
  });
});
