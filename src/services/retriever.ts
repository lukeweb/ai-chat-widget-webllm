import type { KnowledgeBase } from "@/config/knowledgeBase";
import { getContent, type Content } from "@/services/content";
import { detectAll } from "tinyld";
import winkTokenizer from "wink-tokenizer";
import {
  normalizeText,
  canonicalizeEnglish,
  extractTimes,
  GENERIC_TOKENS,
  hasMeridiemTime,
  POLISH_LANGUAGE_MARKERS,
  POLISH_STOP_WORDS,
  POLISH_TERM_FORMS,
  stemEnglish,
  stemPolish,
  ENGLISH_LANGUAGE_MARKERS,
  ENGLISH_STOP_WORDS,
} from "@/services/retriever.helpers";

const tokenizer = new winkTokenizer();

type KnowledgeBases = Content["knowledgeBase"];

interface IndexedDocument {
  document: KnowledgeBase;
  language?: string;
  titleTokens: Set<string>;
  keywordTokens: Set<string>;
  contentTokens: Set<string>;
  rawTitleTokens?: Set<string>;
  rawKeywordTokens?: Set<string>;
  rawContentTokens?: Set<string>;
}

export interface SearchResult {
  document: KnowledgeBase;
  score: number;
}

export interface ScoringOptions {
  /** Raw query tokens that come from the previous message and count for less. */
  discounted?: ReadonlySet<string>;
}

// A single content word, exact or misspelled, is not enough to pull in a document; a title or
// keyword match is. Compared with the unweighted score.
export const MIN_DOCUMENT_SCORE = 2;
// Documents scoring far below the best match are mostly noise for a small model's context.
export const MIN_RELATIVE_SCORE = 0.7;
// A message with at most this many informative words is treated as a follow-up question.
export const FOLLOW_UP_MAX_TOKENS = 2;
// Matches that come only from the previous message count for this fraction.
const PREVIOUS_MESSAGE_WEIGHT = 0.5;
// Near matches (one edit apart) count for this fraction in the ranking, so exact words rank first.
const NEAR_MATCH_WEIGHT = 0.5;
// Shorter words are too easily one edit away from an unrelated word.
const MIN_NEAR_MATCH_LENGTH = 6;
// A word found in every document keeps this fraction of its weight; a word found in one keeps all of it.
const MIN_FREQUENCY_WEIGHT = 0.25;
// One language must score this many times higher than the other to be chosen by content alone.
const LANGUAGE_SCORE_MARGIN = 1.5;
// Upper bound for the retrieved text, so the prompt keeps room for history and the reply.
export const MAX_CONTEXT_CHARS = 2400;
const MAX_DOCUMENTS = 3;
// Points for a matched word, by the field it is found in.
const TITLE_POINTS = 3;
const KEYWORD_POINTS = 2;
const CONTENT_POINTS = 1;

const tokenIsGeneric = (token: string, lang: string): boolean =>
  GENERIC_TOKENS.has(token) || GENERIC_TOKENS.has(canonicalizeToken(token, lang));

const truncateAtSentence = (text: string, limit: number): string => {
  if (text.length <= limit) return text;

  const cut = text.slice(0, limit);
  const sentenceEnd = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf(".\n"));

  // Without a sentence end, one character of the limit is reserved for the ellipsis.
  return sentenceEnd > limit / 2
    ? cut.slice(0, sentenceEnd + 1)
    : `${cut.slice(0, limit - 1).trimEnd()}…`;
};

const formatContext = (results: SearchResult[]): string => {
  const parts: string[] = [];
  let used = 0;

  for (const { document } of results) {
    const entry = `${document.title}\n${document.content}`;
    const length = entry.length + (parts.length > 0 ? 2 : 0);

    if (used + length > MAX_CONTEXT_CHARS) {
      if (parts.length === 0) parts.push(truncateAtSentence(entry, MAX_CONTEXT_CHARS));
      break;
    }

    parts.push(entry);
    used += length;
  }

  return parts.join("\n\n");
};

const rank = (
  base: KnowledgeBase[],
  lang: string,
  tokens: string[],
  options?: ScoringOptions
): SearchResult[] => scoreDocuments(indexDocuments(base, lang), tokens, options);

const baseFor = (knowledgeBase: KnowledgeBases, lang: string): KnowledgeBase[] =>
  (lang === "pl" ? knowledgeBase.pl : undefined) ?? knowledgeBase.en;

/**
 * Retrieves knowledge-base entries for a message. For a follow-up with little content of its
 * own (for example "And for kids?" or "How much is that?"), the previous user message is
 * added to the query at a reduced weight. A longer message never uses the previous one.
 */
export const retrieve = async (
  content: string,
  previousContent?: string,
  knowledgeBase: KnowledgeBases = getContent()?.knowledgeBase ?? { en: [] }
): Promise<string> => {
  const lang = resolveLanguage(content, knowledgeBase, previousContent);
  const base = baseFor(knowledgeBase, lang);
  // Raw tokens: scoreDocument canonicalizes them itself and needs the raw form for fuzzy matching.
  const tokens = tokenize(content, lang, true, false);
  let results = rank(base, lang, tokens);

  const isFollowUp =
    new Set(tokens.map((token) => canonicalizeToken(token, lang))).size <= FOLLOW_UP_MAX_TOKENS;
  if (previousContent && isFollowUp) {
    const own = new Set(tokens);
    const previous = tokenize(previousContent, lang, true, false).filter((token) => !own.has(token));
    const index = indexDocuments(base, lang);
    // The previous message only disambiguates: entries that match nothing in the new message
    // are not pulled in by it (unless the new message matches nothing at all).
    const ownMatches = new Set(
      index.filter((document) => scoreDocument(document, tokens).score > 0).map((d) => d.document)
    );
    const combined = scoreDocuments(index, [...tokens, ...previous], {
      discounted: new Set(previous),
    }).filter(({ document }) => ownMatches.size === 0 || ownMatches.has(document));
    if (combined.length > 0) results = combined;
  }

  return formatContext(results);
};

const documentFrequency = (documents: IndexedDocument[], token: string): number =>
  documents.filter(
    ({ titleTokens, keywordTokens, contentTokens }) =>
      titleTokens.has(token) || keywordTokens.has(token) || contentTokens.has(token)
  ).length;

export const scoreDocuments = (
  documents: IndexedDocument[],
  tokens: string[],
  options: ScoringOptions = {}
): SearchResult[] => {
  const language = documents[0]?.language ?? "en";
  const discounted = new Set(
    [...(options.discounted ?? [])].map((token) => canonicalizeToken(normalizeText(token), language))
  );
  const current = new Set(
    tokens
      .filter((token) => !options.discounted?.has(token))
      .map((token) => canonicalizeToken(normalizeText(token), language))
  );

  // Words found in many documents say little about which one is relevant, so they count less.
  const frequencyWeights = new Map<string, number>();
  const frequencyWeightOf = (token: string): number => {
    let weight = frequencyWeights.get(token);
    if (weight === undefined) {
      const frequency = documentFrequency(documents, token);
      const spread = documents.length > 1 ? Math.max(0, frequency - 1) / (documents.length - 1) : 0;
      weight = 1 - (1 - MIN_FREQUENCY_WEIGHT) * spread;
      frequencyWeights.set(token, weight);
    }
    return weight;
  };
  const weightOf: MatchWeight = (queryToken, entryToken) => {
    let weight = frequencyWeightOf(entryToken);
    if (queryToken !== entryToken) weight *= NEAR_MATCH_WEIGHT;
    if (discounted.has(queryToken) && !current.has(queryToken)) weight *= PREVIOUS_MESSAGE_WEIGHT;
    return weight;
  };

  const ranked = documents
    .filter((document) => scoreDocument(document, tokens).score >= MIN_DOCUMENT_SCORE)
    .map((document) => scoreDocument(document, tokens, weightOf))
    .sort((a, b: SearchResult) => b.score - a.score);
  const topScore = ranked[0]?.score ?? 0;

  return ranked
    .filter((result) => result.score >= topScore * MIN_RELATIVE_SCORE)
    .slice(0, MAX_DOCUMENTS);
};

/**
 * Weight of a match between a query word and an entry word, both in canonical form (shared term
 * or stem). They differ only for a near match.
 */
type MatchWeight = (queryToken: string, entryToken: string) => number;

export const scoreDocument = (
  indexed: IndexedDocument,
  tokens: string[],
  weightOf: MatchWeight = () => 1
): SearchResult => {
  let score = 0;
  const language = indexed.language ?? "en";

  const queryTokens = tokens
    .map(normalizeText)
    .filter((token) => token && !tokenIsGeneric(token, language));

  for (const rawToken of new Set(queryTokens)) {
    const token = canonicalizeToken(rawToken, language);
    const titleMatch = indexed.titleTokens.has(token);
    const keywordMatch = indexed.keywordTokens.has(token);
    const contentMatch = indexed.contentTokens.has(token);

    if (titleMatch || keywordMatch || contentMatch) {
      const weight = weightOf(token, token);

      if (titleMatch) score += TITLE_POINTS * weight;
      if (keywordMatch) score += KEYWORD_POINTS * weight;
      // Numbers and times (prices, hours, ages) are specific enough to count like a keyword.
      if (contentMatch) score += (/\d/.test(token) ? KEYWORD_POINTS : CONTENT_POINTS) * weight;
      continue;
    }

    const nearScore = (candidates: Set<string> | undefined, points: number): number => {
      const near = findNearToken(candidates, rawToken, language);
      return near === undefined ? 0 : points * weightOf(token, canonicalizeToken(near, language));
    };
    score += nearScore(indexed.rawTitleTokens, TITLE_POINTS);
    score += nearScore(indexed.rawKeywordTokens, KEYWORD_POINTS);
    // A nearly equal number is a different number, so it gets no extra points here.
    score += nearScore(indexed.rawContentTokens, CONTENT_POINTS);
  }

  return { document: indexed.document, score };
};

// Indexes are rebuilt only when the knowledge base array or the language changes.
const indexCache = new WeakMap<KnowledgeBase[], Map<string, IndexedDocument[]>>();

const indexDocuments = (base: KnowledgeBase[], lang: string): IndexedDocument[] => {
  const cached = indexCache.get(base)?.get(lang);
  if (cached) return cached;

  const indexed = base.map((document: KnowledgeBase) => ({
    document,
    language: lang,
    titleTokens: new Set(tokenize(document.title, lang)),
    contentTokens: new Set(tokenize(document.content, lang)),
    keywordTokens: new Set(document.keywords.flatMap((word: string) => tokenize(word, lang))),
    rawTitleTokens: new Set(tokenize(document.title, lang, false, false)),
    rawContentTokens: new Set(tokenize(document.content, lang, false, false)),
    rawKeywordTokens: new Set(
      document.keywords.flatMap((word: string) => tokenize(word, lang, false, false))
    ),
  }));

  const perLanguage = indexCache.get(base) ?? new Map<string, IndexedDocument[]>();
  perLanguage.set(lang, indexed);
  indexCache.set(base, perLanguage);

  return indexed;
};

const MIN_DETECTION_ACCURACY = 0.2;
const SUPPORTED_LANGUAGES = ["en", "pl"];
const POLISH_DIACRITICS = /[ąćęłńóśźż]/i;

const languageFromPage = (): string => {
  const pageLanguage = typeof document === "undefined" ? "" : document.documentElement.lang;
  return pageLanguage.toLowerCase().startsWith("pl") ? "pl" : "en";
};

/** The language a message clearly signals, Polish first, or undefined when it signals neither. */
const languageSignal = (content: string): "pl" | "en" | undefined => {
  if (POLISH_DIACRITICS.test(content)) return "pl";

  const text = normalizeText(content);
  const words = tokenizer
    .tokenize(text)
    .filter((token: winkTokenizer.Token) => token.tag === "word")
    .map((token: winkTokenizer.Token) => token.value);

  if (words.some((word) => POLISH_LANGUAGE_MARKERS.has(word) || POLISH_TERM_FORMS.has(word))) {
    return "pl";
  }
  if (words.some((word) => ENGLISH_LANGUAGE_MARKERS.has(word)) || hasMeridiemTime(text)) {
    return "en";
  }
  return undefined;
};

export const detectLanguage = (content: string): string => {
  if (!content.trim()) return "en";

  const signal = languageSignal(content);
  if (signal) return signal;

  // Restrict detection to the supported languages; very short queries are too ambiguous to trust.
  const [best] = detectAll(content, { only: SUPPORTED_LANGUAGES });
  if (!best || best.accuracy < MIN_DETECTION_ACCURACY) return languageFromPage();

  return best.lang;
};

const topScore = (content: string, knowledgeBase: KnowledgeBases, lang: string): number => {
  const base = baseFor(knowledgeBase, lang);
  return rank(base, lang, tokenize(content, lang, true, false))[0]?.score ?? 0;
};

/**
 * Picks the knowledge-base language for a message. Clear Polish signals win, then clear English
 * ones; otherwise the language whose entries match the message vocabulary clearly better wins,
 * so short Polish questions without diacritics still reach the Polish entries. Only then does
 * text-based language detection decide.
 */
const resolveLanguage = (
  content: string,
  knowledgeBase: KnowledgeBases,
  previousContent?: string
): string => {
  if (!knowledgeBase.pl) return "en";

  const signal = languageSignal(content);
  if (signal) return signal;

  const english = topScore(content, knowledgeBase, "en");
  const polish = topScore(content, knowledgeBase, "pl");
  if (polish >= MIN_DOCUMENT_SCORE && polish >= english * LANGUAGE_SCORE_MARGIN) return "pl";
  if (english >= MIN_DOCUMENT_SCORE && english >= polish * LANGUAGE_SCORE_MARGIN) return "en";

  return detectLanguage(previousContent ? `${previousContent}\n${content}` : content);
};

const TOKEN_TAGS = new Set(["word", "number", "time"]);

/** Turns "what time" and "o/od/do której" into one word, so "time" does not match by itself. */
const joinTimeQuestions = (text: string, lang: string): string =>
  lang === "pl"
    ? text.replace(/\b(?:o|od|do)\s+ktorej\b/g, "kiedy")
    : text.replace(/\bwhat\s+time\b/g, "when");

const tokenize = (
  content: string,
  lang: string,
  removeStopWords = true,
  canonicalize = true
): string[] => {
  const stopWords = lang === "pl" ? POLISH_STOP_WORDS : ENGLISH_STOP_WORDS;

  // Times are read first, so that "9 AM" and "9:00" become the same token.
  const { text, times } = extractTimes(joinTimeQuestions(normalizeText(content), lang));
  const words = tokenizer
    .tokenize(text)
    .filter((token) => TOKEN_TAGS.has(token.tag))
    .map((token: winkTokenizer.Token) => normalizeText(token.value))
    .filter((token) => !removeStopWords || !stopWords.has(token))
    .filter((token) => !tokenIsGeneric(token, lang));
  const tokens = [...words, ...times];

  return canonicalize ? tokens.map((token) => canonicalizeToken(token, lang)) : tokens;
};

const canonicalizeToken = (token: string, lang: string): string =>
  lang === "pl" ? stemPolish(token) : canonicalizeEnglish(token);

/**
 * The raw entry word exactly one edit away from the query word, if any. English words are compared
 * without their plural ending, so "apointment" is near "appointments".
 */
const findNearToken = (
  candidates: Set<string> | undefined,
  query: string,
  lang: string
): string | undefined => {
  const fold = (word: string): string => (lang === "pl" ? word : stemEnglish(word));
  const word = fold(query);
  if (!candidates || word.length < MIN_NEAR_MATCH_LENGTH) return undefined;

  return [...candidates].find((candidate) => {
    const folded = fold(candidate);
    return folded.length >= MIN_NEAR_MATCH_LENGTH && levenshteinWithinOne(word, folded);
  });
};

const levenshteinWithinOne = (left: string, right: string): boolean => {
  if (Math.abs(left.length - right.length) > 1 || left === right) return false;

  let leftIndex = 0;
  let rightIndex = 0;
  let edits = 0;

  while (leftIndex < left.length && rightIndex < right.length) {
    if (left[leftIndex] === right[rightIndex]) {
      leftIndex++;
      rightIndex++;
      continue;
    }

    if (++edits > 1) return false;

    if (left.length > right.length) leftIndex++;
    else if (right.length > left.length) rightIndex++;
    else {
      leftIndex++;
      rightIndex++;
    }
  }

  if (leftIndex < left.length || rightIndex < right.length) edits++;
  return edits === 1;
};
