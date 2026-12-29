# Spec Delta

## MODIFIED Requirements

### Requirement: Content without Polish entries

The system SHALL search the English entries with English word rules for every message when the content has no Polish list or an empty one.

#### Scenario: Polish question, English-only content

- **WHEN** the visitor asks "grafik" and only English entries without that word exist
- **THEN** the result is an empty string

#### Scenario: Empty Polish list

- **WHEN** the content file has an empty Polish list and the visitor asks "godziny otwarcia"
- **THEN** the English entries are searched, and an English entry with the keyword "godziny" is returned
