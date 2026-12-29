# Proposal

## Why

Everyday questions such as "Are you open?", "O której otwieracie?" or "Do you accept Visa?" return entries in the wrong language, the wrong entry or nothing. The model may answer only from the entries it is given, so visitors get wrong or missing answers.

## What Changes

- Short English questions are searched in the English entries. Internal names of Polish word groups can no longer match a visitor's words. (B2)
- Questions about opening and closing find the opening-hours entry in both languages, including "what time" and "o której". (B3)
- Parking, cancelling, cash and card questions match in their common word forms, including "Visa" and "Mastercard". (B2, B16, B19)
- Times match whatever their notation: "9 AM", "9:00" and "09:00" are the same time. (B33)
- One misspelled title or keyword word is enough to find an entry. Near matches rank below exact ones and follow the same weighting rules. (B18, D5)
- A longer question that matches nothing no longer returns the previous question's entries. (B17)
- Shortened context never exceeds 2400 characters. (B31)
- The keyword "ile", which never matches, is removed from the built-in Polish entries. (D7)
- A table of everyday questions in both languages runs against the built-in content and a host-style fixture, including questions that must find nothing. (T2, T11, T12)

The content file format and the embedding interface do not change.

Out of scope: vocabulary supplied by the content file (`extend-content-authoring`), and handling of an empty Polish list (`harden-runtime-content-loading`).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `knowledge-retrieval`: language signals, time notation, English and Polish word forms, spelling tolerance, weighting of near matches, reuse of the previous message, and the length of shortened context.

## Impact

- Code: `src/services/retriever.ts`, `src/services/retriever.helpers.ts`, `src/config/knowledgeBase.ts`.
- Tests: `tests/services/retriever.test.ts`, `tests/services/retriever.club.test.ts`, `tests/services/content.test.ts`, and a new `tests/services/retriever.everyday.test.ts`.
- Documentation: the *Knowledge base retrieval* section of `README.md`.
- No new dependency, setting or CI change.
- Hosts get the new matching without changing their content files. Some questions will return different entries than before.
