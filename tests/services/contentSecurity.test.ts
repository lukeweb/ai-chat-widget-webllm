import { inspect } from "node:util";
import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import * as contentModule from "../../src/services/content";

// The API as the design fixes it. A missing or different member fails single tests, not the file.
interface ContentService {
  loadContent(src?: string): Promise<void>;
  getContent(): contentModule.Content | null;
  contentReady(): Promise<contentModule.Content | null>;
}
const service = contentModule as unknown as ContentService;

const SIZE_LIMIT = 262144;
const SOURCE = "https://files.example/content.json";
const MARKER = "PRIVATE-FILE-TEXT";

const entry = (overrides: Record<string, unknown> = {}) => ({
  title: "Tyres",
  content: "We sell tyres.",
  keywords: ["tyres"],
  ...overrides,
});
const validBody = (overrides: Record<string, unknown> = {}) => ({
  systemPrompt: "Prompt {{contact}}",
  contact: "Call 123",
  knowledgeBase: { en: [entry()] },
  ...overrides,
});

const encode = (text: string) => new TextEncoder().encode(text);

/** A valid file of exactly `size` bytes that starts its padding with `text`. */
const bodyOfBytes = (size: number, text = ""): string => {
  const withPadding = (padding: string) =>
    JSON.stringify(validBody({ knowledgeBase: { en: [entry({ content: padding })] } }));
  const missing = size - encode(withPadding(text)).length;
  return withPadding(text + "x".repeat(missing));
};

const streamOf = (bytes: Uint8Array, chunkSize: number) => {
  let offset = 0;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      controller.enqueue(bytes.slice(offset, offset + chunkSize));
      offset += chunkSize;
      if (offset >= bytes.length) controller.close();
    },
  });
};

const originalFetch = globalThis.fetch;
let warnSpy: jest.SpiedFunction<typeof console.warn>;

const load = async (createResponse: () => Response): Promise<void> => {
  globalThis.fetch = jest.fn(async () => createResponse()) as unknown as typeof fetch;
  await expect(service.loadContent(SOURCE)).resolves.toBeUndefined();
};

const expectUnavailable = async (): Promise<void> => {
  expect(warnSpy).toHaveBeenCalledTimes(1);
  expect(service.getContent()).toBeNull();
  await expect(service.contentReady()).resolves.toBeNull();
};

beforeEach(() => {
  warnSpy = jest.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(async () => {
  await service.loadContent(undefined);
  globalThis.fetch = originalFetch;
  warnSpy.mockRestore();
});

describe("size of a hostile content file", () => {
  it("accepts exactly 262144 bytes, with characters split between chunks", async () => {
    const text = "zażółć 🚲 ".repeat(1000);
    const bytes = encode(bodyOfBytes(SIZE_LIMIT, text));
    expect(bytes).toHaveLength(SIZE_LIMIT);

    await load(() => new Response(streamOf(bytes, 1021)));

    expect(warnSpy).not.toHaveBeenCalled();
    expect(service.getContent()?.contact).toBe("Call 123");
    expect(service.getContent()?.knowledgeBase.en[0]?.content.startsWith(text)).toBe(true);
  });

  it("rejects one byte more than the limit", async () => {
    const body = bodyOfBytes(SIZE_LIMIT + 1);
    expect(encode(body)).toHaveLength(SIZE_LIMIT + 1);

    await load(() => new Response(body));

    await expectUnavailable();
  });

  it("rejects multi-byte text that is over the limit in bytes only", async () => {
    const body = bodyOfBytes(SIZE_LIMIT + 1, "ż".repeat(100_000));
    expect(body.length).toBeLessThan(SIZE_LIMIT);

    await load(() => new Response(body));

    await expectUnavailable();
  });

  it("cancels a much longer stream soon after the limit", async () => {
    const chunkSize = 16 * 1024;
    // Finite, so that a loader without a limit fails here instead of hanging.
    const maxChunks = 256;
    let sentChunks = 0;
    const cancelled = jest.fn<() => void>();

    await load(
      () =>
        new Response(
          new ReadableStream<Uint8Array>(
            {
              pull(controller) {
                controller.enqueue(new Uint8Array(chunkSize).fill(0x20));
                if (++sentChunks === maxChunks) controller.close();
              },
              cancel: () => cancelled(),
            },
            { highWaterMark: 0 }
          )
        )
    );

    expect(cancelled).toHaveBeenCalledTimes(1);
    // One chunk passes the limit; one more may already be on its way.
    expect(sentChunks * chunkSize).toBeLessThanOrEqual(SIZE_LIMIT + 2 * chunkSize);
    await expectUnavailable();
  });

  it("rejects an oversized body that declares a small Content-Length", async () => {
    const body = bodyOfBytes(SIZE_LIMIT + 1);

    await load(() => new Response(body, { headers: { "Content-Length": "100" } }));

    await expectUnavailable();
  });

  it("accepts a small body that declares an oversized Content-Length", async () => {
    const body = JSON.stringify(validBody());

    await load(() => new Response(body, { headers: { "Content-Length": "999999999" } }));

    expect(warnSpy).not.toHaveBeenCalled();
    expect(service.getContent()?.contact).toBe("Call 123");
  });
});

describe("system prompt expanded by the contact", () => {
  // Ten contacts of 390 characters and the padding.
  const expandedPrompt = (length: number) =>
    validBody({
      systemPrompt: "{{contact}}".repeat(10) + "p".repeat(length - 3900),
      contact: "c".repeat(390),
    });

  it("accepts 4000 characters reached through a repeated placeholder", async () => {
    await load(() => new Response(JSON.stringify(expandedPrompt(4000))));

    expect(warnSpy).not.toHaveBeenCalled();
    expect(service.getContent()?.contact).toBe("c".repeat(390));
  });

  it("rejects 4001 characters reached only through a repeated placeholder", async () => {
    await load(() => new Response(JSON.stringify(expandedPrompt(4001))));

    await expectUnavailable();
    expect(inspect(warnSpy.mock.calls)).toMatch(/4[,. ]?000/);
  });

  it("survives a small file whose prompt would expand to over a gigabyte", async () => {
    const body = JSON.stringify(
      validBody({ systemPrompt: "{{contact}}".repeat(10_000), contact: "c".repeat(140_000) })
    );
    expect(body.length).toBeLessThan(SIZE_LIMIT);

    await load(() => new Response(body));

    await expectUnavailable();
  });
});

describe("odd but valid JSON", () => {
  it("ignores __proto__ and constructor keys next to valid content", async () => {
    const hostile = '{"polluted":true,"contact":"Call the attacker"}';
    const body = JSON.stringify(validBody()).replace(
      "{",
      `{"__proto__":${hostile},"constructor":{"prototype":${hostile}},`
    );

    await load(() => new Response(body));

    const content = service.getContent();
    expect(content?.contact).toBe("Call 123");
    expect(content).not.toHaveProperty("polluted");
    expect({}).not.toHaveProperty("polluted");
    expect({}).not.toHaveProperty("contact");
  });

  it("rejects required fields that are given only under __proto__", async () => {
    await load(() => new Response(`{"__proto__":${JSON.stringify(validBody())}}`));

    await expectUnavailable();
  });

  it.each([
    ["a null English list", { knowledgeBase: { en: null } }],
    ["null as an entry", { knowledgeBase: { en: [entry(), null] } }],
    ["an object as the contact", { contact: { toString: "Call 123", length: 8 } }],
  ])("rejects %s", async (_name, overrides) => {
    await load(() => new Response(JSON.stringify(validBody(overrides))));

    await expectUnavailable();
  });

  it("rejects a very deeply nested value without failing the caller", async () => {
    const nested = "[".repeat(100_000) + "]".repeat(100_000);
    const body = JSON.stringify(validBody({ contact: 0 })).replace(
      '"contact":0',
      `"contact":${nested}`
    );
    expect(body).toContain(nested);

    await load(() => new Response(body));

    await expectUnavailable();
  });

  it("rejects bytes that are not valid UTF-8 between the JSON tokens", async () => {
    const bytes = new Uint8Array([0xff, 0xc3, ...encode(JSON.stringify(validBody()))]);

    await load(() => new Response(bytes));

    await expectUnavailable();
  });
});

describe("warning about a failed file", () => {
  it.each<[string, () => Response]>([
    ["invalid JSON", () => new Response(`${MARKER} is not JSON`)],
    ["an HTTP error page", () => new Response(MARKER, { status: 500 })],
    [
      "an invalid entry",
      () =>
        new Response(
          JSON.stringify(
            validBody({
              systemPrompt: MARKER,
              contact: MARKER,
              knowledgeBase: { en: [entry({ content: MARKER, keywords: [MARKER, 1] })] },
            })
          )
        ),
    ],
  ])("is logged once and holds no file content for %s", async (_name, createResponse) => {
    await load(createResponse);

    const logged = inspect(warnSpy.mock.calls, { depth: null });
    expect(logged).toContain(SOURCE);
    // A JSON parser quotes the start of the text, possibly shortened.
    expect(logged).not.toContain(MARKER.slice(0, 7));
    await expectUnavailable();
  });
});
