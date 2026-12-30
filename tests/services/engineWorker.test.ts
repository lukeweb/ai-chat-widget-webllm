import { afterEach, describe, expect, it, jest } from "@jest/globals";

const loadFactory = async (workerUrl: string) => {
  jest.resetModules();
  jest.doMock("../mocks/workerUrlMock", () => ({
    __esModule: true,
    default: workerUrl,
  }));
  return import("@/services/engineWorker");
};

describe("createEngineWorker", () => {
  const originalWorker = globalThis.Worker;
  const originalSelf = (globalThis as typeof globalThis & { self?: unknown }).self;

  afterEach(() => {
    jest.restoreAllMocks();
    jest.resetModules();
    if (originalWorker) globalThis.Worker = originalWorker;
    else Reflect.deleteProperty(globalThis, "Worker");
    if (originalSelf === undefined) Reflect.deleteProperty(globalThis, "self");
    else Object.defineProperty(globalThis, "self", { configurable: true, value: originalSelf });
  });

  const setPage = (href: string, origin: unknown, locationOrigin = new URL(href).origin) => {
    Object.defineProperty(globalThis, "self", {
      configurable: true,
      value: { location: { href, origin: locationOrigin }, origin },
    });
  };

  it("starts a same-origin worker from its file address without creating a blob", async () => {
    setPage("https://host.example/page", "https://host.example");
    const construct = jest.fn<(scriptURL: string | URL, options?: WorkerOptions) => Worker>(
      () => ({} as Worker)
    );
    globalThis.Worker = construct as unknown as typeof Worker;
    const createObjectURL = jest.spyOn(URL, "createObjectURL").mockReturnValue("blob:unused");

    (await loadFactory("https://host.example/assets/worker.js")).createEngineWorker();

    expect(construct).toHaveBeenCalledWith("https://host.example/assets/worker.js", {
      type: "module",
    });
    expect(createObjectURL).not.toHaveBeenCalled();
  });

  it("uses a blob with one static import when the worker file is cross-origin", async () => {
    setPage("https://host.example/page", "https://host.example");
    const construct = jest.fn<(scriptURL: string | URL, options?: WorkerOptions) => Worker>(
      () => ({} as Worker)
    );
    globalThis.Worker = construct as unknown as typeof Worker;
    const createObjectURL = jest.spyOn(URL, "createObjectURL").mockReturnValue("blob:wrapper");

    (await loadFactory("https://cdn.example/assets/worker.js")).createEngineWorker();

    expect(construct).toHaveBeenCalledWith("blob:wrapper", { type: "module" });
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    const blob = createObjectURL.mock.calls.at(0)?.[0] as Blob | undefined;
    expect(blob).toBeInstanceOf(Blob);
    expect(await blob?.text()).toMatch(
      /^import(?:\s+[^;]+?\s+from)?\s*["']https:\/\/cdn\.example\/assets\/worker\.js["'];?\s*$/
    );
  });

  it("treats a root-relative worker address as same-origin", async () => {
    setPage("https://host.example/nested/page", "https://host.example");
    const construct = jest.fn<(scriptURL: string | URL, options?: WorkerOptions) => Worker>(
      () => ({} as Worker)
    );
    globalThis.Worker = construct as unknown as typeof Worker;
    const createObjectURL = jest.spyOn(URL, "createObjectURL").mockReturnValue("blob:unused");

    (await loadFactory("/assets/worker.js")).createEngineWorker();

    expect(construct).toHaveBeenCalledWith("https://host.example/assets/worker.js", {
      type: "module",
    });
    expect(createObjectURL).not.toHaveBeenCalled();
  });

  it("starts directly when a page script has replaced self.origin", async () => {
    setPage("https://host.example/page", "not an origin");
    const construct = jest.fn<(scriptURL: string | URL, options?: WorkerOptions) => Worker>(
      () => ({} as Worker)
    );
    globalThis.Worker = construct as unknown as typeof Worker;
    const createObjectURL = jest.spyOn(URL, "createObjectURL").mockReturnValue("blob:unused");

    (await loadFactory("https://host.example/assets/worker.js")).createEngineWorker();

    expect(construct).toHaveBeenCalledWith("https://host.example/assets/worker.js", {
      type: "module",
    });
    expect(createObjectURL).not.toHaveBeenCalled();
  });

  it("uses a blob in a sandboxed frame even when location.origin matches the worker file", async () => {
    setPage("https://host.example/page", "null", "https://host.example");
    const construct = jest.fn<(scriptURL: string | URL, options?: WorkerOptions) => Worker>(
      () => ({} as Worker)
    );
    globalThis.Worker = construct as unknown as typeof Worker;
    const createObjectURL = jest.spyOn(URL, "createObjectURL").mockReturnValue("blob:wrapper");

    (await loadFactory("https://host.example/assets/worker.js")).createEngineWorker();

    expect(construct).toHaveBeenCalledWith("blob:wrapper", { type: "module" });
    expect(createObjectURL).toHaveBeenCalledTimes(1);
  });
});
