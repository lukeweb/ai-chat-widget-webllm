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
import { newChat } from "../../src/services/conversation";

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

const incomplete = {
  en: "This reply is incomplete because an error occurred.",
  pl: "Ta odpowiedź jest niepełna, ponieważ wystąpił błąd.",
} as const;
const notSent = {
  en: "Your message has not been sent.",
  pl: "Twoja wiadomość nie została wysłana.",
} as const;
const cancelledText = {
  en: "Model loading was interrupted.",
  pl: "Wczytywanie modelu zostało przerwane.",
} as const;
const stillPreparing = {
  en: "The model is still preparing. Your message has not been sent.",
  pl: "Model wciąż się przygotowuje. Twoja wiadomość nie została wysłana.",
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

  afterEach(async () => {
    wrapper?.unmount();
    // The conversation belongs to the page, so it would stay for the next test.
    startNewChat.mockReset().mockResolvedValue(undefined);
    await newChat();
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

  const lastBubble = () => wrapper.findAll(".bubble").at(-1)!;
  const liveText = () => wrapper.get(".sr-only").text();
  /** The one element of the bar that holds its text, without the Retry button. */
  const barText = () => wrapper.get(".model-status > span").text();
  const draftValue = () => (wrapper.get("textarea").element as HTMLTextAreaElement).value;
  const setStatus = async (next: ModelStatus) => {
    status.value = next;
    await wrapper.vm.$nextTick();
  };
  const failAfterPartialText = async () => {
    sendMessage.mockImplementation(async (_text, onToken) => {
      onToken("Partial answer");
      throw new Error("InternalError: secret technical detail");
    });
    await enterDraft("Question");
    await jest.runAllTimersAsync();
  };

  it.each(["en", "pl"] as const)(
    "[A2 failure after partial text in %s] keeps the text, shows the sign below it and announces both",
    async (lang) => {
      mountWidget(lang);
      await openChat();
      await failAfterPartialText();

      const sign = incomplete[lang];
      // The bubble preserves white space, so the exact textContent shows that none was added.
      expect(lastBubble().element.textContent).toBe(`Partial answer${sign}`);
      // The sign has its own element, apart from the text.
      expect(lastBubble().findAll("*").map((element) => element.element.textContent)).toContain(sign);
      expect(liveText().startsWith("Partial answer")).toBe(true);
      expect(liveText().endsWith(sign)).toBe(true);
      expect(liveText().slice("Partial answer".length, -sign.length).trim()).toBe("");
      expect(wrapper.html()).not.toContain("secret technical detail");
      expect(wrapper.html()).not.toContain("InternalError");
    }
  );

  it("[A5 sign after a lang change] translates the sign and keeps the reply and the announced text", async () => {
    mountWidget("en");
    await openChat();
    await failAfterPartialText();
    const announced = liveText();

    await wrapper.setProps({ lang: "pl" });

    expect(lastBubble().element.textContent).toBe(`Partial answer${incomplete.pl}`);
    expect(liveText()).toBe(announced);
    expect(announced).toContain(incomplete.en);
  });

  it.each([
    {
      ending: "stopped after partial text",
      token: "Partial answer",
      result: { truncated: false, aborted: true },
      bubble: "Partial answer",
      announced: "",
    },
    {
      ending: "shortened",
      token: "Partial answer",
      result: { truncated: true },
      bubble: "Partial answer …",
      announced: "Partial answer …",
    },
    {
      ending: "empty",
      token: "",
      result: { truncated: false },
      bubble: "Failed to generate a response.",
      announced: "Failed to generate a response.",
    },
  ])("[A4 reply $ending] shows no incomplete sign", async ({ token, result, bubble, announced }) => {
    mountWidget();
    await openChat();
    let finish!: () => void;
    sendMessage.mockImplementation((_text, onToken) => {
      if (token) onToken(token);
      return new Promise((resolve) => {
        finish = () => resolve({ text: token, ...result });
      });
    });
    await enterDraft("Question");
    expect(liveText()).toBe("Assistant is typing");

    finish();
    await jest.runAllTimersAsync();

    expect(lastBubble().element.textContent).toBe(bubble);
    expect(liveText()).toBe(announced);
    expect(wrapper.text()).not.toContain(incomplete.en);
  });

  it.each(
    (["en", "pl"] as const).flatMap((lang) => [
      ...(Object.keys(advice) as FailureReason[]).map((reason) => ({
        lang,
        name: reason as string,
        state: { state: "error", message: "secret technical detail", reason } as ModelStatus,
        text: `${notSent[lang]} ${advice[reason][lang]}`,
      })),
      {
        lang,
        name: "cancelled",
        state: { state: "cancelled" } as ModelStatus,
        text: `${notSent[lang]} ${cancelledText[lang]}`,
      },
    ])
  )(
    "[B1 Sending while failed / $name in $lang] does not send, keeps the draft and says so",
    async ({ lang, state, text }) => {
      mountWidget(lang);
      await openChat();
      await setStatus(state);
      await enterDraft("Keep this draft");

      expect(sendMessage).not.toHaveBeenCalled();
      expect(draftValue()).toBe("Keep this draft");
      expect(barText()).toBe(text);
      expect(wrapper.get(".model-status .retry").text()).toBe(
        lang === "pl" ? "Spróbuj ponownie" : "Retry"
      );
    }
  );

  const loading: ModelStatus[] = [{ state: "preparing", progress: 0.5 }, { state: "initializing" }];
  const loadingCases = (["en", "pl"] as const).flatMap((lang) =>
    loading.map((state) => ({ lang, name: state.state, state }))
  );

  it.each(loadingCases)(
    "[B2 Sending while loading / $name in $lang] says that the model is still preparing",
    async ({ lang, state }) => {
      mountWidget(lang);
      await openChat();
      await setStatus(state);
      await enterDraft("Keep this draft");

      expect(sendMessage).not.toHaveBeenCalled();
      expect(draftValue()).toBe("Keep this draft");
      expect(barText()).toBe(stillPreparing[lang]);
      expect(wrapper.find(".model-status .retry").exists()).toBe(false);
    }
  );

  it.each(loadingCases)(
    "[B2 Model fails after the notice / $name in $lang] keeps 'not sent' with the advice",
    async ({ lang, state }) => {
      mountWidget(lang);
      await openChat();
      await setStatus(state);
      await enterDraft("Keep this draft");

      await setStatus({ state: "error", message: "raw", reason: "network" });

      expect(barText()).toBe(`${notSent[lang]} ${advice.network[lang]}`);
      expect(wrapper.find(".model-status .retry").exists()).toBe(true);
    }
  );

  const sendWhileFailed = async () => {
    mountWidget();
    await openChat();
    await setStatus({ state: "error", message: "raw", reason: "gpu" });
    await enterDraft("Keep this draft");
    expect(barText()).toBe(`${notSent.en} ${advice.gpu.en}`);
  };

  it("[B3 Model becomes ready] clears the notice for good and sends nothing", async () => {
    await sendWhileFailed();

    await setStatus({ state: "ready" });
    await jest.runAllTimersAsync();

    expect(wrapper.find(".model-status").exists()).toBe(false);
    expect(sendMessage).not.toHaveBeenCalled();
    expect(draftValue()).toBe("Keep this draft");
    await setStatus({ state: "error", message: "raw", reason: "gpu" });
    expect(barText()).toBe(advice.gpu.en);
  });

  it.each([
    { action: "Retry", selector: ".model-status .retry" },
    { action: "New chat", selector: 'button[aria-label="New chat"]' },
  ])("[B3 $action] clears the notice and leaves the advice", async ({ selector }) => {
    await sendWhileFailed();

    await wrapper.get(selector).trigger("click");
    await jest.runAllTimersAsync();

    expect(barText()).toBe(advice.gpu.en);
  });

  it.each([
    {
      name: "preparing",
      state: { state: "preparing", progress: 0.5 } as ModelStatus,
      text: stillPreparing.pl,
    },
    {
      name: "failed",
      state: { state: "error", message: "raw", reason: "gpu" } as ModelStatus,
      text: `${notSent.pl} ${advice.gpu.pl}`,
    },
    {
      name: "cancelled",
      state: { state: "cancelled" } as ModelStatus,
      text: `${notSent.pl} ${cancelledText.pl}`,
    },
  ])("[B3 lang change / model $name] translates the visible notice", async ({ state, text }) => {
    mountWidget("en");
    await openChat();
    await setStatus(state);
    await enterDraft("Keep this draft");

    await wrapper.setProps({ lang: "pl" });

    expect(barText()).toBe(text);
  });
});
