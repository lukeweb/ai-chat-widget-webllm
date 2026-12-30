import { describe, expect, it } from "@jest/globals";
import { getContent } from "../../src/services/content";
import { retrieve } from "../../src/services/retriever";

const builtIn = getContent()!.knowledgeBase;

const expectFirstTitle = async (
  result: Promise<string>,
  expectedTitle: string
): Promise<void> => {
  const context = await result;
  expect(context.split("\n", 1)[0]).toBe(expectedTitle);
};

describe("1.1 language choice and baseline everyday questions", () => {
  it.each([
    ["Are you open?", "Opening Hours"],
    ["Can I cancel?", "Appointment Cancellation"],
    ["Where are you located?", "Address and Parking"],
    ["Ile kosztuje przegląd?", "Cennik"],
    ["Gdzie jesteście?", "Adres i parking"],
  ])("returns %s under the expected topic", async (question, title) => {
    await expectFirstTitle(retrieve(question, undefined, builtIn), title);
  });
});

describe("1.4 questions without a matching topic", () => {
  it.each([
    "Do you sell helmets?",
    "What is the weather like today?",
    "Who won the football match?",
    "Jaka jest dzisiaj pogoda?",
    "Czy sprzedajecie kaski?",
    "Kto wygrał wczoraj mecz?",
  ])("returns nothing for %s", async (question) => {
    await expect(retrieve(question, undefined, builtIn)).resolves.toBe("");
  });
});

describe("2.1 English everyday vocabulary", () => {
  it.each([
    ["Can I park there?", "Address and Parking"],
    ["When do you open?", "Opening Hours"],
    ["Are you open on Sunday?", "Opening Hours"],
    ["Do you accept Visa?", "Payment Methods"],
    ["How much does a repair cost?", "Pricing"],
    ["How can I pay?", "Payment Methods"],
    ["Can I book a visit?", "Appointments and Reservations"],
    ["Can I cancel my appointment?", "Appointment Cancellation"],
  ])("returns %s under the expected topic", async (question, title) => {
    await expectFirstTitle(retrieve(question, undefined, builtIn), title);
  });
});

describe("2.2 Polish everyday vocabulary", () => {
  it.each([
    ["Przyjmujecie gotówkę?", "Płatności", "Odbiór roweru"],
    ["Można zapłacić kartą Visa?", "Płatności", undefined],
    ["Czy mogę tam zaparkować?", "Adres i parking", undefined],
    ["Czy mogę odwołać wizytę?", "Anulowanie rezerwacji", undefined],
    ["Czy mogę umówić wizytę?", "Rezerwacje wizyt", undefined],
    ["Czy mogę zarezerwować wizytę?", "Rezerwacje wizyt", undefined],
  ])("returns %s under %s", async (question, title, excludedTitle) => {
    const result = await retrieve(question, undefined, builtIn);
    expect(result.split("\n", 1)[0]).toBe(title);
    if (excludedTitle) expect(result).not.toContain(`${excludedTitle}\n`);
  });
});

describe("2.3 time questions", () => {
  it.each([
    ["What time do you close?", "Opening Hours", "Repair Turnaround Time"],
    ["O której otwieracie?", "Godziny otwarcia", undefined],
    ["O której zamykacie?", "Godziny otwarcia", undefined],
    ["o ktorej zamykacie", "Godziny otwarcia", undefined],
    ["Kiedy otwieracie?", "Godziny otwarcia", undefined],
    ["Do której pracujecie?", "Godziny otwarcia", undefined],
  ])("returns %s under %s", async (question, title, excludedTitle) => {
    const result = await retrieve(question, undefined, builtIn);
    expect(result.split("\n", 1)[0]).toBe(title);
    if (excludedTitle) expect(result).not.toContain(`${excludedTitle}\n`);
  });
});

describe("2.4 pricing remains findable after stop-word removal", () => {
  it("returns Cennik first for a Polish inspection price question", async () => {
    await expectFirstTitle(retrieve("Ile kosztuje przegląd?", undefined, builtIn), "Cennik");
  });
});

describe("3.2 time notation in questions and entries", () => {
  it("returns Opening Hours first for 9 AM", async () => {
    await expectFirstTitle(retrieve("9 AM", undefined, builtIn), "Opening Hours");
  });
});

describe("4.2 misspelled appointment vocabulary", () => {
  it.each([
    ["Do you take apointments?", "Appointments and Reservations"],
    ["Can I make an apointment?", "Appointments and Reservations"],
    ["Czy przyjmujecie rezrwacje?", "Rezerwacje wizyt"],
  ])("returns %s under %s", async (question, title) => {
    await expectFirstTitle(retrieve(question, undefined, builtIn), title);
  });
});

describe("5.1 short follow-ups and longer unrelated questions", () => {
  it.each([
    ["Who won the football match yesterday evening?", "What are your opening hours?", ""],
    ["Can you explain that in more detail?", "What are your opening hours?", "Opening Hours"],
    ["Czy możesz powiedzieć coś więcej o tym?", "Jakie są godziny otwarcia?", "Godziny otwarcia"],
  ])("handles follow-up %s", async (question, previous, expected) => {
    const result = await retrieve(question, previous, builtIn);
    if (expected === "") expect(result).toBe("");
    else expect(result).toContain(`${expected}\n`);
  });
});

describe("regression: established English retrieval", () => {
  it.each([
    ["What are your opening hours?", "Opening Hours"],
    ["Where are you located?", "Address and Parking"],
    ["How much does a brake adjustment cost?", "Pricing"],
    ["How long does a full service take?", "Repair Turnaround Time"],
    ["What is your warranty?", "Warranty"],
  ])("keeps %s on %s", async (question, title) => {
    await expectFirstTitle(retrieve(question, undefined, builtIn), title);
  });
});

describe("regression: established Polish retrieval", () => {
  it.each([
    ["Jakie są godziny otwarcia?", "Godziny otwarcia"],
    ["Gdzie jesteście?", "Adres i parking"],
    ["Ile kosztuje przegląd?", "Cennik"],
    ["Jak długo trwa pełny serwis?", "Czas realizacji napraw"],
    ["Czy jest gwarancja na naprawy?", "Gwarancja"],
  ])("keeps %s on %s", async (question, title) => {
    await expectFirstTitle(retrieve(question, undefined, builtIn), title);
  });
});

const hostContent = {
  en: [
    { title: "Business hours", content: "Mon–Fri 8:00 AM–4:00 PM.", keywords: [] },
    { title: "Cancellation policy", content: "Appointments may be cancelled.", keywords: [] },
    { title: "Parking", content: "Parking is available on site.", keywords: [] },
    { title: "Cash and cards", content: "We accept cash and cards.", keywords: [] },
    { title: "Appointments", content: "Book an appointment with us.", keywords: [] },
  ],
  pl: [
    { title: "Godziny pracy", content: "Poniedziałek–piątek 8:00–16:00.", keywords: [] },
    { title: "Odwołanie wizyty", content: "Wizyty można odwołać.", keywords: [] },
    { title: "Parking", content: "Parking jest dostępny na miejscu.", keywords: [] },
    { title: "Gotówka i karty", content: "Przyjmujemy gotówkę i karty.", keywords: [] },
    { title: "Rezerwacje", content: "Umów wizytę.", keywords: [] },
  ],
};

describe("6.1 host content without extra keywords", () => {
  it.each([
    ["Are you open?", "Business hours"],
    ["What time do you close?", "Business hours"],
    ["8 AM", "Business hours"],
    ["Can I cancel?", "Cancellation policy"],
    ["Can I park there?", "Parking"],
    ["Do you accept Visa?", "Cash and cards"],
    ["Do you take apointments?", "Appointments"],
    ["Can I book a visit?", "Appointments"],
    ["Czy mogę umówić wizytę?", "Rezerwacje"],
    ["O której otwieracie?", "Godziny pracy"],
    ["O której zamykacie?", "Godziny pracy"],
    ["Kiedy otwieracie?", "Godziny pracy"],
    ["Przyjmujecie gotówkę?", "Gotówka i karty"],
    ["Czy mogę odwołać?", "Odwołanie wizyty"],
  ])("returns %s under %s", async (question, title) => {
    await expectFirstTitle(retrieve(question, undefined, hostContent), title);
  });

  it("returns the host Parking content as well as its title", async () => {
    await expect(retrieve("Can I park there?", undefined, hostContent)).resolves.toBe(
      "Parking\nParking is available on site."
    );
  });

  it.each([
    "Do you sell helmets?",
    "What is the weather like today?",
    "Who won the football match?",
    "Jaka jest dzisiaj pogoda?",
    "Czy sprzedajecie kaski?",
    "Kto wygrał wczoraj mecz?",
  ])("returns nothing for uncovered host topic %s", async (question) => {
    await expect(retrieve(question, undefined, hostContent)).resolves.toBe("");
  });
});
