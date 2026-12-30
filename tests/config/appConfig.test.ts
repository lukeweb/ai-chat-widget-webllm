import { afterEach, describe, expect, it, jest } from "@jest/globals";

const setEnvironment = (value: Record<string, string>) => {
  Object.defineProperty(globalThis, "__APP_CONFIG_ENV__", { configurable: true, value });
};

const loadConfig = async () => {
  jest.resetModules();
  return import("../../src/config/appConfig");
};

describe("real appConfig module", () => {
  afterEach(() => {
    Reflect.deleteProperty(globalThis, "__APP_CONFIG_ENV__");
    jest.resetModules();
  });

  it("exports defaults when no settings are provided", async () => {
    setEnvironment({});

    expect(await loadConfig()).toMatchObject({
      MODEL_ID: "Qwen2.5-1.5B-Instruct-q4f16_1-MLC",
      WIDGET_TAG_NAME: "ai-chat-widget",
      MAX_INPUT_CHARS: 1000,
    });
  });

  it("exports a provided setting", async () => {
    setEnvironment({ VITE_WIDGET_TAG_NAME: "support-chat" });

    expect((await loadConfig()).WIDGET_TAG_NAME).toBe("support-chat");
  });

  it("throws on import and names an invalid setting", async () => {
    setEnvironment({ VITE_MAX_INPUT_CHARS: "invalid" });
    jest.resetModules();

    await expect(import("../../src/config/appConfig")).rejects.toThrow("VITE_MAX_INPUT_CHARS");
  });

  it("keeps the alias mapped to the test configuration mock", async () => {
    const config = await import("@/config/appConfig");
    expect(config.MODEL_ID).toBe("test-model");
  });
});
