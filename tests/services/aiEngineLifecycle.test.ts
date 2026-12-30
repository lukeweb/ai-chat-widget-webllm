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
const stream = async function* (...chunks: Chunk[]): AsyncGenerator<Chunk> { yield* chunks; };
const flush = () => new Promise<void>((resolve) => setImmediate(resolve));
const bounded = <T>(promise: Promise<T>): Promise<T> => Promise.race([
  promise,
  new Promise<T>((_, reject) => setTimeout(() => reject(new Error("bounded wait expired")), 100)),
]);

describe("aiEngine lifecycle from public API", () => {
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

  const start = async (engine = makeEngine()): Promise<Engine> => {
    createEngine.mockResolvedValueOnce(engine);
    await api.startEngine();
    return engine;
  };

  it("[ME-CANCEL / Destroy while adapter check is pending] settles start and leaves cancelled status", async () => {
    Object.defineProperty(globalThis, "navigator", { value: { gpu: { requestAdapter: jest.fn<() => Promise<unknown>>(() => new Promise(() => {})) } }, configurable: true });
    const pending = api.startEngine();
    await api.destroyEngine();
    await expect(bounded(pending)).rejects.toThrow("Model initialization was cancelled");
    expect(api.modelStatus.value).toEqual({ state: "cancelled" });
    expect(workers.instances).toHaveLength(0);
  });

  it("[ME-DESTROY / Destroy during retrieval] aborts without model call and prevents late retrieval from changing history", async () => {
    const engine = await start();
    let finishRetrieval!: (value: string) => void;
    retrieve.mockReturnValueOnce(new Promise<string>((resolve) => { finishRetrieval = resolve; }));
    const onToken = jest.fn();
    const pending = api.sendMessage("private old question", onToken);
    await flush();
    expect(api.isGenerating.value).toBe(true);
    await api.destroyEngine();
    await expect(bounded(pending)).resolves.toEqual({ text: "", truncated: false, aborted: true });
    finishRetrieval("late private context");
    await flush();
    expect(engine.chat.completions.create).not.toHaveBeenCalled();
    expect(onToken).not.toHaveBeenCalled();
    expect(api.isGenerating.value).toBe(false);
    expect(api.modelStatus.value).toEqual({ state: "cancelled" });
  });

  it("[ME-NEW-CHAT / Retrieval from previous chat cannot reach next request] clears history after aborting retrieval", async () => {
    const engine = await start();
    engine.chat.completions.create.mockResolvedValueOnce(stream({ choices: [{ delta: { content: "old answer" } }] }));
    await api.sendMessage("old question", jest.fn());
    let finishRetrieval!: (value: string) => void;
    retrieve.mockReturnValueOnce(new Promise<string>((resolve) => { finishRetrieval = resolve; }));
    const pending = api.sendMessage("discarded question", jest.fn());
    await flush();
    await bounded(api.startNewChat());
    await expect(bounded(pending)).resolves.toMatchObject({ aborted: true });
    finishRetrieval("stale context");
    engine.chat.completions.create.mockResolvedValueOnce(stream({ choices: [{ delta: { content: "new answer" } }] }));
    await api.sendMessage("new question", jest.fn());
    const roles = engine.chat.completions.create.mock.calls[1]![0].messages.map(({ role }) => role);
    expect(roles).toEqual(["system", "user"]);
    expect(engine.chat.completions.create.mock.calls[1]![0].messages[1]!.content).toContain("new question");
  });

  it("[ME-STOP / Model request resolves after stop] closes late stream and keeps generation released", async () => {
    const engine = await start();
    let resolveRequest!: (value: AsyncIterable<Chunk>) => void;
    let returned = false;
    engine.chat.completions.create.mockReturnValueOnce(new Promise<AsyncIterable<Chunk>>((resolve) => { resolveRequest = resolve; }));
    const pending = api.sendMessage("question", jest.fn());
    await flush();
    api.abort();
    await expect(bounded(pending)).resolves.toEqual({ text: "", truncated: false, aborted: true });
    resolveRequest({ [Symbol.asyncIterator]: () => ({ next: async () => ({ done: false, value: { choices: [{ delta: { content: "late secret" } }] } }), return: async () => { returned = true; return { done: true, value: undefined }; } }) });
    await flush();
    await flush();
    expect(returned).toBe(true);
    expect(api.isGenerating.value).toBe(false);
  });

  it("[SEC-ERROR / Raw model failure is never returned as reply text] rejects technical detail without delivering it to visitor callback", async () => {
    const engine = await start();
    const raw = "GPUOutOfMemoryError: out of memory; secret driver detail";
    engine.chat.completions.create.mockRejectedValueOnce(raw);
    const onToken = jest.fn();
    await expect(api.sendMessage("question", onToken)).rejects.toBe(raw);
    expect(onToken).not.toHaveBeenCalledWith(expect.stringContaining("secret driver detail"));
    expect(api.isGenerating.value).toBe(false);
    expect(api.modelStatus.value).toMatchObject({ state: "error", reason: "gpu" });
  });
});
