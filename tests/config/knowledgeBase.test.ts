import { describe, expect, it } from "@jest/globals";
import {
  KNOWLEDGE_BASE,
  KNOWLEDGE_BASE_PL,
  type KnowledgeBase,
} from "../../src/config/knowledgeBase";
import {
  ENGLISH_STOP_WORDS,
  normalizeText,
  POLISH_STOP_WORDS,
} from "../../src/services/retriever.helpers";

// Clock times legitimately differ between languages (9:00 AM vs 9:00 / 18:00).
const facts = (entry: KnowledgeBase): string[] =>
  (entry.content.replace(/\d{1,2}:\d{2}(?:\s?[AP]M)?/gi, "").match(/\d+/g) ?? []).sort();

describe.each([
  ["English", KNOWLEDGE_BASE, ENGLISH_STOP_WORDS],
  ["Polish", KNOWLEDGE_BASE_PL, POLISH_STOP_WORDS],
])("%s knowledge base", (_language, entries, stopWords) => {
  it("has no keyword that is a stop word, because it could never match", () => {
    const keywords = entries.flatMap((entry) => entry.keywords.map(normalizeText));

    expect(keywords.filter((keyword) => stopWords.has(keyword))).toEqual([]);
  });

  it("has non-empty titles, content and keywords", () => {
    for (const entry of entries) {
      expect(entry.title.trim()).not.toBe("");
      expect(entry.content.trim()).not.toBe("");
      expect(entry.keywords.length).toBeGreaterThan(0);
      expect(entry.keywords.every((word) => word.trim() !== "")).toBe(true);
    }
  });

  it("has unique titles", () => {
    const titles = entries.map((entry) => entry.title);

    expect(new Set(titles).size).toBe(titles.length);
  });
});

it("does not repeat contact details outside the contact string", () => {
  const text = JSON.stringify([KNOWLEDGE_BASE, KNOWLEDGE_BASE_PL]);

  expect(text).not.toContain("555");
  expect(text).not.toContain("@");
});

describe("knowledge base language parity", () => {
  it("keeps English and Polish entries in the same number and order of topics", () => {
    expect(KNOWLEDGE_BASE.map((item) => item.title)).toEqual([
      "Opening Hours",
      "Address and Parking",
      "Pricing",
      "Appointments and Reservations",
      "Appointment Cancellation",
      "Dropping Off Your Bike",
      "Repair Estimates",
      "Repair Turnaround Time",
      "Bike Collection",
      "Warranty",
      "Payment Methods",
    ]);
    expect(KNOWLEDGE_BASE_PL.map((item) => item.title)).toEqual([
      "Godziny otwarcia",
      "Adres i parking",
      "Cennik",
      "Rezerwacje wizyt",
      "Anulowanie rezerwacji",
      "Dostarczenie roweru",
      "Kosztorys naprawy",
      "Czas realizacji napraw",
      "Odbiór roweru",
      "Gwarancja",
      "Płatności",
    ]);
  });

  it("keeps prices, durations, phone numbers and addresses identical in paired entries", () => {
    KNOWLEDGE_BASE.forEach((english, index) => {
      const polish = KNOWLEDGE_BASE_PL[index] as KnowledgeBase;

      expect({ title: polish.title, numbers: facts(polish) }).toEqual({
        title: polish.title,
        numbers: facts(english),
      });
    });
  });
});
