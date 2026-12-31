/**
 * @jest-environment jsdom
 */
import { ReadableStream as NodeReadableStream } from "node:stream/web";
import { TextDecoder as NodeTextDecoder, TextEncoder as NodeTextEncoder } from "node:util";
import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { mount, type VueWrapper } from "@vue/test-utils";
import { shallowRef } from "vue";
import type { ModelStatus } from "../../src/services/aiEngine";
import { contentReady, contentStatus, loadContent } from "../../src/services/content";

const modelStatus = shallowRef<ModelStatus>({ state: "ready" });
const isGenerating = shallowRef(false);
const sendMessage = jest.fn<(text: string, onToken: (token: string) => void) => Promise<unknown>>();
const startEngine = jest.fn<() => Promise<void>>();
const startNewChat = jest.fn<() => Promise<void>>();
const abort = jest.fn();

class ContentUnavailableError extends Error {
  constructor() {
    super("internal content loading detail");
    this.name = "ContentUnavailableError";
  }
}

jest.mock("../../src/services/aiEngine", () => ({
  ContentUnavailableError,
  modelStatus,
  isGenerating,
  sendMessage: (...args: [string, (token: string) => void]) => sendMessage(...args),
  startEngine: () => startEngine(),
  startNewChat: () => startNewChat(),
  abort: () => abort(),
}));

import ChatWidget from "../../src/components/ChatWidget.ce.vue";
import { newChat } from "../../src/services/conversation";

const originalFetch = globalThis.fetch;
const originalTextDecoder = globalThis.TextDecoder;

const jsonResponse = (data: unknown): Response => {
  const body = new NodeReadableStream({
    start(controller) {
      controller.enqueue(new NodeTextEncoder().encode(JSON.stringify(data)));
      controller.close();
    },
  });
  return { ok: true, status: 200, body } as unknown as Response;
};

const content = (title: string) => ({
  systemPrompt: `Prompt for ${title}`,
  contact: `Contact for ${title}`,
  knowledgeBase: { en: [{ title, content: `Details for ${title}`, keywords: [title.toLowerCase()] }] },
});

describe("ChatWidget with the real content service", () => {
  let wrapper: VueWrapper;
  let fetchMock: jest.Mock<typeof fetch>;

  const settle = async () => {
    await Promise.resolve();
    await Promise.resolve();
    await wrapper.vm.$nextTick();
  };
  const openChat = async () => {
    await wrapper.get(".launcher").trigger("click");
    await settle();
  };
  const draft = async (text: string) => wrapper.get("textarea").setValue(text);
  const enter = async (modifiers: Record<string, unknown> = {}) =>
    wrapper.get("textarea").trigger("keydown", { key: "Enter", ...modifiers });
  const bubbles = () => wrapper.findAll(".bubble").map((bubble) => bubble.text());
  const retry = () => wrapper.get(".content-status .retry").trigger("click");

  beforeEach(async () => {
    jest.useFakeTimers();
    globalThis.TextDecoder = NodeTextDecoder as typeof globalThis.TextDecoder;
    fetchMock = jest.fn<typeof fetch>();
    globalThis.fetch = fetchMock;
    modelStatus.value = { state: "ready" };
    isGenerating.value = false;
    sendMessage.mockReset();
    startEngine.mockReset().mockResolvedValue(undefined);
    startNewChat.mockReset().mockResolvedValue(undefined);
    abort.mockReset();
    await loadContent(undefined);
    wrapper = mount(ChatWidget, { attachTo: document.body });
  });

  afterEach(async () => {
    wrapper?.unmount();
    // The conversation belongs to the page, so it would stay for the next test.
    startNewChat.mockReset().mockResolvedValue(undefined);
    await newChat();
    await loadContent(undefined);
    globalThis.fetch = originalFetch;
    globalThis.TextDecoder = originalTextDecoder;
    document.body.innerHTML = "";
    jest.useRealTimers();
  });

  it("shows unavailable after the first load fails and removes it when Retry succeeds", async () => {
    fetchMock.mockRejectedValueOnce(new Error("missing file"));
    await loadContent("/first.json");
    expect(contentStatus.value).toBe("unavailable");

    await openChat();
    expect(wrapper.get(".content-status").text()).toContain("Information is unavailable");
    expect(bubbles()).toEqual(["Hello! How can I help?"]);

    let finish!: (response: Response) => void;
    fetchMock.mockImplementationOnce(() => new Promise<Response>((resolve) => { finish = resolve; }));
    await retry();
    await settle();
    expect(contentStatus.value).toBe("retrying");
    expect(wrapper.get(".content-status").text()).toContain("Loading information");
    expect(wrapper.get(".content-status .retry").element.hasAttribute("disabled")).toBe(true);

    finish(jsonResponse(content("Recovered")));
    await contentReady();
    await settle();
    expect(contentStatus.value).toBe("ready");
    expect(wrapper.find(".content-status").exists()).toBe(false);
  });

  it("returns to unavailable after a failed retry and permits another attempt", async () => {
    fetchMock.mockRejectedValueOnce(new Error("missing file"));
    await loadContent("/retry.json");
    await openChat();

    fetchMock.mockRejectedValueOnce(new Error("still missing"));
    await retry();
    await contentReady();
    await settle();
    expect(contentStatus.value).toBe("unavailable");
    expect(wrapper.get(".content-status").text()).toContain("Information is unavailable");

    fetchMock.mockResolvedValueOnce(jsonResponse(content("Available")));
    await retry();
    await contentReady();
    await settle();
    expect(wrapper.find(".content-status").exists()).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it.each([
    ["sets another source", "/replacement.json"],
    ["removes the source", undefined],
  ] as const)("clears the notice when the host %s", async (_action, nextSource) => {
    fetchMock.mockRejectedValueOnce(new Error("missing file"));
    await loadContent("/unavailable.json");
    await openChat();
    expect(wrapper.find(".content-status").exists()).toBe(true);

    if (nextSource) fetchMock.mockResolvedValueOnce(jsonResponse(content("Replacement")));
    await loadContent(nextSource);
    await contentReady();
    await settle();
    expect(contentStatus.value).toBe("ready");
    expect(wrapper.find(".content-status").exists()).toBe(false);
  });

  it("keeps earlier content active and chat available after a later source fails", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(content("Earlier")));
    await loadContent("/earlier.json");
    await contentReady();
    await openChat();

    fetchMock.mockRejectedValueOnce(new Error("later source unavailable"));
    await loadContent("/later.json");
    await contentReady();
    await settle();
    expect(contentStatus.value).toBe("ready");
    expect(wrapper.find(".content-status").exists()).toBe(false);

    sendMessage.mockImplementation(async (_text, onToken) => {
      onToken("Answer using earlier content");
      return { aborted: false, truncated: false };
    });
    await draft("Question");
    await enter();
    await settle();
    expect(bubbles()).toEqual(["Hello! How can I help?", "Question", "Answer using earlier content"]);
  });

  it("shows an unavailable bubble for a message waiting on the first load, then accepts a message after recovery", async () => {
    let finishInitial!: (response: Response) => void;
    fetchMock.mockImplementationOnce(() => new Promise<Response>((resolve) => { finishInitial = resolve; }));
    const firstLoad = loadContent("/first-load.json");
    await openChat();
    sendMessage.mockImplementation(async (_text, onToken) => {
      if (!(await contentReady())) throw new ContentUnavailableError();
      onToken("Recovered answer");
      return { aborted: false, truncated: false };
    });

    await draft("Asked while loading");
    await enter();
    await settle();
    expect(bubbles()).toHaveLength(3);

    finishInitial({ ok: false, status: 404, body: null } as unknown as Response);
    await firstLoad;
    await settle();
    expect(wrapper.get(".content-status").text()).toContain("Information is unavailable");
    expect(bubbles()).toEqual([
      "Hello! How can I help?",
      "Asked while loading",
      "Information is unavailable right now. Please try again.",
    ]);

    fetchMock.mockResolvedValueOnce(jsonResponse(content("Recovered")));
    await retry();
    await contentReady();
    await settle();
    await draft("After recovery");
    await enter();
    await settle();
    expect(bubbles().at(-1)).toBe("Recovered answer");
    expect(sendMessage).toHaveBeenCalledTimes(2);
  });

  it("preserves Enter shortcuts during content notice and reply states", async () => {
    fetchMock.mockRejectedValueOnce(new Error("missing file"));
    await loadContent("/keyboard.json");
    await openChat();

    await draft("Still drafting");
    await enter({ shiftKey: true });
    await enter({ isComposing: true });
    await enter({ keyCode: 229 });
    expect(sendMessage).not.toHaveBeenCalled();
    expect((wrapper.get("textarea").element as HTMLTextAreaElement).value).toBe("Still drafting");

    fetchMock.mockResolvedValueOnce(jsonResponse(content("Ready")));
    await retry();
    await contentReady();
    await settle();
    let finishReply!: () => void;
    sendMessage.mockImplementation(() => new Promise((resolve) => { finishReply = () => resolve({ aborted: false, truncated: false }); }));
    await enter({ shiftKey: true });
    expect(sendMessage).not.toHaveBeenCalled();
    await enter();
    await settle();
    expect(sendMessage).toHaveBeenCalledTimes(1);
    isGenerating.value = true;
    await draft("Keep during reply");
    await enter();
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect((wrapper.get("textarea").element as HTMLTextAreaElement).value).toBe("Keep during reply");
    finishReply();
    await settle();
  });
});
