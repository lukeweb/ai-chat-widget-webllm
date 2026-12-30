import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import type { Content } from "../../src/services/content";

jest.mock("../../src/services/content", () => ({ contentReady: jest.fn() }));
jest.mock("../../src/services/retriever", () => ({ retrieve: jest.fn() }));
jest.mock("@mlc-ai/web-llm", () => ({ CreateWebWorkerMLCEngine: jest.fn() }));

type Chunk = { choices: Array<{ delta?: { content?: string }; finish_reason?: string }> };
type Request = { messages: Array<{ role: string; content: string }>; stream: true; temperature: number; max_tokens: number };
type Engine = {
  chat: { completions: { create: jest.Mock<(request: Request) => Promise<AsyncIterable<Chunk>>> } };
  interruptGenerate: jest.Mock<() => void>;
  unload: jest.Mock<() => Promise<void>>;
};
type Creator = (worker: Worker, modelId: string, options: { initProgressCallback: (progress: { progress: number; text: string }) => void }) => Promise<Engine>;

const makeEngine = (): Engine => ({
  chat: { completions: { create: jest.fn<(request: Request) => Promise<AsyncIterable<Chunk>>>() } },
  interruptGenerate: jest.fn<() => void>(),
  unload: jest.fn<() => Promise<void>>().mockResolvedValue(undefined),
});
const chunks = async function* (...values: Chunk[]): AsyncGenerator<Chunk> {
  yield* values;
};
const bounded = async <T>(promise: Promise<T>): Promise<T> => Promise.race([
  promise,
  new Promise<T>((_, reject) => setTimeout(() => reject(new Error("bounded wait expired")), 100)),
]);
const flush = () => new Promise<void>((resolve) => setImmediate(resolve));

describe("aiEngine failure handling", () => {
  let api: typeof import("../../src/services/aiEngine");
  let createEngine: jest.Mock<Creator>;
  let retrieve: jest.Mock<(content: string, previousContent?: string) => Promise<string>>;
  let contentReady: jest.Mock<() => Promise<Content | null>>;
  let workers: typeof import("../mocks/workerMock").default;

  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
    createEngine = (jest.requireMock("@mlc-ai/web-llm") as { CreateWebWorkerMLCEngine: jest.Mock<Creator> }).CreateWebWorkerMLCEngine;
    retrieve = (jest.requireMock("../../src/services/retriever") as { retrieve: jest.Mock<(content: string, previousContent?: string) => Promise<string>> }).retrieve;
    contentReady = (jest.requireMock("../../src/services/content") as { contentReady: jest.Mock<() => Promise<Content | null>> }).contentReady;
    retrieve.mockResolvedValue("context");
    contentReady.mockResolvedValue({ systemPrompt: "test", contact: "", knowledgeBase: { en: [] } });
    workers = jest.requireActual<typeof import("../mocks/workerMock")>("../mocks/workerMock").default;
    workers.instances.length = 0;
    Object.defineProperty(globalThis, "window", { value: {}, configurable: true });
    Object.defineProperty(globalThis, "navigator", { value: { gpu: { requestAdapter: jest.fn<() => Promise<unknown>>().mockResolvedValue({}) } }, configurable: true });
    api = jest.requireActual<typeof import("../../src/services/aiEngine")>("../../src/services/aiEngine");
  });

  afterEach(() => {
    delete (globalThis as { window?: Window }).window;
    delete (globalThis as { navigator?: Navigator }).navigator;
  });

  const start = async (engine = makeEngine()) => {
    createEngine.mockResolvedValueOnce(engine);
    await api.startEngine();
    return engine;
  };

  it("[M1 / Unrecognised failure] gives one unknown reason to an unrecognised load rejection", async () => {
    createEngine.mockRejectedValueOnce("strange failure");
    await expect(api.startEngine()).rejects.toBe("strange failure");
    expect(api.modelStatus.value).toMatchObject({ state: "error", reason: "unknown" });
  });

  it("[M1 / Download fails] classifies a plain fetch rejection as network", async () => {
    createEngine.mockRejectedValueOnce("TypeError: Failed to fetch");
    await expect(api.startEngine()).rejects.toBe("TypeError: Failed to fetch");
    expect(api.modelStatus.value).toMatchObject({ state: "error", reason: "network" });
  });

  it("[M1 / Browser storage is full] classifies a quota rejection as storage", async () => {
    createEngine.mockRejectedValueOnce("QuotaExceededError: storage quota exceeded");
    await expect(api.startEngine()).rejects.toBe("QuotaExceededError: storage quota exceeded");
    expect(api.modelStatus.value).toMatchObject({ state: "error", reason: "storage" });
  });

  it("[M1 / GPU fails] classifies an allocation rejection as gpu", async () => {
    createEngine.mockRejectedValueOnce("GPUOutOfMemoryError: could not allocate memory");
    await expect(api.startEngine()).rejects.toBe("GPUOutOfMemoryError: could not allocate memory");
    expect(api.modelStatus.value).toMatchObject({ state: "error", reason: "gpu" });
  });

  it("[M1 / Device cannot run the model] classifies a missing adapter as unsupported", async () => {
    Object.defineProperty(globalThis, "navigator", { value: { gpu: { requestAdapter: jest.fn<() => Promise<unknown>>().mockResolvedValue(null) } }, configurable: true });
    await expect(api.startEngine()).rejects.toThrow("WebGPU is unavailable");
    expect(api.modelStatus.value).toMatchObject({ state: "error", reason: "unsupported" });
  });

  it("[B6 / Worker script never answers] rejects, terminates and retries after a worker error without a message", async () => {
    createEngine.mockReturnValue(new Promise<Engine>(() => {}));
    const pending = api.startEngine();
    await flush();
    workers.instances[0]!.fireError();
    await expect(bounded(pending)).rejects.toThrow();
    expect(workers.instances[0]!.terminated).toBe(true);
    createEngine.mockResolvedValueOnce(makeEngine());
    await expect(api.startEngine()).resolves.toBeUndefined();
    expect(api.modelStatus.value).toEqual({ state: "ready" });
  });

  it("[B6 / Unreadable worker message] rejects, terminates and retries after messageerror", async () => {
    createEngine.mockReturnValue(new Promise<Engine>(() => {}));
    const pending = api.startEngine();
    await flush();
    workers.instances[0]!.fireMessageError();
    await expect(bounded(pending)).rejects.toThrow();
    expect(workers.instances[0]!.terminated).toBe(true);
    createEngine.mockResolvedValueOnce(makeEngine());
    await expect(api.startEngine()).resolves.toBeUndefined();
  });

  it("[B7 / Destroyed while the model loads] settles destroy during a never-ending load and starts with one new worker", async () => {
    createEngine.mockReturnValue(new Promise<Engine>(() => {}));
    const pending = api.startEngine();
    await flush();
    const oldWorker = workers.instances[0]!;
    await api.destroyEngine();
    expect(oldWorker.terminated).toBe(true);
    await expect(bounded(pending)).rejects.toThrow();
    createEngine.mockResolvedValueOnce(makeEngine());
    await api.startEngine();
    expect(workers.instances).toHaveLength(2);
    expect(api.modelStatus.value).toEqual({ state: "ready" });
  });

  it("[B7 / Restart after destruction during loading] ignores late progress and errors from the old worker", async () => {
    let progress!: (value: { progress: number; text: string }) => void;
    createEngine.mockImplementation((_worker, _model, options) => {
      progress = options.initProgressCallback;
      return new Promise<Engine>(() => {});
    });
    const pending = api.startEngine();
    await flush();
    const oldWorker = workers.instances[0]!;
    await api.destroyEngine();
    await expect(bounded(pending)).rejects.toThrow();
    createEngine.mockResolvedValueOnce(makeEngine());
    await api.startEngine();
    oldWorker.fireError("late worker failure");
    progress({ progress: 0.9, text: "late progress" });
    expect(api.modelStatus.value).toEqual({ state: "ready" });
  });

  it("[B4 / Stop before content is ready] settles with empty aborted text and does not call the model", async () => {
    const engine = await start();
    contentReady.mockReturnValue(new Promise<Content | null>(() => {}));
    const pending = api.sendMessage("question", jest.fn());
    api.abort();
    await expect(bounded(pending)).resolves.toEqual({ text: "", truncated: false, aborted: true });
    expect(api.isGenerating.value).toBe(false);
    expect(engine.chat.completions.create).not.toHaveBeenCalled();
  });

  it("[B4 / New chat while content is loading] settles the message and clears history without waiting for content", async () => {
    const engine = await start();
    contentReady.mockReturnValue(new Promise<Content | null>(() => {}));
    const pending = api.sendMessage("question", jest.fn());
    await bounded(api.startNewChat());
    await expect(bounded(pending)).resolves.toMatchObject({ aborted: true });
    expect(api.isGenerating.value).toBe(false);
    expect(engine.chat.completions.create).not.toHaveBeenCalled();
  });

  it("[B8 / Destroyed while a reply is streaming] aborts a pending stream step and leaves history empty after restart", async () => {
    const engine = await start();
    engine.chat.completions.create.mockResolvedValue({ [Symbol.asyncIterator]: () => ({ next: () => new Promise<IteratorResult<Chunk>>(() => {}) }) });
    const pending = api.sendMessage("unfinished", jest.fn());
    await flush();
    await flush();
    await api.destroyEngine();
    await expect(bounded(pending)).resolves.toMatchObject({ aborted: true });
    expect(api.isGenerating.value).toBe(false);
    expect(api.modelStatus.value).toEqual({ state: "cancelled" });
    const retry = makeEngine();
    await start(retry);
    retry.chat.completions.create.mockResolvedValue(chunks({ choices: [{ delta: { content: "fresh" } }] }));
    await api.sendMessage("new question", jest.fn());
    expect(retry.chat.completions.create.mock.calls[0]![0].messages.map(({ role }) => role)).toEqual(["system", "user"]);
  });

  it("[B9 / GPU device lost while idle] changes ready to a gpu error without a message", async () => {
    await start();
    workers.instances[0]!.fireError("Uncaught Error: WebGPU device was lost: destroyed");
    expect(api.modelStatus.value).toMatchObject({ state: "error", reason: "gpu" });
    expect(workers.instances[0]!.terminated).toBe(true);
  });

  it("[B9 / GPU device lost during loading] classifies a worker loss as gpu", async () => {
    createEngine.mockReturnValue(new Promise<Engine>(() => {}));
    const pending = api.startEngine();
    await flush();
    workers.instances[0]!.fireError("Uncaught Error: WebGPU device was lost: destroyed");
    await expect(bounded(pending)).rejects.toThrow();
    expect(api.modelStatus.value).toMatchObject({ state: "error", reason: "gpu" });
  });

  it("[B9 / Worker fails during a reply] rejects a reply whose next stream step never settles", async () => {
    const engine = await start();
    engine.chat.completions.create.mockResolvedValue({ [Symbol.asyncIterator]: () => ({ next: () => new Promise<IteratorResult<Chunk>>(() => {}) }) });
    const pending = api.sendMessage("question", jest.fn());
    await flush();
    await flush();
    workers.instances[0]!.fireError("worker crashed");
    await expect(bounded(pending)).rejects.toThrow("worker crashed");
    expect(api.isGenerating.value).toBe(false);
    expect(api.modelStatus.value).toMatchObject({ state: "error", reason: "unknown" });
  });

  it("[B9 / Model request fails] fails the loaded engine and terminates its worker", async () => {
    const engine = await start();
    engine.chat.completions.create.mockRejectedValueOnce(new Error("request broke"));
    await expect(api.sendMessage("question", jest.fn())).rejects.toThrow("request broke");
    expect(api.modelStatus.value).toMatchObject({ state: "error", reason: "unknown" });
    expect(workers.instances[0]!.terminated).toBe(true);
  });

  it("[B5 / Model after an overflow] keeps ready status after overflow and accepts a message in a new chat", async () => {
    const engine = await start();
    engine.chat.completions.create.mockRejectedValueOnce("ContextWindowSizeExceededError: context window size exceeded");
    await expect(api.sendMessage("too much", jest.fn())).rejects.toMatchObject({ name: "ContextOverflowError" });
    expect(api.modelStatus.value).toEqual({ state: "ready" });
    await api.startNewChat();
    engine.chat.completions.create.mockResolvedValueOnce(chunks({ choices: [{ delta: { content: "ok" } }] }));
    await expect(api.sendMessage("again", jest.fn())).resolves.toMatchObject({ text: "ok" });
  });

  it("[B9 / Retrieval failure] keeps ready status and releases generation for a retry", async () => {
    const engine = await start();
    retrieve.mockRejectedValueOnce(new Error("retrieval failed"));
    await expect(api.sendMessage("question", jest.fn())).rejects.toThrow("retrieval failed");
    expect(api.modelStatus.value).toEqual({ state: "ready" });
    engine.chat.completions.create.mockResolvedValueOnce(chunks({ choices: [{ delta: { content: "answer" } }] }));
    await expect(api.sendMessage("retry", jest.fn())).resolves.toMatchObject({ text: "answer" });
  });

  it("[B9 / Restart after a failure] sends earlier completed exchanges after retry", async () => {
    const failed = await start();
    failed.chat.completions.create.mockResolvedValueOnce(chunks({ choices: [{ delta: { content: "first answer" } }] }));
    await api.sendMessage("first question", jest.fn());
    failed.chat.completions.create.mockRejectedValueOnce(new Error("engine failed"));
    await expect(api.sendMessage("failed question", jest.fn())).rejects.toThrow();
    const recovered = makeEngine();
    createEngine.mockResolvedValueOnce(recovered);
    await api.startEngine();
    expect(createEngine).toHaveBeenCalledTimes(2);
    recovered.chat.completions.create.mockResolvedValueOnce(chunks({ choices: [{ delta: { content: "second answer" } }] }));
    await api.sendMessage("second question", jest.fn());
    expect(recovered.chat.completions.create.mock.calls[0]![0].messages.map(({ role, content }) => [role, content])).toEqual([
      ["system", expect.any(String)], ["user", "first question"], ["assistant", "first answer"],
      ["user", expect.stringContaining("second question")],
    ]);
  });

  it("[B12 / Stop while the model request is pending] settles and closes a stream that arrives later", async () => {
    const engine = await start();
    let resolveRequest!: (stream: AsyncIterable<Chunk>) => void;
    let closed = false;
    engine.chat.completions.create.mockReturnValue(new Promise((resolve) => { resolveRequest = resolve; }));
    const lateStream: AsyncIterable<Chunk> = { [Symbol.asyncIterator]: () => ({ next: () => new Promise<IteratorResult<Chunk>>(() => {}), return: async () => { closed = true; return { done: true, value: undefined }; } }) };
    const pending = api.sendMessage("question", jest.fn());
    await flush();
    api.abort();
    await expect(bounded(pending)).resolves.toMatchObject({ text: "", aborted: true });
    resolveRequest(lateStream);
    await flush();
    expect(closed).toBe(true);
    expect(api.isGenerating.value).toBe(false);
  });

  it("[B12 / Stop after partial text] returns and preserves the partial exchange in history", async () => {
    const engine = await start();
    let release!: () => void;
    engine.chat.completions.create.mockResolvedValue({ [Symbol.asyncIterator]: () => {
      let step = 0;
      return { next: async () => {
        if (step++ === 0) return { done: false, value: { choices: [{ delta: { content: "partial" } }] } };
        await new Promise<void>((resolve) => { release = resolve; });
        return { done: true, value: undefined };
      }, return: async () => ({ done: true, value: undefined }) };
    } });
    const pending = api.sendMessage("question", jest.fn());
    await flush();
    await flush();
    api.abort();
    await expect(bounded(pending)).resolves.toEqual({ text: "partial", truncated: false, aborted: true });
    const next = engine;
    next.chat.completions.create.mockResolvedValueOnce(chunks({ choices: [{}] }));
    await api.sendMessage("follow-up", jest.fn());
    expect(next.chat.completions.create.mock.calls[1]![0].messages).toEqual(expect.arrayContaining([
      { role: "user", content: "question" }, { role: "assistant", content: "partial" },
    ]));
    release?.();
  });

  it("[B12 / Stop just before the first chunk] does not deliver late text", async () => {
    const engine = await start();
    let release!: () => void;
    engine.chat.completions.create.mockResolvedValue({ [Symbol.asyncIterator]: () => ({ next: () => new Promise<IteratorResult<Chunk>>((resolve) => { release = () => resolve({ done: false, value: { choices: [{ delta: { content: "late" } }] } }); }), return: async () => ({ done: true, value: undefined }) }) });
    const onToken = jest.fn();
    const pending = api.sendMessage("question", onToken);
    await flush();
    await flush();
    api.abort();
    await expect(bounded(pending)).resolves.toEqual({ text: "", truncated: false, aborted: true });
    release?.();
    await flush();
    expect(onToken).not.toHaveBeenCalled();
  });

  it("[B12 / Message after a stop] accepts the next message without stopped reply text", async () => {
    const engine = await start();
    let release!: () => void;
    engine.chat.completions.create.mockResolvedValueOnce({ [Symbol.asyncIterator]: () => ({ next: () => new Promise<IteratorResult<Chunk>>((resolve) => { release = () => resolve({ done: false, value: { choices: [{ delta: { content: "late stopped text" } }] } }); }), return: async () => ({ done: true, value: undefined }) }) });
    const pending = api.sendMessage("stopped question", jest.fn());
    await flush();
    await flush();
    api.abort();
    await expect(bounded(pending)).resolves.toMatchObject({ aborted: true });
    engine.chat.completions.create.mockResolvedValueOnce(chunks({ choices: [{ delta: { content: "fresh" } }] }));
    await expect(api.sendMessage("next question", jest.fn())).resolves.toMatchObject({ text: "fresh" });
    expect(engine.chat.completions.create.mock.calls[1]![0].messages.map(({ content }) => content).join(" ")).not.toContain("late stopped text");
    release?.();
  });

  it("[B12 / Stop when the reply has just finished] returns the finished text once as aborted", async () => {
    const engine = await start();
    let release!: () => void;
    engine.chat.completions.create.mockResolvedValue({ [Symbol.asyncIterator]: () => ({ next: () => new Promise<IteratorResult<Chunk>>((resolve) => { release = () => resolve({ done: false, value: { choices: [{ delta: { content: "done" }, finish_reason: "stop" }] } }); }), return: async () => ({ done: true, value: undefined }) }) });
    const pending = api.sendMessage("question", jest.fn());
    await flush();
    await flush();
    release();
    api.abort();
    await expect(bounded(pending)).resolves.toMatchObject({ text: "done", aborted: true });
  });
});
