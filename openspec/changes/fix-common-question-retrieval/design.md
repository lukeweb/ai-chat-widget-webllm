# Design

## Context

Retrieval is lexical and synchronous after content loads. `retrieve` picks a language, scores entries and formats up to three (`src/services/retriever.ts:104`). Vocabulary is compiled into `src/services/retriever.helpers.ts` and applies to built-in and host content alike.

Causes seen in the code:

- **B2:** Polish forms map to English names such as `open` and `cancel`, and each name also maps to itself (`retriever.helpers.ts:182-187`), so English words match Polish entries. "park" is a different case: it equals the Polish stem of "parking", while English does not join "park" and "parking". Renaming alone would not fix it.
- **B3:** The Polish `open` group has no verb forms (`:20-34`), and English folds only plurals (`:333`).
- **B16:** "gotówkę" and "gotowy" share the stem `gotow` (`:361-373`).
- **B17:** The previous message is used whenever there are no results, whatever the length (`retriever.ts:117`).
- **B18, D5:** Near matches add 1, 0.75 and 0.5 points without any weight (`:205-209`), below the minimum of 2 unless all three fields match.
- **B31:** The ellipsis is added after cutting at the full limit (`:66`).
- **B33:** Time splitting is left to `wink-tokenizer`, and "am" is an English stop word. The library source was not available while writing this, so the exact split is unverified.

## Goals / Non-Goals

**Goals**

- The questions in the scope return the right entry, for built-in and host content.
- Matching rules stay few enough to explain in the README.

**Non-Goals**

- Vocabulary in the content file (M4, `extend-content-authoring`).
- An empty or missing Polish list (*Content without Polish entries*, owned by `harden-runtime-content-loading`).
- Using the widget's `lang` for retrieval (F5).
- Changes to `src/services/aiEngine.ts` or to the signature of `retrieve`.

## Decisions

### 1. Untypeable internal names for Polish terms (B2)

Group names stay readable in `POLISH_TERM_GROUPS`. The map built from them adds a `#` prefix, for example `#hour`. The tokenizer output is filtered to words, numbers and times, so no visitor word can equal such a name. `stemPolish` already returns non-alphabetic input unchanged, so it stays idempotent and the self-mapping is dropped. `GENERIC_TOKENS` holds both `training` and `#training`.

*Alternative:* Polish group names. Rejected: they are typeable, so a word such as "park" could still collide.

### 2. English words as a language signal (B2)

Add `ENGLISH_LANGUAGE_MARKERS`: function words that are not Polish words (are, you, your, can, could, what, which, when, where, how, the, is, of, and, does, did, there, have, has, will, would, please, tell, about, this, that, our, with, for, from, if, or). Leave out "a", "i", "do", "to", "on", "my", "by", "as", "we" and "was", which are also Polish words. A time with AM or PM is also an English signal.

One helper returns `pl`, `en` or nothing, checking Polish first. `resolveLanguage` and `detectLanguage` both use it. Entry scores and statistical detection decide only when it returns nothing.

*Alternative:* require a Polish signal before choosing Polish. Rejected: "gwarancja" alone has none, and works today through its entry score.

`POLISH_TERM_FORMS` leaves out a short explicit set of forms that are also English: `parking`, `visa`, `vise` (from "visę"), `kart` and `mastercard`. These forms stay in their Polish groups and still match inside Polish entries; they only do not select the language. Without this, "Do you accept Visa?" would select Polish. A test checks that no Polish signal is an English stop word, marker, group name or group form.

### 3. Word groups instead of a new stemmer (B2, B3, B16, B19)

| Topic | English | Polish |
| --- | --- | --- |
| `hour` | hours, open, opens, opened, opening, close, closes, closed, closing | current `hour` and `open` forms, godzinie, otwarciu, otwiera, otwieracie, otwieramy, otwierają, otwierać, otworzyć, zamyka, zamykacie, zamykamy, zamykają, zamykać, zamknąć, zamknięty, zamknięta, zamknięte, zamknięcie, zamknięcia, pracujecie |
| `parking` | park, parks, parked | parking, parkingu, parkingi, parkować, zaparkować, parkowanie |
| `cancel` | cancels, cancelled, canceled, cancelling, canceling, cancellation, cancellations | existing group |
| `cash` | not needed | gotówka, gotówki, gotówkę, gotówką, gotówce |
| `payment` | pay, pays, paid, paying, payments | existing group |
| `booking` | existing group, plus appointment, appointments | rezerwacja, rezerwacji, rezerwację, rezerwacje, rezerwacją, rezerwować, zarezerwować, umówić, umawiać |
| `card` | visa, mastercard | karta, karty, kartę, kartą, karcie, kart, kartami, kartach, visa, visę, mastercard |

- Hours, opening and closing share one term because they ask for the same entry. A host entry called "Business hours" or "Godziny pracy" then answers "Are you open?" without extra keywords.
- The English group is named `hour`, which is also what plural folding gives for "hours", so indexed and folded forms agree.
- Before tokenizing, "what time" becomes "when", and "o której", "od której" and "do której" become "kiedy". "What time do you close?" then no longer matches "Repair Turnaround Time". "ktorej" is added to the Polish stop words and markers.
- Built-in entries need no new keywords. The two "ile" keywords are removed (D7).

*Stemming alternatives:* A six-letter prefix would separate "gotówka" from "gotowy", but would split "karta" from "kartach" and "hamulce" from "hamulec". A dictionary stemmer needs a new dependency. The five-letter rule stays, and known collisions get a group.

### 4. Times are read before the tokenizer (B33)

After normalization, one regular expression finds `H:MM` and `H[:MM] am/pm` (also `a.m.`). Valid times become one 24-hour value without a leading zero, such as `9:00` or `18:00`, and are removed from the text given to the tokenizer. Invalid ones stay in the text. The same step runs for entries and questions. Times contain digits, so an existing rule gives a content match 2 points, enough to select the entry.

*Alternative:* adjust the tokenizer's settings. Rejected: it ties the behaviour to an unverified library detail.

### 5. Near matches count like exact ones, at half weight (B18, D5)

`scoreDocuments` already scores twice: unweighted for the minimum, weighted for the order. A near match now gets the exact-match points, and the weight function gets the query word and the matched entry word. When they differ, it applies one half. Frequency comes from the entry word in its canonical form (shared term or stem), because the frequency index holds only those; a raw word would look unique and get full weight. The previous-message discount comes from the query word.

English words are plural-folded before the near comparison. Otherwise "apointment" would match only the cancellation entry's title, and the appointments entry would be dropped.

*Alternative:* only raise the fixed points. Rejected: it leaves D5 open and lets typos outrank exact words.

### 6. One condition for using the previous message (B17)

The condition becomes: there is a previous message, and the new one has at most two informative words. The separate "no results" case is removed. Filler words of follow-ups become stop words, so that they do not count as informative: more, explain, detail, details; mozesz, mozecie, powiedz, powiedziec, cos, wiecej, tym. The existing filter still keeps only entries that match the new message, unless none do.

### 7. Reserve one character for the ellipsis (B31)

The sentence search is unchanged. The fallback cuts at the limit minus one before adding the ellipsis.

### 8. Tests on two contents (T2, T11, T12)

A new `tests/services/retriever.everyday.test.ts` runs one table against the built-in content and another against a small host fixture whose entries have empty keyword lists. Titles differ between languages, so checking the first title also checks the language.

## Risks / Trade-offs

- [Expected results were calculated by hand, not run] → The table is written first. If a row fails, fix the vocabulary or the rule, not the expected entry.
- ["close" also means "near", and "visa" is also a travel document] → The visitor may get an unrelated entry. The default prompt tells the model not to guess. Accepted, because the common meaning wins.
- ["24 godziny" shares a term with opening hours] → With the built-in content, the cancellation entry stays below the 70% limit. In English the tokenizer reads "24 hours" as "2" and the time "4 hours", so it never gives the `hour` term. The table covers both.
- ["Cash and cards" as a title does not answer "How can I pay?"] → Paying, cash and cards stay separate terms, so that a "membership card" entry is not taken for payment. The README tells authors to add the keyword "payment".
- [Near matches can now select an entry alone] → Limited by one edit, six characters and half weight. The "must find nothing" rows guard it.
- [A bare hour such as "18" may no longer match "18:00"] → Questions with a bare hour usually contain "open" or "otwarte", which match.
- [Unlisted Polish words can still collide on five letters] → Documented in the README. Fixed by adding a group.
- [A topic named only once, in an entry's content, is still not found] → Existing rule, kept. The README tells authors to use titles and keywords.

## Open Questions

- Should a short message that matches nothing reuse the previous topic? Recommended and designed: yes, up to two informative words. If the answer is no, the previous message is used only when the new message matches at least one entry, the *Unmatched messages use the previous one* requirement is removed, and "Can you tell me more about that?" returns nothing.
