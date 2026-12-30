# Tasks

Run `yarn test`, `yarn test:type-check` and `yarn lint` after each group. The everyday table starts in group 1 and each group adds its rows, so every commit stays green.

## 1. Language choice

- [x] 1.1 Create `tests/services/retriever.everyday.test.ts` with a table of question and expected first title, run against the built-in content (`getContent()`), and a table of questions that must return an empty string. Start with "Are you open?" → Opening Hours, "Can I cancel?" → Appointment Cancellation, "Where are you located?" → Address and Parking, "Ile kosztuje przegląd?" → Cennik, "Gdzie jesteście?" → Adres i parking. Verify: the first two rows fail before 1.2 and 1.3.
- [x] 1.2 In `src/services/retriever.helpers.ts`, prefix the internal Polish term names with `#`, drop the self-mapping and add `#training` to `GENERIC_TOKENS`. Verify: update the expected names in the `stemPolish` tests of `tests/services/retriever.test.ts`; idempotence and generic-word tests pass; new cases show that "open" and "cancel" alone return English entries.
- [x] 1.3 Add `ENGLISH_LANGUAGE_MARKERS` and the AM/PM signal in `retriever.helpers.ts`. In `src/services/retriever.ts`, use one signal helper, Polish first, in `resolveLanguage` and `detectLanguage`. Verify: `detectLanguage` tests for an English marker, "9 AM" on a Polish page, and a message with both signals; the existing language tests pass.
- [x] 1.4 Add the must-find-nothing rows: "Do you sell helmets?", "What is the weather like today?", "Who won the football match?", "Jaka jest dzisiaj pogoda?", "Czy sprzedajecie kaski?", "Kto wygrał wczoraj mecz?". Verify: all return an empty string.

## 2. Vocabulary

- [x] 2.1 In `retriever.helpers.ts`, add the English groups `hour`, `parking`, `cancel`, `payment` and `card`, and add "appointment(s)" to `booking`. Verify: rows "Can I park there?" → Address and Parking, "When do you open?" and "Are you open on Sunday?" → Opening Hours, "Do you accept Visa?" → Payment Methods, "How much does a repair cost?" → Pricing, "How can I pay?" → Payment Methods, "Can I book a visit?" → Appointments and Reservations, "Can I cancel my appointment?" → Appointment Cancellation.
- [x] 2.2 Merge the Polish `open` group into `hour` with the new forms, and add `parking`, `booking`, `cash` and `card`. Keep the forms that are also English (`parking`, `visa`, `vise`, `kart`, `mastercard`) in the groups, but leave them out of `POLISH_TERM_FORMS`. Verify: rows "Przyjmujecie gotówkę?" and "Można zapłacić kartą Visa?" → Płatności (the first without "Odbiór roweru"), "Czy mogę tam zaparkować?" → Adres i parking, "Czy mogę odwołać wizytę?" → Anulowanie rezerwacji, "Czy mogę umówić wizytę?" and "Czy mogę zarezerwować wizytę?" → Rezerwacje wizyt; a test that no Polish signal is an English stop word, marker, group name or group form; and that `detectLanguage` does not choose Polish for "Can I rent a kart?" on an English page.
- [x] 2.3 In `retriever.ts`, replace "what time" with "when", and "o/od/do ktorej" with "kiedy", before tokenizing in the matching language. Add "ktorej" to the Polish stop words and markers. Verify: rows "What time do you close?" → Opening Hours without "Repair Turnaround Time", and "O której otwieracie?", "O której zamykacie?", "o ktorej zamykacie", "Kiedy otwieracie?", "Do której pracujecie?" → Godziny otwarcia.
- [x] 2.4 Remove the two "ile" keywords from `src/config/knowledgeBase.ts`. Verify: a test in `tests/config/knowledgeBase.test.ts` that no single-word keyword is a stop word of its language, compared after `normalizeText`; "Ile kosztuje przegląd?" still returns Cennik first.

## 3. Times

- [x] 3.1 Add a pure helper to `retriever.helpers.ts` that takes times out of normalized text and returns them in 24-hour form with the remaining text. Verify: unit tests for "9 AM", "9:00 AM", "09:00", "6 p.m.", "18:00", "12 AM", "12 PM", the range "9:00–18:00", and "25:00", "15 PM", "119 USD" and "12 amp", which are not times.
- [x] 3.2 Use it in `tokenize` in `retriever.ts` for entries and questions. Verify: row "9 AM" → Opening Hours; the "19:30" test in `tests/services/retriever.club.test.ts` passes.

## 4. Spelling tolerance

- [x] 4.1 In `retriever.ts`, make the near-match lookup return the matched word, compare plural-folded English words, give exact-match points, and apply half weight, frequency and the previous-message discount through the weight function. Correct the comments at the constants. Verify: `scoreDocuments` tests that an exact match ranks above a near one, a typo of a common word weighs less (also for a Polish word and an English synonym, where the index holds only the canonical form), a near match from the previous message is discounted, and a near match only in content is not selected.
- [x] 4.2 Replace the typo test in `tests/services/retriever.test.ts` with ones where the only informative word is misspelled: "Do you take apointments?" and "Can I make an apointment?" include Appointments and Reservations, and "Czy przyjmujecie rezrwacje?" returns Rezerwacje wizyt. Add the first and last to the everyday table. Verify: they fail without 4.1.

## 5. Previous message and context length

- [x] 5.1 Add the filler words from design decision 6 to both stop lists. In `retrieve`, use the previous message only when the new one has at most `FOLLOW_UP_MAX_TOKENS` informative words. Verify: a new test that "Who won the football match yesterday evening?" after "What are your opening hours?" returns an empty string; "Can you explain that in more detail?" after it, and "Czy możesz powiedzieć coś więcej o tym?" after "Jakie są godziny otwarcia?", return the opening-hours entry; the existing follow-up tests pass.
- [x] 5.2 Reserve one character for the ellipsis in `truncateAtSentence`. Verify: a new test in `retriever.club.test.ts` with one long entry without full stops or spaces returns exactly 2400 characters ending in "…"; the sentence-boundary test passes.
- [x] 5.3 Add a null Polish list to the invalid-file cases in `tests/services/content.test.ts`. If `harden-runtime-content-loading` was merged first, use its expected result for rejected files. Verify: the case passes without a source change.

## 6. Host content and documentation

- [x] 6.1 Add a host fixture to `retriever.everyday.test.ts`, passed directly to `retrieve`, with empty keyword lists. English titles: "Business hours" (content "Mon–Fri 8:00 AM–4:00 PM."), "Cancellation policy", "Parking", "Cash and cards", "Appointments". Polish titles: "Godziny pracy", "Odwołanie wizyty", "Parking", "Gotówka i karty", "Rezerwacje". Verify: "Are you open?", "What time do you close?", "8 AM", "Can I cancel?", "Can I park there?", "Do you accept Visa?", "Do you take apointments?", "Can I book a visit?", "Czy mogę umówić wizytę?", "O której otwieracie?", "O której zamykacie?", "Kiedy otwieracie?", "Przyjmujecie gotówkę?" and "Czy mogę odwołać?" return the matching entry first, and the rows of 1.4 return an empty string. Compare content as well as title for "Parking".
- [x] 6.2 Update *Knowledge base retrieval* in `README.md`: language signals, time notation, typos, the two-word limit for follow-ups, that a topic must be in a title or keyword (with the keyword "payment" as the example), the `#` prefix for Polish names in `GENERIC_TOKENS`, and adding a group when unrelated Polish words share five letters. Verify: each statement matches a requirement in the spec delta.
- [x] 6.3 Run `yarn test`, `yarn test:type-check`, `yarn lint` and `yarn build`, and report the results. Verify: all four succeed.
