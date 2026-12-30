// Relative imports with the .ts extension, not "@/": vite.config.ts imports this module through
// checkSettings.ts, and the bundle of the Vite config has no "@" alias.
import { parsePositiveInteger } from "./parsePositiveInteger.ts";
import { parseCustomElementName, parseNonEmptyString } from "./parseString.ts";

// The names of all settings. env.d.ts and the settings check read this list.
export const SETTING_NAMES = [
  "VITE_MODEL_ID",
  "VITE_MAX_HISTORY_MESSAGES",
  "VITE_TEASER_DELAY_MS",
  "VITE_TEASER_VISIBLE_MS",
  "VITE_WIDGET_TAG_NAME",
  "VITE_MAX_OUTPUT_TOKENS",
  "VITE_MAX_INPUT_CHARS",
  "VITE_MAX_HISTORY_CHARS",
  "VITE_MODEL_SIZE_HINT",
] as const;

export type SettingName = (typeof SETTING_NAMES)[number];

export type RawAppEnv = { readonly [Name in SettingName]?: string };

export interface AppConfig {
  MODEL_ID: string;
  MAX_HISTORY_MESSAGES: number;
  TEASER_DELAY_MS: number;
  TEASER_VISIBLE_MS: number;
  WIDGET_TAG_NAME: string;
  MAX_OUTPUT_TOKENS: number;
  MAX_INPUT_CHARS: number;
  MAX_HISTORY_CHARS: number;
  MODEL_SIZE_HINT: string;
}

// Defaults apply when a VITE_ variable is absent (for example when the gitignored .env is missing).
// A variable that is set to an invalid value still fails loudly.
export const createAppConfig = (env: RawAppEnv): AppConfig => ({
  MODEL_ID: parseNonEmptyString(
    "VITE_MODEL_ID",
    env.VITE_MODEL_ID,
    "Qwen2.5-1.5B-Instruct-q4f16_1-MLC"
  ),
  MAX_HISTORY_MESSAGES: parsePositiveInteger(
    "VITE_MAX_HISTORY_MESSAGES",
    env.VITE_MAX_HISTORY_MESSAGES,
    12
  ),
  TEASER_DELAY_MS: parsePositiveInteger("VITE_TEASER_DELAY_MS", env.VITE_TEASER_DELAY_MS, 800),
  TEASER_VISIBLE_MS: parsePositiveInteger(
    "VITE_TEASER_VISIBLE_MS",
    env.VITE_TEASER_VISIBLE_MS,
    10000
  ),
  WIDGET_TAG_NAME: parseCustomElementName(
    "VITE_WIDGET_TAG_NAME",
    env.VITE_WIDGET_TAG_NAME,
    "ai-chat-widget"
  ),
  MAX_OUTPUT_TOKENS: parsePositiveInteger("VITE_MAX_OUTPUT_TOKENS", env.VITE_MAX_OUTPUT_TOKENS, 512),
  MAX_INPUT_CHARS: parsePositiveInteger("VITE_MAX_INPUT_CHARS", env.VITE_MAX_INPUT_CHARS, 1000),
  MAX_HISTORY_CHARS: parsePositiveInteger("VITE_MAX_HISTORY_CHARS", env.VITE_MAX_HISTORY_CHARS, 6000),
  MODEL_SIZE_HINT: parseNonEmptyString("VITE_MODEL_SIZE_HINT", env.VITE_MODEL_SIZE_HINT, "about 1 GB"),
});
