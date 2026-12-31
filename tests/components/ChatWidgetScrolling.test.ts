/**
 * @jest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { shallowRef } from "vue";
import type { ModelStatus } from "../../src/services/aiEngine";

const status = shallowRef<ModelStatus>({ state: "ready" });
const sendMessage = jest.fn<(text: string, onToken: (t: string) => void) => Promise<unknown>>();

jest.mock("../../src/services/content", () => ({
  contentStatus: shallowRef("ready"),
  retryContent: jest.fn(),
}));
jest.mock("../../src/services/aiEngine", () => ({
  modelStatus: status,
  isGenerating: shallowRef(false),
  sendMessage: (...args: [string, (t: string) => void]) => sendMessage(...args),
  abort: () => {},
  startEngine: () => Promise.resolve(),
  startNewChat: () => Promise.resolve(),
  destroyEngine: () => Promise.resolve(),
}));

import ChatWidget from "../../src/components/ChatWidget.ce.vue";
import { destroyChat, newChat } from "../../src/services/conversation";

const CLIENT_HEIGHT = 200;
const LONG_TEXT = "word ".repeat(40);

interface Reply {
  token: (text: string) => void;
  resolve: (result: unknown) => void;
  reject: (error: Error) => void;
}

const wrappers: VueWrapper[] = [];
const fakedLists: Element[] = [];
let reply: Reply;

/**
 * Gives the message list the layout that jsdom lacks. Its height grows with the rendered text unless
 * a test fixes it, the position stays within the list, sizes are zero while the window is hidden, and
 * a change of the position by the widget fires a scroll event afterwards, as in a browser.
 */
const fakeLayout = (widget: VueWrapper) => {
  const list = widget.get(".messages").element;
  const windowEl = widget.get<HTMLElement>(".window").element;
  const hidden = () => windowEl.style.display === "none";
  let fixedHeight: number | undefined;
  let clientHeight = CLIENT_HEIGHT;
  const height = () => fixedHeight ?? 400 + (list.textContent ?? "").length * 5;
  const end = () => height() - clientHeight;
  let position = 0;
  let reads = 0;
  const current = () => (position = Math.min(position, end()));
  const fireScroll = () => list.dispatchEvent(new Event("scroll"));

  Object.defineProperties(list, {
    scrollHeight: {
      configurable: true,
      get: () => {
        reads++;
        return hidden() ? 0 : height();
      },
    },
    clientHeight: { configurable: true, get: () => (hidden() ? 0 : clientHeight) },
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
  fakedLists.push(list);

  /** The scroll event that the browser fires after the position has changed. */
  const scrolled = async () => {
    fireScroll();
    await flushPromises();
  };

  return {
    end,
    top: () => current(),
    reads: () => reads,
    scrolled,
    /** The visitor scrolls: the position changes first, then the event fires. */
    async scrollFromEnd(distance: number) {
      position = end() - distance;
      await scrolled();
    },
    /** One step of the visitor from the present position; a negative value goes up. */
    async scrollBy(delta: number) {
      position = current() + delta;
      await scrolled();
    },
    /** As `scrollBy`, but the scroll event has not fired yet. */
    moveBy(delta: number) {
      position = current() + delta;
    },
    async scrollToTop() {
      position = 0;
      await scrolled();
    },
    /** From now on, new text adds no height; only `grow` and `shorten` change it. */
    fixHeight() {
      fixedHeight = height();
    },
    grow(by: number) {
      fixedHeight = height() + by;
    },
    /** The content becomes shorter and the browser moves the position up; no event yet. */
    shorten(by: number) {
      fixedHeight = height() - by;
      current();
    },
    /** The list becomes higher and the browser moves the position up; no event yet. */
    heighten(by: number) {
      clientHeight += by;
      current();
    },
  };
};

const toggle = async (widget: VueWrapper) => {
  await widget.get(".launcher").trigger("click");
  await flushPromises();
};

const openWidget = async () => {
  const widget = mount(ChatWidget, { attachTo: document.body });
  wrappers.push(widget);
  const list = fakeLayout(widget);
  await toggle(widget);
  return { widget, list };
};

const send = async (widget: VueWrapper) => {
  await widget.get("textarea").setValue("A question");
  await widget.get("form").trigger("submit");
  await flushPromises();
};

const stream = async (text = LONG_TEXT) => {
  reply.token(text);
  await flushPromises();
};

/** An open widget with a reply in progress, long enough to scroll. */
const openWithReply = async () => {
  const opened = await openWidget();
  await send(opened.widget);
  await stream();
  return opened;
};

describe("ChatWidget following the reply", () => {
  beforeEach(() => {
    status.value = { state: "ready" };
    sendMessage.mockReset().mockImplementation(
      (_text, token) =>
        new Promise((resolve, reject) => {
          reply = { token, resolve, reject };
        })
    );
  });

  afterEach(async () => {
    wrappers.splice(0).forEach((widget) => widget.unmount());
    fakedLists.splice(0).forEach((list) => {
      Reflect.deleteProperty(list, "scrollHeight");
      Reflect.deleteProperty(list, "clientHeight");
      Reflect.deleteProperty(list, "scrollTop");
    });
    // The conversation belongs to the page, so it would stay for the next test.
    await newChat();
  });

  it.each([0, 1])("S1 follows new text from %i px before the end", async (distance) => {
    const { list } = await openWithReply();
    await list.scrollFromEnd(distance);

    await stream();

    expect(list.top()).toBe(list.end());
  });

  it.each([2, 10, 24])("F1 keeps the position after scrolling up by %i px", async (distance) => {
    const { list } = await openWithReply();
    await list.scrollBy(-distance);
    const before = list.top();

    await stream();

    expect(list.top()).toBe(before);
  });

  it("F1 does not start to follow on a second scroll event at the same position", async () => {
    const { list } = await openWithReply();
    await list.scrollBy(-10);
    await list.scrolled();
    const before = list.top();

    await stream();

    expect(list.top()).toBe(before);
  });

  it("S1 does not follow new text from 25 px before the end", async () => {
    const { list } = await openWithReply();
    await list.scrollFromEnd(25);
    const before = list.top();

    await stream();

    expect(list.top()).toBe(before);
  });

  it("F2 never pulls the list back during several small steps up", async () => {
    const { list } = await openWithReply();

    for (let step = 0; step < 5; step++) {
      await list.scrollBy(-10);
      const before = list.top();
      await stream();
      expect(list.top()).toBe(before);
    }
  });

  it.each([
    ["makes the list longer", false],
    ["adds no height", true],
  ])(
    "F3 keeps the position when text that %s arrives before the scroll event",
    async (_name, fixed) => {
      const { list } = await openWithReply();
      if (fixed) list.fixHeight();
      list.moveBy(-10);
      const before = list.top();

      await stream();
      expect(list.top()).toBe(before);

      await list.scrolled();
      if (fixed) list.grow(100);
      await stream();
      expect(list.top()).toBe(before);
    }
  );

  it("S2 follows again after the visitor scrolled back to the end", async () => {
    const { list } = await openWithReply();
    await list.scrollFromEnd(300);
    const before = list.top();
    await stream();
    expect(list.top()).toBe(before);

    await list.scrollFromEnd(0);
    await stream();

    expect(list.top()).toBe(list.end());
  });

  it("F4 follows again after scrolling down to 24 px from the end", async () => {
    const { list } = await openWithReply();
    await list.scrollBy(-300);
    await stream();

    await list.scrollFromEnd(24);
    await stream();

    expect(list.top()).toBe(list.end());
  });

  it("F4 does not follow after scrolling down to 25 px from the end", async () => {
    const { list } = await openWithReply();
    await list.scrollBy(-300);
    await stream();

    await list.scrollFromEnd(25);
    const before = list.top();
    await stream();

    expect(list.top()).toBe(before);
  });

  it("F5 follows after the content became shorter and the scroll event fired", async () => {
    const { list } = await openWithReply();
    list.fixHeight();
    list.shorten(60);
    await list.scrolled();

    list.grow(100);
    await stream();

    expect(list.top()).toBe(list.end());
  });

  // The part that arrives first adds no height, as most parts of a reply do.
  it("F5 follows after the content became shorter and text came before the event", async () => {
    const { list } = await openWithReply();
    list.fixHeight();
    list.shorten(60);

    await stream();
    await list.scrolled();
    list.grow(100);
    await stream();

    expect(list.top()).toBe(list.end());
  });

  it("F5 follows after the list became higher and the scroll event fired", async () => {
    const { list } = await openWithReply();
    list.fixHeight();
    list.heighten(60);
    await list.scrolled();

    list.grow(100);
    await stream();

    expect(list.top()).toBe(list.end());
  });

  it.each([
    ["makes the list longer", 100],
    ["adds no height", 0],
  ])(
    "F5 follows after the list became higher and text that %s came before the event",
    async (_name, added) => {
      const { list } = await openWithReply();
      list.fixHeight();
      list.heighten(60);

      list.grow(added);
      await stream();
      expect(list.top()).toBe(list.end());

      await list.scrolled();
      list.grow(100);
      await stream();
      expect(list.top()).toBe(list.end());
    }
  );

  it("S3 scrolls the incomplete sign into view", async () => {
    const { widget, list } = await openWithReply();
    reply.reject(new Error("boom"));
    await flushPromises();

    expect(widget.find(".sign").exists()).toBe(true);
    expect(list.top()).toBe(list.end());
  });

  it("S4 goes to the end when a message is sent after scrolling up, and follows", async () => {
    const { widget, list } = await openWithReply();
    await list.scrollToTop();

    await send(widget);
    expect(list.top()).toBe(list.end());

    await stream();
    expect(list.top()).toBe(list.end());
  });

  it("G1 goes to the end and follows when sending just after a step up without an event", async () => {
    const { widget, list } = await openWithReply();
    reply.resolve({ aborted: false, truncated: false });
    await flushPromises();
    list.moveBy(-10);

    await send(widget);
    expect(list.top()).toBe(list.end());

    await stream();
    expect(list.top()).toBe(list.end());
  });

  it("S4 neither scrolls nor starts to follow when the message is not sent", async () => {
    const { widget, list } = await openWithReply();
    await list.scrollToTop();
    status.value = { state: "preparing", progress: 0.5 };
    await flushPromises();

    await send(widget);
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(list.top()).toBe(0);

    await stream();
    expect(list.top()).toBe(0);
  });

  it.each([
    [
      "New chat in another widget",
      async (other: VueWrapper) => {
        await other.get('button[aria-label="New chat"]').trigger("click");
      },
    ],
    ["destroyChat()", () => destroyChat()],
  ])("S5 follows the new conversation after %s", async (_name, replace) => {
    const { list } = await openWithReply();
    const other = await openWidget();
    await list.scrollToTop();

    await replace(other.widget);
    await flushPromises();
    await send(other.widget);
    await stream();

    expect(list.top()).toBe(list.end());
  });

  it("S6 does not read the layout while closed and goes to the end on opening", async () => {
    const { widget, list } = await openWithReply();
    await toggle(widget);
    const reads = list.reads();

    await stream();
    expect(list.reads()).toBe(reads);

    await toggle(widget);
    expect(list.top()).toBe(list.end());
  });

  it("S6 goes to the end on opening after the visitor had scrolled up, and follows", async () => {
    const { widget, list } = await openWithReply();
    await list.scrollToTop();
    await toggle(widget);

    await toggle(widget);
    expect(list.top()).toBe(list.end());

    await stream();
    expect(list.top()).toBe(list.end());
  });

  it("S7 does not read the layout or move the list for a part while scrolled up", async () => {
    const { list } = await openWithReply();
    await list.scrollFromEnd(300);
    const before = list.top();
    const reads = list.reads();

    await stream();

    expect(list.reads()).toBe(reads);
    expect(list.top()).toBe(before);
  });

  it("S7 keeps the position when the reply ends while scrolled up", async () => {
    const { list } = await openWithReply();
    await list.scrollFromEnd(300);
    const before = list.top();

    reply.resolve({ aborted: false, truncated: true });
    await flushPromises();

    expect(list.top()).toBe(before);
  });

  it("S8 follows a message sent in another widget when at the end", async () => {
    const { list } = await openWithReply();
    const other = await openWidget();

    await send(other.widget);
    expect(list.top()).toBe(list.end());

    await stream();
    expect(list.top()).toBe(list.end());
  });

  it("S8 does not move a scrolled-up list for a message sent in another widget", async () => {
    const { list } = await openWithReply();
    const other = await openWidget();
    await list.scrollFromEnd(300);
    const before = list.top();

    await send(other.widget);
    await stream();

    expect(list.top()).toBe(before);
  });
});
