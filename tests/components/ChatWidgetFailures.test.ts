/**
 * @jest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { mount, type VueWrapper } from "@vue/test-utils";
import { shallowRef } from "vue";
import type { ModelStatus } from "../../src/services/aiEngine";
import type { FailureReason } from "../../src/services/engineErrors";

const status = shallowRef<ModelStatus>({ state: "ready" });
const sendMessage = jest.fn<
  (text: string, onToken: (t: string) => void) =>
    Promise<{ text: string; truncated: boolean; aborted?: boolean }>
>();
const abort = jest.fn();
const startEngine = jest.fn<() => Promise<void>>();
const startNewChat = jest.fn<() => Promise<void>>();
const isGenerating = shallowRef(false);
const disposeEngine = jest.fn();
const destroyEngine = jest.fn();

jest.mock("../../src/services/content", () => ({
  contentStatus: shallowRef("ready"),
  retryContent: jest.fn(),
}));
jest.mock("../../src/services/aiEngine", () => ({
  modelStatus: status,
  sendMessage: (...args: [string, (t: string) => void]) => sendMessage(...args),
  abort: () => abort(),
  isGenerating,
  startEngine: () => startEngine(),
  startNewChat: () => startNewChat(),
  disposeEngine: () => disposeEngine(),
  destroyEngine: () => destroyEngine(),
}));

import ChatWidget from "../../src/components/ChatWidget.ce.vue";

const advice = {
  unsupported: {
    en: "Your browser or device cannot run the assistant. Update your browser, or try another browser or device.",
    pl: "Ta przeglądarka lub to urządzenie nie obsługuje asystenta. Zaktualizuj przeglądarkę albo użyj innej przeglądarki lub innego urządzenia.",
  },
  network: {
    en: "The model could not be downloaded. Check your internet connection, then retry.",
    pl: "Nie udało się pobrać modelu. Sprawdź połączenie z internetem i spróbuj ponownie.",
  },
  storage: {
    en: "The browser does not have enough space to store the model. Free up disk space or leave private browsing, then retry.",
    pl: "Przeglądarka nie ma miejsca na zapisanie modelu. Zwolnij miejsce na dysku lub wyjdź z trybu prywatnego i spróbuj ponownie.",
  },
  gpu: {
    en: "The graphics processor stopped responding or ran out of memory. Close other tabs and apps, then retry.",
    pl: "Układ graficzny przestał odpowiadać lub zabrakło mu pamięci. Zamknij inne karty i aplikacje, a potem spróbuj ponownie.",
  },
  unknown: {
    en: "The assistant could not start or stopped working. Retry, and if that does not help, reload the page.",
    pl: "Asystent nie uruchomił się lub przestał działać. Spróbuj ponownie, a jeśli to nie pomoże, odśwież stronę.",
  },
} as const;

describe("ChatWidget engine failure handling", () => {
  let wrapper: VueWrapper;

  const mountWidget = (lang = "en") => {
    wrapper = mount(ChatWidget, { attachTo: document.body, props: { lang } });
    return wrapper;
  };
  const openChat = async () => {
    await wrapper.get(".launcher").trigger("click");
  };
  const enterDraft = async (text: string) => {
    await wrapper.get("textarea").setValue(text);
    await wrapper.get("textarea").trigger("keydown", { key: "Enter" });
  };

  beforeEach(() => {
    jest.useFakeTimers();
    status.value = { state: "ready" };
    sendMessage.mockReset();
    abort.mockReset();
    startEngine.mockReset().mockResolvedValue(undefined);
    startNewChat.mockReset().mockResolvedValue(undefined);
    isGenerating.value = false;
    disposeEngine.mockReset();
    destroyEngine.mockReset();
  });

  afterEach(() => {
    wrapper?.unmount();
    jest.useRealTimers();
  });

  it.each(Object.entries(advice).flatMap(([reason, locales]) =>
    (["en", "pl"] as const).map((lang) => ({ reason, lang, text: locales[lang] }))
  ))("[Recovery bar / $reason advice in $lang] shows exact advice, Retry, and no technical message", async ({ reason, lang, text }) => {
    mountWidget(lang);
    status.value = {
      state: "error",
      message: "InternalError: secret technical detail",
      reason: reason as FailureReason,
    };
    await wrapper.vm.$nextTick();

    const bar = wrapper.get(".model-status");
    expect(bar.text()).toContain(text);
    expect(bar.get(".retry").text()).toBe(lang === "pl" ? "Spróbuj ponownie" : "Retry");
    expect(bar.text()).not.toContain("secret technical detail");
    expect(bar.text()).not.toContain("InternalError");
  });

  it.each([
    { lang: "en", label: "Model unavailable" },
    { lang: "pl", label: "Model niedostępny" },
  ])("[Recovery bar / neutral header in $lang] uses '$label' for an error", async ({ lang, label }) => {
    mountWidget(lang);
    await openChat();
    status.value = { state: "error", message: "raw diagnostic", reason: "unknown" };
    await wrapper.vm.$nextTick();

    expect(wrapper.get(".status").text()).toBe(label);
  });

  it("[Recovery bar / ready to failed] keeps the visible conversation and draft", async () => {
    mountWidget();
    await openChat();
    sendMessage.mockImplementation(async (_text, onToken) => {
      onToken("Existing answer");
      return { text: "Existing answer", truncated: false, aborted: false };
    });
    await enterDraft("Earlier question");
    await jest.runAllTimersAsync();
    await wrapper.get("textarea").setValue("unsent draft");

    status.value = { state: "error", message: "engine failed", reason: "gpu" };
    await wrapper.vm.$nextTick();

    expect(wrapper.get(".messages").text()).toContain("Earlier question");
    expect(wrapper.get(".messages").text()).toContain("Existing answer");
    expect((wrapper.get("textarea").element as HTMLTextAreaElement).value).toBe("unsent draft");
    expect(wrapper.get(".model-status").text()).toContain(advice.gpu.en);
  });

  it("[Reply errors / engine fails before first token] shows generic bubble and recovery Retry", async () => {
    mountWidget();
    await openChat();
    sendMessage.mockImplementation(async () => {
      status.value = { state: "error", message: "raw model error", reason: "gpu" };
      throw new Error("raw model error");
    });
    await enterDraft("Question");
    await jest.runAllTimersAsync();

    expect(wrapper.findAll(".bubble").at(-1)?.text()).toBe("An error occurred while generating the response.");
    expect(wrapper.get(".model-status").text()).toContain("Retry");
    expect(wrapper.get(".model-status").text()).not.toContain("raw model error");
    expect(wrapper.find(".typing").exists()).toBe(false);
  });

  it("[Reply errors / context overflow] shows its own bubble text without a recovery bar", async () => {
    mountWidget();
    await openChat();
    const overflow = new Error("conversation too long");
    overflow.name = "ContextOverflowError";
    sendMessage.mockRejectedValue(overflow);
    await enterDraft("Question");
    await jest.runAllTimersAsync();

    expect(wrapper.findAll(".bubble").at(-1)?.text()).toBe(
      "This conversation is too long. Start a new chat to continue."
    );
    expect(wrapper.find(".model-status").exists()).toBe(false);
  });

  it("[Stopping a reply / before first text] removes the empty bubble and restores Send", async () => {
    mountWidget();
    await openChat();
    let finish!: (value: { text: string; truncated: boolean; aborted: boolean }) => void;
    sendMessage.mockImplementation(
      () => new Promise((resolve) => { finish = resolve; })
    );
    await enterDraft("Question");
    isGenerating.value = true;
    await wrapper.vm.$nextTick();
    expect(wrapper.find(".typing").exists()).toBe(true);

    isGenerating.value = false;
    finish({ text: "", truncated: false, aborted: true });
    await jest.runAllTimersAsync();

    expect(wrapper.findAll(".bubble").map((bubble) => bubble.text())).toEqual([
      "Hello! How can I help?",
      "Question",
    ]);
    expect(wrapper.get('button[type="submit"]').attributes("aria-label")).toBe("Send");
  });

  it("[Sending while failed / keeps draft and reason advice] does not send and retains GPU guidance", async () => {
    mountWidget();
    await openChat();
    status.value = { state: "error", message: "GPU device lost", reason: "gpu" };
    await wrapper.vm.$nextTick();
    await enterDraft("Keep this draft");

    expect(sendMessage).not.toHaveBeenCalled();
    expect((wrapper.get("textarea").element as HTMLTextAreaElement).value).toBe("Keep this draft");
    expect(wrapper.get(".model-status").text()).toContain(advice.gpu.en);
    expect(wrapper.get(".model-status").text()).not.toContain("has not been sent");
  });
});
