# Tasks

Apply after `fix-engine-failure-handling`, `harden-runtime-content-loading`, `support-cross-origin-embedding` and `validate-settings-at-build`. Run a single test file with `yarn test <path>`.

## 1. Checks before the download

- [ ] 1.1 Add `src/services/modelPreflight.ts` with the device check, and move the adapter request there from `isWebGpuAvailable` in `src/services/aiEngine.ts`. Request a high-performance adapter. Verify in the new `tests/services/modelPreflight.test.ts`: no GPU API, no adapter and a rejected request fail; a `q4f16_1` model fails without `shader-f16` and passes with it; a `q4f32_1` model and `Ministral-3-3B-Instruct-2512-BF16-q4f32_1-MLC` pass without it. Move the existing `isWebGpuAvailable` tests there. Verify in `tests/services/engineErrors.test.ts` that both failures give the reason `unsupported`.
- [ ] 1.2 Add the stored-model lookup to the same file. Verify in the same test file with a fake `caches`: complete model, one missing weight file, missing index, another model's files, no such cache, malformed index and a throwing Cache API. Only the first gives yes, and no case makes a network request or creates a cache.
- [ ] 1.3 Add the storage check and the persistence request to the same file. Verify: `~1 GB`, `2,5 GB` and `800 MB` are read correctly; free space below and above the size; a label without a size, a missing API and a rejected estimate give no warning; a refused, rejected or missing persistence request causes no error.

## 2. Engine

- [ ] 2.1 In `src/services/aiEngine.ts`, add the `consent` status, `acceptDownload()` and the order of steps from design decision 1. Change the existing start tests in `tests/services/aiEngine.test.ts` to agree first. Verify with new tests that without agreement no worker is created and the library is not called, that agreement loads once and requests persistence without waiting for it, that a stored model loads without a question, and that an unsupported device gives an error and no question.
- [ ] 2.2 Share one attempt between concurrent starts, covering checks and loading. Verify in the same file: two starts during the checks run them once; a start while the question is shown changes nothing; a late check cannot replace a running load with the question.
- [ ] 2.3 Cover Retry and destruction. Verify in the same file each row of the table in design decision 2 that concerns one page, and that destroying the engine during the checks or while asking leaves the status cancelled with no worker. Also verify a restart before the old checks have settled: whichever finishes first, the old attempt rejects, creates no worker, and changes neither the status nor the shared attempt of the new one.

## 3. Size label and texts

- [ ] 3.1 Change the default to `~1 GB` in `src/config/createAppConfig.ts`, `.env.example` and `tests/mocks/appConfigMock.cjs`. Verify in `tests/config/createAppConfig.test.ts`.
- [ ] 3.2 Add the texts from design decision 8 to `src/i18n/messages.ts` and replace `statusIdle`. Move the placeholder tests in `tests/i18n/messages.test.ts` from `statusIdle` to `consentText`. Verify that this file passes and that the default label contains no English word in the Polish text.

## 4. Chat interface

- [ ] 4.1 Show the question in `src/components/ChatWidget.ce.vue` with both buttons, the storage warning, styles and the status dot colour. Replace the size hint test in `tests/components/ChatWidget.test.ts` with one that opens the chat and asserts that the question with the size is visible. Also verify: both languages, a language change, the warning, agreement, "Not now", reopening, New chat, no question in other states, and the question together with the content unavailable notice: both are usable, and agreeing leaves the notice in place.
- [ ] 4.2 Handle sending before agreement and clear the notice when the question appears or is answered. Verify in the same file: the draft stays, nothing is sent, the notice text, a "still preparing" notice that disappears when the question appears, and no automatic send when the model becomes ready.
- [ ] 4.3 Add focus and announcement. Verify in the same file: focus stays in the composer when the question appears, moves to the composer after agreement and to the launcher after "Not now"; the group has a label; the live region holds title, text and warning, is cleared on closing and filled again on reopening.
- [ ] 4.4 Add `acceptDownload` to the service mocks in `tests/components/ChatWidget.test.ts` and `tests/widget/widgetElementIntegration.test.ts`. If `e2e/embedding.spec.ts` exists, give its fake adapter a `features` set with `shader-f16` and let the test agree before it expects a model request. Verify that these tests pass.

## 5. Documentation

- [ ] 5.1 Update `README.md`: the introduction, the size label and its use for the storage warning, a language-neutral label, changing it together with `VITE_MODEL_ID`, *How it works*, and the browser and download notes. State that no model host is contacted before agreement. Update the current state in `AGENTS.md`. Verify by comparing each statement with the spec deltas, and that a search for `about 1 GB` finds no outdated default.

## 6. Final checks

- [ ] 6.1 Run `yarn test`, `yarn test:type-check`, `yarn lint` and `yarn build`. Verify that all four succeed, and report any that could not be run.
- [ ] 6.2 Check the build in a browser with WebGPU and record browser and version:
  - before agreement, the network panel shows no request to a model host, no worker and no WebLLM chunk;
  - after a complete download and a page reload, the model starts without a question;
  - after an interrupted download and a reload, the question appears;
  - with a small storage quota set in the developer tools, the warning appears;
  - on a device or browser configuration without `shader-f16`, the default model is reported as unsupported before the question;
  - the question is usable with the keyboard only and is read once by a screen reader;
  - at 320 px width and a low window height, both buttons and the composer are reachable.

  Report every check that could not be done.
