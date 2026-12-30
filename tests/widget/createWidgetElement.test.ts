/**
 * @jest-environment jsdom
 */
import { ReadableStream as NodeReadableStream } from "node:stream/web";
import { TextDecoder as NodeTextDecoder, TextEncoder as NodeTextEncoder } from "node:util";
import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { contentReady, getContent, loadContent } from "../../src/services/content";
import { createWidgetElement } from "../../src/widget/createWidgetElement";

let tagCounter = 0;

const setup = () => {
  const loadContent = jest.fn<(src?: string) => Promise<void>>().mockResolvedValue(undefined);
  const destroyEngine = jest.fn<() => Promise<void>>().mockResolvedValue(undefined);
  const baseConnected = jest.fn();
  class Base extends HTMLElement {
    connectedCallback(): void {
      baseConnected();
    }
  }
  const tag = `test-widget-${++tagCounter}`;
  customElements.define(tag, createWidgetElement(Base, { loadContent, destroyEngine }));
  return { tag, loadContent, destroyEngine, baseConnected };
};

describe("createWidgetElement", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("loads content from the content-src attribute on connect and keeps the base behavior", () => {
    const { tag, loadContent, baseConnected } = setup();
    const element = document.createElement(tag);
    element.setAttribute("content-src", " /kb.json ");

    document.body.appendChild(element);

    expect(loadContent).toHaveBeenCalledWith("/kb.json");
    expect(baseConnected).toHaveBeenCalledTimes(1);
  });

  it("restores the defaults (undefined source) when no attribute is set", () => {
    const { tag, loadContent } = setup();

    document.body.appendChild(document.createElement(tag));

    expect(loadContent).toHaveBeenCalledWith(undefined);
  });

  it("reloads content when content-src changes while connected, but not while detached", () => {
    const { tag, loadContent } = setup();
    const element = document.createElement(tag);
    element.setAttribute("content-src", "/before-connect.json");
    expect(loadContent).not.toHaveBeenCalled();

    document.body.appendChild(element);
    element.setAttribute("content-src", "/after.json");

    expect(loadContent.mock.calls).toEqual([["/before-connect.json"], ["/after.json"]]);
  });

  it("does not destroy the engine when the element is removed", () => {
    const { tag, destroyEngine } = setup();
    const element = document.createElement(tag);
    document.body.appendChild(element);

    element.remove();

    expect(destroyEngine).not.toHaveBeenCalled();
  });

  it("destroy() removes the element and unloads the engine", async () => {
    const { tag, destroyEngine } = setup();
    const element = document.createElement(tag) as HTMLElement & { destroy(): Promise<void> };
    document.body.appendChild(element);

    await element.destroy();

    expect(element.isConnected).toBe(false);
    expect(destroyEngine).toHaveBeenCalledTimes(1);
  });
});

describe("createWidgetElement with the content service", () => {
  const originalFetch = globalThis.fetch;
  const originalTextDecoder = globalThis.TextDecoder;
  let fetchMock: jest.Mock<typeof fetch>;

  // jsdom has no Response, so a plain object with the members the loader reads stands in for it.
  const createResponse = (): Response => {
    const file = JSON.stringify({
      systemPrompt: "Prompt",
      contact: "Call 123",
      knowledgeBase: { en: [{ title: "Tyres", content: "We sell tyres.", keywords: [] }] },
    });
    const body = new NodeReadableStream({
      start(controller) {
        controller.enqueue(new NodeTextEncoder().encode(file));
        controller.close();
      },
    });
    return { ok: true, status: 200, body } as unknown as Response;
  };
  const defineWidget = (tag: string) =>
    customElements.define(
      tag,
      createWidgetElement(class extends HTMLElement {}, {
        loadContent,
        destroyEngine: async () => undefined,
      })
    );
  const createElement = (tag: string): HTMLElement => {
    const element = document.createElement(tag);
    element.setAttribute("content-src", "/kb.json");
    return element;
  };

  beforeEach(() => {
    fetchMock = jest.fn<typeof fetch>(async () => createResponse());
    globalThis.fetch = fetchMock;
    globalThis.TextDecoder = NodeTextDecoder as typeof globalThis.TextDecoder;
  });

  afterEach(async () => {
    document.body.innerHTML = "";
    await loadContent(undefined);
    globalThis.fetch = originalFetch;
    globalThis.TextDecoder = originalTextDecoder;
  });

  it("requests the content once for an element in the page before registration", async () => {
    const tag = `test-widget-${++tagCounter}`;
    document.body.appendChild(createElement(tag));

    defineWidget(tag);
    await contentReady();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(getContent()?.contact).toBe("Call 123");
  });

  it("does not request the content again when the element is moved", async () => {
    const tag = `test-widget-${++tagCounter}`;
    defineWidget(tag);
    const container = document.body.appendChild(document.createElement("div"));
    const element = document.body.appendChild(createElement(tag));

    container.appendChild(element);
    await contentReady();
    document.body.appendChild(element);
    await contentReady();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(getContent()?.contact).toBe("Call 123");
  });

  it("does not request the content again when the element is re-created", async () => {
    const tag = `test-widget-${++tagCounter}`;
    defineWidget(tag);
    const element = document.body.appendChild(createElement(tag));
    await contentReady();

    element.remove();
    document.body.appendChild(createElement(tag));
    await contentReady();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(getContent()?.contact).toBe("Call 123");
  });
});
