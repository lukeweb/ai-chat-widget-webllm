# Design

## Context

The engine service is page-wide and owns the model status. The component calls `startEngine()` on the first open of each mounted widget (`src/components/ChatWidget.ce.vue:104-112`). This design builds on the error reasons from `fix-engine-failure-handling`.

Facts checked in the code. Library lines refer to `node_modules/@mlc-ai/web-llm/lib/index.js`, version 0.2.86.

| Fact | Evidence |
| --- | --- |
| The library offers `hasModelInCache`, which checks that the weight index and every file it lists are cached | `:14840-14849`, `:6989-7003` |
| That function is part of the same single file as the whole library, which is a separate chunk of about 6 MB | `:14840`, `README.md:80` |
| Weights are stored through the Cache API in the cache `webllm/model`, under their request address | `:989`, `:6554-6564`, `:18313` |
| The address contains the model ID, followed by `/resolve/main/` | `:2057`, `:11280-11287` |
| The library checks 16-bit shader support only for models whose record has `required_features` | `:18287-18296` |
| The record of the default model has no `required_features`, although other `f16` models do | `:2056-2067`, `:1489-1495` |
| Weights are downloaded before the shaders are compiled | `:18313`, `:18327` |
| One 32-bit model has "BF16" in its name | `:2488` |
| The library requests a high-performance adapter; the widget's own check requests the default one | `:4764`, `src/services/aiEngine.ts:65` |
| The library is imported only when the engine is created | `src/services/aiEngine.ts:118` |
| The widget passes only a model ID, so only models from the library's own list can load | `src/services/aiEngine.ts:120`, `:14833-14838` |

Assumptions that need a real browser:

- Models named `q…f16` cannot run without the `shader-f16` feature, also when their record does not say so.
- Browsers may round or limit the reported free space.
- Some browsers show their own prompt when persistent storage is requested.

## Goals / Non-Goals

**Goals**

- No request to a model host, no worker and no library import before agreement, unless the model is already stored.
- One page-wide question and answer, shared by all widgets on the page.
- Unsuitable devices are told first.

**Non-Goals**

- A smaller fallback model, or a new setting for size or features.
- A control that cancels a running download.
- Checking GPU limits on the page. The library already refuses such devices before the weights are downloaded (`:18276`, `:18313`), with the reason `unsupported`.
- Holding the question back while content is unavailable. The two notices are independent.

## Decisions

### 1. The question is a model status in the engine service

`ModelStatus` gains `{ state: "consent"; lowStorage: boolean }`. A page-wide variable `agreed` starts as false. A new function `acceptDownload()` sets it, requests persistent storage and calls `startEngine()`.

`startEngine()` works in this order:

1. Return if the model is ready, or if the question is already shown and not answered.
2. Return the running attempt if there is one.
3. Set `initializing` and check the device. A problem ends in `error` with the reason `unsupported`.
4. If the visitor has not agreed, look for a stored model, and if there is none, check the storage.
5. Stop if this attempt is no longer the current one (see below).
6. If the visitor has not agreed and no model is stored, set `consent` and resolve. Otherwise load as today.

The running attempt is kept in one variable that covers checks and loading. It is cleared when the engine is destroyed, or when the attempt settles and is still the current one. Without it, a second widget could finish its checks late and put the question over a running download.

Each attempt remembers the `initGeneration` it started with; destroying the engine increments it. The two are compared after every wait during the checks, before any status change and before a worker is created. An attempt from before a destroy therefore rejects as cancelled, and cannot change the status, start a worker or clear the variable of a newer attempt. From the worker's creation on, the worker identifies the attempt, as in `fix-engine-failure-handling`.

*Alternative:* keep the question in the component. Rejected: two widgets, or a re-created one, would disagree about the answer.

### 2. How long an agreement lasts

It lasts until the page is left, and is not written to storage.

| Situation | Result |
| --- | --- |
| Retry after a failed download | Loads without a new question |
| Retry after an unsupported device | Checks again; asks if the device is now suitable |
| `destroy()` before an answer, then a new widget is opened | Asks |
| `destroy()` after agreement, then a new widget is opened | Loads without a new question |
| New page, model completely stored | Loads without a question |
| New page, download was not finished | Asks again; finished files are reused |

*Alternative:* forget the agreement on `destroy()`. Rejected: the visitor would answer twice on one page, and the restart behaviour from `fix-engine-failure-handling` would change.

### 3. The page looks for a stored model itself

A small function in the new `src/services/modelPreflight.ts` mirrors `hasModelInCache`:

1. If the cache `webllm/model` does not exist, the answer is no.
2. Find the stored `tensor-cache.json` whose address contains `/MODEL_ID/`.
3. The answer is yes only if every file it lists is stored too.

Any error or unexpected shape means no. If a later library version stores files differently, the visitor is asked again, but nothing is downloaded without agreement.

The Cache API belongs to the page's origin. The worker shares it, also when it is started through the `blob:` wrapper of `support-cross-origin-embedding`.

*Alternatives:*

- **Call `hasModelInCache` on the page or in the worker.** Rejected: either way the large library is loaded only to ask.
- **Remember a finished download in `localStorage`.** Rejected: the browser can delete the model and keep the note.

### 4. What blocks and what only warns

| Finding | Effect |
| --- | --- |
| No WebGPU or no adapter | Blocks: `unsupported`, no question |
| Model needs 16-bit shaders, adapter lacks `shader-f16` | Blocks: `unsupported`, no question |
| Free space below the size in the label | Warning in the question |
| Free space or size unknown | No warning |

**16-bit shaders.** A model needs them when its ID matches `/q\d+f16/i`. This covers the default model, whose record says nothing, and avoids the "BF16" trap. A changed `VITE_MODEL_ID` is covered without a new setting: `q4f32` models are not blocked. If a listed model needs a feature its name does not show, the library still refuses before the weights are downloaded.

The page requests the adapter with `powerPreference: "high-performance"`, like the library, so both look at the same GPU. The error is given the library's name `ShaderF16SupportError`, which the reason table already maps to `unsupported`.

**Storage.** The needed size is read from `MODEL_SIZE_HINT`, for example `~1 GB` or `2,5 GB`. Free space is quota minus usage from `navigator.storage.estimate()`. This is only a warning because the browser's number is imprecise and part of the model may already be stored.

*Alternatives:* reading the exact size from the model host, rejected because it contacts the host before agreement; a separate size setting, rejected as not essential.

### 5. Persistent storage is requested on agreement

`navigator.storage.persist()` is called on the page when the visitor agrees. Loading does not wait for the result, and a refusal is ignored. Asking at this moment also makes a browser prompt understandable.

### 6. The question is a card above the composer

It appears between the messages and the composer while the status is `consent`. It is a labelled group with two buttons. It is not a modal dialog, because the composer and the other controls stay usable.

- **"Download and start"** calls `acceptDownload()` and moves focus to the composer, because the button disappears.
- **"Not now"** closes the window. There is no "declined" state: the question simply stays until it is answered.
- **Sending** keeps the draft and shows a notice. The notice is cleared when the question appears or is answered, so it never contradicts the status.
- **Content unavailable:** the content notice and the question are both shown, each with its own buttons. Agreeing starts only the model, and Retry in the notice loads only the content. A message still cannot be sent until the content is available and the model is ready.
- **Low windows:** the card scrolls inside itself, so the composer stays reachable.

### 7. Focus stays put and the question is announced

Checks finish shortly after opening, when the visitor may already be typing. Focus therefore stays in the composer, and the existing polite live region announces the question. A watcher on "window open" and the status sets the text and clears it on closing, so it is announced again on reopening. The buttons come directly before the composer in the tab order.

*Alternative:* move focus to the card. Rejected: it would interrupt typing.

### 8. Texts

| Name | English | Polish |
| --- | --- | --- |
| `statusIdle` | Not started yet | Jeszcze nie uruchomiono |
| `consentTitle` | Download the AI model? | Pobrać model AI? |
| `consentText` | The assistant runs in your browser. It first needs to download an AI model ({size}). | Asystent działa w Twojej przeglądarce. Najpierw musi pobrać model AI ({size}). |
| `consentLowStorage` | Your browser may not have enough free space for it. | W przeglądarce może zabraknąć na niego miejsca. |
| `consentAgree` | Download and start | Pobierz i uruchom |
| `consentDecline` | Not now | Nie teraz |
| `noticeConsent` | Your message has not been sent. Agree to the download first. | Wiadomość nie została wysłana. Najpierw zgódź się na pobranie modelu. |

`statusIdle` is used for both `idle` and `consent`. It no longer promises a download on opening.

The default label is `~1 GB`. Putting "about" into the sentence was rejected, because existing labels such as `about 1 GB` would then read "about about 1 GB".

## Risks / Trade-offs

- **The name rule blocks a device that could run the model** → the rule follows the library's naming, and task 6.2 checks it on a device without the feature.
- **The library changes its cache name or addresses** → returning visitors are asked again; the check never downloads anything.
- **The size label does not match a changed model** → the visitor sees a wrong size. The README tells owners to change both together.
- **On sites with many pages, an unfinished download leads to a new question on each page** → see open question 2.
- **A stored model is deleted between the check and the load** → it is downloaded again without a question. The window is very short, so this is accepted.
- **Fewer visitors may start the assistant** → this is the intended choice; the text is short and states the size.
- **Overlap with earlier changes in `aiEngine.ts` and the component** → this change is applied after them.

## Open Questions

1. Should a stored model start without a question? Recommendation: yes. Otherwise, step 4 of decision 1 skips the lookup and every new page asks.
2. Should the agreement be remembered across pages? Recommendation: no. Remembering it means storing a visitor's choice on the host's origin.
3. Should too little storage block instead of warn? Recommendation: warn. Otherwise, it ends in `error` with the reason `storage` before the question.
