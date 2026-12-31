import { readonly, ref, shallowRef } from "vue";
import type { MessageKey } from "@/i18n/messages";
import { abort, destroyEngine, sendMessage, startNewChat } from "./aiEngine";

export interface Message {
  role: "user" | "assistant";
  text: string;
  /** Shown below the text, or instead of it when there is none. */
  notice?: MessageKey;
}

// Clearing replaces the array, so a send() started earlier writes to a list that nobody shows.
const mutableMessages = ref<Message[]>([]);
/** The visible conversation of the page, without the greeting. */
export const messages = readonly(mutableMessages);

const mutableIsResetting = shallowRef(false);
/** True while newChat() waits for the engine. */
export const isResetting = readonly(mutableIsResetting);

let widgetCount = 0;

const errorKey = (error: unknown): MessageKey => {
  switch (error instanceof Error ? error.name : "") {
    case "ContentUnavailableError":
      return "contentUnavailable";
    case "InputTooLongError":
      return "errorMessageTooLong";
    case "ContextOverflowError":
      return "errorConversationTooLong";
    default:
      return "errorGeneric";
  }
};

/**
 * Adds the message and its reply to the conversation and streams into the reply. Never rejects.
 * Returns the settled reply, or null when it was stopped or its conversation was cleared.
 */
export const send = async (text: string): Promise<Message | null> => {
  const conversation = mutableMessages.value;
  conversation.push({ role: "user", text }, { role: "assistant", text: "" });
  // Taken from the reactive array: changing the plain object would not update the widgets.
  const reply = conversation[conversation.length - 1]!;

  try {
    const result = await sendMessage(text, (token) => {
      reply.text += token;
    });
    if (result.aborted) {
      if (!reply.text) conversation.splice(conversation.indexOf(reply), 1);
      return null;
    }
    if (!reply.text) reply.notice = "errorEmptyResponse";
    else if (result.truncated) reply.text += " …";
  } catch (error) {
    reply.notice = reply.text ? "replyIncomplete" : errorKey(error);
  }
  return mutableMessages.value === conversation ? reply : null;
};

/** Clears the conversation at once, then the model's history. Never rejects. */
export const newChat = async (): Promise<void> => {
  if (mutableIsResetting.value) return;
  mutableIsResetting.value = true;
  mutableMessages.value = [];
  try {
    await startNewChat();
  } catch {
    // The visible conversation is reset regardless of service failures.
  } finally {
    mutableIsResetting.value = false;
  }
};

/** Clears the conversation and destroys the page-wide engine. */
export const destroyChat = (): Promise<void> => {
  mutableMessages.value = [];
  return destroyEngine();
};

/**
 * Counts a mounted widget and returns the function that releases it. Releasing the last one stops
 * a running reply, because nobody could see or stop it any more.
 */
export const attachWidget = (): (() => void) => {
  widgetCount++;
  return () => {
    widgetCount--;
    if (widgetCount === 0) abort();
  };
};
