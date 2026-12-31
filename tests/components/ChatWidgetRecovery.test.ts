/**
 * @jest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { mount, type VueWrapper } from "@vue/test-utils";

jest.mock("@mlc-ai/web-llm", () => ({ CreateWebWorkerMLCEngine: jest.fn() }));
jest.mock("../../src/services/retriever", () => ({ retrieve: jest.fn<() => Promise<string>>().mockResolvedValue("") }));
jest.mock("../../src/services/content", () => ({
  contentReady: jest.fn(),
  contentStatus: { value: "ready" },
  retryContent: jest.fn(),
}));

import { CreateWebWorkerMLCEngine } from "@mlc-ai/web-llm";
import ChatWidget from "../../src/components/ChatWidget.ce.vue";
import * as engine from "../../src/services/aiEngine";
import { destroyChat } from "../../src/services/conversation";
import { retrieve } from "../../src/services/retriever";
import { contentReady } from "../../src/services/content";
import { MockWorker } from "../mocks/workerMock";

type Chunk = { choices: Array<{ delta?: { content?: string }; finish_reason?: string }> };
type EngineStub = {
  chat: { completions: { create: jest.Mock<(request: unknown) => Promise<AsyncIterable<Chunk>>> } };
  interruptGenerate: jest.Mock<() => void>;
  unload: jest.Mock<() => Promise<void>>;
};

const makeEngine = (): EngineStub => ({
  chat: { completions: { create: jest.fn<(request: unknown) => Promise<AsyncIterable<Chunk>>>() } },
  interruptGenerate: jest.fn<() => void>(),
  unload: jest.fn<() => Promise<void>>().mockResolvedValue(undefined),
});

const oneChunk = async function* (text: string): AsyncGenerator<Chunk> {
  yield { choices: [{ delta: { content: text } }] };
  yield { choices: [{ finish_reason: "stop" }] };
};

describe("ChatWidget with the real engine service", () => {
  let wrapper: VueWrapper;
  let workers: InstanceType<typeof MockWorker>[];
  let create: jest.Mock<(worker: Worker, modelId: string, options: { initProgressCallback: (progress: { progress: number; text: string }) => void }) => Promise<EngineStub>>;

  const setupGpu = () => {
    Object.defineProperty(navigator, "gpu", {
      configurable: true,
      value: { requestAdapter: jest.fn<() => Promise<object>>().mockResolvedValue({}) },
    });
  };
  const open = async () => wrapper.get(".launcher").trigger("click");
  const submit = async (text: string) => {
    await wrapper.get("textarea").setValue(text);
    await wrapper.get("textarea").trigger("keydown", { key: "Enter" });
  };
  const settle = async () => {
    for (let tick = 0; tick < 3; tick++) {
      await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
    }
    await wrapper.vm.$nextTick();
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    (retrieve as jest.Mock<() => Promise<string>>).mockResolvedValue("");
    jest.mocked(contentReady).mockResolvedValue({
      systemPrompt: "Test prompt",
      contact: "",
      knowledgeBase: { en: [] },
    });
    workers = [];
    setupGpu();
    const workerModule = jest.requireActual<typeof import("../mocks/workerMock")>("../mocks/workerMock");
    workerModule.MockWorker.instances.length = 0;
    workers = workerModule.MockWorker.instances;
    create = CreateWebWorkerMLCEngine as unknown as typeof create;
    create.mockReset();
    await destroyChat();
    wrapper = mount(ChatWidget, { attachTo: document.body });
  });

  afterEach(async () => {
    wrapper?.unmount();
    await destroyChat();
    delete (navigator as { gpu?: unknown }).gpu;
  });

  it("[Initialization failure / worker load failure then Retry] shows advice and recovers into a working chat", async () => {
    const firstLoad = new Promise<EngineStub>(() => {});
    const working = makeEngine();
    working.chat.completions.create.mockResolvedValue(oneChunk("Recovered answer"));
    create.mockReturnValueOnce(firstLoad).mockResolvedValueOnce(working);

    await open();
    await settle();
    workers[0]?.fireError();
    await settle();
    expect(wrapper.get(".model-status").text()).toContain("could not start or stopped working");
    expect(wrapper.get(".model-status").text()).not.toContain("worker failed to load");
    expect(workers[0]?.terminated).toBe(true);

    await wrapper.get(".retry").trigger("click");
    await settle();
    await submit("Question");
    await settle();
    expect(wrapper.get(".messages").text()).toContain("Recovered answer");
    expect(workers).toHaveLength(2);
  });

  it("[Loaded engine failure / GPU loss and Retry] preserves conversation history for the next request", async () => {
    const first = makeEngine();
    first.chat.completions.create.mockResolvedValue(oneChunk("Earlier answer"));
    const second = makeEngine();
    second.chat.completions.create.mockResolvedValue(oneChunk("Next answer"));
    create.mockResolvedValueOnce(first).mockResolvedValueOnce(second);

    await open();
    await settle();
    await submit("Earlier question");
    await settle();
    workers[0]?.fireError("Uncaught Error: WebGPU device was lost: test");
    await settle();
    expect(wrapper.get(".model-status").text()).toContain("graphics processor stopped responding");

    await wrapper.get(".retry").trigger("click");
    await settle();
    const bubbles = () => wrapper.findAll(".bubble").map((bubble) => bubble.text());
    const earlier = ["Hello! How can I help?", "Earlier question", "Earlier answer"];
    expect(bubbles()).toEqual(earlier);
    await submit("Follow up");
    await settle();
    const request = second.chat.completions.create.mock.calls[0]?.[0] as { messages: Array<{ content: string }> };
    expect(request.messages.map((message) => message.content)).toEqual([
      "Test prompt", "Earlier question", "Earlier answer",
      "KNOWLEDGE BASE:\n(no relevant information found)\n\nQUESTION:\nFollow up",
    ]);
    expect(bubbles()).toEqual([...earlier, "Follow up", "Next answer"]);
  });

  it("[Stopping a reply / before first text] removes the empty bubble and ignores a late chunk", async () => {
    const model = makeEngine();
    let release!: (stream: AsyncIterable<Chunk>) => void;
    model.chat.completions.create.mockReturnValue(new Promise((resolve) => { release = resolve; }));
    create.mockResolvedValue(model);
    await open();
    await settle();
    await submit("Question");
    await settle();
    await wrapper.get("button[aria-label='Stop generation']").trigger("click");
    await settle();
    release(oneChunk("late"));
    await settle();
    expect(wrapper.findAll(".bubble").map((bubble) => bubble.text())).toEqual([
      "Hello! How can I help?", "Question",
    ]);
    expect(engine.isGenerating.value).toBe(false);
  });

  it("[New chat / content never arrives] settles the send and clears the visible conversation", async () => {
    jest.mocked(contentReady).mockReturnValue(new Promise(() => {}));
    const model = makeEngine();
    create.mockResolvedValue(model);
    await open();
    await settle();
    await submit("Question");
    await settle();
    await wrapper.get("button[aria-label='New chat']").trigger("click");
    await settle();
    expect(wrapper.get(".messages").text()).toBe("Hello! How can I help?");
    expect(model.chat.completions.create).not.toHaveBeenCalled();
    expect(engine.isGenerating.value).toBe(false);
  });

  it("[Reply failure / worker dies after partial text] keeps partial text and shows recovery advice", async () => {
    const model = makeEngine();
    let continueStream!: () => void;
    model.chat.completions.create.mockResolvedValue({
      async *[Symbol.asyncIterator]() {
        yield { choices: [{ delta: { content: "Partial answer" } }] };
        await new Promise<void>((resolve) => { continueStream = resolve; });
        yield { choices: [{ delta: { content: " hidden" } }] };
      },
    });
    const second = makeEngine();
    second.chat.completions.create.mockResolvedValue(oneChunk("Next answer"));
    create.mockResolvedValueOnce(model).mockResolvedValueOnce(second);
    await open();
    await settle();
    await submit("Question");
    await settle();
    expect(wrapper.get(".messages").text()).toContain("Partial answer");
    workers[0]?.fireError("Uncaught Error: WebGPU device was lost: test");
    await settle();
    continueStream?.();
    await settle();
    const failedReply = "Partial answerThis reply is incomplete because an error occurred.";
    expect(wrapper.findAll(".bubble").at(-1)?.element.textContent).toBe(failedReply);
    expect(wrapper.get(".messages").text()).not.toContain("hidden");
    expect(wrapper.get(".model-status").text()).toContain("Close other tabs and apps");

    await wrapper.get(".retry").trigger("click");
    await settle();
    await submit("Follow up");
    await settle();
    expect(wrapper.findAll(".bubble").map((bubble) => bubble.element.textContent?.trim())).toEqual([
      "Hello! How can I help?", "Question", failedReply, "Follow up", "Next answer",
    ]);
    const request = second.chat.completions.create.mock.calls[0]?.[0] as { messages: Array<{ content: string }> };
    expect(request.messages.map((message) => message.content)).toEqual([
      "Test prompt",
      "KNOWLEDGE BASE:\n(no relevant information found)\n\nQUESTION:\nFollow up",
    ]);
  });

  it("[Overflow / New chat] retains a ready engine and accepts a fresh conversation", async () => {
    const model = makeEngine();
    const overflow = "ContextWindowSizeExceededError: request exceeds the context window size";
    model.chat.completions.create.mockRejectedValueOnce(overflow)
      .mockResolvedValueOnce(oneChunk("Fresh answer"));
    create.mockResolvedValue(model);
    await open();
    await settle();
    await submit("Long question");
    await settle();
    expect(wrapper.get(".messages").text()).toContain("conversation is too long");
    expect(wrapper.find(".model-status").exists()).toBe(false);
    await wrapper.get("button[aria-label='New chat']").trigger("click");
    await settle();
    await submit("New question");
    await settle();
    expect(wrapper.get(".messages").text()).toContain("Fresh answer");
    expect(engine.modelStatus.value.state).toBe("ready");
  });
});
