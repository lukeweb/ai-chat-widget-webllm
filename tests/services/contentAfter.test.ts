import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import type { Content } from "../../src/services/content";

type ContentApi = typeof import("../../src/services/content") & {
  retryContent: () => Promise<void>;
  getContent: () => Content | null;
  contentReady: () => Promise<Content | null>;
};

const valid = (contact: string) => ({
  systemPrompt: `Prompt ${contact}`,
  contact,
  knowledgeBase: { en: [{ title: "Info", content: contact, keywords: ["info"] }] },
});
const response = (contact: string): Response =>
  new Response(JSON.stringify(valid(contact)), { status: 200 });
const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => (resolve = done));
  return { promise, resolve };
};

describe("runtime content state combinations [general / regression]", () => {
  let api: ContentApi;
  let fetchMock: jest.Mock<typeof fetch>;
  let warning: jest.SpiedFunction<typeof console.warn>;
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    jest.resetModules();
    api = jest.requireActual<typeof import("../../src/services/content")>("../../src/services/content") as ContentApi;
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

  it("[RC12 / A then B then A while pending] lets the last A request win", async () => {
    const firstA = deferred<Response>();
    const b = deferred<Response>();
    const lastA = deferred<Response>();
    fetchMock.mockReturnValueOnce(firstA.promise).mockReturnValueOnce(b.promise).mockReturnValueOnce(lastA.promise);

    const oldA = api.loadContent("/a.json");
    const pendingB = api.loadContent("/b.json");
    const currentA = api.loadContent("/a.json");
    expect(fetchMock).toHaveBeenCalledTimes(3);

    lastA.resolve(response("last A"));
    await currentA;
    b.resolve(response("old B"));
    firstA.resolve(response("first A"));
    await Promise.all([oldA, pendingB]);

    expect(api.getContent()?.contact).toBe("last A");
    expect(api.contentStatus.value).toBe("ready");
  });

  it("[RC13 / Source removed during load] keeps defaults after the old load succeeds", async () => {
    const request = deferred<Response>();
    fetchMock.mockReturnValue(request.promise);
    const loading = api.loadContent("/pending.json");
    await api.loadContent("  ");
    const defaultContact = api.getContent()?.contact;

    request.resolve(response("stale custom"));
    await loading;

    expect(api.getContent()?.contact).toBe(defaultContact);
    expect(api.contentStatus.value).toBe("ready");
  });

  it("[RC14 / Retry without a source] keeps defaults and makes no request", async () => {
    const before = api.getContent();

    await api.retryContent();

    expect(api.getContent()).toEqual(before);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("[RC15 / Retry during a load] waits on the existing request", async () => {
    const request = deferred<Response>();
    fetchMock.mockReturnValue(request.promise);
    const initial = api.loadContent("/same.json");
    const retry = api.retryContent();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    request.resolve(response("loaded once"));
    await Promise.all([initial, retry]);
    expect(api.getContent()?.contact).toBe("loaded once");
  });

  it("[RC16 / Retry after success] keeps the active content without another request", async () => {
    fetchMock.mockResolvedValue(response("active"));
    await api.loadContent("/same.json");
    const active = api.getContent();

    await api.retryContent();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(api.getContent()).toEqual(active);
  });

  it("[RC17 / Outdated load times out] does not replace newer content or report a stale warning", async () => {
    jest.useFakeTimers();
    fetchMock.mockImplementationOnce((_input, init) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true });
      })
    ).mockResolvedValueOnce(response("newer"));
    const oldLoad = api.loadContent("/slow.json");
    await api.loadContent("/newer.json");

    await jest.advanceTimersByTimeAsync(10_000);
    await oldLoad;

    expect(api.getContent()?.contact).toBe("newer");
    expect(api.contentStatus.value).toBe("ready");
    expect(warning).not.toHaveBeenCalled();
  });
});
