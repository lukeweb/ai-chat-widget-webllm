import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseEnv } from "node:util";
import { describe, expect, it } from "@jest/globals";
import { createAppConfig, SETTING_NAMES } from "../../src/config/createAppConfig";
import type { RawAppEnv } from "../../src/config/createAppConfig";

const examplePath = resolve(__dirname, "../../.env.example");

describe(".env.example", () => {
  it("lists exactly the widget setting names", () => {
    const parsed = parseEnv(readFileSync(examplePath, "utf8"));

    expect(Object.keys(parsed).sort()).toEqual([...SETTING_NAMES].sort());
  });

  it("produces the same configuration as an empty environment", () => {
    const parsed = parseEnv(readFileSync(examplePath, "utf8"));

    expect(createAppConfig(parsed as RawAppEnv)).toEqual(createAppConfig({}));
  });
});
