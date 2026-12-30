import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { KNOWLEDGE_BASE, KNOWLEDGE_BASE_PL } from "../../src/config/knowledgeBase";
import {
  contentReady,
  contentStatus,
  DEFAULT_CONTENT,
  getContent,
  loadContent,
  MAX_CONTENT_SIZE,
  parseContent,
  retryContent,
} from "../../src/services/content";

const entry = (title = "T", content = "C", keywords: unknown = ["k"]) => ({
  title,
  content,
  keywords,
});
const validBody = (overrides: Record<string, unknown> = {}) => ({
  systemPrompt: "Prompt {{contact}}",
  contact: "Call 123",
  knowledgeBase: { en: [entry("Tyres", "We sell tyres.", ["tyres"])] },
  ...overrides,
});

const respondWith = (body: unknown) => new Response(JSON.stringify(body));

const originalFetch = globalThis.fetch;
let fetchMock: jest.Mock<typeof fetch>;
let warnSpy: jest.SpiedFunction<typeof console.warn>;

beforeEach(() => {
  // Loads that never settle here must not leave their timeout running after the test.
  jest.useFakeTimers();
  fetchMock = jest.fn<typeof fetch>();
  globalThis.fetch = fetchMock;
  warnSpy = jest.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(async () => {
  await loadContent(undefined);
  globalThis.fetch = originalFetch;
  warnSpy.mockRestore();
  jest.useRealTimers();
});

describe("getContent defaults", () => {
  it("exposes the default prompt and contact", () => {
    expect(getContent()?.systemPrompt).toBe(DEFAULT_CONTENT.systemPrompt);
    expect(getContent()?.contact).toBe("Phone: +1 555 0100. Email: hello@bluebird-bikes.example.");
  });

  it("appends a generated contact entry derived from contact for en and pl", () => {
    const { en, pl } = getContent()!.knowledgeBase;

    expect(en).toHaveLength(KNOWLEDGE_BASE.length + 1);
    expect(en.at(-1)).toEqual({
      title: "Contact",
      content: DEFAULT_CONTENT.contact,
      keywords: ["contact", "phone", "telephone", "number", "email", "mail", "reach", "call"],
    });
    expect(pl).toHaveLength(KNOWLEDGE_BASE_PL.length + 1);
    expect(pl?.at(-1)).toEqual({
      title: "Kontakt",
      content: DEFAULT_CONTENT.contact,
      keywords: ["kontakt", "telefon", "numer", "email", "e-mail", "adres mailowy"],
    });
  });

  it("does not mutate the built-in knowledge base", () => {
    getContent();

    expect(DEFAULT_CONTENT.knowledgeBase.en).toBe(KNOWLEDGE_BASE);
    expect(KNOWLEDGE_BASE.some((item) => item.title === "Contact")).toBe(false);
  });

  it("passes its own validation, including the system prompt limit", () => {
    expect(parseContent(DEFAULT_CONTENT)).toEqual(DEFAULT_CONTENT);
  });
});

describe("parseContent system prompt limit", () => {
  it("rejects with the limit when the expanded prompt is too long to exist as a string", () => {
    // 600 million characters: building this prompt throws "Invalid string length" instead.
    const body = validBody({
      systemPrompt: "{{contact}}x".repeat(150_000),
      contact: "c".repeat(4001),
    });

    expect(() => parseContent(body)).toThrow("longer than 4000 characters");
  });

  it("measures a template over the limit with its shorter contact inserted", () => {
    const template = "{{contact}}x".repeat(1000);
    const parse = (systemPrompt: string) =>
      parseContent(validBody({ systemPrompt, contact: "abc" }));

    expect(parse(template).systemPrompt).toBe(template);
    expect(() => parse(`${template}x`)).toThrow("longer than 4000 characters");
  });
});

describe("loadContent", () => {
  it("replaces the content with a valid file and generates contact entries from it", async () => {
    fetchMock.mockResolvedValue(
      respondWith(
        validBody({
          knowledgeBase: {
            en: [entry("Tyres", "We sell tyres.", ["tyres"])],
            pl: [entry("Opony", "Sprzedajemy opony.", ["opony"])],
          },
        })
      )
    );

    await loadContent("/content.json");

    expect(fetchMock).toHaveBeenCalledWith("/content.json", {
      cache: "no-cache",
      signal: expect.any(AbortSignal),
    });
    expect(getContent()).toEqual({
      systemPrompt: "Prompt {{contact}}",
      contact: "Call 123",
      knowledgeBase: {
        en: [
          { title: "Tyres", content: "We sell tyres.", keywords: ["tyres"] },
          { title: "Contact", content: "Call 123", keywords: expect.arrayContaining(["phone"]) },
        ],
        pl: [
          { title: "Opony", content: "Sprzedajemy opony.", keywords: ["opony"] },
          { title: "Kontakt", content: "Call 123", keywords: expect.arrayContaining(["telefon"]) },
        ],
      },
    });
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it.each([
    ["no Polish list", { en: [entry()] }],
    ["an empty Polish list", { en: [entry()], pl: [] }],
  ])("has no Polish knowledge base when the file has %s", async (_name, knowledgeBase) => {
    fetchMock.mockResolvedValue(respondWith(validBody({ knowledgeBase })));

    await loadContent("/content.json");

    expect(getContent()?.contact).toBe("Call 123");
    expect(getContent()?.knowledgeBase).not.toHaveProperty("pl");
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it("accepts an entry with an empty keywords array", async () => {
    fetchMock.mockResolvedValue(
      respondWith(validBody({ knowledgeBase: { en: [entry("T", "C", [])] } }))
    );

    await loadContent("/content.json");

    expect(getContent()?.knowledgeBase.en[0]).toEqual({ title: "T", content: "C", keywords: [] });
  });

  it.each([
    ["not an object", []],
    ["empty systemPrompt", validBody({ systemPrompt: "  " })],
    ["missing contact", validBody({ contact: undefined })],
    ["non-string contact", validBody({ contact: 5 })],
    ["missing knowledgeBase", validBody({ knowledgeBase: undefined })],
    ["empty en", validBody({ knowledgeBase: { en: [] } })],
    ["missing en", validBody({ knowledgeBase: { pl: [entry()] } })],
    ["en not an array", validBody({ knowledgeBase: { en: "x" } })],
    ["entry not an object", validBody({ knowledgeBase: { en: ["x"] } })],
    ["empty title", validBody({ knowledgeBase: { en: [entry("")] } })],
    ["empty content", validBody({ knowledgeBase: { en: [entry("T", "")] } })],
    ["keywords not an array", validBody({ knowledgeBase: { en: [entry("T", "C", "k")] } })],
    ["non-string keyword", validBody({ knowledgeBase: { en: [entry("T", "C", ["k", 1])] } })],
    ["invalid pl entry", validBody({ knowledgeBase: { en: [entry()], pl: [entry("")] } })],
    ["null pl", validBody({ knowledgeBase: { en: [entry()], pl: null } })],
  ])("has no content and warns once for %s", async (_name, body) => {
    fetchMock.mockResolvedValue(respondWith(body));

    await expect(loadContent("/content.json")).resolves.toBeUndefined();

    expect(getContent()).toBeNull();
    expect(warnSpy).toHaveBeenCalledTimes(1);
  });

  it("keeps the loaded content when a later load fails with an HTTP error", async () => {
    fetchMock.mockResolvedValueOnce(respondWith(validBody()));
    await loadContent("/good.json");
    fetchMock.mockResolvedValueOnce(new Response("", { status: 404 }));

    await loadContent("/missing.json");

    expect(getContent()?.contact).toBe("Call 123");
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(String(warnSpy.mock.calls[0]?.[0])).toContain("HTTP 404");
  });

  it("has no content after invalid JSON", async () => {
    fetchMock.mockResolvedValue(new Response("{not json"));

    await expect(loadContent("/content.json")).resolves.toBeUndefined();

    expect(getContent()).toBeNull();
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(String(warnSpy.mock.calls[0]?.[0])).toContain("not valid JSON");
  });

  it("has no content after fetch rejects, and warns with the source and the reason", async () => {
    fetchMock.mockRejectedValue(new Error("offline"));

    await expect(loadContent("/content.json")).resolves.toBeUndefined();

    expect(getContent()).toBeNull();
    expect(String(warnSpy.mock.calls[0]?.[0])).toContain("/content.json");
    expect(String(warnSpy.mock.calls[0]?.[0])).toContain("offline");
  });

  it("rejects a response larger than 256 KB and accepts one at the limit", async () => {
    const bodyOfSize = (size: number): string => {
      const withPadding = (padding: string) =>
        JSON.stringify(validBody({ knowledgeBase: { en: [entry("T", padding)] } }));
      return withPadding("x".repeat(size - withPadding("").length));
    };
    expect(MAX_CONTENT_SIZE).toBe(262144);

    fetchMock.mockResolvedValueOnce(new Response(bodyOfSize(MAX_CONTENT_SIZE + 1)));
    await loadContent("/big.json");
    expect(getContent()).toBeNull();
    expect(warnSpy).toHaveBeenCalledTimes(1);

    fetchMock.mockResolvedValueOnce(new Response(bodyOfSize(MAX_CONTENT_SIZE)));
    await loadContent("/limit.json");
    expect(getContent()?.contact).toBe("Call 123");
  });

  it("restores the defaults when called without a source", async () => {
    fetchMock.mockResolvedValue(respondWith(validBody()));
    await loadContent("/content.json");
    expect(getContent()?.contact).toBe("Call 123");

    await loadContent(undefined);

    expect(getContent()?.contact).toBe(DEFAULT_CONTENT.contact);
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it("does not let a slower earlier load overwrite a newer one", async () => {
    const resolvers: Array<(value: Response) => void> = [];
    fetchMock.mockImplementation(() => new Promise((resolve) => resolvers.push(resolve)));

    const first = loadContent("/first.json");
    const second = loadContent("/second.json");
    resolvers[1]?.(respondWith(validBody({ contact: "Second" })));
    await second;
    resolvers[0]?.(respondWith(validBody({ contact: "First" })));
    await first;

    expect(getContent()?.contact).toBe("Second");
  });

  it("ignores the failure of an earlier load after a newer one has succeeded", async () => {
    let failFirst: (error: Error) => void = () => undefined;
    fetchMock.mockReturnValueOnce(new Promise((_, reject) => (failFirst = reject)));
    fetchMock.mockResolvedValueOnce(respondWith(validBody()));

    const first = loadContent("/first.json");
    await loadContent("/second.json");
    failFirst(new Error("offline"));
    await first;
    await loadContent("/second.json");

    expect(contentStatus.value).toBe("ready");
    expect(warnSpy).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("ignores a pending load once the defaults were restored", async () => {
    let resolve: (value: Response) => void = () => undefined;
    fetchMock.mockImplementation(() => new Promise((r) => (resolve = r)));

    const slow = loadContent("/slow.json");
    await loadContent(undefined);
    resolve(respondWith(validBody()));
    await slow;

    expect(getContent()?.contact).toBe(DEFAULT_CONTENT.contact);
  });
});

describe("contentStatus", () => {
  it("stays ready with the last good content while another source is loading", async () => {
    fetchMock.mockResolvedValueOnce(respondWith(validBody()));
    await loadContent("/good.json");
    fetchMock.mockReturnValueOnce(new Promise(() => {}));

    void loadContent("/next.json");

    expect(contentStatus.value).toBe("ready");
    expect(getContent()?.contact).toBe("Call 123");
  });

  it("reports retrying when the host sets another source after a failure", async () => {
    fetchMock.mockRejectedValueOnce(new Error("offline"));
    await loadContent("/broken.json");
    fetchMock.mockReturnValue(new Promise(() => {}));

    void loadContent("/other.json");
    expect(contentStatus.value).toBe("retrying");

    void loadContent("/third.json");
    expect(contentStatus.value).toBe("retrying");
  });

  it("becomes ready with the built-in content when the source is removed after a failure", async () => {
    fetchMock.mockRejectedValueOnce(new Error("offline"));
    await loadContent("/broken.json");

    await loadContent(undefined);

    expect(contentStatus.value).toBe("ready");
    expect(getContent()?.contact).toBe(DEFAULT_CONTENT.contact);
  });
});

describe("retryContent", () => {
  it("starts no second request while a retry is pending", async () => {
    fetchMock.mockRejectedValueOnce(new Error("offline"));
    await loadContent("/content.json");
    fetchMock.mockReturnValue(new Promise(() => {}));

    void retryContent();
    void retryContent();

    expect(fetchMock.mock.calls.map(([source]) => source)).toEqual([
      "/content.json",
      "/content.json",
    ]);
  });

  it("requests nothing when no source is configured", async () => {
    await retryContent();

    expect(fetchMock).not.toHaveBeenCalled();
    expect(getContent()?.contact).toBe(DEFAULT_CONTENT.contact);
  });
});

describe("contentReady", () => {
  it("resolves with the built-in content when nothing was loaded", async () => {
    await expect(contentReady()).resolves.toMatchObject({ contact: DEFAULT_CONTENT.contact });
  });

  it.each([
    ["a newer load starts", "/second.json", "Second"],
    ["the source is removed", undefined, DEFAULT_CONTENT.contact],
  ])("does not wait for a replaced load when %s", async (_name, nextSource, contact) => {
    let replacedSignal: AbortSignal | null | undefined;
    fetchMock.mockImplementationOnce((_url, init) => {
      replacedSignal = init?.signal;
      return new Promise((_, reject) => {
        replacedSignal?.addEventListener("abort", () => reject(replacedSignal?.reason));
      });
    });
    fetchMock.mockResolvedValueOnce(respondWith(validBody({ contact: "Second" })));

    const replaced = loadContent("/first.json");
    const ready = contentReady();
    void loadContent(nextSource);

    // Checked first: without the abort, the waits below would never end under fake timers.
    expect(replacedSignal?.aborted).toBe(true);
    await expect(ready).resolves.toMatchObject({ contact });
    await replaced;
    expect(getContent()?.contact).toBe(contact);
    expect(contentStatus.value).toBe("ready");
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it("stays pending until the most recent load has settled", async () => {
    let resolve: (value: Response) => void = () => undefined;
    fetchMock.mockImplementation(() => new Promise((r) => (resolve = r)));
    let settled = false;

    const load = loadContent("/content.json");
    const ready = contentReady().then(() => {
      settled = true;
    });
    await Promise.resolve();
    expect(settled).toBe(false);

    resolve(respondWith(validBody({ contact: "Loaded" })));
    await ready;
    await load;

    expect(settled).toBe(true);
    expect(getContent()?.contact).toBe("Loaded");
  });
});
