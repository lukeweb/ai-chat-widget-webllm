import { describe, expect, it } from "@jest/globals";
import { checkSettings } from "../../src/config/checkSettings";

describe("checkSettings", () => {
  it("accepts an empty environment and valid settings", () => {
    expect(checkSettings({})).toEqual({ errors: [], unknown: [] });
    expect(
      checkSettings({
        VITE_MODEL_ID: "not-a-known-model-id",
        VITE_MAX_HISTORY_MESSAGES: "4",
        VITE_TEASER_DELAY_MS: "100",
        VITE_TEASER_VISIBLE_MS: "200",
        VITE_WIDGET_TAG_NAME: "custom-chat",
        VITE_MAX_OUTPUT_TOKENS: "64",
        VITE_MAX_INPUT_CHARS: "200",
        VITE_MAX_HISTORY_CHARS: "3000",
        VITE_MODEL_SIZE_HINT: "2 GB",
      })
    ).toEqual({ errors: [], unknown: [] });
  });

  it.each([
    ["VITE_MODEL_ID", " "],
    ["VITE_MAX_HISTORY_MESSAGES", "0"],
    ["VITE_TEASER_DELAY_MS", "invalid"],
    ["VITE_TEASER_VISIBLE_MS", ""],
    ["VITE_WIDGET_TAG_NAME", "chat"],
    ["VITE_MAX_OUTPUT_TOKENS", "0"],
    ["VITE_MAX_INPUT_CHARS", "invalid"],
    ["VITE_MAX_HISTORY_CHARS", "-1"],
    ["VITE_MODEL_SIZE_HINT", " "],
  ])("reports invalid setting %s", (name, value) => {
    const result = checkSettings({ [name]: value });

    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toContain(name);
  });

  it("reports every invalid setting in one result", () => {
    const result = checkSettings({
      VITE_MAX_INPUT_CHARS: "0",
      VITE_WIDGET_TAG_NAME: "chat",
      VITE_MODEL_SIZE_HINT: " ",
    });

    expect(result.errors).toHaveLength(3);
    expect(result.errors.join("\n")).toContain("VITE_MAX_INPUT_CHARS");
    expect(result.errors.join("\n")).toContain("VITE_WIDGET_TAG_NAME");
    expect(result.errors.join("\n")).toContain("VITE_MODEL_SIZE_HINT");
  });

  it("returns unknown VITE_ names without including their values", () => {
    const result = checkSettings({ VITE_MISSPELLED_SETTING: "private-value" });

    expect(result.unknown).toEqual(["VITE_MISSPELLED_SETTING"]);
    expect(result.unknown.join(" ")).not.toContain("private-value");
  });

  it("ignores names without the VITE_ prefix", () => {
    expect(checkSettings({ MODE: "development", NODE_ENV: "test" })).toEqual({
      errors: [],
      unknown: [],
    });
  });
});
