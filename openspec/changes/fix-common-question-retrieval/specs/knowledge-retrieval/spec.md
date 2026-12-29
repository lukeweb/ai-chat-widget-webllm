# Spec Delta

## ADDED Requirements

### Requirement: English signals select English

The system SHALL select English when the message has no Polish signal and contains a listed English function word that is not also a Polish word, or a time written with AM or PM.

#### Scenario: Short English question

- **WHEN** the visitor asks "Can I park there?" and both languages have a parking entry
- **THEN** the English parking entry is returned

#### Scenario: Time with AM

- **WHEN** the message is "9 AM" and the page language is Polish
- **THEN** the English entries are searched

#### Scenario: Both signals present

- **WHEN** a message contains an English function word and a Polish diacritic
- **THEN** Polish is selected

### Requirement: Everyday questions

The system SHALL return the entry on the asked topic first, in the language of the question, for questions about opening hours, parking, cancelling, booking and payment that use the listed word forms. This SHALL hold for built-in and loaded content whose entry names the topic in its title or keywords.

#### Scenario: Built-in content in English

- **WHEN** the visitor asks "What time do you close?" with the built-in content
- **THEN** the "Opening Hours" entry is returned first and the repair turnaround entry is not returned

#### Scenario: Built-in content in Polish

- **WHEN** the visitor asks "O której otwieracie?", "O której zamykacie?" or "Kiedy otwieracie?" with the built-in content
- **THEN** the "Godziny otwarcia" entry is returned first

#### Scenario: Cash in Polish

- **WHEN** the visitor asks "Przyjmujecie gotówkę?" with the built-in content
- **THEN** the "Płatności" entry is returned first and the bike pickup entry is not returned

#### Scenario: Host content without extra keywords

- **WHEN** loaded content has an entry titled "Business hours" with no keywords and the visitor asks "Are you open?"
- **THEN** that entry is returned

#### Scenario: Booking and paying

- **WHEN** the visitor asks "Can I book a visit?" or "Czy mogę umówić wizytę?" and an entry is titled "Appointments" or "Rezerwacje", or asks "How can I pay?" and an entry is titled "Payment"
- **THEN** that entry is returned first

#### Scenario: Topic not covered

- **WHEN** the visitor asks "Do you sell helmets?" or "Jaka jest dzisiaj pogoda?" with the built-in content and no previous message
- **THEN** the result is an empty string

## MODIFIED Requirements

### Requirement: Text normalization

The system SHALL compare words case-insensitively and without diacritics, including treating "ł" as "l", and SHALL use only words, numbers and times from the text. Times with a colon or with AM or PM SHALL be compared as times of day, whatever their notation.

#### Scenario: Diacritics are optional

- **WHEN** the visitor asks "Jakie sa godziny otwarcia w swieta?" instead of "Jakie są godziny otwarcia w święta?"
- **THEN** both questions return the same text

#### Scenario: No substring matching

- **WHEN** the query word is "air" and an entry contains only "chair"
- **THEN** the entry does not match

#### Scenario: Same time in different notations

- **WHEN** an entry contains "9:00 AM–6:00 PM" and the query contains "9 AM", "09:00", "6 p.m." or "18:00"
- **THEN** the entry matches that time

#### Scenario: Noon and midnight

- **WHEN** the query contains "12 PM" or "12 AM"
- **THEN** it matches "12:00" or "0:00" respectively

#### Scenario: Not a valid time

- **WHEN** the text contains "25:00" or "15 PM"
- **THEN** it is not treated as a time of day

### Requirement: Polish signals select Polish

The system SHALL select Polish when Polish entries exist and the message contains a Polish diacritic, a listed Polish function word or a listed Polish domain word form that is not also used in English.

#### Scenario: Polish without diacritics

- **WHEN** the visitor asks "ile kosztuje przeglad roweru"
- **THEN** the Polish entries are searched

#### Scenario: Diacritic shared with another language

- **WHEN** the message is in another language but contains a letter such as "ó"
- **THEN** Polish is selected

#### Scenario: Word used in both languages

- **WHEN** the visitor asks "Do you accept Visa?"
- **THEN** "Visa" does not count as a Polish signal and the English entries are searched

### Requirement: Language choice by entry match

The system SHALL, when there is no clear Polish or English signal, score the message against both languages and select the one whose best entry scores at least 2 and at least 1.5 times the other's best score, checking Polish first.

#### Scenario: English entries match clearly better

- **WHEN** the message is "training schedule" and only the English entries match it well
- **THEN** the English entries are searched

#### Scenario: English word equal to an internal Polish term name

- **WHEN** the message is only "open" or "cancel" with the built-in content
- **THEN** no Polish entry matches it through an internal name
- **AND** the English entry on that topic is returned

### Requirement: English word forms

The system SHALL map listed English synonyms and word forms to a shared term, treat "what time" as "when", and fold simple English plurals. Opening, closing and hours SHALL share one term. The system SHALL NOT fold other inflections.

#### Scenario: Plural and synonym

- **WHEN** the visitor asks about "brakes" or "children"
- **THEN** entries containing "brake" or "kids" match

#### Scenario: Verb form

- **WHEN** the visitor uses "close" and the entry contains only "closed" or "hours"
- **THEN** the word matches

#### Scenario: Card brand

- **WHEN** the visitor uses "Visa" or "Mastercard" and the entry contains only "cards"
- **THEN** the word matches

#### Scenario: Unlisted verb form

- **WHEN** the visitor uses "adjust" and the entry contains only "adjustment"
- **THEN** the word does not match

### Requirement: Polish word forms

The system SHALL map listed Polish forms to a shared term, treat "o której", "od której" and "do której" as "kiedy", and reduce every other purely alphabetic Polish word to its first five letters without trailing vowels, keeping the vowels when fewer than three letters would remain. A visitor's word SHALL NOT match a shared term by equalling its internal name.

#### Scenario: Unlisted inflection

- **WHEN** two inflections share their first five letters, such as "zajecia" and "zajeciach"
- **THEN** they match each other

#### Scenario: Cash and ready

- **WHEN** the query contains "gotówkę" (cash) and an entry contains only "gotowy" (ready)
- **THEN** they are treated as different words

#### Scenario: Unrelated words with the same beginning

- **WHEN** two unlisted, unrelated words share their first five letters
- **THEN** they are treated as the same word

#### Scenario: Unlisted verb form

- **WHEN** the visitor uses a Polish verb form that is not listed
- **THEN** it matches only words that reduce to the same beginning

#### Scenario: Opening and closing verbs

- **WHEN** the visitor asks "O której otwieracie?" or "O której zamykacie?" and an entry is titled "Godziny pracy"
- **THEN** the entry matches

### Requirement: Spelling tolerance

The system SHALL, for a query word with no exact match in an entry, give a title, keyword or content word that differs by exactly one edit the same unweighted points as an exact match, and SHALL count those points at half weight when ranking. Both words must have at least six characters after folding English plurals.

#### Scenario: Typo in a word present in every field

- **WHEN** a misspelled word is one edit away from words in the title, keywords and content
- **THEN** the entry gets the same unweighted points as for an exact match and can be selected

#### Scenario: Typo in a word missing from one field

- **WHEN** the only informative word is misspelled and is near a title or keyword word but no content word
- **THEN** the entry can still be selected

#### Scenario: Only informative word is misspelled

- **WHEN** the visitor asks "Do you take apointments?" with the built-in content
- **THEN** the "Appointments and Reservations" entry is returned first

#### Scenario: Typo near a single content word

- **WHEN** the only informative word is misspelled and is near a word only in an entry's content
- **THEN** the entry stays below the minimum score and is not selected

#### Scenario: Exact match ranks first

- **WHEN** one entry has a word exactly and another has only a near match in the same field, and both words are equally frequent
- **THEN** the entry with the exact match ranks first

### Requirement: Frequency weighting

The system SHALL reduce the weight of a matched word linearly with the number of entries containing it, from full weight for one entry to one quarter for all entries. For a near match, the frequency of the entry's word SHALL count.

#### Scenario: Common word

- **WHEN** one query word occurs in many entries and another in only one
- **THEN** the rarer word contributes more per matching field

#### Scenario: Typo of a common word

- **WHEN** a misspelled word is near a word whose shared term or reduced form occurs in many entries
- **THEN** it contributes less than a typo of a word that occurs in one entry

### Requirement: Short follow-up questions

The system SHALL add the previous user message's words, at half weight for exact and near matches, when the message has at most two distinct informative words, and SHALL then keep only entries that also match the new message, if any do.

#### Scenario: Previous topic disambiguates

- **WHEN** "A dla dzieci?" follows "Ile kosztuje trening grupowy?"
- **THEN** the entry about prices for children ranks first
- **AND** entries matching only the previous message are left out

### Requirement: Unmatched messages use the previous one

The system SHALL retrieve entries for the previous user message when the new message matches no entry at all and has at most two distinct informative words. A longer message that matches nothing SHALL return an empty string.

#### Scenario: Message without content of its own

- **WHEN** "Can you tell me more about that?" follows "What are your opening hours?"
- **THEN** the opening-hours entry is returned

#### Scenario: Longer request for more detail

- **WHEN** "Can you explain that in more detail?" or "Czy możesz powiedzieć coś więcej o tym?" follows a question that matched an entry in the same language
- **THEN** the entry for the previous question is returned

#### Scenario: Unrelated long question

- **WHEN** a question with more than two informative words that matches nothing follows a question that matched an entry
- **THEN** the result is an empty string

### Requirement: Oversized best entry

The system SHALL shorten a best entry longer than 2400 characters at the last full stop in the second half of the allowed text, or otherwise cut it and append an ellipsis, so that the result including the ellipsis has at most 2400 characters.

#### Scenario: Sentence boundary available

- **WHEN** the allowed text has a full stop followed by a space or line break in its second half
- **THEN** the text ends at that full stop

#### Scenario: No sentence boundary

- **WHEN** there is no such full stop and the cut does not fall after whitespace
- **THEN** the returned text has exactly 2400 characters, including the ellipsis
