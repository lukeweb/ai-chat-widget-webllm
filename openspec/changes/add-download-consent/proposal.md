# Proposal

## Why

Opening the chat starts a download of about 1 GB before the visitor has seen its size. Some devices download everything and only then turn out to be unable to run the model.

## What Changes

- **BREAKING** Opening the chat no longer starts the download by itself. The visitor sees the size and chooses "Download and start" or "Not now".
- Visitors who decline or ignore the question can keep using the window and type a draft. The question is there again whenever they open the chat.
- Visitors whose browser already holds the complete model are not asked; the model starts when the chat opens, as today.
- Devices without WebGPU, or without the 16-bit shader support the model needs, are told so instead of being asked.
- When the browser reports too little free space, the question includes a warning. The visitor can still agree.
- After agreement, the browser is asked to keep the model in persistent storage.
- The default size label is language-neutral: `~1 GB` instead of `about 1 GB`.
- The question works with the keyboard and screen readers, in English and Polish.

Not included: a smaller model, a control to cancel a running download, and new settings.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `chat-ui`: adds the download question, its answers and its accessibility; changes the model start on first open, the status label, sending before the model is ready, and focus.
- `model-engine`: adds agreement before the download, detection of a stored model, and the storage check; extends the device check, model status, loading and shared start.
- `configuration-and-build`: changes the default of `VITE_MODEL_SIZE_HINT`.

## Impact

- **Visitors:** one extra click before the first download.
- **Site owners:** a `.env` copied from the example still contains the English `about 1 GB` and should be updated. Owners who change `VITE_MODEL_ID` should also set a matching size label, because visitors now decide by it.
- **Code:** `src/services/aiEngine.ts`, a new `src/services/modelPreflight.ts`, `src/components/ChatWidget.ce.vue`, `src/i18n/messages.ts`, `src/config/createAppConfig.ts`, `.env.example`, `README.md`, `AGENTS.md` and tests.
- **Dependencies:** none added.
- **Order:** applied after `fix-engine-failure-handling`, `harden-runtime-content-loading`, `support-cross-origin-embedding` and `validate-settings-at-build`.
