# runtime-content Specification

## Purpose

Supplies the system prompt, contact details and knowledge base used by the chat, from built-in defaults or a JSON file loaded at runtime, and builds the prompt texts from them. The `widget-embedding` capability provides the source URL. The `model-engine` capability consumes the content.

## Requirements

### Requirement: Built-in defaults

The system SHALL provide a built-in system prompt, contact string and English and Polish knowledge bases for the fictional "Bluebird Bike Workshop" whenever no loaded content is active.

#### Scenario: No source configured

- **WHEN** no content source has been loaded
- **THEN** the built-in prompt, contact and both knowledge bases are active

### Requirement: Loading from a URL

The system SHALL fetch the given URL with the browser's default request options and, when the response is valid, replace the prompt, contact and knowledge base together.

#### Scenario: Valid file

- **WHEN** a valid content file is loaded
- **THEN** all three parts come from the file and no warning is logged

#### Scenario: File from another origin

- **WHEN** the URL points to another origin and the browser allows the request
- **THEN** the content is accepted without an origin or integrity check

### Requirement: Restoring defaults

The system SHALL restore the built-in content immediately when loading is requested without a source.

#### Scenario: Source removed

- **WHEN** loaded content is active and a load without a source is requested
- **THEN** the built-in content becomes active without a warning

### Requirement: Top-level validation

The system SHALL reject content that is not an object, or whose system prompt or contact is missing, not a string or blank, or whose knowledge base is not an object.

#### Scenario: Blank prompt

- **WHEN** the system prompt contains only spaces
- **THEN** the whole file is rejected

### Requirement: Knowledge-base validation

The system SHALL require a non-empty English list, accept an optional Polish list, and reject the whole file if any entry lacks a non-blank title, non-blank content or an array of string keywords.

#### Scenario: One invalid Polish entry

- **WHEN** the English entries are valid and one Polish entry has an empty title
- **THEN** the whole file is rejected

#### Scenario: Empty keyword list

- **WHEN** an entry has an empty array of keywords
- **THEN** the entry is accepted

#### Scenario: Empty Polish list

- **WHEN** the Polish list is an empty array
- **THEN** the file is accepted and Polish content consists only of the generated contact entry

#### Scenario: Null Polish list

- **WHEN** the Polish list is null
- **THEN** the whole file is rejected

### Requirement: Size limit

The system SHALL reject a response body longer than 262144 UTF-16 code units (the JavaScript string length), checking the length after the body has been read in full.

#### Scenario: At and over the limit

- **WHEN** one body has a string length of exactly 262144 and another has one more
- **THEN** the first is accepted and the second is rejected

### Requirement: Fallback on failure

The system SHALL, when the latest load fails because of the network, an HTTP error status, invalid JSON, size or validation, activate the built-in content, log one console warning with the source and reason, and not reject.

#### Scenario: HTTP error

- **WHEN** the server answers with status 404
- **THEN** the built-in content is active and the warning contains "HTTP 404"

#### Scenario: Failure after a successful load

- **WHEN** valid content is active and a later load fails
- **THEN** the built-in content replaces the previously loaded content

### Requirement: Latest load wins

The system SHALL apply only the result of the most recently requested load.

#### Scenario: Slow earlier load

- **WHEN** an earlier load finishes after a newer one
- **THEN** the newer content stays active

#### Scenario: Defaults restored during a load

- **WHEN** defaults are restored while a load is pending and that load then succeeds
- **THEN** the built-in content stays active

### Requirement: Readiness signal

The system SHALL let consumers wait for the load that is the most recent at the time they ask, and that wait SHALL end whether the load succeeds or fails.

#### Scenario: Load in progress

- **WHEN** a consumer waits during a load
- **THEN** the wait ends after the load has settled

#### Scenario: Newer load starts during the wait

- **WHEN** a newer load starts after the consumer began waiting
- **THEN** the wait still ends with the earlier load

### Requirement: No load timeout

The system SHALL wait for a content request without a time limit of its own and without a way to cancel it.

#### Scenario: Server never answers

- **WHEN** the content request stays open without completing
- **THEN** the readiness signal stays pending until the browser ends the request

### Requirement: Generated contact entry

The system SHALL append an entry generated from the contact string to the English list and, when present, the Polish list, titled "Contact" and "Kontakt" with fixed keywords.

#### Scenario: Both languages present

- **WHEN** the active content has English and Polish entries
- **THEN** each list ends with a contact entry containing the same untranslated contact string

### Requirement: Contact placeholder in the prompt

The system SHALL replace every `{{contact}}` placeholder in the system prompt with the contact string verbatim.

#### Scenario: Several placeholders

- **WHEN** the prompt contains the placeholder twice
- **THEN** both are replaced

#### Scenario: No placeholder

- **WHEN** the prompt has no placeholder
- **THEN** it is used unchanged and no warning is logged

### Requirement: User message format

The system SHALL build the model's user message from a "KNOWLEDGE BASE:" section followed by a "QUESTION:" section holding the visitor's text unchanged.

#### Scenario: No knowledge found

- **WHEN** retrieval returned an empty string
- **THEN** the knowledge section contains "(no relevant information found)"

#### Scenario: Visitor text contains a section label

- **WHEN** the visitor's text itself contains "KNOWLEDGE BASE:"
- **THEN** it is included without escaping

### Requirement: Default prompt rules

The system SHALL instruct the model by default to answer briefly, use only the knowledge section, reply in the language of the question, and give the contact details when the answer is not available.

#### Scenario: Default prompt built

- **WHEN** the default prompt is built with a contact string
- **THEN** it contains that contact, refers to the "KNOWLEDGE BASE" section and leaves no placeholder
