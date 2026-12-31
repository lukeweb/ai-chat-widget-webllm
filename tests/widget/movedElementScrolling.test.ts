/**
 * @jest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";

type SendMessage = (typeof import("../../src/services/aiEngine"))["sendMessage"];
type Result = Awaited<ReturnType<SendMessage>>;
interface Reply {
  emit: (token: string) => void;
  finish: (result: Result) => void;
}
interface EngineMock {
  replies: Reply[];
}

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
    return new Promise<Result>((resolve) => {
      replies.push({
        emit: onToken,
        finish: (result) => {
          isGenerating.value = false;
          resolve(result);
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

const CLIENT_HEIGHT = 200;
const LONG_TEXT = "word ".repeat(40);

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

const find = <T extends HTMLElement = HTMLElement>(widget: HTMLElement, selector: string): T => {
  const found = widget.shadowRoot?.querySelector<T>(selector);
  if (!found) throw new Error(`No ${selector} in the widget`);
  return found;
};

/** What a browser does to the list of an element that is taken out of the page. */
const browserResets = new Map<HTMLElement, () => void>();

/**
 * Gives the message list the layout that jsdom lacks, as in `ChatWidgetScrolling.test.ts`: the height
 * grows with the text, the position stays within the list, sizes are zero while the window is hidden,
 * and a change of the position by the widget fires a scroll event afterwards. In addition, taking the
 * element out of the page sets the position to 0.
 */
const fakeLayout = (widget: HTMLElement) => {
  const list = find(widget, ".messages");
  const windowEl = find(widget, ".window");
  const hidden = () => windowEl.style.display === "none";
  const height = () => 400 + (list.textContent ?? "").length * 5;
  const end = () => height() - CLIENT_HEIGHT;
  let position = 0;
  let resets = 0;
  const current = () => (position = Math.min(position, end()));
  const fireScroll = () => list.dispatchEvent(new Event("scroll"));

  Object.defineProperties(list, {
    scrollHeight: { configurable: true, get: () => (hidden() ? 0 : height()) },
    clientHeight: { configurable: true, get: () => (hidden() ? 0 : CLIENT_HEIGHT) },
    scrollTop: {
      configurable: true,
      get: () => (hidden() ? 0 : current()),
      set: (value: number) => {
        if (hidden()) return;
        const before = current();
        position = Math.max(0, Math.min(value, end()));
        if (position !== before) void Promise.resolve().then(fireScroll);
      },
    },
  });
  browserResets.set(widget, () => {
    position = 0;
    resets++;
  });

  return {
    end,
    top: () => current(),
    resets: () => resets,
    fireScroll,
    async scrollBy(delta: number) {
      position = current() + delta;
      fireScroll();
      await settle();
    },
  };
};

describe("moving the widget element in the page", () => {
  let engine: EngineMock;
  let tag: string;
  let definitions = 0;
  let errors: unknown[];
  const onError = (event: ErrorEvent) => {
    errors.push(event.error);
  };

  const add = async (): Promise<HTMLElement> => {
    const widget = document.createElement(tag);
    widget.setAttribute("lang", "en");
    document.body.appendChild(widget);
    await settle();
    return widget;
  };
  const newParent = () => document.body.appendChild(document.createElement("div"));
  const toggle = async (widget: HTMLElement) => {
    find(widget, ".launcher").click();
    await settle();
  };
  /** The window is hidden only after its closing transition, which takes a few frames. */
  const close = async (widget: HTMLElement) => {
    await toggle(widget);
    const windowEl = find(widget, ".window");
    for (let i = 0; i < 50 && windowEl.style.display !== "none"; i++) {
      await new Promise<void>((resolve) => setTimeout(resolve, 10));
    }
    expect(windowEl.style.display).toBe("none");
  };
  const send = async (widget: HTMLElement) => {
    const composer = find<HTMLTextAreaElement>(widget, "textarea");
    composer.value = "Question";
    composer.dispatchEvent(new Event("input"));
    await settle();
    composer.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    await settle();
  };
  const reply = (): Reply => {
    const latest = engine.replies.at(-1);
    if (!latest) throw new Error("The engine was not asked for a reply");
    return latest;
  };
  const stream = async () => {
    reply().emit(LONG_TEXT);
    await settle();
  };
  /** An open widget at the end of a reply in progress, long enough to scroll. */
  const openWithReply = async () => {
    const widget = await add();
    const list = fakeLayout(widget);
    await toggle(widget);
    await send(widget);
    await stream();
    expect(list.top()).toBe(list.end());
    return { widget, list };
  };

  // Fresh modules give every test its own conversation; an element name can be defined only once.
  beforeEach(async () => {
    jest.resetModules();
    errors = [];
    window.addEventListener("error", onError);
    engine = jest.requireMock<EngineMock>("../../src/services/aiEngine");
    const { defineCustomElement } = await import("vue");
    const { default: ChatWidget } = await import("../../src/components/ChatWidget.ce.vue");
    const { createWidgetElement } = await import("../../src/widget/createWidgetElement");
    const WidgetElement = createWidgetElement(defineCustomElement(ChatWidget), {
      loadContent: async () => undefined,
      destroyEngine: async () => undefined,
    }) as new () => HTMLElement & { disconnectedCallback(): void };
    tag = `moved-chat-widget-${++definitions}`;
    customElements.define(
      tag,
      // jsdom calls this before `connectedCallback` of a move, so the widget finds the list reset.
      class extends WidgetElement {
        disconnectedCallback(): void {
          browserResets.get(this)?.();
          super.disconnectedCallback();
        }
      }
    );
  });

  afterEach(async () => {
    document.body.innerHTML = "";
    await settle();
    browserResets.clear();
    window.removeEventListener("error", onError);
  });

  it("G2 is at the end right after a move and follows the next text", async () => {
    const { widget, list } = await openWithReply();

    newParent().append(widget);
    expect(list.resets()).toBe(1);
    expect(list.top()).toBe(list.end());

    await settle();
    await stream();
    expect(list.top()).toBe(list.end());
    expect(errors).toEqual([]);
  });

  it("G2 follows when a scroll event fires between the move and the next text", async () => {
    const { widget, list } = await openWithReply();

    newParent().append(widget);
    list.fireScroll();
    await settle();
    await stream();

    expect(list.resets()).toBe(1);
    expect(list.top()).toBe(list.end());
    expect(errors).toEqual([]);
  });

  it.each([
    ["no scroll event", false],
    ["a scroll event before the text", true],
  ])("G3 keeps the position of a scrolled-up list over a move with %s", async (_name, event) => {
    const { widget, list } = await openWithReply();
    await list.scrollBy(-200);
    const before = list.top();

    newParent().append(widget);
    expect(list.resets()).toBe(1);
    expect(list.top()).toBe(before);

    if (event) list.fireScroll();
    await settle();
    await stream();
    expect(list.top()).toBe(before);
    expect(errors).toEqual([]);
  });

  it("G4 moves a closed widget without an error and shows the end on opening", async () => {
    const { widget, list } = await openWithReply();
    await list.scrollBy(-200);
    await close(widget);

    newParent().append(widget);
    await settle();
    expect(list.resets()).toBe(1);
    expect(list.top()).toBe(0);
    expect(find(widget, ".window").style.display).toBe("none");

    await toggle(widget);
    expect(list.top()).toBe(list.end());
    await stream();
    expect(list.top()).toBe(list.end());
    expect(errors).toEqual([]);
  });

  /** Removes the element for good, so that its component is unmounted, and adds it again. */
  const removeAndAddAgain = async (widget: HTMLElement) => {
    widget.remove();
    await settle();
    reply().finish({ text: LONG_TEXT, truncated: false, aborted: true });
    await settle();
    document.body.appendChild(widget);
    await settle();
    const list = fakeLayout(widget);
    await toggle(widget);
    await send(widget);
    await stream();
    return list;
  };

  it("G4 follows in an element that was removed for good and added again", async () => {
    const { widget } = await openWithReply();

    const list = await removeAndAddAgain(widget);
    expect(list.top()).toBe(list.end());

    await stream();
    expect(list.top()).toBe(list.end());
    expect(errors).toEqual([]);
  });

  it("G2 G4 follows over a move of an element that was removed and added again", async () => {
    const { widget } = await openWithReply();
    const list = await removeAndAddAgain(widget);

    newParent().append(widget);
    expect(list.top()).toBe(list.end());

    await settle();
    await stream();
    expect(list.top()).toBe(list.end());
    expect(errors).toEqual([]);
  });
});
