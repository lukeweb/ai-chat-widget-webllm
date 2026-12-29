export type FailureReason = "unsupported" | "network" | "storage" | "gpu" | "unknown";

// The first match wins. Library texts are those of @mlc-ai/web-llm 0.2.86, the others come from browsers.
// "WebGPU" alone must not mean "unsupported", because the device-loss text contains it too.
const REASON_PATTERNS: ReadonlyArray<readonly [FailureReason, RegExp]> = [
  [
    "unsupported",
    /WebGPUNotAvailableError|WebGPUNotFoundError|ShaderF16SupportError|FeatureSupportError|Unable to find a compatible GPU|Cannot initialize runtime because of requested|WebGPU is unavailable/,
  ],
  ["storage", /quota|Cannot fetch/i],
  [
    "gpu",
    /DeviceLostError|device was lost|out of memory|already been disposed|Engine\.unload\(\) is called|could not allocate memory|allocation failed/,
  ],
  [
    "network",
    /Failed to fetch|NetworkError|network error|Load failed|Request failed|bad (?:response )?status|dynamically imported module|Importing a module script failed/,
  ],
];

export const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

// The WebLLM worker client rejects with "Name: message" text, the same form String() gives for an Error.
export const isContextOverflow = (error: unknown): boolean =>
  /ContextWindowSizeExceededError|context window size/i.test(String(error));

export const failureReason = (error: unknown): FailureReason => {
  const text = String(error);
  return REASON_PATTERNS.find(([, pattern]) => pattern.test(text))?.[0] ?? "unknown";
};
