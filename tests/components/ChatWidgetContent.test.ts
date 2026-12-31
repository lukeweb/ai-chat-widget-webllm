/**
 * @jest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { mount, type VueWrapper } from "@vue/test-utils";
import { shallowRef } from "vue";
import type { ModelStatus } from "../../src/services/aiEngine";

const status = shallowRef<ModelStatus>({ state: "ready" });
const contentStatus = shallowRef<"loading" | "ready" | "retrying" | "unavailable">("ready");
const retryContent = jest.fn<() => Promise<void>>();
const sendMessage = jest.fn<(text: string, onToken: (t: string) => void) => Promise<unknown>>();
const abort = jest.fn();
const startEngine = jest.fn<() => Promise<void>>();
const startNewChat = jest.fn<() => Promise<void>>();
const isGenerating = shallowRef(false);

jest.mock("../../src/services/content", () => ({ contentStatus, retryContent: () => retryContent() }));
jest.mock("../../src/services/aiEngine", () => ({
  modelStatus: status,
  sendMessage: (...args: [string, (t: string) => void]) => sendMessage(...args),
  abort: () => abort(),
  isGenerating,
  startEngine: () => startEngine(),
  startNewChat: () => startNewChat(),
}));

import ChatWidget from "../../src/components/ChatWidget.ce.vue";
import { newChat } from "../../src/services/conversation";

describe("ChatWidget content availability", () => {
  let wrapper: VueWrapper;
  const mountWidget = (lang = "en") => {
    wrapper = mount(ChatWidget, { attachTo: document.body, props: { lang } });
    return wrapper;
  };
  const openChat = async () => wrapper.get(".launcher").trigger("click");
  const draft = async (text: string) => wrapper.get("textarea").setValue(text);
  const enter = async () => wrapper.get("textarea").trigger("keydown", { key: "Enter" });
  const unavailableText = (lang: "en" | "pl") => lang === "pl"
    ? "Informacje są chwilowo niedostępne. Spróbuj ponownie."
    : "Information is unavailable right now. Please try again.";

  beforeEach(() => {
    jest.useFakeTimers();
    status.value = { state: "ready" };
    contentStatus.value = "ready";
    retryContent.mockReset().mockResolvedValue(undefined);
    sendMessage.mockReset();
    abort.mockReset();
    startEngine.mockReset().mockResolvedValue(undefined);
    startNewChat.mockReset().mockResolvedValue(undefined);
    isGenerating.value = false;
  });
  afterEach(async () => {
    wrapper?.unmount();
    // The conversation belongs to the page, so it would stay for the next test.
    startNewChat.mockReset().mockResolvedValue(undefined);
    await newChat();
    jest.useRealTimers();
  });

  it.each(["en", "pl"] as const)("[Content unavailable / localized notice in $lang] shows the exact notice and its own Retry button", async (lang) => {
    contentStatus.value = "unavailable";
    mountWidget(lang);
    await openChat();
    const notice = wrapper.get(".content-status");
    expect(notice.text()).toContain(unavailableText(lang));
    expect(notice.get("button").text()).toBe(lang === "pl" ? "Spróbuj ponownie" : "Retry");
    expect(wrapper.findAll(".bubble").map((bubble) => bubble.text())).toEqual([
      lang === "pl" ? "Cześć! W czym mogę pomóc?" : "Hello! How can I help?",
    ]);
  });

  it("[Content unavailable / send attempts] keeps the draft and sends nothing from Enter or the button", async () => {
    contentStatus.value = "unavailable";
    mountWidget();
    await openChat();
    await draft(" Keep this draft ");
    await enter();
    await wrapper.get('button[type="submit"]').trigger("click");
    expect(sendMessage).not.toHaveBeenCalled();
    expect(wrapper.findAll(".bubble").map((bubble) => bubble.text())).toEqual(["Hello! How can I help?"]);
    expect((wrapper.get("textarea").element as HTMLTextAreaElement).value).toBe(" Keep this draft ");
    expect(wrapper.find(".content-status").exists()).toBe(true);
  });

  it("[Content unavailable / Retry in progress] requests once and shows loading text", async () => {
    contentStatus.value = "unavailable";
    retryContent.mockImplementation(() => { contentStatus.value = "retrying"; return Promise.resolve(); });
    mountWidget();
    await openChat();
    const retry = wrapper.get(".content-status button");
    await retry.trigger("click");
    await wrapper.vm.$nextTick();
    expect(retryContent).toHaveBeenCalledTimes(1);
    expect(wrapper.get(".content-status").text()).toContain("Loading information…");
    await wrapper.get(".content-status button").trigger("click");
    expect(retryContent).toHaveBeenCalledTimes(1);
  });

  it("[Content recovered / draft remains] removes the notice without auto-sending and leaves controls usable", async () => {
    contentStatus.value = "unavailable";
    mountWidget();
    await openChat();
    await draft("Question for later");
    await wrapper.get(".content-status button").trigger("click");
    contentStatus.value = "ready";
    await wrapper.vm.$nextTick();
    expect(wrapper.find(".content-status").exists()).toBe(false);
    expect(sendMessage).not.toHaveBeenCalled();
    expect((wrapper.get("textarea").element as HTMLTextAreaElement).value).toBe("Question for later");
    await wrapper.get('button[aria-label="New chat"]').trigger("click");
    await jest.runAllTimersAsync();
    expect(wrapper.get(".messages").text()).toBe("Hello! How can I help?");
    expect((wrapper.get("textarea").element as HTMLTextAreaElement).value).toBe("");
    expect(wrapper.find("textarea").exists()).toBe(true);
  });

  it("[Content unavailable / model also failed] shows separate notices and retries only the selected service", async () => {
    contentStatus.value = "unavailable";
    status.value = { state: "error", message: "private detail", reason: "network" };
    mountWidget();
    await openChat();
    startEngine.mockClear();
    expect(wrapper.get(".content-status").text()).toContain(unavailableText("en"));
    expect(wrapper.get(".model-status").text()).toContain("model could not be downloaded");
    expect(wrapper.findAll(".retry")).toHaveLength(2);
    await wrapper.get(".content-status .retry").trigger("click");
    expect(retryContent).toHaveBeenCalledTimes(1);
    expect(startEngine).not.toHaveBeenCalled();
    await wrapper.get(".model-status .retry").trigger("click");
    expect(startEngine).toHaveBeenCalledTimes(1);
    expect(retryContent).toHaveBeenCalledTimes(1);
  });

  it("[B4 Content unavailable / send with a failed model] shows both notices", async () => {
    contentStatus.value = "unavailable";
    status.value = { state: "error", message: "private detail", reason: "network" };
    mountWidget();
    await openChat();
    await draft("Keep this draft");
    await enter();

    expect(wrapper.get(".model-status > span").text()).toBe(
      "Your message has not been sent. The model could not be downloaded. Check your internet connection, then retry."
    );
    expect(wrapper.get(".content-status").text()).toContain(unavailableText("en"));
    expect(sendMessage).not.toHaveBeenCalled();
    expect((wrapper.get("textarea").element as HTMLTextAreaElement).value).toBe("Keep this draft");
  });

  it("[Content loading / no notice] keeps the initial load unobtrusive", async () => {
    contentStatus.value = "loading";
    mountWidget();
    await openChat();
    expect(wrapper.find(".content-status").exists()).toBe(false);
  });

  it("[Earlier content active / later load failed] hides the notice while status remains ready", async () => {
    contentStatus.value = "ready";
    mountWidget();
    await openChat();
    expect(wrapper.find(".content-status").exists()).toBe(false);
    await draft("Continue chatting");
    await enter();
    expect(sendMessage).toHaveBeenCalledTimes(1);
  });

  it("[Content unavailable / retry fails] returns to the unavailable notice and permits another retry", async () => {
    contentStatus.value = "unavailable";
    retryContent.mockImplementationOnce(() => { contentStatus.value = "retrying"; return Promise.resolve(); });
    mountWidget();
    await openChat();
    await wrapper.get(".content-status button").trigger("click");
    contentStatus.value = "unavailable";
    await wrapper.vm.$nextTick();
    expect(wrapper.get(".content-status").text()).toContain(unavailableText("en"));
    await wrapper.get(".content-status button").trigger("click");
    expect(retryContent).toHaveBeenCalledTimes(2);
  });

  it("[Content unavailable error / assistant bubble] shows the friendly unavailable text without technical details", async () => {
    mountWidget();
    await openChat();
    const error = new Error("internal content loader diagnostic");
    error.name = "ContentUnavailableError";
    sendMessage.mockRejectedValue(error);
    await draft("Question sent during initial loading");
    await enter();
    await jest.runAllTimersAsync();
    expect(wrapper.findAll(".bubble").at(-1)?.text()).toBe(unavailableText("en"));
    expect(wrapper.get(".messages").text()).not.toContain("internal content loader diagnostic");
  });

  it("[Model recovery / content notice stays independent] preserves the content notice when model Retry begins", async () => {
    contentStatus.value = "unavailable";
    status.value = { state: "error", message: "raw error", reason: "unknown" };
    mountWidget();
    await openChat();
    startEngine.mockImplementation(() => { status.value = { state: "preparing", progress: 0 }; return Promise.resolve(); });
    await wrapper.get(".model-status .retry").trigger("click");
    await wrapper.vm.$nextTick();
    expect(wrapper.find(".content-status").exists()).toBe(true);
    expect(wrapper.find(".model-status").exists()).toBe(false);
    expect(retryContent).not.toHaveBeenCalled();
  });

  it("[Content notice / New chat] resets the conversation and keeps the notice visible", async () => {
    contentStatus.value = "unavailable";
    mountWidget();
    await openChat();
    await draft("A draft");
    await wrapper.get('button[aria-label="New chat"]').trigger("click");
    await jest.runAllTimersAsync();
    expect(wrapper.find(".content-status").exists()).toBe(true);
    expect(wrapper.get(".messages").text()).toBe("Hello! How can I help?");
    expect((wrapper.get("textarea").element as HTMLTextAreaElement).value).toBe("");
  });

  it("[Content notice / close and reopen] keeps the notice and draft usable", async () => {
    contentStatus.value = "unavailable";
    mountWidget();
    await openChat();
    await draft("Still here");
    await wrapper.get('button[aria-label="Close chat"]').trigger("click");
    await openChat();
    expect(wrapper.find(".content-status").exists()).toBe(true);
    expect((wrapper.get("textarea").element as HTMLTextAreaElement).value).toBe("Still here");
    expect(sendMessage).not.toHaveBeenCalled();
  });
});
