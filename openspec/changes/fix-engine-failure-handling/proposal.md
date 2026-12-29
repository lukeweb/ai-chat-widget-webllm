# Proposal

## Why

The chat can hang, keep downloading or fail on every message with no way out, and it gives visitors the wrong explanation for the most likely failures. Every load or reply failure should end in a clear state with the right reason and a way to recover.

## What Changes

- A worker that cannot start or that crashes ends in the error state with Retry, instead of "initializing" forever (B6).
- Destroying the engine during loading stops the download at once, and a restart never runs beside the old worker (B7).
- Destroying the engine during a reply ends that reply at once (B8).
- A lost GPU device, a crashed worker or a failed model request moves the status from ready to error, so Retry appears. The conversation is kept for the next attempt (B9).
- Stop always takes effect, including just before the first text and while content is loading. New chat no longer waits for a slow content file (B12, part of B4).
- "Conversation too long" is recognised when the failure arrives as plain text (B5).
- Load failures carry a reason: unsupported device, network, storage, GPU or unknown. The recovery bar shows matching advice in English and Polish (M1).
- The unused conversation reset function is removed (D4).
- Test doubles behave like the real library, and each fixed race has a regression test (T3, T4).

There are no breaking changes for host pages.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `model-engine`: failure reasons, worker failure, failure after loading, immediate stop and destroy, and overflow recognition from text.
- `widget-embedding`: destroying the widget during loading stops the load.
- `chat-ui`: recovery bar texts per reason, reply errors when the engine fails, and stopping while content loads.

## Impact

- **Code:** `src/services/aiEngine.ts`, `src/services/aiEngine.worker.ts`, two small new files in `src/services/`, `src/components/ChatWidget.ce.vue` and `src/i18n/messages.ts`.
- **Tests:** `tests/services/`, `tests/components/ChatWidget.test.ts` and `tests/mocks/workerMock.ts`.
- **Documentation:** `README.md` and `AGENTS.md`.
- **Dependencies, settings and CI:** no change.

Related changes:

- `harden-runtime-content-loading` owns the content timeout and what is shown when content is unavailable. This change only stops waiting when the visitor asks.
- `support-cross-origin-embedding` changes how the worker starts. Its start method must still raise an `error` event on the worker when the script cannot load.
- `fix-chat-reply-states` still owns the missing error after partial text (B13).
- `tune-context-budget` still owns trimming long conversations (B20).
