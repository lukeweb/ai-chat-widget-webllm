# Proposal

## Why

The chat misleads visitors in several situations. A reply that broke off looks finished, a re-created widget looks empty although the model remembers the conversation, and a message that was not sent gives no sign of it. While a reply streams, earlier messages cannot be read.

## What Changes

- A reply that fails after some text keeps the text and gets a visible, announced sign that it is incomplete (B13).
- The page has one visible conversation. A re-created widget shows the earlier messages, and several widgets show the same chat (B14).
- The conversation stays in memory until New chat, `destroy()` or a page reload. `destroy()` now also clears the visible messages.
- Removing one of several widgets no longer stops a running reply. Removing the last one still does.
- The message list follows a reply until the visitor scrolls up, and again after the visitor returns to its end. Sending and opening the chat always show the newest message (B15, B26).
- A streamed part no longer makes the scroll logic walk all messages, and the layout is not read while the visitor reads earlier messages (P3).
- Sending after the model failed or was cancelled shows "Your message has not been sent." together with the existing advice and Retry (B29).
- The greeting, error texts and send notice follow the language of the widget that shows them.
- Missing tests are added (T6, T7, T9, T13).

There are no changes to attributes, settings or the methods of the element.

Not included: a retry button for replies, storage across reloads, separate conversations per widget, and the accessibility items B21-B25 and B27 (`improve-chat-accessibility`). The greeting and notice part of B27 is solved here, because a shared conversation cannot hold text in one language.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `chat-ui`: greeting, recovery bar (Retry clears the notice only in its own widget), sending before the model is ready, reply errors, New chat, automatic scrolling, screen reader support, language change and cleanup on removal.
- `widget-embedding`: page-wide chat state and explicit destruction.

`model-engine` does not change: the model's history keeps its present rules.

## Impact

- **Visitors:** the conversation survives when a site removes and re-creates the widget without a page reload.
- **Site owners:** a site that logs users out without a page reload must call `destroy()`. Otherwise the next user of the page sees the earlier conversation.
- **Code:** a new `src/services/conversation.ts`, and changes in `src/components/ChatWidget.ce.vue`, `src/i18n/messages.ts`, `src/main.ts` and `src/widget/createWidgetElement.ts`.
- **Tests:** `tests/components/`, `tests/services/`, `tests/widget/` and `tests/main.test.ts`.
- **Documentation:** `README.md` and `AGENTS.md`.
- **Dependencies, settings and CI:** no change.
- **Order:** applied after `fix-engine-failure-handling` and `harden-runtime-content-loading`. The unbuilt `add-download-consent` must be updated afterwards; `design.md` lists the points.
