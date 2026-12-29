# Design

## Context

One page-wide service, `src/services/aiEngine.ts`, owns the worker, the status, the history and the running message. The interface only reads its status and calls it.

Facts checked in the code. Library lines refer to `node_modules/@mlc-ai/web-llm/lib/index.js`, version 0.2.86.

| Fact | Evidence |
| --- | --- |
| The worker turns every failure into text ("Name: message"), and the page client rejects with that text | `:19278`, `:19667` |
| The client sets only `onmessage`. It never listens for `error` or `messageerror`, so its requests stay pending when the worker dies | `:19613`, `:19655-19676` |
| A streaming request clears the interrupt flag when its first chunk is requested, so an earlier interrupt is lost | `:18578` |
| Closing the client's stream closes the worker's generator after the step in progress. That releases the model lock, and the next request waits for this lock | `:19800-19848`, `:19395-19409`, `:18558-18600` |
| When the GPU device is lost, the library logs it and unloads inside the worker. The page is not told | `:18303-18310`, `:8768-8773` |
| Out-of-memory errors on buffer creation destroy the device, so the loss reason "destroyed" does not mean an intended unload | `:4871-4891` |
| Device loss during loading calls unload, which aborts the load. An `AbortError` is swallowed and loading is reported as successful | `:18200-18204`, `:18361-18363` |
| "Cannot fetch URL" is raised only when a file is missing from the cache after it was added, so it means storage and not network | `:6543-6564` |
| Downloaded files are cached one by one, so a retry continues from the finished files | `:6554-6564`, `:8229-8255` |
| The page keeps the worker reference only after loading succeeds | `src/services/aiEngine.ts:115`, `:132-133` |
| Stop and New chat wait for `contentReady()` | `src/services/aiEngine.ts:183`, `:256-261` |
| TypeScript's DOM types include `GPUAdapter`, `GPUDeviceLostInfo` and `reportError` | `node_modules/typescript/lib/lib.dom.d.ts:15155`, `:15759`, `:44119` |

Assumptions that need a real browser:

- Browsers fire `error` on the worker when its script cannot load.
- Terminating a worker stops its downloads.
- When a GPU is lost during a reply, the worker's `error` event and the rejected model request may arrive in either order. The first one decides the reason.
- The browser error texts listed under decision 5 are correct. They come from the browser, not from the library.
- A device lost during loading can produce the false success described above.

## Goals / Non-Goals

**Goals**

- Every load or message settles when the visitor or host acts, or when the worker or GPU reports a failure.
- One place decides that the engine has failed, and one place derives the reason.
- No new runtime or development dependency.

**Non-Goals**

- A timeout for the content request, and the texts for unavailable content (`harden-runtime-content-loading`).
- Changing how the worker is created (`support-cross-origin-embedding`).
- An error marker after partial text (B13), trimming on overflow (B20), storage and shader checks before the download (M2, M3), and pinning the library version (D1).
- A timeout for a load that is slow but reports no error. Progress arrives only per finished file, so a fixed limit would break slow connections.

## Decisions

### 1. The worker reference is kept from creation and identifies the attempt

`initEngine` stores the new worker in `worker` immediately. "Is this attempt still current?" becomes `worker === newWorker`, used by the progress callback, the failure listeners and the code that stores the created engine.

The load is `Promise.race` of the library's promise and a failure promise that belongs to this worker. The failure promise rejects when:

- the worker fires `error` or `messageerror`, or
- the engine is destroyed.

Destroying during a load therefore terminates the worker and rejects the pending start at once. The code that unloads a late engine is removed, because a terminated worker cannot deliver one.

`initGeneration` stays for the adapter check, when no worker exists yet, and for messages.

*Alternative:* wait for the load and then unload, as today. Rejected: this is B7.

### 2. Worker events are handled with `addEventListener`

The library assigns `worker.onmessage`, so listeners do not conflict with it. The listeners stay active after loading. Each one:

1. calls `preventDefault()`, so the page console does not show a second, uncaught error;
2. ignores events from a worker that is no longer current;
3. rejects the failure promise and, if the engine is loaded, calls `failEngine` (decision 4), in both cases with an error made from `event.message`, so that decision 5 can classify it. `event.error` is not available on the page.

Tried in Chromium: an error raised with `reportError` in a worker reaches the page with its full text, both from a worker file on the page's origin and through the wrapper planned in `support-cross-origin-embedding`.

A script that fails to load gives an event without a message. The service then uses its own text, and the reason is `unknown`: a missing file, a content security policy and a lost connection look the same here.

### 3. The worker reports device loss as an uncaught error

A new file `src/services/deviceLoss.ts` exports one function. It wraps `requestDevice` on the adapter prototype it is given and passes "WebGPU device was lost: …" to a reporter when `device.lost` resolves. `aiEngine.worker.ts` calls it with `GPUAdapter.prototype` and `reportError`, if `GPUAdapter` exists. `reportError` raises the worker's `error` event on the page, so device loss uses the path from decision 2 and needs no new message type.

Every loss is reported, whatever its reason, because the library itself destroys the device when memory runs out. After an intended unload the page has already dropped the worker, so the event is ignored.

*Alternatives:*

- **Detect the loss on the next message.** Simpler, but the status stays "ready" until the visitor loses a message, and the false success during loading remains.
- **Post an own message.** The library's client throws on unknown message kinds (`:20026-20029`).
- **Wrap the library engine's `unload`.** It is also called at the start of every load.

### 4. One function handles the failure of a loaded engine

`failEngine(error)` drops the engine, worker and init promise, terminates the worker, sets the error status with its reason, logs the error and aborts the running message with that error. It keeps `history`, so the conversation continues after Retry.

It is called by the worker listeners and by `sendMessage` when a model request fails without a stop and is not a context overflow. Failures of content or retrieval do not reach it, because the model has not been called yet.

Any other model failure counts as fatal, without a list of fatal texts. The requests have a fixed, valid shape, so an unexpected failure means a broken runtime. A missed text would bring back the dead end of B9. The cost of a false alarm is one Retry, which loads from the browser cache.

*Alternative:* treat only known device-loss texts as fatal. Rejected, because WebAssembly crashes and "Model not loaded" would leave the status at ready.

### 5. Reasons are derived from text in one small file

A new file `src/services/engineErrors.ts` holds `errorMessage`, `isContextOverflow` and `failureReason`. Classification works on `String(error)`, which gives "Name: message" for error objects and the same form for the worker's text. The first match wins:

| Order | Reason | Recognised by |
| --- | --- | --- |
| 1 | `unsupported` | `WebGPUNotAvailableError`, `WebGPUNotFoundError`, `ShaderF16SupportError`, `FeatureSupportError`, "Unable to find a compatible GPU", "Cannot initialize runtime because of requested", and the service's own "WebGPU is unavailable" text |
| 2 | `storage` | "quota" in any letter case, "Cannot fetch" |
| 3 | `gpu` | `DeviceLostError`, "device was lost", "out of memory", "already been disposed", "Engine.unload() is called", "could not allocate memory", "allocation failed" |
| 4 | `network` | "Failed to fetch", "NetworkError" or "network error", "Load failed", "Request failed", "bad status" or "bad response status", "dynamically imported module", "Importing a module script failed" |
| 5 | `unknown` | everything else |

The word "WebGPU" alone is not a match, because the device-loss text contains it too. The error status becomes `{ state: "error"; message; reason }`.

*Alternative:* send structured errors from our worker file. That means replacing the library's message handling, which belongs to `reduce-webllm-bundle`.

### 6. Each message has an `AbortController`

`sendMessage` creates a controller and one promise that rejects when it aborts. Every wait is raced against that promise: content, retrieval, the model request and each stream step. The `for await` loop becomes a loop over `iterator.next()`.

- **Stop** interrupts the model and aborts with a private "stopped" marker. The result is the text so far, marked aborted. Partial text is stored in the history as today.
- **Destroy** increments `initGeneration` first and then aborts with the same marker, so nothing is written to the cleared history.
- **Engine failure** aborts with the error, so the message rejects.

After a stop, the stream is closed in the background, also when the model request resolves only after the stop. This is what fixes B12: closing the generator does not depend on the interrupt flag that the library clears. The interrupt is still sent, as today.

A message sent right after a stop waits in the worker for the library's own lock, so replies cannot mix.

`startNewChat` keeps its structure. Its wait is now short, because the message settles at once. `content.ts` does not change. The only contract with `harden-runtime-content-loading` is that `contentReady()` returns a promise.

*Alternatives:*

- **Check a flag on each chunk.** It does not help while a wait never ends.
- **Terminate the worker on Stop.** It would reload the model after every Stop.

### 7. Texts for visitors

Visitors can act on four reasons; the fifth offers the only general remedy. The texts also fit a failure after the model was ready. Retry is always offered, because an adapter can be unavailable only for a while.

| Reason | English | Polish |
| --- | --- | --- |
| `unsupported` | Your browser or device cannot run the assistant. Update your browser, or try another browser or device. | Ta przeglądarka lub to urządzenie nie obsługuje asystenta. Zaktualizuj przeglądarkę albo użyj innej przeglądarki lub innego urządzenia. |
| `network` | The model could not be downloaded. Check your internet connection, then retry. | Nie udało się pobrać modelu. Sprawdź połączenie z internetem i spróbuj ponownie. |
| `storage` | The browser does not have enough space to store the model. Free up disk space or leave private browsing, then retry. | Przeglądarka nie ma miejsca na zapisanie modelu. Zwolnij miejsce na dysku lub wyjdź z trybu prywatnego i spróbuj ponownie. |
| `gpu` | The graphics processor stopped responding or ran out of memory. Close other tabs and apps, then retry. | Układ graficzny przestał odpowiadać lub zabrakło mu pamięci. Zamknij inne karty i aplikacje, a potem spróbuj ponownie. |
| `unknown` | The assistant could not start or stopped working. Retry, and if that does not help, reload the page. | Asystent nie uruchomił się lub przestał działać. Spróbuj ponownie, a jeśli to nie pomoże, odśwież stronę. |

The header label `statusError` becomes neutral, because it also appears after a model that had loaded: "Model unavailable" / "Model niedostępny".

The texts above replace `barError` in `src/i18n/messages.ts` as `barErrorUnsupported`, `barErrorNetwork`, `barErrorStorage`, `barErrorGpu` and `barErrorUnknown`. The component maps a reason to its text with a typed record, so a missing reason fails the type check.

## Risks / Trade-offs

- **Browser texts differ or change** → the reason falls back to `unknown`, which still offers Retry and a page reload. Tests fix the library texts of version 0.2.86; `pin-model-assets` pins the version.
- **An HTTP error at the model host is shown as a network problem** → the connection advice is then wrong, but Retry is still the right action.
- **A one-off model failure forces a reload** → loading comes from the browser cache and the conversation is kept.
- **After a stop during prompt processing, the worker finishes that step first** → the next reply may start late, but Stop and New chat still work.
- **The prototype wrap depends on the library calling `requestDevice` in the worker** → if that changes, a failing model request still sets the error status.
- **A library import that failed once may keep failing until the page reloads in some browsers** → the `unknown` text advises a reload; the `network` text does not.
- **Destroying a loaded engine still waits for the worker's unload answer** → a worker that hangs without an error delays the returned promise and its termination. The status and the running message settle immediately.
- **No automated test uses a real GPU** → unit tests cover the handling, and task 6.2 lists the manual checks.
- **A worker wrapper that uses a dynamic import would hide load failures**, because an unhandled rejection does not raise the worker's `error` event → `support-cross-origin-embedding` should use a static import in its wrapper.

## Open Questions

- Should the oldest exchanges be dropped automatically when a conversation is too long? If not, this design is complete as it is: the visitor is asked to start a new chat.
- Can someone run the manual checks on a device with WebGPU before release? If not, the change ships with unit tests only, and real device loss stays unconfirmed.
