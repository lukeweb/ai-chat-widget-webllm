# Spec Delta

## MODIFIED Requirements

### Requirement: Default configuration

The system SHALL use a built-in default for every setting that is absent, so the widget works without a `.env` file.

#### Scenario: No settings provided

- **WHEN** no `VITE_` setting is defined
- **THEN** the values are `VITE_MODEL_ID` Qwen2.5-1.5B-Instruct-q4f16_1-MLC, `VITE_MAX_HISTORY_MESSAGES` 12, `VITE_TEASER_DELAY_MS` 800, `VITE_TEASER_VISIBLE_MS` 10000, `VITE_WIDGET_TAG_NAME` ai-chat-widget, `VITE_MAX_OUTPUT_TOKENS` 512, `VITE_MAX_INPUT_CHARS` 1000, `VITE_MAX_HISTORY_CHARS` 6000 and `VITE_MODEL_SIZE_HINT` "~1 GB"

#### Scenario: Settings provided

- **WHEN** valid values are defined
- **THEN** they replace the defaults
