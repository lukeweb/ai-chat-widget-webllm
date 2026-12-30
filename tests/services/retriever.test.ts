import { afterEach, describe, expect, it, jest } from "@jest/globals";
import { loadContent } from "../../src/services/content";
import {
  KNOWLEDGE_BASE,
  KNOWLEDGE_BASE_PL,
  type KnowledgeBase,
} from "../../src/config/knowledgeBase";
import {
  canonicalizeEnglish,
  ENGLISH_LANGUAGE_MARKERS,
  ENGLISH_STOP_WORDS,
  ENGLISH_TERM_GROUPS,
  extractTimes,
  GENERIC_TOKENS,
  hasMeridiemTime,
  POLISH_LANGUAGE_MARKERS,
  POLISH_TERM_FORMS,
  stemEnglish,
  stemPolish,
} from "../../src/services/retriever.helpers";
import {
  detectLanguage,
  retrieve,
  scoreDocument,
  scoreDocuments,
  type SearchResult,
} from "../../src/services/retriever";

const makeDocument = (title: string, content: string, keywords: string[] = []): KnowledgeBase => ({
  title,
  content,
  keywords,
});

const normalize = (value: string): string =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/ł/g, "l");

const tokenizeForTest = (value: string): string[] =>
  (normalize(value).match(/[a-z0-9]+/g) ?? []).map(stemEnglish);

const makeIndexedDocument = (document: KnowledgeBase) => ({
  document,
  titleTokens: new Set(tokenizeForTest(document.title)),
  keywordTokens: new Set(document.keywords.flatMap(tokenizeForTest)),
  contentTokens: new Set(tokenizeForTest(document.content)),
});

describe("scoreDocument", () => {
  it.each([
    ["English", makeDocument("Repair", "Repair cost", ["repair"]), "repair"],
    ["Polish", makeDocument("Płatności", "Akceptujemy płatności", ["płatności"]), "platnosci"],
  ])("scores %s title, keyword, and content matches", (_language, document, token) => {
    const indexed = makeIndexedDocument(document);

    expect(scoreDocument(indexed, [token])).toEqual({
      document,
      score: 6,
    });
  });

  it("matches case-insensitively and treats accented and unaccented Polish forms alike", () => {
    const document = makeDocument("PŁATNOŚCI", "Płatności kartą", ["Płatności"]);
    const indexed = makeIndexedDocument(document);

    expect(scoreDocument(indexed, ["platnosci"]).score).toBe(6);
  });

  it("does not match a substring inside an unrelated word or an empty token", () => {
    const document = makeDocument("Chair", "We repair chairs", ["chair"]);
    const indexed = makeIndexedDocument(document);

    expect(scoreDocument(indexed, ["air", ""]).score).toBe(0);
  });
});

describe("scoreDocuments", () => {
  it.each([
    ["English", KNOWLEDGE_BASE, "hours", "Opening Hours"],
    ["Polish", KNOWLEDGE_BASE_PL, "godziny", "Godziny otwarcia"],
  ])("ranks %s documents by relevance", (_language, documents, token, expectedTitle) => {
    const indexedDocuments = documents.map(makeIndexedDocument);

    expect(scoreDocuments(indexedDocuments, [token])[0]?.document.title).toBe(expectedTitle);
  });

  it("returns at most three relevant documents and excludes zero-score entries", () => {
    const documents = [
      makeDocument("Irrelevant", "Nothing related"),
      makeDocument("Keyword match", "Other", ["repair"]),
      makeDocument("Second keyword match", "Other", ["repair"]),
      makeDocument("Third keyword match", "Other", ["repair"]),
      makeDocument("Fourth keyword match", "Other", ["repair"]),
    ];

    const indexedDocuments = documents.map(makeIndexedDocument);

    expect(
      scoreDocuments(indexedDocuments, ["repair"]).map(
        ({ document }: SearchResult) => document.title
      )
    ).toEqual(["Keyword match", "Second keyword match", "Third keyword match"]);
  });

  it("ignores documents that only match through a single content word", () => {
    const documents = [
      makeDocument("Drop off", "Bring it in", ["bike"]),
      makeDocument("Pricing", "Bike inspection costs 49 USD"),
    ];
    const indexedDocuments = documents.map(makeIndexedDocument);

    expect(
      scoreDocuments(indexedDocuments, ["bike"]).map(({ document }: SearchResult) => document.title)
    ).toEqual(["Drop off"]);
  });

  it("drops documents scoring far below the best match even when above the minimum score", () => {
    const documents = [
      makeDocument("Repair", "Other", ["repair"]), // title 3 + keyword 2 = 5
      makeDocument("Weak", "Other", ["repair"]), // keyword 2: above the minimum, below half of 5
    ];
    const indexedDocuments = documents.map(makeIndexedDocument);

    expect(
      scoreDocuments(indexedDocuments, ["repair"]).map(
        ({ document }: SearchResult) => document.title
      )
    ).toEqual(["Repair"]);
  });

  it("returns an empty list when no documents match", () => {
    const document = makeDocument("Hours", "Open daily");
    const indexed = makeIndexedDocument(document);

    expect(scoreDocuments([indexed], ["pricing"])).toEqual([]);
  });
});

describe("near matches", () => {
  // Like the real index: shared terms or stems for exact matches, raw words for near ones.
  const indexWithRawWords = (document: KnowledgeBase, language: "en" | "pl" = "en") => {
    const raw = (value: string): string[] => normalize(value).match(/[a-z0-9]+/g) ?? [];
    const canonicalize = language === "pl" ? stemPolish : canonicalizeEnglish;
    const [title, keywords, content] = [
      raw(document.title),
      document.keywords.flatMap(raw),
      raw(document.content),
    ];

    return {
      document,
      language,
      titleTokens: new Set(title.map(canonicalize)),
      keywordTokens: new Set(keywords.map(canonicalize)),
      contentTokens: new Set(content.map(canonicalize)),
      rawTitleTokens: new Set(title),
      rawKeywordTokens: new Set(keywords),
      rawContentTokens: new Set(content),
    };
  };

  it("gives a near match the same unweighted points as an exact one", () => {
    const indexed = indexWithRawWords(
      makeDocument("Warranty", "Warranty for repairs", ["warranty"])
    );

    expect(scoreDocument(indexed, ["waranty"]).score).toBe(6);
    expect(scoreDocument(indexed, ["warranty"]).score).toBe(6);
  });

  it("ranks an exact match above a near match in the same field", () => {
    const near = indexWithRawWords(makeDocument("Warrant", "Other"));
    const exact = indexWithRawWords(makeDocument("Warranty", "Other"));

    const [best] = scoreDocuments([near, exact], ["warranty"]);

    expect(best).toEqual({ document: exact.document, score: 3 });
  });

  it("selects an entry by a near keyword alone, at half weight", () => {
    const indexed = indexWithRawWords(makeDocument("Other", "Other", ["warranty"]));

    expect(scoreDocuments([indexed], ["waranty"])).toEqual([
      { document: indexed.document, score: 1 },
    ]);
  });

  it("does not select an entry by a near match only in its content", () => {
    const indexed = indexWithRawWords(makeDocument("Other", "Covered by a warranty"));

    expect(scoreDocuments([indexed], ["waranty"])).toEqual([]);
  });

  it("does not treat a nearly equal number in the content as a match on its own", () => {
    const indexed = indexWithRawWords(makeDocument("Other", "Reference 123456"));

    expect(scoreDocuments([indexed], ["123457"])).toEqual([]);
    expect(scoreDocuments([indexed], ["123456"])).toHaveLength(1);
  });

  it("requires six letters after folding the plural", () => {
    const short = indexWithRawWords(makeDocument("Brakes", "Other"));
    const long = indexWithRawWords(makeDocument("Saddles", "Other"));

    expect(scoreDocument(short, ["brakas"]).score).toBe(0);
    expect(scoreDocument(long, ["sadle"]).score).toBe(0);
    expect(scoreDocument(long, ["saddel"]).score).toBe(0); // two edits
    expect(scoreDocument(long, ["seddles"]).score).toBe(3);
  });

  // Two of the three entries hold the common word, so its weight is 0.625 before halving.
  it.each([
    ["an English word", "en", ["Service", "Service plan", "Puncture"], "servise", "punctura"],
    [
      "a Polish word in another inflection",
      "pl",
      ["Przegląd", "Przeglądy", "Gwarancja"],
      "pszeglad", // a typo after the fifth letter would still be an exact match
      "gwrancja",
    ],
    ["an English synonym", "en", ["Appointment", "Booking", "Warranty"], "apointment", "waranty"],
  ] as const)(
    "weighs a typo of a common word less than a typo of a rare one: %s",
    (_name, language, titles, commonTypo, rareTypo) => {
      const documents = titles.map((title) =>
        indexWithRawWords(makeDocument(title, "Other"), language)
      );

      expect(scoreDocuments(documents, [commonTypo])[0]?.score).toBeCloseTo(0.9375);
      expect(scoreDocuments(documents, [rareTypo])[0]?.score).toBeCloseTo(1.5);
    }
  );

  it("discounts a near match that comes from the previous message", () => {
    const indexed = indexWithRawWords(makeDocument("Warranty", "Other"));

    expect(
      scoreDocuments([indexed], ["waranty"], { discounted: new Set(["waranty"]) })[0]?.score
    ).toBe(0.75);
  });
});

describe("retrieve", () => {
  it.each([
    ["open", "Opening Hours"],
    ["cancel", "Appointment Cancellation"],
  ])("returns the English entry for the single word %s", async (word, title) => {
    expect((await retrieve(word)).split("\n")[0]).toBe(title);
  });

  it("does not match an unlisted verb form", async () => {
    const base = { en: [makeDocument("Brake adjustment", "Done on site.")] };

    expect(await retrieve("Can you adjust it?", undefined, base)).toBe("");
  });

  it.each(["9 AM", "09:00", "9:00 a.m.", "6 p.m.", "18:00"])(
    "matches the time %s in an entry written with AM and PM",
    async (time) => {
      const base = { en: [makeDocument("Weekdays", "9:00 AM–6:00 PM.")] };

      expect(await retrieve(time, undefined, base)).toBe("Weekdays\n9:00 AM–6:00 PM.");
    }
  );

  it.each(["9 PM", "6:00", "25:00", "15 PM"])(
    "does not match %s in an entry with other times",
    async (time) => {
      const base = { en: [makeDocument("Weekdays", "9:00 AM–6:00 PM.")] };

      expect(await retrieve(time, undefined, base)).toBe("");
    }
  );

  it("retrieves relevant English knowledge-base entries", async () => {
    const result = await retrieve("What are your opening hours?");

    expect(result).toContain("Opening Hours\n");
  });

  it("retrieves relevant Polish knowledge-base entries", async () => {
    const result = await retrieve("Jakie są godziny otwarcia?");

    expect(result).toContain("Godziny otwarcia\n");
  });

  it("detects Polish queries without diacritics", async () => {
    const result = await retrieve("godziny otwarcia");

    expect(result).toContain("Godziny otwarcia\n");
    expect(result).not.toContain("Opening Hours\n");
  });

  it("returns the same opening-hours source for equivalent sentence structures", async () => {
    const queryA = await retrieve("Jakie są godziny otwarcia warsztatu?");
    const queryB = await retrieve("W jakich godzinach jest otwarty warsztat?");

    expect(queryB).toBe(queryA);
    expect(queryA).toContain("Godziny otwarcia\n");
  });

  it("matches Polish inflections, singular and plural forms, and common synonyms", async () => {
    const singular = await retrieve("Kiedy warsztat jest czynny?");
    const plural = await retrieve("Czy warsztaty są otwarte?");

    expect(plural).toBe(singular);
    expect(singular).toContain("Godziny otwarcia\n");
  });

  it("normalizes Polish diacritics before tokenizing", async () => {
    const accented = await retrieve("Jakie są godziny otwarcia w święta?");
    const unaccented = await retrieve("Jakie sa godziny otwarcia w swieta?");
    const payments = await retrieve("Jakie są metody płatności?");

    expect(accented).toBe(unaccented);
    expect(accented).toContain("Godziny otwarcia\n");
    expect(payments).toContain("Płatności\n");
  });

  it.each([
    ["Do you offer a waranty?", "Warranty"],
    ["Jaka jest gwarncja?", "Gwarancja"],
  ])("tolerates a typo in the only informative word: %s", async (question, title) => {
    expect((await retrieve(question)).split("\n")[0]).toBe(title);
  });

  it("does not return knowledge for an unrelated Polish query", async () => {
    await expect(retrieve("Czy telewizory latają po kosmosie? ")).resolves.toBe("");
  });

  it.each(["", "qzxv nonsense", "xyzxyz xyzxyz"])(
    "returns an empty string when no knowledge-base entry matches %j",
    async (query) => {
      await expect(retrieve(query)).resolves.toBe("");
    }
  );
});

describe("retrieve follow-ups", () => {
  it("falls back to the previous user message when the question has no context of its own", async () => {
    expect(await retrieve("Can you tell me more about that?")).toBe("");

    const result = await retrieve(
      "Can you tell me more about that?",
      "What are your opening hours?"
    );

    expect(result).toContain("Opening Hours");
  });

  it("uses the previous message for up to two unmatched informative words, not for three", async () => {
    const previous = "What are your opening hours?";

    expect(await retrieve("helmets gloves", previous)).toContain("Opening Hours\n");
    expect(await retrieve("helmets gloves saddles", previous)).toBe("");
  });

  it("does not use the previous message when the question already matches", async () => {
    const result = await retrieve("Do you accept cash?", "What are your opening hours?");

    expect(result).toContain("Payment Methods");
    expect(result).not.toContain("Opening Hours");
  });
});

describe("detectLanguage", () => {
  afterEach(() => {
    delete (globalThis as { document?: unknown }).document;
  });

  it("detects Polish by diacritics even for very short input", () => {
    expect(detectLanguage("cześć")).toBe("pl");
  });

  it("detects clear English and Polish sentences", () => {
    expect(detectLanguage("how much does a brake adjustment cost")).toBe("en");
    expect(detectLanguage("ile kosztuje regulacja hamulców")).toBe("pl");
  });

  const setPageLanguage = (lang: string) =>
    Object.defineProperty(globalThis, "document", {
      value: { documentElement: { lang } },
      configurable: true,
    });

  it("falls back to the page language for undetectable input", () => {
    setPageLanguage("pl-PL");

    expect(detectLanguage("hi")).toBe("pl");
  });

  it.each(["your kaski", "9 AM", "6 p.m."])(
    "selects English for the signal in %j on a Polish page",
    (message) => {
      setPageLanguage("pl");

      expect(detectLanguage(message)).toBe("en");
    }
  );

  it.each(["Can I pay gotówką?", "what about gdzie", "czynne 9 AM"])(
    "selects Polish when both signals are present: %s",
    (message) => {
      expect(detectLanguage(message)).toBe("pl");
    }
  );

  it.each(["Can I rent a kart?", "Do you accept Visa?", "kart", "visa"])(
    "does not take a word used in both languages for Polish: %s",
    (message) => {
      setPageLanguage("en");

      expect(detectLanguage(message)).toBe("en");
    }
  );

  it("has no Polish signal that is also an English word it knows", () => {
    const english = new Set([
      ...ENGLISH_STOP_WORDS,
      ...ENGLISH_LANGUAGE_MARKERS,
      ...Object.keys(ENGLISH_TERM_GROUPS),
      ...Object.values(ENGLISH_TERM_GROUPS).flat(),
    ]);
    const polish = [...POLISH_LANGUAGE_MARKERS, ...POLISH_TERM_FORMS];

    expect(polish.filter((word) => english.has(word))).toEqual([]);
  });

  it("defaults to English without a page language", () => {
    expect(detectLanguage("hi")).toBe("en");
    expect(detectLanguage("   ")).toBe("en");
  });
});

describe("English plural handling", () => {
  it.each([
    ["Do you adjust brakes?", "Pricing"],
    ["How many days does a service take?", "Repair Turnaround Time"],
  ])("matches singular and plural forms: %s", async (question, title) => {
    expect(await retrieve(question)).toContain(title);
  });

  it.each([
    ["brakes", "brake"],
    ["days", "day"],
    ["batteries", "battery"],
    ["watches", "watch"],
    ["glass", "glass"],
    ["bus", "bus"],
    ["is", "is"],
  ])("stems %s to %s", (word, stem) => {
    expect(stemEnglish(word)).toBe(stem);
  });
});

describe("canonicalizeEnglish", () => {
  it.each([
    ["hours", "hour"],
    ["closing", "hour"],
    ["park", "parking"],
    ["cancellation", "cancel"],
    ["paid", "payment"],
    ["mastercard", "card"],
    ["cards", "card"],
    ["appointments", "booking"],
  ])("maps %s to the shared term %s", (word, term) => {
    expect(canonicalizeEnglish(word)).toBe(term);
  });
});

describe("extractTimes", () => {
  it.each([
    ["9 am", ["9:00"]],
    ["9:00 am", ["9:00"]],
    ["9:00 a.m.", ["9:00"]],
    ["09:00", ["9:00"]],
    ["6 p.m.", ["18:00"]],
    ["6:30pm", ["18:30"]],
    ["18:00", ["18:00"]],
    ["12 am", ["0:00"]],
    ["12 pm", ["12:00"]],
    ["9:00–18:00", ["9:00", "18:00"]],
    ["9:00,14:00", ["9:00", "14:00"]],
    ["23:59", ["23:59"]],
  ])("reads %s and takes it out of the text", (text, times) => {
    const result = extractTimes(text);

    expect(result.times).toEqual(times);
    expect(result.text).not.toMatch(/\d/);
  });

  it.each(["25:00", "24:00", "9:60", "15 pm", "0 am", "119 usd", "12 amp", "3.5 pm", "1,200"])(
    "leaves %s in the text",
    (text) => {
      expect(extractTimes(text)).toEqual({ text, times: [] });
    }
  );

  it("keeps the words around a time apart", () => {
    const { text, times } = extractTimes("open at 9 am on monday");

    expect(text.split(/\s+/)).toEqual(["open", "at", "on", "monday"]);
    expect(times).toEqual(["9:00"]);
  });
});

describe("hasMeridiemTime", () => {
  it.each([
    ["9 am", true],
    ["from 9:00 to 6 p.m.", true],
    ["18:00", false],
    ["15 pm", false],
    ["12 amp", false],
  ])("returns the right answer for %s", (text, expected) => {
    expect(hasMeridiemTime(text)).toBe(expected);
  });
});

describe("stemPolish", () => {
  it.each([
    ["zajecia", "zajec"],
    ["zajeciach", "zajec"],
    ["trener", "tren"],
    ["trenera", "tren"],
    ["walka", "walk"],
    ["walki", "walk"],
    ["dorosly", "doros"],
    ["doroslych", "doros"],
    ["napraw", "napr"],
  ])("cuts inflected word %s to a shared stem", (word, stem) => {
    expect(stemPolish(word)).toBe(stem);
  });

  it.each([
    ["godziny", "#hour"],
    ["otwieracie", "#hour"],
    ["zamykacie", "#hour"],
    ["zaparkowac", "#parking"],
    ["umowic", "#booking"],
    ["kart", "#card"],
    ["visa", "#card"],
    ["cennik", "#price"],
    ["kosztuje", "#price"],
    ["treningow", "#training"],
    ["grupowych", "#group"],
    ["indywidualny", "#personal"],
    ["personalne", "#personal"],
    ["pakiety", "#package"],
    ["karnetow", "#package"],
    ["dzieci", "#kid"],
    ["dziecka", "#kid"],
    ["probny", "#trial"],
    ["grafik", "#schedule"],
    ["kosztorys", "#estimate"],
  ])("maps the domain form %s to the canonical term %s", (word, canonical) => {
    expect(stemPolish(word)).toBe(canonical);
  });

  it("tells cash from ready", () => {
    expect(stemPolish("gotowke")).toBe("#cash");
    expect(stemPolish("gotowy")).toBe("gotow");
  });

  it("joins short stems that differ only by an ending", () => {
    expect(stemPolish("grupa")).toBe(stemPolish("grupie"));
    expect(stemPolish("karta")).toBe(stemPolish("karty"));
  });

  it("keeps short words and numbers unchanged", () => {
    expect(stemPolish("dnia")).toBe("dnia");
    expect(stemPolish("24")).toBe("24");
  });

  it("is idempotent, including for canonical names", () => {
    for (const word of [
      "godziny",
      "cennik",
      "treningow",
      "kosztuje",
      "warsztat",
      "pakiety",
      "walki",
      "zajeciach",
      "sztuki",
      "24",
      "9:00",
    ]) {
      const once = stemPolish(word);
      expect(stemPolish(once)).toBe(once);
    }
  });
});

describe("query tokenization", () => {
  it("matches canonical terms without stemming the query twice", async () => {
    const result = await retrieve("Czy jest gwarancja na naprawy?");

    expect(result).toContain("Gwarancja\n");
  });

  it("matches Polish inflections of words missing from the term groups", async () => {
    const result = await retrieve("Ile kosztuje przeglad?");

    expect(result).toContain("Cennik\n");
  });

  it("ignores generic tokens when scoring", () => {
    const document = makeDocument("Training", "Training info", ["training"]);

    expect(GENERIC_TOKENS.has("training")).toBe(true);
    expect(GENERIC_TOKENS.has("#training")).toBe(true);
    expect(scoreDocument(makeIndexedDocument(document), ["training"]).score).toBe(0);
  });
});

describe("Polish query language detection", () => {
  it.each([
    "ile kosztuje przeglad",
    "jakie sa godziny otwarcia",
    "czy mozna zaplacic karta",
    "chce umowic wizyte",
  ])("detects Polish without diacritics: %s", (query) => {
    expect(detectLanguage(query)).toBe("pl");
  });

  it.each([
    "how much does a service cost",
    "what are the training prices",
    "do you offer group packages",
  ])("does not mistake English for Polish: %s", (query) => {
    expect(detectLanguage(query)).toBe("en");
  });

  it("retrieves from the Polish knowledge base for a question without diacritics", async () => {
    const result = await retrieve("ile kosztuje przeglad roweru");

    expect(result).toContain("Cennik\n");
    expect(result).not.toContain("Pricing\n");
  });
});

describe("relative score threshold", () => {
  it("keeps documents scoring at least 70% of the best match and drops the rest", () => {
    const documents = [
      makeDocument("Repair", "Repair", ["repair"]), // title 3 + keyword 2 + content 1 = 6
      makeDocument("Repair close", "Other", ["repair"]), // title 3 + keyword 2 = 5 (83%)
      makeDocument("Repair far", "Other"), // title 3 only (50%)
      makeDocument("Other", "Repair", ["repair"]), // keyword 2 + content 1 = 3 (50%)
    ];

    expect(
      scoreDocuments(documents.map(makeIndexedDocument), ["repair"]).map(
        ({ document }: SearchResult) => document.title
      )
    ).toEqual(["Repair", "Repair close"]);
  });
});

describe("Polish term groups", () => {
  it("matches inflected Polish price and warranty questions", async () => {
    expect(await retrieve("Jakie są ceny napraw?")).toContain("Cennik");
    expect(await retrieve("Czy jest gwarancja na naprawy?")).toContain("Gwarancja");
  });
});

describe("retrieve with the generated contact entry", () => {
  it.each([
    ["What is your phone number?", "Contact\nPhone: +1 555 0100."],
    ["Jaki jest wasz numer telefonu?", "Kontakt\nPhone: +1 555 0100."],
  ])("finds contact details for %j", async (question, expected) => {
    expect(await retrieve(question)).toContain(expected);
  });
});

describe("retrieve with loaded content", () => {
  const entry = (title: string, content: string, keywords: string[]) => ({
    title,
    content,
    keywords,
  });
  const mockFetch = (body: unknown) => {
    globalThis.fetch = jest.fn<typeof fetch>(async () => new Response(JSON.stringify(body)));
  };
  const originalFetch = globalThis.fetch;

  afterEach(async () => {
    globalThis.fetch = originalFetch;
    await loadContent(undefined);
  });

  it("uses the knowledge base loaded through loadContent", async () => {
    mockFetch({
      systemPrompt: "Prompt {{contact}}",
      contact: "Call 123",
      knowledgeBase: { en: [entry("Tyres", "We sell tyres.", ["tyres", "tyre"])] },
    });

    await loadContent("/content.json");

    expect(await retrieve("Do you sell tyres?")).toBe("Tyres\nWe sell tyres.");
    expect(await retrieve("What are your opening hours?")).toBe("");
    expect(await retrieve("What is your phone number?")).toContain("Contact\nCall 123");
  });

  it.each([
    ["is absent", {}],
    ["is empty", { pl: [] }],
  ])("searches the English entries for a Polish question when the Polish list %s", async (_name, polish) => {
    mockFetch({
      systemPrompt: "Prompt",
      contact: "Call 123",
      knowledgeBase: { en: [entry("Godziny", "Open daily.", ["godziny"])], ...polish },
    });

    await loadContent("/content.json");

    expect(await retrieve("godziny otwarcia")).toContain("Godziny\nOpen daily.");
  });

  it("finds nothing after the first load of a configured source failed", async () => {
    const warning = jest.spyOn(console, "warn").mockImplementation(() => undefined);
    globalThis.fetch = jest.fn<typeof fetch>().mockRejectedValue(new Error("offline"));

    await loadContent("/content.json");

    expect(await retrieve("What are your opening hours?")).toBe("");
    warning.mockRestore();
  });

  it("prefers the Polish knowledge base for Polish queries when present", async () => {
    mockFetch({
      systemPrompt: "Prompt",
      contact: "Call 123",
      knowledgeBase: {
        en: [entry("Hours", "English hours.", ["hours"])],
        pl: [entry("Godziny", "Polskie godziny.", ["godziny"])],
      },
    });

    await loadContent("/content.json");

    expect(await retrieve("godziny otwarcia")).toBe("Godziny\nPolskie godziny.");
    expect(await retrieve("What are the hours?")).toBe("Hours\nEnglish hours.");
  });
});
