import type {
  MLCEngineInterface,
  ChatCompletionMessageParam,
  ChatCompletionChunk,
} from "@mlc-ai/web-llm";
import { readonly, shallowRef } from "vue";
import {
  MAX_HISTORY_CHARS,
  MAX_HISTORY_MESSAGES,
  MAX_INPUT_CHARS,
  MAX_OUTPUT_TOKENS,
  MODEL_ID,
} from "@/config/appConfig";
import { contentReady } from "@/services/content";
import { buildSystemPrompt, buildUserMessage } from "@/services/prompt";
import { createEngineWorker } from "./engineWorker";
import { errorMessage, failureReason, isContextOverflow, type FailureReason } from "./engineErrors";
import { retrieve } from "./retriever";

let engine: MLCEngineInterface | null = null;
let initPromise: Promise<void> | null = null;
// Set from creation, so it also identifies the current loading attempt.
let worker: Worker | null = null;
// Aborted by destruction and then replaced; every pending start and load is rejected through it.
let initController = new AbortController();

/** Abort reason of a message ended by the visitor or by destruction, not by a failure. */
const STOPPED = Symbol("stopped");
// Belongs to the running message; null while nothing is being generated.
let messageController: AbortController | null = null;
let settleWaiters: Array<() => void> = [];
const mutableIsGenerating = shallowRef(false);
export const isGenerating = readonly(mutableIsGenerating);
let initGeneration = 0;

export type ModelStatus =
  | { state: "idle" }
  | { state: "preparing"; progress: number }
  | { state: "initializing" }
  | { state: "ready" }
  | { state: "error"; message: string; reason: FailureReason }
  | { state: "cancelled" };

const mutableModelStatus = shallowRef<ModelStatus>({ state: "idle" });
export const modelStatus = readonly(mutableModelStatus);

const history: ChatCompletionMessageParam[] = [];

export class InputTooLongError extends Error {
  constructor(readonly maxChars: number) {
    super(`Message is longer than ${maxChars} characters`);
    this.name = "InputTooLongError";
  }
}

export class ContextOverflowError extends Error {
  constructor(options?: ErrorOptions) {
    super("The conversation no longer fits into the model's context window", options);
    this.name = "ContextOverflowError";
  }
}

/** The configured content could not be loaded, so there is nothing to answer from. */
export class ContentUnavailableError extends Error {
  constructor() {
    super("The assistant's content is unavailable");
    this.name = "ContentUnavailableError";
  }
}

export const isWebGpuAvailable = async (): Promise<boolean> => {
  if (typeof window === "undefined" || !navigator.gpu) return false;

  try {
    return (await navigator.gpu.requestAdapter()) != null;
  } catch {
    return false;
  }
};

const INITIALIZATION_CANCELLED_MESSAGE = "Model initialization was cancelled";

const rejectOnDestroy = (reject: (error: Error) => void): void => {
  const { signal } = initController;
  signal.addEventListener("abort", () => reject(signal.reason), { once: true });
};

const reportFailure = (description: string, error: unknown): void => {
  mutableModelStatus.value = {
    state: "error",
    message: errorMessage(error),
    reason: failureReason(error),
  };
  console.error(`[ai-widget] ${description}`, error);
};

/** Ends a loaded engine that no longer works. The history stays, so the conversation can continue. */
const failEngine = (error: unknown): void => {
  const failedWorker = worker;
  engine = null;
  worker = null;
  initPromise = null;

  failedWorker?.terminate();
  reportFailure("engine failed", error);
  messageController?.abort(error);
};

export const initializeModel = async (): Promise<void> => {
  if (mutableModelStatus.value.state === "ready") return;
  if (initPromise) return initPromise;

  const generation = initGeneration;
  mutableModelStatus.value = { state: "initializing" };

  try {
    // The browser may never answer the adapter request, so destruction does not wait for it.
    const destroyed = new Promise<never>((_, reject) => rejectOnDestroy(reject));
    if (!(await Promise.race([isWebGpuAvailable(), destroyed]))) {
      throw new Error("WebGPU is unavailable or no compatible adapter was found.");
    }
    if (generation !== initGeneration) {
      throw new Error(INITIALIZATION_CANCELLED_MESSAGE);
    }

    await initEngine((progress, text) => {
      if (text.startsWith("Fetching param cache")) {
        mutableModelStatus.value = { state: "preparing", progress };
      } else {
        // Other progress values describe cache loading or GPU setup, not total download progress.
        mutableModelStatus.value = { state: "initializing" };
      }
    });
    if (generation !== initGeneration) {
      throw new Error(INITIALIZATION_CANCELLED_MESSAGE);
    }

    mutableModelStatus.value = { state: "ready" };
  } catch (error) {
    if (generation !== initGeneration) {
      throw error;
    }

    reportFailure("model initialization failed", error);
    throw error;
  }
};

export const initEngine = async (onProgress: (p: number, text: string) => void): Promise<void> => {
  if (!initPromise) {
    const newWorker = createEngineWorker();
    worker = newWorker;

    // WebLLM never settles its requests when the worker dies, so the load is raced against this.
    const failure = new Promise<never>((_, reject) => {
      rejectOnDestroy(reject);
      const onWorkerFailure = (event: Event, message: string): void => {
        event.preventDefault();
        if (worker !== newWorker) return;

        const error = new Error(message);
        reject(error);
        if (engine) failEngine(error);
      };
      newWorker.addEventListener("error", (event) =>
        // A script that cannot be loaded gives an event without a message.
        onWorkerFailure(event, event.message || "The AI engine worker failed to load or crashed")
      );
      newWorker.addEventListener("messageerror", (event) =>
        onWorkerFailure(event, "A message from the AI engine worker could not be read")
      );
    });

    // WebLLM is loaded on demand so that it stays out of the entry bundle.
    const load = import("@mlc-ai/web-llm").then(({ CreateWebWorkerMLCEngine }) =>
      CreateWebWorkerMLCEngine(newWorker, MODEL_ID, {
        initProgressCallback: (r) => {
          // An abandoned attempt must not overwrite the status with late progress events.
          if (worker === newWorker) onProgress(r.progress, r.text);
        },
      })
    );

    initPromise = Promise.race([load, failure])
      .then((created) => {
        // Destroyed just as the load finished: the failure promise is already rejected.
        if (worker !== newWorker) return failure;
        engine = created;
      })
      .catch((error) => {
        newWorker.terminate();
        if (worker === newWorker) {
          worker = null;
          initPromise = null;
        }

        throw error;
      });
  }

  return initPromise;
};

const recordExchange = (userMessage: string, assistantMessage: string): void => {
  if (!assistantMessage) return;
  history.push({ role: "user", content: userMessage });
  history.push({ role: "assistant", content: assistantMessage });
  trimHistory();
};

const historyChars = (): number =>
  history.reduce((total, message) => total + String(message.content ?? "").length, 0);

// Drops the oldest user/assistant pairs until both the message-count and the character budget hold.
const trimHistory = (): void => {
  while (
    history.length >= 2 &&
    (history.length > MAX_HISTORY_MESSAGES || historyChars() > MAX_HISTORY_CHARS)
  ) {
    history.splice(0, 2);
  }
};

/** Closes an unfinished stream, also one that arrives late, so that the worker releases the model. */
const closeStream = async (
  request: Promise<AsyncIterator<ChatCompletionChunk>> | null
): Promise<void> => {
  try {
    await (await request)?.return?.();
  } catch {
    // The message has already settled, and a stream that failed needs no closing.
  }
};

export const sendMessage = async (
  userMessage: string,
  onToken: (t: string) => void
): Promise<{ text: string; truncated: boolean; aborted?: boolean }> => {
  const currentEngine = engine;
  if (!currentEngine) throw new Error("Engine not initialized");
  if (messageController) throw new Error("Generation already in progress");
  if (userMessage.length > MAX_INPUT_CHARS) throw new InputTooLongError(MAX_INPUT_CHARS);
  const generation = initGeneration;
  const controller = new AbortController();
  const { signal } = controller;
  messageController = controller;
  mutableIsGenerating.value = true;

  const interrupted = new Promise<never>((_, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason), { once: true });
  });
  // An abort between two waits is noticed by the next check, so it is not an unhandled rejection.
  interrupted.catch(() => undefined);
  const untilInterrupted = <T>(wait: Promise<T>): Promise<T> => Promise.race([wait, interrupted]);

  // A failing model request means a broken engine, unless the conversation is just too long.
  const fromModel = async <T>(request: Promise<T>): Promise<T> => {
    try {
      return await untilInterrupted(request);
    } catch (error) {
      if (!signal.aborted) {
        if (isContextOverflow(error)) throw new ContextOverflowError({ cause: error });
        failEngine(error);
      }
      throw error;
    }
  };

  let fullResponse = "";
  let finishReason: string | null = null;
  let streamRequest: Promise<AsyncIterator<ChatCompletionChunk>> | null = null;
  let streamEnded = false;

  try {
    // The whole message uses this version, even if other content is loaded in the meantime.
    const activeContent = await untilInterrupted(contentReady());
    if (!activeContent) throw new ContentUnavailableError();
    const previousUserMessage = [...history].reverse().find((message) => message.role === "user");
    const extContext = await untilInterrupted(
      retrieve(
        userMessage,
        typeof previousUserMessage?.content === "string" ? previousUserMessage.content : undefined,
        activeContent.knowledgeBase
      )
    );
    signal.throwIfAborted();

    streamRequest = currentEngine.chat.completions
      .create({
        messages: [
          { role: "system", content: buildSystemPrompt(activeContent) },
          ...history,
          { role: "user", content: buildUserMessage(extContext, userMessage) },
        ],
        stream: true,
        temperature: 0.1,
        max_tokens: MAX_OUTPUT_TOKENS,
      })
      .then((stream) => stream[Symbol.asyncIterator]());
    const iterator = await fromModel(streamRequest);

    while (true) {
      signal.throwIfAborted();
      const step = await fromModel(iterator.next());
      if (step.done) break;

      const choice = step.value.choices[0];
      const content = choice?.delta?.content;

      if (content) {
        fullResponse += content;
        if (generation === initGeneration && engine === currentEngine) onToken(content);
      }
      if (choice?.finish_reason) finishReason = choice.finish_reason;
    }
    streamEnded = true;
    signal.throwIfAborted();

    recordExchange(userMessage, fullResponse);
    return { text: fullResponse, truncated: finishReason === "length" };
  } catch (error) {
    if (!signal.aborted) throw error;
    if (signal.reason !== STOPPED) throw signal.reason;

    // Keep the partial reply the user saw so the model sees it in later turns.
    if (generation === initGeneration) recordExchange(userMessage, fullResponse);
    return { text: fullResponse, truncated: finishReason === "length", aborted: true };
  } finally {
    if (!streamEnded) void closeStream(streamRequest);
    messageController = null;
    mutableIsGenerating.value = false;
    const waiters = settleWaiters;
    settleWaiters = [];
    waiters.forEach((resolve) => resolve());
  }
};

export const abort = (): void => {
  if (!messageController) return;
  engine?.interruptGenerate();
  messageController.abort(STOPPED);
};

/** Aborts any generation, waits for it to settle, then clears the conversation history. */
export const startNewChat = async (): Promise<void> => {
  if (messageController) {
    const settled = new Promise<void>((resolve) => settleWaiters.push(resolve));
    abort();
    await settled;
  }
  history.length = 0;
};

export const disposeEngine = async (): Promise<void> => {
  const currentEngine = engine;
  const currentWorker = worker;
  engine = null;
  worker = null;
  initPromise = null;
  initGeneration++;
  history.length = 0;

  mutableModelStatus.value = { state: "cancelled" };
  initController.abort(new Error(INITIALIZATION_CANCELLED_MESSAGE));
  initController = new AbortController();

  try {
    if (messageController) {
      messageController.abort(STOPPED);
      currentEngine?.interruptGenerate();
    }
    // Without a loaded engine there is nothing to wait for, so the worker ends its download at once.
    if (currentEngine) await currentEngine.unload();
  } catch (error) {
    // Disposal is usually fire-and-forget, so report the failure here instead of rejecting.
    console.error("[ai-widget] engine unload failed", error);
  } finally {
    currentWorker?.terminate();
  }
};

/** Public lifecycle API: idempotent start and explicit destroy of the page-wide engine. */
export const startEngine = initializeModel;
export const destroyEngine = disposeEngine;
