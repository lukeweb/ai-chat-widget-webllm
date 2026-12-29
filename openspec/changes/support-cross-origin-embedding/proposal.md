# Proposal

## Why

The README tells hosts to load the widget from another origin, but browsers refuse to start a worker from a cross-origin address, so the model never loads there. The entry file name also changes with each release, and the notes for strict Content Security Policies are incomplete.

## What Changes

- The model starts when the widget script is hosted on another origin than the page, provided the files are served with CORS headers.
- Same-origin hosting keeps loading the worker directly from its file and needs no extra policy permission.
- **BREAKING**: the entry script is built as `widget.js` in the root of `dist/`, not as `assets/index-<hash>.js`. Hosts change their script address once; later releases keep it. All other scripts keep content hashes.
- The widget's styles work under a policy that allows styles by nonce: the nonce of the marked script tag is reused.
- The README documents:
  - the required CSP directives for both hosting modes, CORS headers and caching;
  - the accent colour setting;
  - that the content and language settings on the script tag are ignored when the page already contains the element.
- `index.html` becomes a small demo page that shows the embed settings.
- The entry script and the real configuration module get automated tests.
- If a new development dependency is approved, a browser smoke test runs the built files from a second origin and under a strict policy. Otherwise a documented manual check covers this.

Out of scope:

- worker failure states and Retry (`fix-engine-failure-handling`);
- content loading (`harden-runtime-content-loading`);
- bundle size (`reduce-webllm-bundle`);
- self-hosting or pinning model files (`pin-model-assets`);
- Trusted Types.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `model-engine`: the model worker starts from the page's origin and from another origin.
- `widget-embedding`: adds hosting on another origin and styles under a nonce-based policy; states which script tag settings an existing element ignores.
- `configuration-and-build`: stable entry address, addresses resolved across origins, a demo page, and tests of the real configuration module.

## Impact

- **Code:** `src/services/aiEngine.ts`, new `src/services/engineWorker.ts`, `src/main.ts`, `src/widget/embedAttributes.ts`, `vite.config.ts`, `index.html`.
- **Tests:** `jest.config.cjs`, `tests/mocks/`, new test files for the entry script, the worker start and the configuration module.
- **Documentation:** `README.md`, `AGENTS.md`.
- **Hosts:** must update the script address once. Cross-origin hosts with a strict policy must allow `blob:` workers.
- **Dependencies:** no new runtime dependency. A browser test tool and a CI step only if approved.
- **Order:** last of the four parallel changes, and before `reduce-webllm-bundle`.
