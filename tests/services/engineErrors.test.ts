import { describe, expect, it } from "@jest/globals";
import { errorMessage, failureReason, isContextOverflow } from "../../src/services/engineErrors";

const namedError = (name: string, message: string): Error => {
  const error = new Error(message);
  error.name = name;
  return error;
};

describe("failureReason", () => {
  it.each([
    // Library texts of @mlc-ai/web-llm 0.2.86, as the worker client reports them
    ["unsupported", "WebGPUNotAvailableError: WebGPU is not supported in your current environment, but it is necessary to run the WebLLM engine."],
    ["unsupported", "WebGPUNotFoundError: Cannot find WebGPU in the environment"],
    ["unsupported", "ShaderF16SupportError: This model requires WebGPU extension shader-f16, which is not enabled in this browser."],
    ["unsupported", "FeatureSupportError: This model requires feature shader-f16, which is not yet supported by this browser."],
    ["unsupported", "Error: Unable to find a compatible GPU. This issue might be because your computer doesn't have a GPU, or your system settings are not configured properly."],
    ["unsupported", "Error: Cannot initialize runtime because of requested maxBufferSize exceeds limit."],
    ["unsupported", "Error: WebGPU is unavailable or no compatible adapter was found."],
    ["storage", "Error: Cannot fetch https://models.example/params_shard_0.bin"],
    ["gpu", "DeviceLostError: The WebGPU device was lost while loading the model. This issue often occurs due to running out of memory (OOM)."],
    ["gpu", "Error: Object has already been disposed"],
    ["gpu", "Engine.unload() is called."],
    // The worker's own device-loss report
    ["gpu", "Uncaught Error: WebGPU device was lost: destroyed"],
    // Browser texts
    ["storage", "QuotaExceededError: The operation failed."],
    ["storage", "UnknownError: Quota exceeded."],
    ["gpu", "InternalError: out of memory"],
    ["gpu", "RangeError: WebAssembly.Memory(): could not allocate memory"],
    ["gpu", "RangeError: Array buffer allocation failed"],
    ["network", "TypeError: Failed to fetch"],
    ["network", "TypeError: NetworkError when attempting to fetch resource."],
    ["network", "TypeError: network error"],
    ["network", "TypeError: Load failed"],
    ["network", "NetworkError: Cache.add() encountered a network error"],
    ["network", "TypeError: Failed to execute 'add' on 'Cache': Request failed"],
    ["network", "TypeError: Cache got a bad status"],
    ["network", "TypeError: Cache.add() encountered bad response status"],
    ["network", "TypeError: error loading dynamically imported module: chunk.js"],
    ["network", "TypeError: Importing a module script failed."],
    ["unknown", "RuntimeError: unreachable"],
    ["unknown", ""],
  ])("gives %s for the text %j", (reason, text) => {
    expect(failureReason(text)).toBe(reason);
  });

  it("uses the name and the message of error objects", () => {
    expect(failureReason(namedError("QuotaExceededError", "The operation failed."))).toBe("storage");
    expect(failureReason(new TypeError("Failed to fetch"))).toBe("network");
  });

  it("uses the first matching reason when several match", () => {
    expect(failureReason("FeatureSupportError: quota")).toBe("unsupported");
    expect(failureReason("QuotaExceededError: out of memory")).toBe("storage");
    expect(failureReason("DeviceLostError: Failed to fetch")).toBe("gpu");
  });

  it("gives unknown for values that are not failures at all", () => {
    expect(failureReason(undefined)).toBe("unknown");
    expect(failureReason({ code: 1 })).toBe("unknown");
  });
});

describe("isContextOverflow", () => {
  it.each([
    ["the error name", namedError("ContextWindowSizeExceededError", "Too long")],
    ["the error message", new Error("Prompt tokens exceed context window size: number of prompt tokens: 5000")],
    ["plain text", "ContextWindowSizeExceededError: Prompt tokens exceed context window size: number of prompt tokens: 5000"],
  ])("recognises an overflow by %s", (_source, error) => {
    expect(isContextOverflow(error)).toBe(true);
  });

  it("does not recognise other failures", () => {
    expect(isContextOverflow(new Error("GPU lost"))).toBe(false);
    expect(isContextOverflow("DeviceLostError: The WebGPU device was lost")).toBe(false);
    expect(isContextOverflow(undefined)).toBe(false);
  });
});

describe("errorMessage", () => {
  it("returns the message of an error object and plain text as it is", () => {
    expect(errorMessage(new TypeError("Failed to fetch"))).toBe("Failed to fetch");
    expect(errorMessage("TypeError: Failed to fetch")).toBe("TypeError: Failed to fetch");
  });
});
