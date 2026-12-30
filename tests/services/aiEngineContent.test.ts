import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import type { Content } from "../../src/services/content";

jest.mock("../../src/services/content", () => ({
  contentReady: jest.fn(),
  getContent: jest.fn(),
}));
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
type ContentApi = typeof import("../../src/services/aiEngine") & { ContentUnavailableError?: new (...args: never[]) => Error };

const makeContent = (contact: string): Content => ({
  systemPrompt: `Prompt ${contact}`,
  contact,
  knowledgeBase: { en: [{ title: "Info", content: contact, keywords: ["info"] }] },
});
const stream = async function* (...chunks: Chunk[]): AsyncGenerator<Chunk> { yield* chunks; };

describe("engine content integration [general / regression]", () => {
  let api: ContentApi;
  let createEngine: jest.Mock<Creator>;
  let contentReady: jest.Mock<() => Promise<Content | null>>;
  let retrieve: jest.Mock<(question: string, previous?: string, knowledge?: Content["knowledgeBase"]) => Promise<string>>;

  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
    createEngine = (jest.requireMock("@mlc-ai/web-llm") as { CreateWebWorkerMLCEngine: jest.Mock<Creator> }).CreateWebWorkerMLCEngine;
    contentReady = (jest.requireMock("../../src/services/content") as { contentReady: jest.Mock<() => Promise<Content | null>> }).contentReady;
    retrieve = (jest.requireMock("../../src/services/retriever") as { retrieve: jest.Mock<(question: string, previous?: string, knowledge?: Content["knowledgeBase"]) => Promise<string>> }).retrieve;
    contentReady.mockResolvedValue(makeContent("current"));
    retrieve.mockResolvedValue("retrieved context");
    Object.defineProperty(globalThis, "window", { value: {}, configurable: true });
    Object.defineProperty(globalThis, "navigator", { value: { gpu: { requestAdapter: jest.fn<() => Promise<unknown>>().mockResolvedValue({}) } }, configurable: true });
    api = jest.requireActual<typeof import("../../src/services/aiEngine")>("../../src/services/aiEngine") as ContentApi;
  });

  afterEach(async () => {
    await api.destroyEngine();
    delete (globalThis as { window?: Window }).window;
    delete (globalThis as { navigator?: Navigator }).navigator;
  });

  const start = async () => {
    const engine: Engine = {
      chat: { completions: { create: jest.fn<(request: Request) => Promise<AsyncIterable<Chunk>>>() } },
      interruptGenerate: jest.fn<() => void>(),
      unload: jest.fn<() => Promise<void>>().mockResolvedValue(undefined),
    };
    createEngine.mockResolvedValue(engine);
    await api.startEngine();
    return engine;
  };

  it("[R8 / One content version per message] keeps the prompt and retrieval on the captured content", async () => {
    const engine = await start();
    let replaceContent!: () => void;
    retrieve.mockImplementationOnce(async (_question, _previous, knowledge) => {
      replaceContent = () => contentReady.mockResolvedValue(makeContent("later"));
      replaceContent();
      expect(knowledge).toEqual(makeContent("current").knowledgeBase);
      return "context from current";
    });
    engine.chat.completions.create.mockResolvedValue(stream({ choices: [{ delta: { content: "answer" }, finish_reason: "stop" }] }));

    await api.sendMessage("Question", jest.fn());

    expect(engine.chat.completions.create.mock.calls[0]?.[0].messages[0]?.content).toBe("Prompt current");
    expect(retrieve).toHaveBeenCalledWith("Question", undefined, makeContent("current").knowledgeBase);
  });

  it("[R9 / Content unavailable] throws its typed error before retrieval or model and leaves history unchanged", async () => {
    const engine = await start();
    contentReady.mockResolvedValue(null);
    const ErrorType = api.ContentUnavailableError;
    const send = api.sendMessage("Question", jest.fn());
    if (!ErrorType) {
      await expect(send).rejects.toThrow();
      expect(ErrorType).toBeDefined();
      return;
    }
    await expect(send).rejects.toBeInstanceOf(ErrorType);
    expect(retrieve).not.toHaveBeenCalled();
    expect(engine.chat.completions.create).not.toHaveBeenCalled();
    expect(api.isGenerating.value).toBe(false);

    contentReady.mockResolvedValue(makeContent("restored"));
    engine.chat.completions.create.mockResolvedValue(stream({ choices: [{ delta: { content: "ok" }, finish_reason: "stop" }] }));
    await api.sendMessage("Next", jest.fn());
    expect(engine.chat.completions.create.mock.calls[0]?.[0].messages).toHaveLength(2);
  });

  it("[R9 / Stop while waiting for content] resolves as aborted and skips retrieval and model", async () => {
    const engine = await start();
    contentReady.mockReturnValue(new Promise<Content | null>(() => {}));
    const send = api.sendMessage("Question", jest.fn());
    api.abort();
    await expect(send).resolves.toEqual({ text: "", truncated: false, aborted: true });
    expect(retrieve).not.toHaveBeenCalled();
    expect(engine.chat.completions.create).not.toHaveBeenCalled();
  });

  it("[R10 / Waiting load times out then retry succeeds] answers the later message with recovered content", async () => {
    const engine = await start();
    contentReady.mockRejectedValueOnce(new Error("load timed out"));
    await expect(api.sendMessage("First", jest.fn())).rejects.toThrow("load timed out");
    expect(engine.chat.completions.create).not.toHaveBeenCalled();
    contentReady.mockResolvedValue(makeContent("recovered"));
    engine.chat.completions.create.mockResolvedValue(stream({ choices: [{ delta: { content: "answer" }, finish_reason: "stop" }] }));
    await expect(api.sendMessage("Second", jest.fn())).resolves.toMatchObject({ text: "answer" });
    expect(engine.chat.completions.create.mock.calls[0]?.[0].messages[0]?.content).toBe("Prompt recovered");
  });

  it("[R11 / Content wait completes with null] does not fall back to built-in demo content", async () => {
    const engine = await start();
    contentReady.mockResolvedValue(null);
    await expect(api.sendMessage("Question", jest.fn())).rejects.toThrow();
    expect(retrieve).not.toHaveBeenCalled();
    expect(engine.chat.completions.create).not.toHaveBeenCalled();
  });
});
