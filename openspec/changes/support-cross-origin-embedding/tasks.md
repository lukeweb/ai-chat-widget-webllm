# Tasks

Start after `fix-engine-failure-handling` and `harden-runtime-content-loading` are merged. Group 5 is done only if the browser test tool is approved.

## 1. Worker start from another origin

- [x] 1.1 Set the worker format to ES modules in `vite.config.ts`. Verify: `yarn build` succeeds and `dist/assets/` contains a separate hashed worker file.
- [x] 1.2 Add `src/services/engineWorker.ts` with the direct start for the same origin and the blob wrapper for another origin (design, decision 1). Verify: `yarn type-check`.
- [x] 1.3 Add `tests/services/engineWorker.test.ts` and a mock for the worker address in `tests/mocks/`, mapped in `jest.config.cjs`. Cover: same origin uses the file address and creates no blob; another origin uses a blob that imports the absolute address; a root-relative address counts as same origin; both use a module worker. Verify: the cross-origin case fails with a direct start and passes with the wrapper.
- [x] 1.4 Use `createEngineWorker()` in `src/services/aiEngine.ts` in place of the direct construction. Map `./engineWorker` to `tests/mocks/workerMock.ts` in `jest.config.cjs`, and export the function there. Verify: `tests/services/aiEngine.test.ts` passes without weakened assertions.

## 2. Stable entry and mounting

- [x] 2.1 Set the entry file name to `widget.js` in `vite.config.ts`, and update the comment about the relative base. Verify: after `yarn build`, `dist/widget.js` exists, `dist/index.html` refers to it, and every script in `dist/assets/` has a hash.
- [x] 2.2 Return the marked script's nonce from `src/widget/embedAttributes.ts`, and pass it to the element definition in `src/main.ts`. Verify: new cases in `tests/widget/embedAttributes.test.ts` with and without a nonce, and a case in `tests/widget/widgetElementIntegration.test.ts` that defines an element with test `styles` and a nonce and finds a `<style>` with that nonce in its shadow root. (The test transformer drops the component's own styles.)
- [x] 2.3 Add `tests/main.test.ts` (jsdom). Cover: document still loading; document already parsed; script run twice; name already registered; settings copied from the marked script; settings ignored for a pre-created element; nonce passed on; chat code that fails to load is logged with `[ai-widget]` and adds no element; model not started by mounting. Verify: `yarn test`.
- [x] 2.4 Add a transformer in `tests/mocks/` for `src/config/appConfig.ts`, register it in `jest.config.cjs`, and add `tests/config/appConfig.test.ts`. Cover: defaults without settings, a provided value, and an error that names an invalid setting on import. Verify: `yarn test`, and other tests still receive the mock values.

## 3. Documentation and demo page

- [x] 3.1 Replace the scaffold in `index.html` with the demo page: title, language, a pre-created element with `lang` and an accent colour, and the embed snippet as text. Verify: one widget appears with the chosen colour in both `yarn dev` and `yarn preview`.
- [x] 3.2 Update *Embedding* and the build section of `README.md`: the `widget.js` address and migration note, no query string, caching, CORS headers on all script files, the CSP table and notes from decision 5, `--aiw-accent`, and, for an element already in the page, that `data-content-src` and `data-lang` on the script tag are ignored while its nonce is still used. Verify: the example matches the names in `dist/`, and each directive matches the policy used in 4.1 or 5.2.
- [x] 3.3 Update `AGENTS.md`: the current state (cross-origin hosting, entry name) and the purpose of `index.html`. Verify: read against the final file tree.

## 4. Checks in a real browser

- [x] 4.1 Serve `dist/` with CORS headers on one localhost port and a host page on another. In Chromium, open the chat with the documented cross-origin policy, using the nonce form of `style-src` without `'unsafe-inline'`, then repeat same-origin with `worker-src 'self'`. Without a GPU, define a fake adapter in the console first. Verify: the widget has its styles, the worker requests the model configuration, and no policy violation is logged. Record the result in the pull request. If 5.2 passes, it replaces this task. (Replaced by 5.2, which passes.)
- [ ] 4.2 On a machine with WebGPU, load the model from a second origin under the documented policy and get one reply. Record all hosts contacted and correct `connect-src` in `README.md`. Verify: a reply arrives without policy violations. If no such machine is available, mark the host list in the README as not verified and report it. (Not run: no machine with WebGPU. The README marks the host list as not verified; the roadmap lists it as open.)

## 5. Browser smoke test (only if approved)

- [x] 5.1 Add `@playwright/test` with Yarn, `playwright.config.ts` (Chromium, `vite preview` as the server), a `test:e2e` script, and the output folders in `.gitignore`. Include `e2e/` in `tsconfig.node.json`. Verify: `yarn lint` and `yarn type-check` pass, and `yarn test` does not pick up `e2e/`.
- [x] 5.2 Add `e2e/embedding.spec.ts` with a fake adapter and blocked model requests. Cover: second origin under the documented policy (nonce form of `style-src`, without `'unsafe-inline'`), with styles applied and the worker requesting the model configuration; same origin with `worker-src 'self'`. (Running the script twice is covered in 2.3; a browser runs one module address only once.) Verify: the cross-origin case fails when the blob wrapper is temporarily removed.
- [ ] 5.3 In `.github/workflows/ci.yaml`, install Chromium and run `yarn test:e2e` after the build. In this change's `configuration-and-build` delta, add *Continuous integration* as a MODIFIED requirement: copy the whole block with its existing scenarios, add the browser test to its SHALL sentence, and add the scenario from design decision 8. Document the command in `README.md` and `AGENTS.md`. Verify: the job passes on the pull request. (Done except for the run on a pull request.)

## 6. Final verification

- [x] 6.1 Run `yarn lint`, `yarn test:type-check`, `yarn build` without a `.env` file, and `yarn test`. Verify: all pass; report anything not run.
- [x] 6.2 Update `openspec/roadmap.md`: the small-screen and accessibility parts of T5 always stay open; add the rest of T5 or the host list from 4.2 if they stay open. Verify: each open item names its reason.
