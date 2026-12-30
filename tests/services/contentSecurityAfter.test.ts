import { inspect } from "node:util";
import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import type { MLCEngineInterface } from "@mlc-ai/web-llm";
import * as webLlm from "@mlc-ai/web-llm";
import {
  ContentUnavailableError,
  destroyEngine,
  modelStatus,
  sendMessage,
  startEngine,
} from "../../src/services/aiEngine";
import {
  contentReady,
  contentStatus,
  getContent,
  loadContent,
  retryContent,
} from "../../src/services/content";

jest.mock("@mlc-ai/web-llm", () => ({ CreateWebWorkerMLCEngine: jest.fn() }));

const SIZE_LIMIT = 262144;
const TIMEOUT_MS = 10_000;
const SOURCE = "/content.json";
const MARKER = "PRIVATE-FILE-TEXT";

const encode = (text: string) => new TextEncoder().encode(text);
const fileWith = (overrides: Record<string, unknown> = {}): string =>
  JSON.stringify({
    systemPrompt: "Prompt {{contact}}",
    contact: "Call 123",
    knowledgeBase: { en: [{ title: "Tyres", content: "We sell tyres.", keywords: ["tyres"] }] },
    ...overrides,
  });

/** A response that sends the chunks and then stays open. */
const openResponse = (chunks: Uint8Array[], cancel?: () => Promise<void>): Response =>
  new Response(
    new ReadableStream<Uint8Array>({
      start: (controller) => chunks.forEach((chunk) => controller.enqueue(chunk)),
      cancel,
    })
  );

/** Like a browser's fetch to a server that never answers: only the signal ends it. */
const neverAnswers: typeof fetch = (_source, init) =>
  new Promise((_, reject) => {
    const signal = init!.signal!;
    signal.addEventListener("abort", () => reject(signal.reason), { once: true });
  });

const originalFetch = globalThis.fetch;
let fetchMock: jest.Mock<typeof fetch>;
let warnSpy: jest.SpiedFunction<typeof console.warn>;

/** Lets Node report rejections that nobody handled; Jest then fails the running test. */
const macrotask = () => new Promise<void>((resolve) => setImmediate(resolve));

const track = (load: Promise<void>) => {
  const state = { settled: false };
  void load.then(() => (state.settled = true));
  return state;
};

const expectOneWarning = (reason: string): void => {
  expect(warnSpy).toHaveBeenCalledTimes(1);
  expect(String(warnSpy.mock.calls[0]?.[0])).toContain(reason);
};

beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ["setImmediate", "nextTick", "queueMicrotask"] });
  fetchMock = jest.fn<typeof fetch>();
  globalThis.fetch = fetchMock;
  warnSpy = jest.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(async () => {
  await loadContent(undefined);
  await macrotask();
  globalThis.fetch = originalFetch;
  warnSpy.mockRestore();
  jest.useRealTimers();
});

describe("resources after a failed load", () => {
  it.each<[string, () => Promise<Response>]>([
    ["a network error", () => Promise.reject(new Error("offline"))],
    ["an HTTP error", async () => new Response("", { status: 503 })],
    ["invalid JSON", async () => new Response("{")],
    ["an oversized body", async () => openResponse([new Uint8Array(SIZE_LIMIT + 1)])],
  ])("[Load timeout] leaves no timer running after %s", async (_name, answer) => {
    fetchMock.mockImplementation(answer);

    await loadContent(SOURCE);

    expect(contentStatus.value).toBe("unavailable");
    expect(jest.getTimerCount()).toBe(0);
  });

  it("[Size limit] reports the size when cancelling the stream rejects", async () => {
    const cancel = jest.fn(() => Promise.reject(new Error("cancel failed")));
    fetchMock.mockResolvedValue(openResponse([new Uint8Array(SIZE_LIMIT + 1)], cancel));

    await loadContent(SOURCE);
    await macrotask();

    expect(cancel).toHaveBeenCalledTimes(1);
    expectOneWarning(String(SIZE_LIMIT));
  });

  it.each<[string, Uint8Array, number]>([
    ["the size limit", new Uint8Array(SIZE_LIMIT + 1), 0],
    ["the timeout", encode("{"), TIMEOUT_MS],
  ])(
    "[Unavailable content] can be retried after %s when cancelling never settles",
    async (_name, chunk, wait) => {
      const cancel = jest.fn(() => new Promise<void>(() => {}));
      fetchMock.mockResolvedValueOnce(openResponse([chunk], cancel));
      const load = track(loadContent(SOURCE));

      await jest.advanceTimersByTimeAsync(wait);
      await macrotask();

      expect(load.settled).toBe(true);
      expect(cancel).toHaveBeenCalledTimes(1);
      expect(contentStatus.value).toBe("unavailable");

      fetchMock.mockResolvedValueOnce(new Response(fileWith()));
      await retryContent();
      expect(getContent()?.contact).toBe("Call 123");
    }
  );
});

describe("hostile body delivery", () => {
  it("[Fallback on failure] rejects a connection that breaks after a complete JSON text", async () => {
    let pulls = 0;
    fetchMock.mockResolvedValue(
      new Response(
        new ReadableStream<Uint8Array>(
          {
            pull(controller) {
              if (pulls++ === 0) controller.enqueue(encode(fileWith()));
              else controller.error(new TypeError("connection lost"));
            },
          },
          { highWaterMark: 0 }
        )
      )
    );

    await loadContent(SOURCE);
    await macrotask();

    expect(getContent()).toBeNull();
    expectOneWarning("connection lost");
  });

  it("[Fallback on failure] rejects a body that ends inside a multi-byte character", async () => {
    // The first two of the four bytes of an emoji, after an otherwise valid file.
    const bytes = new Uint8Array([...encode(fileWith()), 0xf0, 0x9f]);
    fetchMock.mockResolvedValue(new Response(bytes));

    await loadContent(SOURCE);

    expect(getContent()).toBeNull();
    expectOneWarning("JSON");
  });

  it("[Load timeout] is not extended by a body that keeps trickling", async () => {
    let interval: ReturnType<typeof setInterval> | undefined;
    const cancel = jest.fn(() => clearInterval(interval));
    fetchMock.mockResolvedValue(
      new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            interval = setInterval(() => controller.enqueue(encode(" ")), 500);
          },
          cancel,
        })
      )
    );
    const load = track(loadContent(SOURCE));

    await jest.advanceTimersByTimeAsync(TIMEOUT_MS - 1);
    expect(load.settled).toBe(false);
    await jest.advanceTimersByTimeAsync(1);
    await macrotask();

    expect(load.settled).toBe(true);
    expect(cancel).toHaveBeenCalledTimes(1);
    expectOneWarning("timed out");
    expect(jest.getTimerCount()).toBe(0);
  });
});

describe("outdated loads", () => {
  it("[Load timeout] of an outdated load does not end or report the newer load", async () => {
    let answerNewer: (response: Response) => void = () => undefined;
    fetchMock.mockImplementationOnce(neverAnswers);
    fetchMock.mockReturnValueOnce(new Promise((resolve) => (answerNewer = resolve)));

    const outdated = track(loadContent("/old.json"));
    await jest.advanceTimersByTimeAsync(TIMEOUT_MS / 2);
    const newer = track(loadContent("/new.json"));
    await jest.advanceTimersByTimeAsync(TIMEOUT_MS / 2);

    expect(outdated.settled).toBe(true);
    expect(newer.settled).toBe(false);
    expect(contentStatus.value).toBe("loading");
    expect(fetchMock.mock.calls[1]?.[1]?.signal?.aborted).toBe(false);

    answerNewer(new Response(fileWith()));
    await expect(contentReady()).resolves.toMatchObject({ contact: "Call 123" });
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it("[Unavailable content] is not replaced by an outdated file that arrives late", async () => {
    let answerOutdated: (response: Response) => void = () => undefined;
    fetchMock.mockReturnValueOnce(new Promise((resolve) => (answerOutdated = resolve)));
    fetchMock.mockRejectedValueOnce(new Error("offline"));

    const outdated = loadContent("/old.json");
    await loadContent("/new.json");
    answerOutdated(new Response(fileWith()));
    await outdated;

    expect(getContent()).toBeNull();
    expect(contentStatus.value).toBe("unavailable");
    expectOneWarning("/new.json");
  });
});

describe("repeated Retry", () => {
  it("[Repeated requests] sends one request per failure and does not move the timeout", async () => {
    fetchMock.mockRejectedValueOnce(new Error("offline"));
    await loadContent(SOURCE);
    fetchMock.mockImplementation(async () => openResponse([encode("{")]));

    for (const expectedRequests of [2, 3]) {
      // One hundred clicks, spread over the request and its stalled body.
      for (let click = 0; click < 100; click++) {
        void retryContent();
        await jest.advanceTimersByTimeAsync(99);
      }
      expect(fetchMock).toHaveBeenCalledTimes(expectedRequests);
      expect(contentStatus.value).toBe("retrying");

      await jest.advanceTimersByTimeAsync(100);
      await macrotask();
      expect(contentStatus.value).toBe("unavailable");
    }
  });
});

describe("leaks of file content", () => {
  it.each<[string, string]>([
    ["an overlong prompt", fileWith({ systemPrompt: MARKER.repeat(300), contact: MARKER })],
    ["an oversized body", fileWith({ contact: MARKER.repeat(20_000) })],
  ])("[Fallback on failure] warns without file content for %s", async (_name, file) => {
    fetchMock.mockResolvedValue(new Response(file));

    await loadContent(SOURCE);

    expectOneWarning(SOURCE);
    expect(inspect(warnSpy.mock.calls, { depth: null })).not.toContain(MARKER);
  });

  it("[Message sent without content] fails without source, reason or file content", async () => {
    const create = jest.fn();
    const engine = {
      chat: { completions: { create } },
      interruptGenerate: jest.fn(),
      unload: async () => undefined,
    };
    jest
      .mocked(webLlm.CreateWebWorkerMLCEngine)
      .mockResolvedValue(engine as unknown as Awaited<
        ReturnType<typeof webLlm.CreateWebWorkerMLCEngine>
      > & MLCEngineInterface);
    const errorSpy = jest.spyOn(console, "error").mockImplementation(() => undefined);
    const globals = globalThis as { window?: unknown; navigator?: unknown };
    const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
    globals.window = {};
    Object.defineProperty(globalThis, "navigator", {
      value: { gpu: { requestAdapter: async () => ({}) } },
      configurable: true,
    });

    try {
      await startEngine();
      fetchMock.mockResolvedValue(new Response(fileWith({ systemPrompt: MARKER.repeat(300) })));
      void loadContent(SOURCE);

      const error: unknown = await sendMessage("Question", jest.fn()).catch(
        (reason: unknown) => reason
      );

      expect(error).toBeInstanceOf(ContentUnavailableError);
      const { message, cause } = error as Error;
      expect(message).not.toMatch(/PRIVATE|content\.json|4000/);
      expect(cause).toBeUndefined();
      expect(create).not.toHaveBeenCalled();
      expect(errorSpy).not.toHaveBeenCalled();
      expect(modelStatus.value.state).toBe("ready");
    } finally {
      await destroyEngine();
      errorSpy.mockRestore();
      delete globals.window;
      if (originalNavigator) Object.defineProperty(globalThis, "navigator", originalNavigator);
      else delete globals.navigator;
    }
  });
});
