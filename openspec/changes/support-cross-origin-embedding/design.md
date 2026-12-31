# Design

## Context

Facts checked in the code and in the installed packages:

- `src/services/aiEngine.ts:16` imports the worker with `?worker`, and `:115` constructs it from the built file's address. With `base: './'` (`vite.config.ts:11`), that address is on the script's origin. Chromium throws a SecurityError when this differs from the page's origin.
- Vite bundles workers as classic scripts by default (`format: "iife"`, `node_modules/vite/dist/node/chunks/node.js:37460`). The development server always uses module workers (`:26301`).
- Vite can return only the worker's address through `?worker&url` (`:26358`, typed in `vite/client.d.ts:225`).
- WebLLM treats a `blob:` script location as "no directory" (`web-llm/lib/index.js:7026`, `:9698`, `:14651`). It embeds the tokenizer and grammar WebAssembly as data, and takes model and runtime addresses from absolute URLs (`:971`, `:18222-18263`).
- WebLLM compiles WebAssembly in the worker (`:9254`). No use of `eval` or `new Function` was found in it.
- Vue adds the widget's styles as `<style>` elements in the shadow root. It sets a nonce on them when the element definition has one (`runtime-dom.esm-bundler.js:880-914`, `:1216-1222`).
- When Vite builds `index.html`, it removes the module script tag and injects a new one without the original `data-` attributes (`node.js:31945`, `:32014`, `:32058-32066`).
- Jest replaces the configuration module and the worker with mocks (`jest.config.cjs:6-8`). The real configuration module uses `import.meta.env` (`src/config/appConfig.ts:3`), which the CommonJS test build cannot run.

From web standards, not run here:

- a blob worker inherits the page's CSP, while a worker loaded from a file uses the policy in that file's own response;
- a module's relative imports and `import.meta.url` resolve from that module's address, not from the module that imported it.

## Goals / Non-Goals

**Goals**

- The model starts from another origin, and same-origin hosting keeps its current policy needs.
- One script address that survives releases.
- A CSP description a host can copy, tested as far as possible without a GPU.
- Tests for the entry script and the real configuration module.

**Non-Goals**

- Error states for a worker that fails to load, owned by `fix-engine-failure-handling`.
- Removing the second copy of WebLLM, owned by `reduce-webllm-bundle`.
- Hosting model files elsewhere, and Trusted Types.
- Support for cross-origin files served without CORS headers. The entry script is a module, so it already needs them.

## Decisions

### 1. Same-origin blob wrapper, only when the origins differ

New file `src/services/engineWorker.ts` exports `createEngineWorker()`:

1. Import the built address with `./aiEngine.worker?worker&url` and resolve it against the page address. In a build it is already absolute; on the development server it is root-relative.
2. If its origin equals `self.origin`, or `self.location.origin` while `self.origin` is not `"null"`, construct the worker directly.
3. Otherwise, construct it from a blob whose only content is a static import of the absolute address.

`aiEngine.ts` calls this function where it now constructs the worker.

- **Why compare origins instead of catching the error:** browsers may report the refusal as an exception or as a later error event. The comparison behaves the same everywhere.
- **Why `self.origin`:** in a sandboxed frame it is the effective origin (`"null"`), while `location.origin` is not.
- **Why also `self.location.origin`:** a page script with a top-level `var origin` replaces `self.origin`, but it cannot replace `location.origin`. Found in the security review during the build.
- **Why not always use a blob:** same-origin hosts would need to allow `blob:`, and the page's policy would start to apply to the worker.
- **Why a static import:** messages sent to the worker wait until its module graph has run. A dynamic import could lose the first message.
- **Blob address:** it is not revoked. It holds about 100 bytes per start, and early revocation is a compatibility risk.

A failed import raises the worker's `error` event, which `fix-engine-failure-handling` turns into an error state. This change adds no second handler.

Alternatives:

- *Inline worker (`?worker&inline`)*: puts another 6 MB in a page chunk, and its fallback is a `data:` worker.
- *Fetch the file and make a blob of its text*: needs `connect-src` for the script origin, holds the file in memory and loses the file's own address.
- *Require same-origin hosting*: rejected by the user's decision.

### 2. Module workers in development and production

Set `worker: { format: 'es' }` in `vite.config.ts`, and pass `type: "module"` in both branches.

- **One code path:** a classic build would need a different worker type in development and production.
- **Relative addresses:** in a classic worker started through `importScripts`, every relative address starts from the `blob:` address and fails. In a module, `import` and `import.meta.url` resolve from the real file, including any later chunks of the worker. `self.location` and a relative `fetch` still use the `blob:` address; nothing uses them today.
- **Browser support:** by release history, browsers with WebGPU also support module workers, so no usable browser is lost.
- **CORS:** a module import needs CORS headers, but the entry script and chunks already do.

Alternative: classic with `importScripts`. It works without CORS on that one file, but it has the location problem and differs from development.

### 3. Stable entry name `widget.js` in the output root

Set `build.rolldownOptions.output.entryFileNames` to `widget.js`. The chunk and worker naming is separate and keeps hashes. `index.html` stays the build input.

- **Root instead of `assets/`:** hosts get a simple cache rule. `widget.js` is revalidated, and `assets/*` is cached for a long time.
- **No query string:** chunks may import shared code from `widget.js` by its plain address. A page that loads `widget.js?v=2` could then run the entry twice or mix two releases. The README tells hosts to use the address as it is.
- **Previous release:** the README advises keeping the previous release's `assets/` for as long as pages with the older entry may still be open, because they load chunks on demand.

Alternatives:

- *Library build*: changes the whole output and loses the demo page.
- *A small loader file that points to a hashed entry*: one more request and a file to generate.

### 4. Style nonce from the marked script tag

`readEmbedAttributes` also returns the `nonce` property of the marked script. `main.ts` reads the settings before registration and passes the nonce to `defineCustomElement`. This also works with a pre-created element. Without a nonce, behaviour is unchanged.

Alternative: document `style-src 'unsafe-inline'` only. A strict policy often forbids it, and the widget would appear without styles.

### 5. Documented policy

The README replaces its one-line note with this table. `WIDGET` is the origin that serves the script.

| Directive | Same origin | Another origin |
| --- | --- | --- |
| `script-src` | `'self'` | `WIDGET 'wasm-unsafe-eval'` |
| `worker-src` | `'self'` | `blob: WIDGET` |
| `style-src` | nonce of the marked script, or `'unsafe-inline'` | the same |
| `connect-src` | origin of the content file | origin of the content file and the model hosts |

- **Model hosts:** `https://huggingface.co`, the hosts it redirects downloads to, and `https://raw.githubusercontent.com`. The redirect hosts are not known from the code, so task 4.2 records them from a real load.
- **Same origin:** the worker follows the policy sent with its own file. If the server adds a policy to script files, that policy needs `'wasm-unsafe-eval'` and the model hosts.
- **`WIDGET` in both `script-src` and `worker-src`:** the entry and chunks need the first; the worker's import is checked against the second.
- **`'strict-dynamic'`:** it ignores host lists in `script-src`, so the script tag also needs the page's nonce. `worker-src` should be set explicitly.
- **Trusted Types:** `require-trusted-types-for 'script'` is documented as not supported.

### 6. Documentation and demo page

- **M10:** the content and language settings of the script tag stay ignored; only its nonce is used when the page has its own element, as the current requirement says, and the README states it. Filling in missing attributes would need precedence rules for little value.
- **M9:** the README documents `--aiw-accent`, set on the widget element by a stylesheet rule, because a nonce-only policy blocks an inline `style` attribute.
- **D10:** `index.html` contains a pre-created element with `lang` and an accent colour, plus the embed snippet as visible text. Settings on its script tag would vanish in the build (see *Context*). It has no `content-src`, so it shows the built-in demo content. With a custom element name, the pre-created element stays inert and the script adds a working one.

### 7. Unit tests

- **Entry script:** `tests/main.test.ts` in jsdom imports `src/main.ts` once per case after a module reset. Custom elements cannot be unregistered, so each case mocks the configuration with its own element name.
- **Configuration:** a small transformer, in the style of `tests/mocks/vueTransformer.cjs`, applies only to `src/config/appConfig.ts`. It replaces `import.meta.env` with a value the test sets. The `@/config/appConfig` alias still gives other tests the mock.
- **Worker start:** Jest maps `./engineWorker`, as imported by `aiEngine.ts`, to the existing worker mock, so the engine tests keep their structure. `tests/services/engineWorker.test.ts` imports the real file by another path.

### 8. Browser smoke test (needs approval)

What the tool must do: start Chromium, serve a page from a chosen address with chosen headers, intercept requests including those from workers, and run in CI. Candidates, unverified:

0. No new library: the manual check below.
1. `@playwright/test`: has all of this and a test runner. Recommended.
2. `puppeteer`: can run under Jest, with more own setup.
3. `webdriverio`: larger, with no clear gain here.
4. `cypress`: weaker fit for several origins and workers.

**If yes:**

- `vite preview` serves `dist/` on one localhost port. Its default CORS setting allows localhost origins (`node.js:815`, `:25167`, `:35766`).
- The test supplies the host page on another localhost port, with a CSP header.
- CI has no GPU, so the page gets a fake adapter. The worker's first request is the model configuration file (`web-llm/lib/index.js:18236-18239`). Seeing that request proves the worker started and received its first message. The test then blocks it, so nothing is downloaded.
- One case runs under the policy from the table, and one runs same-origin with `worker-src 'self'`.
- CI installs Chromium and runs the test after the build. Task 5.3 then adds this scenario to *Continuous integration*:

  *Scenario: Built widget in a browser.* WHEN the build has succeeded in CI, THEN the built widget is loaded in Chromium from a second origin, and the job fails if the model worker does not start.

**If no:** group 5 is dropped, there is no CI change, and T5 stays open in the roadmap. The unit tests and the manual check in task 4.1 remain the only proof, and the check is repeated by hand for each release.

## Risks / Trade-offs

- **The page's policy now applies to a cross-origin worker** → documented in the table and covered by the browser test or manual check.
- **The module format changes the worker bundle for all hosts** → task 4.1 checks same-origin and cross-origin hosting; task 4.2 loads a real model.
- **WebAssembly and real downloads are not covered by CI** → task 4.2 needs one manual run on a machine with WebGPU.
- **Old embed addresses stop working** → marked BREAKING, with a migration note in the README.
- **A cached `widget.js` may point to deleted chunks** → caching advice in the README.
- **`aiEngine.ts` is also changed by `fix-engine-failure-handling`** → this change comes later and replaces only the line that constructs the worker.
- **`main.ts` and the widget element may change in `harden-runtime-content-loading`** → the entry tests are written against the state after that change.

## Open Questions

Decided on 2026-12-30: yes, both are added.

1. May the project add `@playwright/test` as a development dependency and a CI step that installs Chromium? Recommendation: yes. Decision 8 says what is built otherwise.
