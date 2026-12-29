# Tasks

Run a single test file with `yarn test <path>`. Write each regression test with its fix and confirm that it fails without the fix.

## 1. Error classification and status reason

- [x] 1.1 Add `src/services/engineErrors.ts` with `errorMessage`, `isContextOverflow` and `failureReason`, all accepting error objects and plain text. Verify with a table test in the new `tests/services/engineErrors.test.ts` that covers every row of the design's reason table, the library texts of version 0.2.86 in the "Name: message" form, the device-loss text not being classified as `unsupported`, and an unrecognised value.
- [x] 1.2 In `src/services/aiEngine.ts`, use these helpers and recognise an overflow that arrives as text (B5, T3). Verify in `tests/services/aiEngine.test.ts` that a mock rejecting with the library's exact overflow string gives `ContextOverflowError` with that string as its cause, both from the model request and from a stream step. Keep the existing test with an Error object.
- [x] 1.3 Add `reason` to the error status and set it in `initializeModel` (M1). Verify by updating the existing status tests and adding one load rejection as plain text for each of `network`, `storage` and `gpu`, plus the missing adapter for `unsupported`.

## 2. Worker lifecycle during loading

- [x] 2.1 Make `tests/mocks/workerMock.ts` extend `EventTarget` and add a helper that fires `error` (with or without a message) or `messageerror`. Verify that the existing service tests still pass.
- [x] 2.2 Keep the worker reference from creation and race the load against worker failure in `initEngine` (B6, T4). Verify with tests in which the library's promise never settles: `error` without a message and `messageerror` each give the error status, terminate the worker and allow a successful retry.
- [x] 2.3 Terminate the worker and reject the pending start when the engine is destroyed during loading (B7, T4). Update the three tests that expect a late unload or the old rejection text. Verify with tests that the worker is terminated although the load never settles, that a restart uses one new worker, and that late progress or errors of the old worker change nothing.

## 3. Interruptible messages

- [x] 3.1 In `sendMessage`, race every wait against an `AbortController` and iterate over the stream step by step. Verify that the existing streaming, history and truncation tests pass unchanged, except the New chat test named in 3.2.
- [x] 3.2 Make Stop settle the message at once and close the stream in the background (B12, T4). Change the existing test that expects `startNewChat` to stay unfinished until the stream is released: it now finishes at once, and the late stream is closed. Verify with tests for:
  - stop while the model request is pending, with a stream that arrives later and is closed;
  - stop before the first text, with no text delivered afterwards;
  - stop after partial text, which is stored in the history;
  - stop on a reply that ends normally;
  - a new message right after a stop.
- [x] 3.3 Cover Stop and New chat during a content wait (part of B4). Verify with tests in which `contentReady()` never settles: Stop returns an empty aborted result, New chat completes, the flag becomes false, and the model is not called.
- [x] 3.4 Make destroying the engine end a running message (B8, T4). Verify with a test in which a stream step never settles: the message is aborted, the flag is false, the status is cancelled, and nothing is sent as history after a restart.
- [x] 3.5 Remove `resetConversation` (D4). Change the two tests that use it to `startNewChat` or drop the assertion. Verify that a search for the name in `src` and `tests` finds nothing and that `yarn test:type-check` passes.

## 4. Failure of a loaded engine

- [x] 4.1 Add `failEngine` to `src/services/aiEngine.ts` and call it from the worker listeners and from failed model requests (B9, T4). Depends on 2.2 and 3.1. Verify with tests for:
  - a worker error with the text "Uncaught Error: WebGPU device was lost: …", while idle and during loading, which gives the reason `gpu` both times;
  - a worker error while idle, which changes ready to error;
  - a worker error while a stream step never settles, which rejects the message;
  - a rejected model request, which gives the error status and a terminated worker;
  - an overflow and a retrieval failure, which both keep the status ready;
  - a restart after a failure, which sends the earlier exchanges again.
- [x] 4.2 Add `src/services/deviceLoss.ts` and use it in `src/services/aiEngine.worker.ts` (B9). Verify in the new `tests/services/deviceLoss.test.ts`, with a fake adapter prototype, that the descriptor, `this` and the returned device are passed through, that a loss is reported once for any loss reason, and that a rejected device request is not changed.

## 5. Recovery bar

- [x] 5.1 Replace `barError` in `src/i18n/messages.ts` with the five English and Polish texts from the design, and make `statusError` neutral (M1). Verify that `tests/i18n/messages.test.ts` passes, which checks matching and non-empty entries.
- [x] 5.2 Show the text for the reason in `src/components/ChatWidget.ce.vue`. Give the error status in the existing component tests a reason, and replace the expected "could not be loaded". Verify in `tests/components/ChatWidget.test.ts` with one case per reason in both languages, each with Retry and without the technical message, and with a change from ready to error that keeps the messages and the draft.
- [x] 5.3 Add component tests for reply outcomes: an engine failure before any text shows the generic error in the bubble and the bar with Retry; an overflow shows no bar; a stopped reply without text removes the empty bubble and brings back the send button. Verify by running the file.

## 6. Documentation and final checks

- [x] 6.1 Update `README.md` (failure reasons and recovery, `destroy()` also stopping a running download) and the current state in `AGENTS.md`. Verify by reading both against the spec deltas.
- [ ] 6.2 Check the build manually in a browser with WebGPU and record the browser, the version and the raw error texts in the change:
  - a blocked worker file ends in the error state with Retry;
  - going offline during the download shows the network text;
  - a small storage quota set in the developer tools shows the storage text, and so does a private window that refuses storage;
  - a crashed GPU process (`chrome://gpucrash` in Chromium) shows the GPU text and Retry, once while idle and once during a reply;
  - `destroy()` during the download stops the network traffic;
  - Stop just before the first text leaves no late reply.

  Correct the patterns and tests from 1.1 where a real text differs. If no such device is available, report these checks as not done.
- [x] 6.3 Run `yarn test`, `yarn test:type-check`, `yarn lint` and `yarn build`. Verify that all four succeed, and report any that could not be run.
