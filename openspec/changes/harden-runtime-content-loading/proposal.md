# Proposal

## Why

A content file that is slow, broken or missing can block the chat with no time limit, or show visitors a fictional company's prices and phone number. Hosts need content failures to be bounded, honest and recoverable.

## What Changes

- **BREAKING** The built-in demo content is used only when no content source is configured. A failed load no longer activates it.
- When a load fails, the last good content stays active. Without any, the chat says that information is unavailable, sends nothing to the model, keeps the visitor's draft and offers Retry.
- A content request, including reading the file, ends after 10 seconds. The browser checks with the server before it uses a cached copy, so a repaired file takes effect.
- A message waits for the newest load and uses one version of the content for both the prompt and the knowledge.
- **BREAKING** A source that is already loading or active is not requested again when the element is moved, re-created or given the same `content-src`. To publish an update to an open page, hosts change the URL, for example its query string.
- **BREAKING** The size limit is 262144 bytes instead of 262144 characters, and the download stops when the limit is passed. Files close to the limit with many non-ASCII letters may now be too large.
- **BREAKING** A system prompt longer than 4000 characters, with the contact details inserted, makes the file invalid.
- An empty Polish list counts as no Polish list, so Polish questions search the English entries.
- The README documents who is trusted with the content file, the limits, the all-or-nothing validation and the failure behaviour.
- Duplicate tests of the built-in content are merged into one file.

Roadmap items: B4 (timeout), B11, B30, B32, S1, P4, P5, M8, D8, D9, T10.

Out of scope:

- Making Stop and New chat work during the wait for content, and the model's own recovery bar: `fix-engine-failure-handling`.
- Script tag settings, pre-created elements and hosting the script on another origin: `support-cross-origin-embedding`.
- Measuring the real token budget: `tune-context-budget`.
- Restricting content origins, unless the open question in the design is answered that way.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `runtime-content`: when the demo content applies, load timeout, last good content, unavailable state and retry, consistent content per message, repeated sources, byte-based size limit, prompt length limit, empty Polish list.
- `knowledge-retrieval`: an empty Polish list falls back to English.
- `widget-embedding`: connecting or changing an element does not request an unchanged source again.
- `chat-ui`: a new notice with Retry while content is unavailable, and what the visitor can do meanwhile; sending and New chat respect that notice.

## Impact

- Code: `src/services/content.ts`, `src/services/aiEngine.ts`, `src/services/retriever.ts` (default argument only), `src/components/ChatWidget.ce.vue`, `src/i18n/messages.ts`.
- Tests: content, engine, retriever, component, widget element and knowledge-base tests.
- Documentation: `README.md`, `AGENTS.md`.
- Order: applied after `fix-common-question-retrieval` and `fix-engine-failure-handling`, before `support-cross-origin-embedding`.
- No new dependency, build setting or CI change.
- Hosts whose content file is broken today will see the unavailable notice instead of the demo business.
