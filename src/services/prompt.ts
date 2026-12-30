import type { Content } from "@/services/content";

export const NO_KNOWLEDGE_PLACEHOLDER = "(no relevant information found)";

/** The parts of the prompt template between its contact placeholders. */
const splitAtContact = (content: Content): string[] => content.systemPrompt.split("{{contact}}");

export const buildSystemPrompt = (content: Content): string =>
  splitAtContact(content).join(content.contact);

/** Length of the prompt that `buildSystemPrompt` returns, calculated without building it. */
export const systemPromptLength = (content: Content): number => {
  const parts = splitAtContact(content);
  const textLength = parts.reduce((total, part) => total + part.length, 0);
  return textLength + (parts.length - 1) * content.contact.length;
};

export const buildUserMessage = (knowledge: string, question: string): string =>
  `KNOWLEDGE BASE:\n${knowledge || NO_KNOWLEDGE_PLACEHOLDER}\n\nQUESTION:\n${question}`;
