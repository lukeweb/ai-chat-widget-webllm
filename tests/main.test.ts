/** @jest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { MockWorker } from "./mocks/workerMock";

const waitFor = async (condition: () => boolean): Promise<void> => {
  const deadline = Date.now() + 1000;
  while (!condition()) {
    if (Date.now() >= deadline) throw new Error("Timed out waiting for expected condition");
    await new Promise<void>((resolve) => setTimeout(resolve, 5));
  }
};

const importEntry = async (tagName: string): Promise<void> => {
  jest.resetModules();
  jest.doMock("@/config/appConfig", () => ({ WIDGET_TAG_NAME: tagName }));
  await import("../src/main");
};

describe("main entry script", () => {
  let definitions: jest.Mock<(name: string, constructor: CustomElementConstructor) => void>;
  let registry: CustomElementRegistry;
  let originalDefine: CustomElementRegistry["define"];
  let originalGet: CustomElementRegistry["get"];
  let customElementGet: jest.SpiedFunction<CustomElementRegistry["get"]>;
  let consoleError: jest.SpiedFunction<typeof console.error>;
  let originalReadyState: PropertyDescriptor | undefined;

  beforeEach(() => {
    originalReadyState = Object.getOwnPropertyDescriptor(document, "readyState");
    registry = window.customElements;
    originalDefine = registry.define.bind(registry);
    originalGet = registry.get.bind(registry);
    document.body.innerHTML = "";
    MockWorker.instances = [];
    definitions = jest.fn((name: string, constructor: CustomElementConstructor) => {
      originalDefine(name, constructor);
    });
    customElementGet = jest.spyOn(registry, "get").mockImplementation(originalGet);
    jest.spyOn(registry, "define").mockImplementation((name, constructor) => {
      definitions(name, constructor);
    });
    consoleError = jest.spyOn(console, "error").mockImplementation(() => undefined);
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.resetModules();
    jest.dontMock("@/config/appConfig");
    jest.dontMock("../src/components/ChatWidget.ce.vue");
    jest.dontMock("vue");
    jest.restoreAllMocks();
    if (originalReadyState) Object.defineProperty(document, "readyState", originalReadyState);
    else Reflect.deleteProperty(document, "readyState");
    document.body.innerHTML = "";
  });

  it("R1 mounts after DOMContentLoaded while the document is loading", async () => {
    Object.defineProperty(document, "readyState", { configurable: true, value: "loading" });
    await importEntry("x-r1-widget");
    expect(document.querySelector("x-r1-widget")).toBeNull();

    document.dispatchEvent(new Event("DOMContentLoaded"));
    await waitFor(() => document.querySelector("x-r1-widget") !== null);
    expect(document.querySelector("x-r1-widget")).not.toBeNull();
  });

  it("R2 mounts immediately when the document is already parsed", async () => {
    Object.defineProperty(document, "readyState", { configurable: true, value: "interactive" });
    await importEntry("x-r2-widget");
    await waitFor(() => document.querySelector("x-r2-widget") !== null);
    expect(document.querySelector("x-r2-widget")).not.toBeNull();
  });

  it("R3 loading the entry twice defines and mounts only once", async () => {
    Object.defineProperty(document, "readyState", { configurable: true, value: "complete" });
    await importEntry("x-r3-widget");
    await waitFor(() => document.querySelector("x-r3-widget") !== null);
    const previousGetCount = customElementGet.mock.calls.length;
    jest.resetModules();
    jest.doMock("@/config/appConfig", () => ({ WIDGET_TAG_NAME: "x-r3-widget" }));
    await jest.isolateModulesAsync(async () => {
      await import("../src/main");
    });
    await waitFor(() => definitions.mock.calls.length >= 2 || customElementGet.mock.calls.length > previousGetCount);
    expect(document.querySelectorAll("x-r3-widget")).toHaveLength(1);
    expect(definitions).toHaveBeenCalledTimes(1);
  });

  it("R4 does not define a name already registered", async () => {
    Object.defineProperty(document, "readyState", { configurable: true, value: "complete" });
    originalDefine("x-r4-widget", class extends HTMLElement {});
    await importEntry("x-r4-widget");
    await waitFor(() => document.querySelector("x-r4-widget") !== null);
    expect(document.querySelector("x-r4-widget")).not.toBeNull();
    expect(definitions.mock.calls.filter(([name]) => name === "x-r4-widget")).toHaveLength(0);
  });

  it("R5 copies settings from the marked script", async () => {
    Object.defineProperty(document, "readyState", { configurable: true, value: "complete" });
    document.body.innerHTML = '<script data-ai-chat-widget data-content-src="/kb.json" data-lang="pl"></script>';
    await importEntry("x-r5-widget");
    await waitFor(() => document.querySelector("x-r5-widget") !== null);
    const element = document.querySelector("x-r5-widget");
    expect(element?.getAttribute("content-src")).toBe("/kb.json");
    expect(element?.getAttribute("lang")).toBe("pl");
  });

  it("R6 keeps a pre-created element and ignores script settings", async () => {
    Object.defineProperty(document, "readyState", { configurable: true, value: "complete" });
    document.body.innerHTML = '<script data-ai-chat-widget data-content-src="/kb.json" data-lang="pl"></script><x-r6-widget lang="en"></x-r6-widget>';
    await importEntry("x-r6-widget");
    await waitFor(() => definitions.mock.calls.length === 1);
    expect(definitions).toHaveBeenCalledTimes(1);
    expect(document.querySelectorAll("x-r6-widget")).toHaveLength(1);
    expect(document.querySelector("x-r6-widget")?.getAttribute("content-src")).toBeNull();
    expect(document.querySelector("x-r6-widget")?.getAttribute("lang")).toBe("en");
  });

  it("R7 passes the marked script nonce to Vue even when an element exists", async () => {
    Object.defineProperty(document, "readyState", { configurable: true, value: "complete" });
    document.body.innerHTML = '<script data-ai-chat-widget nonce="host-nonce"></script><x-r7-widget></x-r7-widget>';
    const realVue = jest.requireActual<typeof import("vue")>("vue");
    const defineCustomElement = jest.fn(realVue.defineCustomElement);
    jest.doMock("vue", () => ({ ...realVue, defineCustomElement }));
    await importEntry("x-r7-widget");
    await waitFor(() => defineCustomElement.mock.calls.length === 1);
    expect(defineCustomElement).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ nonce: "host-nonce" }));
  });

  it("R7 leaves the Vue nonce option absent when the marked script has no nonce", async () => {
    Object.defineProperty(document, "readyState", { configurable: true, value: "complete" });
    document.body.innerHTML = '<script data-ai-chat-widget></script><x-r7-no-nonce-widget></x-r7-no-nonce-widget>';
    const realVue = jest.requireActual<typeof import("vue")>("vue");
    const defineCustomElement = jest.fn(realVue.defineCustomElement);
    jest.doMock("vue", () => ({ ...realVue, defineCustomElement }));
    await importEntry("x-r7-no-nonce-widget");
    await waitFor(() => defineCustomElement.mock.calls.length === 1);
    const options = defineCustomElement.mock.calls[0]?.[1];
    expect(options?.nonce).toBeUndefined();
  });

  it("R8 logs a failed chat import with the widget prefix and adds no element", async () => {
    Object.defineProperty(document, "readyState", { configurable: true, value: "complete" });
    jest.doMock("../src/components/ChatWidget.ce.vue", () => {
      throw new Error("chunk unavailable");
    });
    await importEntry("x-r8-widget");
    await waitFor(() => consoleError.mock.calls.length > 0);
    expect(consoleError.mock.calls[0]?.[0]).toContain("[ai-widget]");
    expect(document.querySelector("x-r8-widget")).toBeNull();
  });

  it("C destroy() on the mounted element calls destroyChat of the conversation once", async () => {
    Object.defineProperty(document, "readyState", { configurable: true, value: "complete" });
    const destroyChat = jest.fn(async () => undefined);
    jest.doMock("@/services/conversation", () => ({ destroyChat }));
    jest.doMock("../src/components/ChatWidget.ce.vue", () => ({ default: {} }));
    try {
      await importEntry("x-destroy-widget");
      await waitFor(() => document.querySelector("x-destroy-widget") !== null);
      const element = document.querySelector<HTMLElement & { destroy(): Promise<void> }>(
        "x-destroy-widget"
      );

      await element?.destroy();

      expect(destroyChat).toHaveBeenCalledTimes(1);
    } finally {
      jest.dontMock("@/services/conversation");
    }
  });

  it("R9 mounting does not start the model", async () => {
    Object.defineProperty(document, "readyState", { configurable: true, value: "complete" });
    const startEngine = jest.fn();
    jest.doMock("@/services/aiEngine", () => ({ startEngine }));
    jest.doMock("../src/components/ChatWidget.ce.vue", () => ({ default: {} }));
    await importEntry("x-r9-widget");
    await waitFor(() => document.querySelector("x-r9-widget") !== null);
    expect(customElementGet).toHaveBeenCalledWith("x-r9-widget");
    expect(MockWorker.instances).toHaveLength(0);
    expect(startEngine).not.toHaveBeenCalled();
  });
});
