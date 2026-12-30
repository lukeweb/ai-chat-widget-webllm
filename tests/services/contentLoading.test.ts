import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import type { Content } from "../../src/services/content";

type LoadingApi = typeof import("../../src/services/content") & {
  contentStatus?: { readonly value: string };
  retryContent?: () => Promise<void>;
  getContent: () => Content | null;
  contentReady: () => Promise<Content | null>;
};

const valid = (contact: string) => ({
  systemPrompt: "Prompt {{contact}}",
  contact,
  knowledgeBase: { en: [{ title: "Info", content: contact, keywords: ["info"] }] },
});
const response = (body: unknown): Response => new Response(JSON.stringify(body), { status: 200 });
const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => (resolve = done));
  return { promise, resolve };
};

describe("runtime content loading [general / regression]", () => {
  let api: LoadingApi;
  let fetchMock: jest.Mock<typeof fetch>;
  let warning: jest.SpiedFunction<typeof console.warn>;
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    jest.resetModules();
    api = jest.requireActual<typeof import("../../src/services/content")>("../../src/services/content") as LoadingApi;
    fetchMock = jest.fn<typeof fetch>();
    globalThis.fetch = fetchMock;
    warning = jest.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  afterEach(async () => {
    jest.useRealTimers();
    await api.loadContent(undefined);
    globalThis.fetch = originalFetch;
    warning.mockRestore();
  });

  it("[R1 / No source] uses built-in content and reports ready", () => {
    expect(api.getContent()).not.toBeNull();
    expect(api.contentStatus?.value).toBe("ready");
  });

  it("[R1 / Configured source pending] hides built-in content and reports loading", async () => {
    const request = deferred<Response>();
    fetchMock.mockReturnValue(request.promise);
    const loading = api.loadContent("/configured.json");
    expect(api.getContent()).toBeNull();
    expect(api.contentStatus?.value).toBe("loading");
    request.resolve(response(valid("new")));
    await loading;
  });

  it("[R1 / Configured source fails without previous content] reports unavailable", async () => {
    fetchMock.mockRejectedValue(new Error("offline"));
    await api.loadContent("/missing.json");
    expect(api.getContent()).toBeNull();
    expect(api.contentStatus?.value).toBe("unavailable");
  });

  it("[R1 / Retry while unavailable] reports retrying and replaces content on success", async () => {
    fetchMock.mockRejectedValueOnce(new Error("offline"));
    await api.loadContent("/content.json");
    const request = deferred<Response>();
    fetchMock.mockReturnValueOnce(request.promise);
    const retry = api.retryContent?.();
    expect(api.contentStatus?.value).toBe("retrying");
    request.resolve(response(valid("recovered")));
    await retry;
    expect(api.getContent()?.contact).toBe("recovered");
    expect(api.contentStatus?.value).toBe("ready");
  });

  it("[R1 / Retry fails] remains unavailable and permits another retry", async () => {
    fetchMock.mockRejectedValue(new Error("offline"));
    await api.loadContent("/content.json");
    await api.retryContent?.();
    expect(api.contentStatus?.value).toBe("unavailable");
    fetchMock.mockResolvedValue(response(valid("again")));
    await api.retryContent?.();
    expect(api.getContent()?.contact).toBe("again");
  });

  it("[R1 / Last good content] retains it after a different source fails", async () => {
    fetchMock.mockResolvedValueOnce(response(valid("good")));
    await api.loadContent("/good.json");
    fetchMock.mockRejectedValueOnce(new Error("offline"));
    await api.loadContent("/other.json");
    expect(api.getContent()?.contact).toBe("good");
    expect(api.contentStatus?.value).toBe("ready");
    expect(warning).toHaveBeenCalledTimes(1);
  });

  it("[R1 / Source removed] restores built-ins and discards loaded content", async () => {
    fetchMock.mockResolvedValue(response(valid("custom")));
    await api.loadContent("/custom.json");
    await api.loadContent("   ");
    expect(api.getContent()?.contact).not.toBe("custom");
    expect(api.contentStatus?.value).toBe("ready");
    expect(warning).not.toHaveBeenCalled();
  });

  it("[R1 / Source removed then new source fails] does not revive discarded content", async () => {
    fetchMock.mockResolvedValueOnce(response(valid("discarded")));
    await api.loadContent("/custom.json");
    await api.loadContent(undefined);
    fetchMock.mockRejectedValueOnce(new Error("offline"));
    await api.loadContent("/broken.json");
    expect(api.getContent()).toBeNull();
    expect(api.contentStatus?.value).toBe("unavailable");
  });

  it("[R2 / Request never answers] times out, aborts, warns, and settles readiness", async () => {
    jest.useFakeTimers();
    let signal: AbortSignal | undefined;
    fetchMock.mockImplementation((_input, init) => {
      signal = init?.signal ?? undefined;
      return new Promise<Response>((_resolve, reject) => {
        if (signal?.aborted) reject(signal.reason);
        else signal?.addEventListener("abort", () => reject(signal?.reason), { once: true });
      });
    });
    const loading = api.loadContent("/stalled.json");
    const ready = api.contentReady();
    await jest.advanceTimersByTimeAsync(10_000);
    await loading;
    await expect(ready).resolves.toBeNull();
    expect(signal?.aborted).toBe(true);
    expect(warning).toHaveBeenCalledWith(expect.stringContaining("timed out"));
  });

  it("[R2 / Response body stalls] times out while reading the body", async () => {
    jest.useFakeTimers();
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
      start(controller) { controller.enqueue(new TextEncoder().encode("{")); },
      cancel() { cancelled = true; },
    });
    fetchMock.mockResolvedValue(new Response(body));
    const loading = api.loadContent("/body-stall.json");
    let settled = false;
    void loading.then(() => { settled = true; });
    await jest.advanceTimersByTimeAsync(10_000);
    await Promise.resolve();
    expect(settled).toBe(true);
    expect(api.getContent()).toBeNull();
    expect(cancelled).toBe(true);
    expect(warning).toHaveBeenCalledWith(expect.stringContaining("timed out"));
  });

  it("[R2 / Successful response] requests no-cache and clears the timeout", async () => {
    jest.useFakeTimers();
    fetchMock.mockResolvedValue(response(valid("fresh")));
    await api.loadContent("/content.json");
    expect(fetchMock).toHaveBeenCalledWith("/content.json", expect.objectContaining({ cache: "no-cache" }));
    expect(jest.getTimerCount()).toBe(0);
    expect(warning).not.toHaveBeenCalled();
  });

  it("[R3 / Same source while pending] shares one request and one result", async () => {
    const request = deferred<Response>();
    fetchMock.mockReturnValue(request.promise);
    const first = api.loadContent(" /same.json ");
    const second = api.loadContent("/same.json");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    request.resolve(response(valid("same")));
    await Promise.all([first, second]);
  });

  it("[R3 / Same successful source] does not fetch again", async () => {
    fetchMock.mockResolvedValue(response(valid("same")));
    await api.loadContent("/same.json");
    await api.loadContent("/same.json");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("[R3 / Same failed source] fetches again after failure", async () => {
    fetchMock.mockRejectedValueOnce(new Error("offline"));
    await api.loadContent("/same.json");
    fetchMock.mockResolvedValueOnce(response(valid("recovered")));
    await api.loadContent("/same.json");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(api.getContent()?.contact).toBe("recovered");
  });

  it("[R4 / Newer load starts during readiness wait] waits for it and returns its active content", async () => {
    const first = deferred<Response>();
    const second = deferred<Response>();
    fetchMock.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const firstLoad = api.loadContent("/first.json");
    const ready = api.contentReady();
    first.resolve(response(valid("first")));
    await Promise.resolve();
    const nextLoad = api.loadContent("/second.json");
    second.resolve(response(valid("second")));
    await Promise.all([firstLoad, nextLoad]);
    await expect(ready).resolves.toMatchObject({ contact: "second" });
  });

  it("[R4 / Load fails while waiting] resolves with null", async () => {
    fetchMock.mockRejectedValue(new Error("offline"));
    const loading = api.loadContent("/bad.json");
    await expect(api.contentReady()).resolves.toBeNull();
    await loading;
  });

  it("[R6 / Request uses another allowed origin] accepts a valid cross-origin response", async () => {
    fetchMock.mockResolvedValue(response(valid("cross origin")));
    await api.loadContent("https://content.example.test/widget.json");
    expect(api.getContent()?.contact).toBe("cross origin");
  });

  it("[R7 / Prompt at 4000 chars] accepts the expanded system prompt", async () => {
    const body = valid("c");
    body.systemPrompt = `${"x".repeat(3999)}{{contact}}`;
    fetchMock.mockResolvedValue(response(body));
    await api.loadContent("/limit.json");
    expect(api.getContent()?.contact).toBe("c");
    expect(warning).not.toHaveBeenCalled();
  });

  it("[R7 / Prompt over 4000 chars] rejects the whole file", async () => {
    fetchMock.mockResolvedValue(response({ ...valid("cc"), systemPrompt: `${"x".repeat(3999)}{{contact}}` }));
    await api.loadContent("/over-limit.json");
    expect(api.getContent()).toBeNull();
    expect(warning).toHaveBeenCalledWith(expect.stringContaining("4000"));
  });
});
