// Security tests of the settings check: a VITE_ name that is not a setting may hold a private value
// set by mistake, and variables without the prefix are not the widget's business.
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { describe, it, expect } from "@jest/globals";
import { checkSettings } from "../../src/config/checkSettings";

describe("checkSettings security", () => {
  it("SEC1: never returns the value of an unknown name", () => {
    const env: Record<string, string> = {
      VITE_PRIVATE_THING: "made-up-value-111",
      VITE_MAX_INPUT_CHAR: "made-up-value-222",
      vite_max_input_chars: "made-up-value-333",
      VITE_MAX_INPUT_CHARS: "0",
    };

    const result = checkSettings(env);

    expect(result.errors).toHaveLength(1);
    expect(result.unknown).toEqual(
      expect.arrayContaining(["VITE_PRIVATE_THING", "VITE_MAX_INPUT_CHAR"]),
    );
    expect(result.unknown).toHaveLength(2);
    expect(JSON.stringify(result)).not.toContain("made-up-value");
  });

  it("SEC2: returns neither the name nor the value of a variable without the VITE_ prefix", () => {
    const env: Record<string, string> = {
      PRIVATE_THING: "made-up-value-444",
      MY_VITE_THING: "made-up-value-555",
      vite_lowercase_thing: "made-up-value-666",
      VITETHING: "made-up-value-777",
    };

    expect(checkSettings(env)).toEqual({ errors: [], unknown: [] });

    const withInvalidSetting = checkSettings({ ...env, VITE_MAX_INPUT_CHARS: "0" });
    const returned = JSON.stringify(withInvalidSetting);

    expect(withInvalidSetting.errors).toHaveLength(1);
    expect(withInvalidSetting.unknown).toEqual([]);
    for (const [name, value] of Object.entries(env)) {
      expect(returned).not.toContain(name);
      expect(returned).not.toContain(value);
    }
  });

  it("SEC4: object prototype names neither make the check throw nor skip a setting", () => {
    // Object.fromEntries makes "__proto__" an own property, which an object literal would not.
    const env: Record<string, string> = Object.fromEntries([
      ["__proto__", "made-up-value-888"],
      ["VITE___PROTO__", "made-up-value-123"],
      ["VITE_MAX_INPUT_CHARS", "0"],
      ["VITE_constructor", "made-up-value-234"],
      ["VITE_toString", "made-up-value-345"],
      ["VITE_hasOwnProperty", "made-up-value-456"],
      ["constructor", "made-up-value-567"],
      ["VITE_WIDGET_TAG_NAME", "chat"],
    ]);

    const result = checkSettings(env);

    expect(result.errors).toHaveLength(2);
    expect(result.errors.join("\n")).toContain("VITE_MAX_INPUT_CHARS");
    expect(result.errors.join("\n")).toContain("VITE_WIDGET_TAG_NAME");
    expect([...result.unknown].sort()).toEqual([
      "VITE___PROTO__",
      "VITE_constructor",
      "VITE_hasOwnProperty",
      "VITE_toString",
    ]);
    expect(JSON.stringify(result)).not.toContain("made-up-value");
  });
});

describe("vite build security", () => {
  const root = resolve(__dirname, "../..");
  const buildTimeLimitMs = 150_000;

  it(
    "SEC3: the terminal output shows no unknown value and nothing of an unprefixed variable",
    () => {
      const outDir = mkdtempSync(join(tmpdir(), "settings-security-"));
      try {
        const child = spawnSync(
          process.execPath,
          [join(root, "node_modules/vite/bin/vite.js"), "build", "--outDir", outDir],
          {
            cwd: root,
            // Nothing is inherited from the test process.
            env: {
              PATH: dirname(process.execPath),
              VITE_MAX_INPUT_CHARS: "0",
              VITE_PRIVATE_THING: "made-up-value-123",
              PRIVATE_UNPREFIXED_THING: "made-up-value-987",
            },
            encoding: "utf8",
            timeout: buildTimeLimitMs,
            killSignal: "SIGKILL",
            maxBuffer: 10 * 1024 * 1024,
          },
        );

        expect(child.error).toBeUndefined();
        expect(child.status).toBe(1);

        const output = `${child.stdout}\n${child.stderr}`;
        // Shows that the settings check is what stopped the build.
        expect(output).toContain("VITE_MAX_INPUT_CHARS");
        // The warning for the unknown name is not asserted: the design does not say whether it
        // comes out when the same run stops with an error.
        expect(output).not.toContain("made-up-value-123");
        expect(output).not.toContain("PRIVATE_UNPREFIXED_THING");
        expect(output).not.toContain("made-up-value-987");
      } finally {
        rmSync(outDir, { recursive: true, force: true });
      }
    },
    buildTimeLimitMs + 30_000,
  );
});
