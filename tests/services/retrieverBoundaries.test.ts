import { describe, expect, it } from "@jest/globals";
import type { KnowledgeBase } from "../../src/config/knowledgeBase";
import { getContent } from "../../src/services/content";
import { retrieve } from "../../src/services/retriever";

const builtIn = getContent()!.knowledgeBase;
const firstTitle = async (question: string, content = builtIn): Promise<string> =>
  (await retrieve(question, undefined, content)).split("\n", 1)[0] ?? "";
const entry = (title: string, content: string, keywords: string[] = []): KnowledgeBase => ({
  title,
  content,
  keywords,
});

describe("general: additional changed retrieval requirements", () => {
  it.each([
    ["Could I leave my car there?", "Address and Parking"],
    ["Where can I leave my vehicle?", "Address and Parking"],
    ["Do you take cash?", "Payment Methods"],
    ["Can I make an appointment?", "Appointments and Reservations"],
    ["Is there a cancellation fee?", "Appointment Cancellation"],
    ["O której godzinie otwieracie warsztat?", "Godziny otwarcia"],
    ["Czy płacę gotówką?", "Płatności"],
    ["Czy mogę zarezerwować termin?", "Rezerwacje wizyt"],
    ["Czy mogę anulować wizytę?", "Anulowanie rezerwacji"],
    ["Gdzie mogę zostawić samochód?", "Adres i parking"],
  ])("visitor paraphrase %j retrieves %s", async (question, title) => {
    expect(await firstTitle(question)).toBe(title);
  });

  it.each([
    ["WHAT TIME DO YOU CLOSE?!", "Opening Hours"],
    ["CZY PRZYJMUJECIE GOTOWKE?!", "Płatności"],
    ["JAKIE SA GODZINY OTWARCIA?", "Godziny otwarcia"],
  ])("normalizes punctuation and capitalization in %j", async (question, title) => {
    expect(await firstTitle(question)).toBe(title);
  });

  it.each([
    ["Can I book a visit?", "Appointments", [{ title: "Appointments", content: "Book a visit.", keywords: [] }]],
    ["Are you open?", "Business hours", [{ title: "Business hours", content: "We are open weekdays.", keywords: [] }]],
    ["How can I pay?", "Payment", [{ title: "Payment", content: "Payment is accepted in store.", keywords: [] }]],
  ])("uses host title %s without authored keywords", async (question, expected, en) => {
    expect(await firstTitle(question, { en })).toBe(expected);
  });

  it("equates noon and midnight notations", async () => {
    const kb = { en: [entry("Schedule", "Noon at 12:00; midnight at 0:00.")] };
    expect(await retrieve("12 PM", undefined, kb)).toBe("Schedule\nNoon at 12:00; midnight at 0:00.");
    expect(await retrieve("12 AM", undefined, kb)).toBe("Schedule\nNoon at 12:00; midnight at 0:00.");
  });

  it("does not fold an unlisted English inflection", async () => {
    expect(await retrieve("adjust", undefined, { en: [entry("Adjustment", "Adjustment service.")] })).toBe("");
  });

  it("keeps unrelated content words below the selection threshold", async () => {
    expect(await retrieve("helmet", undefined, { en: [entry("Other", "A helmet is nearby.")] })).toBe("");
  });

  it("shortens an oversized result to at most 2400 characters", async () => {
    const result = await retrieve("hours", undefined, { en: [entry("Hours", "x".repeat(2500))] });
    expect(result.length).toBe(2400);
    expect(result.endsWith("…")).toBe(true);
  });
});

describe("regression: unchanged context contract", () => {
  it("returns selected entries in knowledge-base order with blank-line separators", async () => {
    const kb = {
      en: [
        entry("Parking", "parking details"),
        entry("Parking options", "parking options available"),
      ],
    };
    const result = await retrieve("parking", undefined, kb);
    expect(result).toBe("Parking\nparking details\n\nParking options\nparking options available");
  });

  it("returns the selected entry as title, newline, and content", async () => {
    expect(await retrieve("warranty", undefined, { en: [entry("Warranty", "One year.")] })).toBe(
      "Warranty\nOne year."
    );
  });
});

describe("security: hostile and malformed input", () => {
  it.each(["__proto__", "constructor", "#hour", "hour", "\u0000\u0007\u001b", "9".repeat(10000), ":".repeat(10000), " ".repeat(10000), "what time ".repeat(1200)])(
    "does not throw on hostile input %j and does not expose Polish internal terms",
    async (query) => {
      const result = await retrieve(query, undefined, builtIn);
      expect(typeof result).toBe("string");
      if (query === "#hour" || query === "hour") {
        expect(result).not.toContain("Godziny otwarcia\n");
      }
    }
  );

  it("handles very long input within the local synchronous budget", async () => {
    const started = Date.now();
    await expect(retrieve("what time ".repeat(1500), undefined, builtIn)).resolves.toEqual(
      expect.any(String)
    );
    expect(Date.now() - started).toBeLessThan(2000);
  });
});
