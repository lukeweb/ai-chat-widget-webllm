/**
 * @jest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { dictionaries } from "../../src/i18n/messages";

type SendMessage = (typeof import("../../src/services/aiEngine"))["sendMessage"];
type Result = Awaited<ReturnType<SendMessage>>;
type ModelStatus = import("../../src/services/aiEngine").ModelStatus;
interface Reply {
  emit: (token: string) => void;
  finish: (result: Result) => void;
  fail: (error: Error) => void;
}
interface EngineMock {
  replies: Reply[];
  modelStatus: { value: ModelStatus };
  abort: jest.Mock<() => void>;
  startNewChat: jest.Mock<() => Promise<void>>;
  destroyEngine: jest.Mock<() => Promise<void>>;
}
type Widget = HTMLElement & { destroy(): Promise<void> };

jest.mock("../../src/services/content", () => {
  const { shallowRef } = jest.requireActual<typeof import("vue")>("vue");
  return { contentStatus: shallowRef("ready"), retryContent: jest.fn() };
});
jest.mock("../../src/services/aiEngine", () => {
  const { shallowRef } = jest.requireActual<typeof import("vue")>("vue");
  const isGenerating = shallowRef(false);
  const replies: Reply[] = [];
  const sendMessage: SendMessage = (_text, onToken) => {
    isGenerating.value = true;
    return new Promise<Result>((resolve, reject) => {
      replies.push({
        emit: onToken,
        finish: (result) => {
          isGenerating.value = false;
          resolve(result);
        },
        fail: (error) => {
          isGenerating.value = false;
          reject(error);
        },
      });
    });
  };
  return {
    replies,
    isGenerating,
    modelStatus: shallowRef({ state: "ready" }),
    sendMessage,
    abort: jest.fn(),
    startEngine: jest.fn(async () => undefined),
    startNewChat: jest.fn(async () => undefined),
    destroyEngine: jest.fn(async () => undefined),
  };
});

const { en, pl } = dictionaries;
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

const find = <T extends HTMLElement = HTMLElement>(widget: Widget, selector: string): T => {
  const found = widget.shadowRoot?.querySelector<T>(selector);
  if (!found) throw new Error(`No ${selector} in the widget`);
  return found;
};
const has = (widget: Widget, selector: string) => !!widget.shadowRoot?.querySelector(selector);
const bubbles = (widget: Widget) =>
  [...(widget.shadowRoot?.querySelectorAll(".bubble") ?? [])].map((b) => b.textContent?.trim());
const live = (widget: Widget) => find(widget, ".sr-only").textContent?.trim();
const composer = (widget: Widget) => find<HTMLTextAreaElement>(widget, "textarea");
const newChatButton = (widget: Widget) =>
  find<HTMLButtonElement>(widget, `button[aria-label="${en.newChat}"]`);
const stopButton = `button[aria-label="${en.stop}"]`;
const isExpanded = (widget: Widget) => find(widget, ".launcher").getAttribute("aria-expanded");

const open = async (widget: Widget) => {
  find(widget, ".launcher").click();
  await settle();
};
const type = async (widget: Widget, text: string) => {
  composer(widget).value = text;
  composer(widget).dispatchEvent(new Event("input"));
  await settle();
};

describe("one conversation per page", () => {
  let engine: EngineMock;
  let tag: string;
  let definitions = 0;

  const create = (lang = "en"): Widget => {
    const widget = document.createElement(tag) as Widget;
    widget.setAttribute("lang", lang);
    return widget;
  };
  const add = async (lang = "en"): Promise<Widget> => {
    const widget = create(lang);
    document.body.appendChild(widget);
    await settle();
    return widget;
  };
  const reply = (): Reply => {
    const latest = engine.replies.at(-1);
    if (!latest) throw new Error("The engine was not asked for a reply");
    return latest;
  };
  const send = async (widget: Widget, text = "Question") => {
    await type(widget, text);
    composer(widget).dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    await settle();
  };
  const stream = async (token: string) => {
    reply().emit(token);
    await settle();
  };
  const finish = async (text: string, extra: Partial<Result> = {}) => {
    reply().finish({ text, truncated: false, ...extra });
    await settle();
  };
  const exchange = async (widget: Widget) => {
    await send(widget);
    await stream("Answer");
    await finish("Answer");
  };

  // Fresh modules give every test its own conversation; an element name can be defined only once.
  beforeEach(async () => {
    jest.resetModules();
    engine = jest.requireMock<EngineMock>("../../src/services/aiEngine");
    const { defineCustomElement } = await import("vue");
    const { default: ChatWidget } = await import("../../src/components/ChatWidget.ce.vue");
    const { createWidgetElement } = await import("../../src/widget/createWidgetElement");
    tag = `shared-chat-widget-${++definitions}`;
    customElements.define(
      tag,
      createWidgetElement(defineCustomElement(ChatWidget), {
        loadContent: async () => undefined,
        destroyEngine: async () => (await import("../../src/services/conversation")).destroyChat(),
      })
    );
  });

  afterEach(async () => {
    document.body.innerHTML = "";
    await settle();
  });

  it("B1 shows the earlier messages in a re-created element, closed and with an empty composer", async () => {
    const first = await add();
    await open(first);
    await exchange(first);
    await type(first, "draft");
    first.remove();
    await settle();

    const second = await add();

    expect(bubbles(second)).toEqual([en.greeting, "Question", "Answer"]);
    expect(isExpanded(second)).toBe("false");
    expect(find(second, ".window").style.display).toBe("none");
    expect(composer(second).value).toBe("");
  });

  it("B2 continues a reply in an element that replaces the old one in one step", async () => {
    const first = await add();
    await send(first);
    await stream("Hel");

    const second = create();
    first.replaceWith(second);
    await settle();
    await stream("lo");

    expect(engine.abort).not.toHaveBeenCalled();
    expect(bubbles(second)).toEqual([en.greeting, "Question", "Hello"]);
  });

  it("B2 keeps the reply, open state and draft of an element moved in one step", async () => {
    const widget = await add();
    await open(widget);
    await send(widget);
    await stream("Hel");
    await type(widget, "next");

    const container = document.body.appendChild(document.createElement("div"));
    container.appendChild(widget);
    await settle();
    await stream("lo");

    expect(engine.abort).not.toHaveBeenCalled();
    expect(bubbles(widget)).toEqual([en.greeting, "Question", "Hello"]);
    expect(isExpanded(widget)).toBe("true");
    expect(composer(widget).value).toBe("next");
  });

  it("B3 stops the reply, without unloading the model, when the only element is removed", async () => {
    const widget = await add();
    await send(widget);
    await stream("Hel");

    widget.remove();
    await settle();

    expect(engine.abort).toHaveBeenCalledTimes(1);
    expect(engine.destroyEngine).not.toHaveBeenCalled();
  });

  it.each(["sender", "other"])(
    "B3 continues the reply in the remaining element when the %s is removed",
    async (removed) => {
      const sender = await add();
      const other = await add();
      await send(sender);
      await stream("Hel");
      const [gone, kept] = removed === "sender" ? [sender, other] : [other, sender];

      gone.remove();
      await settle();
      await stream("lo");

      expect(engine.abort).not.toHaveBeenCalled();
      expect(bubbles(kept)).toEqual([en.greeting, "Question", "Hello"]);
    }
  );

  it("B4 shows the streaming reply in both elements and stops it from the one that did not send", async () => {
    const sender = await add();
    const other = await add();
    await send(sender);
    await stream("Hel");

    for (const widget of [sender, other]) {
      expect(bubbles(widget)).toEqual([en.greeting, "Question", "Hel"]);
      expect(has(widget, stopButton)).toBe(true);
    }
    find(other, stopButton).click();
    expect(engine.abort).toHaveBeenCalledTimes(1);
    await finish("Hel", { aborted: true });

    for (const widget of [sender, other]) {
      expect(bubbles(widget)).toEqual([en.greeting, "Question", "Hel"]);
      expect(has(widget, stopButton)).toBe(false);
    }
    expect(live(sender)).toBe("");
  });

  it("B4 starts a new chat during a reply from the element that did not send", async () => {
    const sender = await add();
    const other = await add();
    await send(sender);
    await stream("Hel");
    expect(bubbles(other)).toEqual([en.greeting, "Question", "Hel"]);

    newChatButton(other).click();
    await settle();
    await stream("lo");
    await finish("Hello");

    expect(engine.startNewChat).toHaveBeenCalledTimes(1);
    for (const widget of [sender, other]) {
      expect(bubbles(widget)).toEqual([en.greeting]);
      expect(live(widget)).toBe("");
    }
  });

  it("B5 keeps the other element's draft and disables New chat in both while resetting", async () => {
    const first = await add();
    const second = await add();
    await exchange(first);
    await type(first, "first draft");
    await type(second, "second draft");
    let finishReset!: () => void;
    engine.startNewChat.mockImplementation(
      () => new Promise<void>((resolve) => (finishReset = resolve))
    );

    newChatButton(first).click();
    await settle();

    expect(newChatButton(first).disabled).toBe(true);
    expect(newChatButton(second).disabled).toBe(true);
    expect(composer(first).value).toBe("");
    expect(composer(second).value).toBe("second draft");
    composer(second).dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    await settle();
    expect(engine.replies).toHaveLength(1);

    finishReset();
    await settle();

    expect(newChatButton(first).disabled).toBe(false);
    expect(newChatButton(second).disabled).toBe(false);
    expect(composer(second).value).toBe("second draft");
    expect(bubbles(second)).toEqual([en.greeting]);
  });

  it("B6 announces the typing text and the reply only in the sending element", async () => {
    const sender = await add();
    const other = await add();

    await send(sender);
    expect(live(sender)).toBe(en.typing);
    expect(live(other)).toBe("");

    await stream("Answer");
    await finish("Answer");

    expect(bubbles(other)).toEqual([en.greeting, "Question", "Answer"]);
    expect(live(sender)).toBe("Answer");
    expect(live(other)).toBe("");
  });

  it("B6 removes the announced reply when another element starts a new chat", async () => {
    const sender = await add();
    const other = await add();
    await exchange(sender);
    expect(live(sender)).toBe("Answer");

    newChatButton(other).click();
    await settle();

    expect(live(sender)).toBe("");
    expect(live(other)).toBe("");
  });

  it("B6 removes the announced reply when another element is destroyed", async () => {
    const sender = await add();
    const other = await add();
    await exchange(sender);
    expect(live(sender)).toBe("Answer");

    await other.destroy();
    await settle();

    expect(live(sender)).toBe("");
    expect(bubbles(sender)).toEqual([en.greeting]);
  });

  it("B7 translates the greeting and errors in each element, also after lang changes", async () => {
    const english = await add("en");
    const polish = await add("pl");

    await send(english);
    await finish("");

    expect(bubbles(english)).toEqual([en.greeting, "Question", en.errorEmptyResponse]);
    expect(bubbles(polish)).toEqual([pl.greeting, "Question", pl.errorEmptyResponse]);
    expect(live(english)).toBe("Failed to generate a response.");
    expect(live(polish)).toBe("");

    english.setAttribute("lang", "pl");
    await settle();

    expect(bubbles(english)).toEqual([pl.greeting, "Question", pl.errorEmptyResponse]);
    expect(bubbles(polish)).toEqual([pl.greeting, "Question", pl.errorEmptyResponse]);
    expect(live(english)).toBe("Failed to generate a response.");
    expect(live(polish)).toBe("");
  });

  it("B7 announces the error of a rejected reply only in the sending element", async () => {
    const sender = await add();
    const other = await add();

    await send(sender);
    reply().fail(new Error("internal details"));
    await settle();

    expect(live(sender)).toBe("An error occurred while generating the response.");
    expect(live(other)).toBe("");
  });

  it.each([
    { action: "Retry", selector: ".model-status .retry" },
    { action: "New chat", selector: `button[aria-label="${en.newChat}"]` },
  ])(
    "B5 keeps the other element's 'not sent' notice on $action while the model has failed",
    async ({ selector }) => {
      const advice =
        "The graphics processor stopped responding or ran out of memory. Close other tabs and apps, then retry.";
      const notSent = `Your message has not been sent. ${advice}`;
      const barText = (widget: Widget) =>
        find(widget, ".model-status > span").textContent?.trim();
      const first = await add();
      const second = await add();
      engine.modelStatus.value = { state: "error", message: "raw", reason: "gpu" };
      await send(first);
      await send(second);
      expect(barText(first)).toBe(notSent);
      expect(barText(second)).toBe(notSent);

      find(first, selector).click();
      await settle();

      expect(barText(first)).toBe(advice);
      expect(barText(second)).toBe(notSent);

      engine.modelStatus.value = { state: "ready" };
      await settle();
      expect(has(second, ".model-status")).toBe(false);
      expect(engine.replies).toHaveLength(0);
    }
  );

  it("B8 shows only the greeting in remaining and later elements after destroy() during a reply", async () => {
    const destroyed = await add();
    const remaining = await add();
    await send(destroyed);
    await stream("Hel");
    expect(bubbles(remaining)).toEqual([en.greeting, "Question", "Hel"]);

    await destroyed.destroy();
    await stream("lo");
    await finish("Hello", { aborted: true });
    const later = await add();

    expect(destroyed.isConnected).toBe(false);
    expect(engine.destroyEngine).toHaveBeenCalledTimes(1);
    for (const widget of [remaining, later]) {
      expect(bubbles(widget)).toEqual([en.greeting]);
      expect(live(widget)).toBe("");
    }
  });
});
