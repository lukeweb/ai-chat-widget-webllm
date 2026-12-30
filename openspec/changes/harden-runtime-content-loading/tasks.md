# Tasks

Apply after `fix-common-question-retrieval` and `fix-engine-failure-handling`.

## 1. Validation

- [x] 1.1 In `src/services/content.ts`, treat an empty Polish list as absent; null stays invalid. Verify in `tests/services/content.test.ts` (empty list gives no Polish content, null rejects the file) and with a regression test in `tests/services/retriever.test.ts` where a Polish question finds an English entry.
- [x] 1.2 First change the `bodyOfSize` helper in `tests/services/content.test.ts` to pad a knowledge entry instead of the system prompt, which would now exceed its limit. In `src/services/content.ts`, reject a system prompt over 4000 characters after contact insertion, with a reason that names the limit. Verify in `tests/services/content.test.ts`: exactly at the limit, one over, over only because of the inserted contact, and the built-in prompt within the limit.

## 2. Bounded loading

- [x] 2.1 Switch the fetch mocks in `tests/services/content.test.ts` and `tests/services/retriever.test.ts` to real `Response` objects, created per call. Verify that both files pass before the loader changes.
- [x] 2.2 In `src/services/content.ts`, read the body as a stream, stop above 262144 bytes and decode as UTF-8. Verify in `tests/services/content.test.ts`: exactly at the limit, one byte over, multi-byte text over the limit in bytes only, and a longer stream that is cancelled before its end.
- [x] 2.3 In `src/services/content.ts`, add the 10-second timeout for request and body, and clear the timer when the load settles. Verify in `tests/services/content.test.ts` with fake timers and a mock that honours the abort signal: a request that never answers, a body that stalls, and no timer left after success. Also request with `cache: "no-cache"`. Adjust the assertion on the fetch arguments for both.

## 3. Content state

- [x] 3.1 In `src/services/content.ts`, track the current source, use the built-in content only without a source, keep the last good content on failure, and expose `contentStatus` and `retryContent()`. `getContent()` returns null when nothing is available. Verify in `tests/services/content.test.ts` with one test per row of the table in design decision 1, plus a removed source followed by a failing one. Replace the tests that expect the demo content after a failure.
- [x] 3.2 Skip a source that is already loading or loaded. Verify in `tests/services/content.test.ts` that the same source is fetched once while pending and once after success, and again after a failure.
- [x] 3.3 Make `contentReady()` wait for the newest load and return the active content or null. Verify in `tests/services/content.test.ts` with a newer load that starts during the wait, and with a wait that ends after a timeout.
- [x] 3.4 In `src/services/retriever.ts`, make the default knowledge base empty when no content is active. Verify in `tests/services/retriever.test.ts` that a question after a failed first load returns an empty string.
- [x] 3.5 Add tests to `tests/widget/createWidgetElement.test.ts` that connect the element to the real content service with a mocked fetch: an element in the page before registration, a moved element and a re-created element each cause one request in total. This file runs in jsdom, which has no `Response`, `ReadableStream` or `TextDecoder`: take the last two from `node:stream/web` and `node:util` for the test, and mock the response as a plain object with `ok`, `status` and `body`. Update the comment on `content-src` in `src/widget/createWidgetElement.ts`.

## 4. Engine

- [x] 4.1 In `src/services/aiEngine.ts`, use the content returned by `contentReady()` for both retrieval and the system prompt, inside the interruptible wait from `fix-engine-failure-handling`. Verify in `tests/services/aiEngine.test.ts` that a load finishing during retrieval does not change the current message's prompt. Update the assertions on the arguments of `retrieve`.
- [x] 4.2 In `src/services/aiEngine.ts`, throw `ContentUnavailableError` when there is no content. Verify in `tests/services/aiEngine.test.ts`: neither retrieval nor the model is called, the generating flag is false afterwards, nothing is added to the history, and a stop during the wait still gives an aborted result.
- [x] 4.3 Add a test to `tests/services/aiEngine.test.ts` for a content request that never answers: the message settles after the timeout and a later message succeeds once content loads.

## 5. Chat interface

- [x] 5.1 Add `contentUnavailable` and `contentLoading` in English and Polish to `src/i18n/messages.ts`. Verify with the existing dictionary tests in `tests/i18n/messages.test.ts`.
- [x] 5.2 In `src/components/ChatWidget.ce.vue`, add the notice with Retry, block sending while content is unavailable or being retried, and map `ContentUnavailableError` to the unavailable text in the bubble. Verify in `tests/components/ChatWidget.test.ts` with a mocked content service: notice text in both languages, draft kept, nothing sent, Retry calls the service, loading text during a retry, notice gone after recovery without an automatic send, New chat usable while the notice stays, both rows shown when the model has failed too, no notice during the first load, and the bubble text for a message that was waiting.

## 6. Tests of the built-in content

- [x] 6.1 Remove the duplicate field and title checks from `tests/services/content.test.ts`, and move the topic order and contact detail checks from there to `tests/config/knowledgeBase.test.ts`. Verify that each rule is tested once and both files pass.

## 7. Documentation

- [x] 7.1 Update the embedding section of `README.md`: when the demo content applies, the 256 KB, 4000-character and 10-second limits, one invalid entry rejecting the whole file, last good content and the unavailable notice, an empty Polish list, changing the URL to publish an update, the same source on every element, and the trust notes from design decision 10. Verify by comparing each statement with the specs and constants.
- [x] 7.2 Update the runtime content sentence in *Current state* of `AGENTS.md`. Verify that it no longer implies defaults after a failure.

## 8. Final verification

- [x] 8.1 Run `yarn test`, `yarn test:type-check`, `yarn lint` and `yarn build`. Verify that all succeed.
- [x] 8.2 In a browser with `yarn dev`, check a valid file, a missing file followed by Retry after the file is restored, and a server that never answers. Verify that the demo business never appears and that the network panel shows one request per load. On a machine without WebGPU, record that sending was not checked. *Checked in headless Chromium; sending to the model was not checked.*
