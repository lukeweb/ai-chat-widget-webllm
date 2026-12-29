# Spec Delta

## ADDED Requirements

### Requirement: Hosting on another origin

The system SHALL mount and work on a page whose origin differs from the origin of the widget script, provided that all widget script files are served with CORS headers that allow the page.

#### Scenario: Script from another origin

- **WHEN** a page loads the entry script from another origin that sends CORS headers
- **THEN** the widget is mounted, its on-demand code is loaded from the script's origin, and opening the chat starts the model

#### Scenario: Missing CORS headers

- **WHEN** the entry script is served from another origin without CORS headers
- **THEN** the browser refuses the script, no widget is added, and the rest of the page is unaffected

### Requirement: Styles under a strict policy

The system SHALL apply the nonce of the script tag marked with `data-ai-chat-widget` to the widget's styles, so that they work on pages whose Content Security Policy allows styles only by nonce.

#### Scenario: Marked script with a nonce

- **WHEN** the page's policy allows styles only by nonce and the marked script has that nonce
- **THEN** the widget is displayed with its styles and no style violation is reported

#### Scenario: Pre-created element

- **WHEN** the page contains its own widget element and the marked script has a nonce
- **THEN** the nonce is applied to the styles, although the content and language settings on the script tag are ignored

#### Scenario: No nonce

- **WHEN** the marked script has no nonce or no script is marked
- **THEN** the styles are added without a nonce, and display depends on the page's policy

## MODIFIED Requirements

### Requirement: Pre-created element

The system SHALL use a widget element already present in the page instead of creating one, and SHALL then ignore the `data-content-src` and `data-lang` settings on the script tag.

#### Scenario: Element placed in the host markup

- **WHEN** the page already contains the widget element and the marked script also has settings
- **THEN** no second element is added and only the element's own attributes apply

#### Scenario: Element that is not detected

- **WHEN** the host's widget element is inside a shadow root or is added after the check made during mounting
- **THEN** it is not detected and the script adds a second element
