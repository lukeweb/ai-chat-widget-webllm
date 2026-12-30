import { readonly, shallowRef } from "vue";
import { KNOWLEDGE_BASE, KNOWLEDGE_BASE_PL, type KnowledgeBase } from "@/config/knowledgeBase";
import { SYSTEM_PROMPT } from "@/config/systemPrompt";
import { systemPromptLength } from "@/services/prompt";

export interface Content {
  /** Prompt template; may contain the `{{contact}}` placeholder. */
  systemPrompt: string;
  /** Single authoritative contact string. */
  contact: string;
  knowledgeBase: { en: KnowledgeBase[]; pl?: KnowledgeBase[] };
}

/** `retrying` is a load that follows a failure, while there is still no content. */
export type ContentStatus = "loading" | "ready" | "retrying" | "unavailable";

/** Largest content file, in bytes. */
export const MAX_CONTENT_SIZE = 256 * 1024;
/** Time limit for the request and the reading of its body. */
export const CONTENT_TIMEOUT_MS = 10_000;
/** Longest system prompt, in characters, after the contact is inserted. */
export const MAX_SYSTEM_PROMPT_CHARS = 4000;

export const DEFAULT_CONTENT: Content = {
  systemPrompt: SYSTEM_PROMPT,
  contact: "Phone: +1 555 0100. Email: hello@bluebird-bikes.example.",
  knowledgeBase: { en: KNOWLEDGE_BASE, pl: KNOWLEDGE_BASE_PL },
};

const CONTACT_KEYWORDS = {
  en: ["contact", "phone", "telephone", "number", "email", "mail", "reach", "call"],
  pl: ["kontakt", "telefon", "numer", "email", "e-mail", "adres mailowy"],
};

const contactEntry = (contact: string, lang: "en" | "pl"): KnowledgeBase => ({
  title: lang === "pl" ? "Kontakt" : "Contact",
  content: contact,
  keywords: CONTACT_KEYWORDS[lang],
});

// `contact` is the single source of contact details; the Contact entries are generated from it.
const withGeneratedContact = (content: Content): Content => ({
  ...content,
  knowledgeBase: {
    en: [...content.knowledgeBase.en, contactEntry(content.contact, "en")],
    ...(content.knowledgeBase.pl
      ? { pl: [...content.knowledgeBase.pl, contactEntry(content.contact, "pl")] }
      : {}),
  },
});

let activeContent: Content | null = withGeneratedContact(DEFAULT_CONTENT);
// The most recently requested source; undefined while the built-in content applies.
let currentSource: string | undefined;
let currentSourceFailed = false;
let requestCounter = 0;
let pending: Promise<void> = Promise.resolve();
// Ends the most recent load, so that a replaced one does not keep `contentReady` waiting.
let currentController: AbortController | undefined;

const mutableContentStatus = shallowRef<ContentStatus>("ready");
export const contentStatus = readonly(mutableContentStatus);

/**
 * Returns the active content, including the generated contact entry derived from `contact`, or null
 * while a configured source has not been loaded successfully.
 */
export const getContent = (): Content | null => activeContent;

const isNonEmptyString = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const parseKnowledgeBase = (value: unknown, label: string): KnowledgeBase[] => {
  if (!Array.isArray(value)) throw new Error(`${label} must be an array`);

  return value.map((entry: unknown, index: number): KnowledgeBase => {
    const name = `${label}[${index}]`;
    if (!isRecord(entry)) throw new Error(`${name} must be an object`);
    const { title, content, keywords } = entry;
    if (!isNonEmptyString(title)) throw new Error(`${name}.title must be a non-empty string`);
    if (!isNonEmptyString(content)) throw new Error(`${name}.content must be a non-empty string`);
    if (!Array.isArray(keywords) || !keywords.every((word) => typeof word === "string")) {
      throw new Error(`${name}.keywords must be an array of strings`);
    }
    return { title, content, keywords: [...(keywords as string[])] };
  });
};

export const parseContent = (data: unknown): Content => {
  if (!isRecord(data)) throw new Error("content must be an object");
  const { systemPrompt, contact, knowledgeBase } = data;
  if (!isNonEmptyString(systemPrompt)) throw new Error("systemPrompt must be a non-empty string");
  if (!isNonEmptyString(contact)) throw new Error("contact must be a non-empty string");
  if (!isRecord(knowledgeBase)) throw new Error("knowledgeBase must be an object");

  const en = parseKnowledgeBase(knowledgeBase.en, "knowledgeBase.en");
  if (en.length === 0) throw new Error("knowledgeBase.en must not be empty");
  const pl =
    knowledgeBase.pl === undefined
      ? undefined
      : parseKnowledgeBase(knowledgeBase.pl, "knowledgeBase.pl");

  const content: Content = { systemPrompt, contact, knowledgeBase: pl?.length ? { en, pl } : { en } };
  // Calculated, because a small file can expand to a prompt of many megabytes.
  if (systemPromptLength(content) > MAX_SYSTEM_PROMPT_CHARS) {
    throw new Error(
      `systemPrompt with the contact inserted is longer than ${MAX_SYSTEM_PROMPT_CHARS} characters`
    );
  }
  return content;
};

/** Reads the body as UTF-8, up to the size limit. The signal ends the download. */
const readText = async (response: Response, signal: AbortSignal): Promise<string> => {
  if (!response.body) return "";

  const reader = response.body.getReader();
  // Cancelling rejects when the stream has already failed; the read below reports that failure.
  const cancel = (): void => void reader.cancel().catch(() => undefined);
  signal.addEventListener("abort", cancel, { once: true });

  const decoder = new TextDecoder();
  let text = "";
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    // A cancelled reader reports a normal end of the body.
    signal.throwIfAborted();
    if (done) return text + decoder.decode();

    size += value.byteLength;
    if (size > MAX_CONTENT_SIZE) throw new Error(`content is larger than ${MAX_CONTENT_SIZE} bytes`);
    text += decoder.decode(value, { stream: true });
  }
};

const parseJson = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    // The parser's own message quotes the file.
    throw new Error("content is not valid JSON");
  }
};

const fetchContent = async (src: string, controller: AbortController): Promise<Content> => {
  const { signal } = controller;
  const timer = setTimeout(
    () => controller.abort(new Error(`timed out after ${CONTENT_TIMEOUT_MS / 1000} seconds`)),
    CONTENT_TIMEOUT_MS
  );

  try {
    const response = await fetch(src, { cache: "no-cache", signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return parseContent(parseJson(await readText(response, signal)));
  } catch (error) {
    // Some browsers report an abort with their own error instead of the given reason.
    signal.throwIfAborted();
    // Ends a download that is still running, for example after the size limit.
    controller.abort();
    throw error;
  } finally {
    clearTimeout(timer);
  }
};

/**
 * Loads content from a JSON URL, or restores the built-in content when `src` is missing or blank.
 * A source that is already loading or loaded is not fetched again. A failed load keeps the last
 * loaded content, if any. Never rejects.
 */
export const loadContent = (src?: string): Promise<void> => {
  const source = src?.trim() || undefined;

  if (source === undefined) {
    requestCounter++;
    currentController?.abort();
    currentSource = undefined;
    activeContent = withGeneratedContact(DEFAULT_CONTENT);
    mutableContentStatus.value = "ready";
    pending = Promise.resolve();
    return pending;
  }

  if (source === currentSource && !currentSourceFailed) return pending;

  const request = ++requestCounter;
  currentController?.abort();
  const controller = new AbortController();
  currentController = controller;
  // The built-in content must not appear on a page that has its own source.
  if (currentSource === undefined) activeContent = null;
  currentSource = source;
  currentSourceFailed = false;
  if (!activeContent) {
    const failedBefore = ["unavailable", "retrying"].includes(mutableContentStatus.value);
    mutableContentStatus.value = failedBefore ? "retrying" : "loading";
  }

  pending = (async (): Promise<void> => {
    try {
      const loaded = await fetchContent(source, controller);
      if (request !== requestCounter) return;
      activeContent = withGeneratedContact(loaded);
      mutableContentStatus.value = "ready";
    } catch (error) {
      // Only the newest load counts, so an outdated one has nothing to report.
      if (request !== requestCounter) return;
      currentSourceFailed = true;
      if (!activeContent) mutableContentStatus.value = "unavailable";
      const outcome = activeContent ? "keeping the last loaded content" : "no content is available";
      const reason = error instanceof Error ? error.message : String(error);
      console.warn(`Failed to load content from "${source}", ${outcome}: ${reason}`);
    }
  })();
  return pending;
};

/** Loads the current source again after a failure. */
export const retryContent = (): Promise<void> => loadContent(currentSource);

/** Waits until no load is pending, then returns the active content, or null when there is none. */
export const contentReady = async (): Promise<Content | null> => {
  let awaited: Promise<void>;
  do {
    awaited = pending;
    await awaited;
  } while (awaited !== pending);
  return activeContent;
};
