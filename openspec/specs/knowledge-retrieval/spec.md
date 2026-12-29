# knowledge-retrieval Specification

## Purpose

Selects the knowledge-base entries most relevant to a visitor's message, in English or Polish, and returns them as bounded plain text for the prompt. Matching is lexical and runs in the browser. The entries come from the `runtime-content` capability, and the `model-engine` capability supplies the previous message.

## Requirements

### Requirement: Text normalization

The system SHALL compare words case-insensitively and without diacritics, including treating "ł" as "l", and SHALL use only words, numbers and times from the text.

#### Scenario: Diacritics are optional

- **WHEN** the visitor asks "Jakie sa godziny otwarcia w swieta?" instead of "Jakie są godziny otwarcia w święta?"
- **THEN** both questions return the same text

#### Scenario: No substring matching

- **WHEN** the query word is "air" and an entry contains only "chair"
- **THEN** the entry does not match

### Requirement: Polish signals select Polish

The system SHALL select Polish when Polish entries exist and the message contains a Polish diacritic, a listed Polish function word or a listed Polish domain word form.

#### Scenario: Polish without diacritics

- **WHEN** the visitor asks "ile kosztuje przeglad roweru"
- **THEN** the Polish entries are searched

#### Scenario: Diacritic shared with another language

- **WHEN** the message is in another language but contains a letter such as "ó"
- **THEN** Polish is selected

### Requirement: Language choice by entry match

The system SHALL, when there is no clear Polish signal, score the message against both languages and select the one whose best entry scores at least 2 and at least 1.5 times the other's best score, checking Polish first.

#### Scenario: English entries match clearly better

- **WHEN** the message is "training schedule" and only the English entries match it well
- **THEN** the English entries are searched

#### Scenario: English word equal to an internal Polish term name

- **WHEN** the visitor asks "Are you open?" with the built-in content
- **THEN** the Polish entries score more than 1.5 times higher, because "open" is also the internal name of a Polish word group
- **AND** the Polish opening-hours entry is returned

### Requirement: Language detection fallback

The system SHALL use statistical detection limited to English and Polish when entry scores do not decide, applied to the previous and current messages together, and SHALL use the page language when detection finds nothing or its accuracy is below 0.2.

#### Scenario: Undetectable text on a Polish page

- **WHEN** the text is "hi" and the page language is "pl-PL"
- **THEN** Polish is selected

#### Scenario: Undetectable text without a page language

- **WHEN** the text is "hi" and the page declares no language
- **THEN** English is selected

#### Scenario: Blank text

- **WHEN** the text passed to detection contains only whitespace
- **THEN** English is selected without consulting the page language

### Requirement: Content without Polish entries

The system SHALL search the English entries with English word rules for every message when the content has no Polish list.

#### Scenario: Polish question, English-only content

- **WHEN** the visitor asks "grafik" and only English entries without that word exist
- **THEN** the result is an empty string

#### Scenario: Empty Polish list

- **WHEN** the content has a Polish list with no authored entries
- **THEN** a message resolved as Polish is searched only against the generated contact entry

### Requirement: English word forms

The system SHALL map listed English synonyms to a shared term and fold simple English plurals, and SHALL NOT fold other inflections.

#### Scenario: Plural and synonym

- **WHEN** the visitor asks about "brakes" or "children"
- **THEN** entries containing "brake" or "kids" match

#### Scenario: Verb form

- **WHEN** the visitor uses "close" and the entry contains only "closed"
- **THEN** the word does not match

### Requirement: Polish word forms

The system SHALL map listed Polish forms to a shared term and SHALL reduce every other purely alphabetic Polish word to its first five letters without trailing vowels, keeping the vowels when fewer than three letters would remain.

#### Scenario: Unlisted inflection

- **WHEN** two inflections share their first five letters, such as "zajecia" and "zajeciach"
- **THEN** they match each other

#### Scenario: Unrelated words with the same beginning

- **WHEN** the query contains "gotówkę" (cash) and an entry contains "gotowy" (ready)
- **THEN** they are treated as the same word

#### Scenario: Unlisted verb form

- **WHEN** the visitor asks "O której otwieracie?" with the built-in content
- **THEN** no entry matches and the result is an empty string

### Requirement: Ignored words

The system SHALL ignore the stop words of the selected language and the generic term "training" in all its recognized forms.

#### Scenario: Generic term only

- **WHEN** the only informative query word is "training", "trainings" or "treningi"
- **THEN** no entry receives a score from it

### Requirement: Exact match scoring

The system SHALL add, for each distinct query word, 3 points for a title match, 2 for a keyword match and 1 for a content match, or 2 for a content match when the word contains a digit.

#### Scenario: Match in all fields

- **WHEN** a word occurs in the title, keywords and content of an entry
- **THEN** its unweighted contribution is 6

#### Scenario: Number in content

- **WHEN** a number in the question occurs only in an entry's content
- **THEN** that match alone reaches the minimum score

### Requirement: Spelling tolerance

The system SHALL, for a query word with no exact match in an entry, add 1 point for a title word, 0.75 for a keyword and 0.5 for a content word that differs by exactly one edit, provided both words have at least six characters.

#### Scenario: Typo in a word present in every field

- **WHEN** a misspelled word is one edit away from words in the title, keywords and content
- **THEN** the entry scores 2.25 and can be selected

#### Scenario: Typo in a word missing from one field

- **WHEN** the only informative word is misspelled and is near words in at most two fields
- **THEN** the entry stays below the minimum score and is not selected

### Requirement: Frequency weighting

The system SHALL reduce the weight of an exactly matched word linearly with the number of entries containing it, from full weight for one entry to one quarter for all entries.

#### Scenario: Common word

- **WHEN** one query word occurs in many entries and another in only one
- **THEN** the rarer word contributes more per matching field

### Requirement: Entry selection

The system SHALL select at most three entries whose unweighted score is at least 2 and whose weighted score is at least 70% of the best, ordered by weighted score with ties in knowledge-base order.

#### Scenario: Single content word

- **WHEN** an entry matches only through one non-numeric content word
- **THEN** it is not selected

#### Scenario: Weak second entry

- **WHEN** the best entry scores 5 and another scores 2
- **THEN** only the best entry is selected

#### Scenario: Nothing matches

- **WHEN** no entry reaches the minimum score and there is no previous message
- **THEN** the result is an empty string

### Requirement: Short follow-up questions

The system SHALL add the previous user message's words, at half weight for exact matches, when the message has at most two distinct informative words, and SHALL then keep only entries that also match the new message.

#### Scenario: Previous topic disambiguates

- **WHEN** "A dla dzieci?" follows "Ile kosztuje trening grupowy?"
- **THEN** the entry about prices for children ranks first
- **AND** entries matching only the previous message are left out

### Requirement: Unmatched messages use the previous one

The system SHALL retrieve entries for the previous user message when the new message, whatever its length, matches no entry at all.

#### Scenario: Message without content of its own

- **WHEN** "Can you tell me more about that?" follows "What are your opening hours?"
- **THEN** the opening-hours entry is returned

#### Scenario: Unrelated long question

- **WHEN** a long question that matches nothing follows a question that matched an entry
- **THEN** the entry for the earlier question is returned

### Requirement: Context format and limit

The system SHALL return each entry as its title, a line break and its content, separated by blank lines, and SHALL stop at the first entry that would take the text over 2400 characters.

#### Scenario: Entries fit

- **WHEN** the selected entries fit in the limit together
- **THEN** they are returned whole, best match first

#### Scenario: Later entry does not fit

- **WHEN** the second entry would exceed the limit
- **THEN** it and all entries after it are left out, even if a later one would fit

### Requirement: Oversized best entry

The system SHALL shorten a best entry longer than 2400 characters at the last full stop in the second half of the allowed text, or otherwise cut it at the limit and append an ellipsis.

#### Scenario: Sentence boundary available

- **WHEN** the allowed text has a full stop followed by a space or line break in its second half
- **THEN** the text ends at that full stop

#### Scenario: No sentence boundary

- **WHEN** there is no such full stop and the cut does not fall after whitespace
- **THEN** the returned text has 2401 characters, including the ellipsis
