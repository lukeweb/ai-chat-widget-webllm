/** @jest-environment node */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "@jest/globals";

const projectRoot = resolve(__dirname, "../..");
const temporaryFolders: string[] = [];

const runVite = (args: string[], settings: Record<string, string>) =>
  spawnSync(process.execPath, ["node_modules/vite/bin/vite.js", ...args], {
    cwd: projectRoot,
    env: { PATH: process.env.PATH ?? "", ...settings },
    encoding: "utf8",
    timeout: 20_000,
  });

const resolveViteConfig = (settings: Record<string, string>) =>
  spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      "import { resolveConfig } from 'vite'; await resolveConfig({}, 'build');",
    ],
    {
      cwd: projectRoot,
      env: { PATH: process.env.PATH ?? "", ...settings },
      encoding: "utf8",
      timeout: 20_000,
    }
  );

afterEach(() => {
  for (const folder of temporaryFolders.splice(0)) {
    rmSync(folder, { recursive: true, force: true });
  }
});

describe("Vite settings check", () => {
  it("rejects all invalid build settings before writing output", () => {
    const outputFolder = mkdtempSync(join(tmpdir(), "vite-settings-build-"));
    temporaryFolders.push(outputFolder);

    const result = runVite(
      ["build", "--outDir", outputFolder],
      {
        VITE_MAX_INPUT_CHARS: "0",
        VITE_WIDGET_TAG_NAME: "chat",
        VITE_UNRECOGNIZED_SETTING: "placeholder",
      }
    );

    expect(result.error).toBeUndefined();
    expect(result.signal).toBeNull();
    expect(result.status).toBe(1);
    const output = `${result.stdout}\n${result.stderr}`;
    expect(output).toContain("VITE_MAX_INPUT_CHARS");
    expect(output).toContain("VITE_WIDGET_TAG_NAME");
    expect(output).not.toContain("placeholder");
    expect(readdirSync(outputFolder)).toEqual([]);
  }, 30_000);

  it("rejects starting the development server with an invalid setting", () => {
    const result = runVite(["--host", "127.0.0.1"], { VITE_MAX_INPUT_CHARS: "0" });

    expect(result.error).toBeUndefined();
    expect(result.signal).toBeNull();
    expect(result.status).toBe(1);
    expect(`${result.stdout}\n${result.stderr}`).toContain("VITE_MAX_INPUT_CHARS");
  }, 30_000);

  it("warns about an unknown VITE_ setting without printing values or unrelated names", () => {
    const result = resolveViteConfig({
      VITE_MAX_INPUT_CHARS: "200",
      VITE_MAX_INPUT_CHAR: "made-up-value-9371",
      WIDGET_PRIVATE_NAME: "unprefixed-value-4826",
    });
    const output = `${result.stdout}\n${result.stderr}`;

    expect(result.error).toBeUndefined();
    expect(result.signal).toBeNull();
    expect(result.status).toBe(0);
    expect(output).toContain("VITE_MAX_INPUT_CHAR");
    expect(output).not.toContain("made-up-value-9371");
    expect(output).not.toContain("WIDGET_PRIVATE_NAME");
    expect(output).not.toContain("unprefixed-value-4826");
  });
});
