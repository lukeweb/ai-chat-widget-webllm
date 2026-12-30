# Design

## Context

Facts checked in the code:

- `src/services/content.ts:89` fetches without a signal or timeout. `sendMessage` waits for it at `src/services/aiEngine.ts:183`.
- `content.ts:109-116` starts from the built-in content and activates it when the load fails, even after a good load.
- `content.ts:123` returns the promise that is current at the time of the call, so a newer load is not awaited (B32).
- `aiEngine.ts:185` and `:195` read the active content separately, with an asynchronous step between them. One message can therefore combine knowledge and prompt from two versions.
- `src/widget/createWidgetElement.ts:25-31` requests content on connect and on every attribute callback. An element already in the page gets both on registration (P4).
- `content.ts:91-92` reads the whole body before checking its length (P5).
- `src/services/retriever.ts:97` and `:288` fall back to English only when the Polish list is absent, not when it is empty.

This change is applied after `fix-engine-failure-handling`, which makes the wait for content interruptible by Stop and New chat. Line numbers in `aiEngine.ts` and `ChatWidget.ce.vue` will have moved by then.

User decisions used here: keep the last good content; without any, show a short unavailable message and never the demo business; the script may be hosted on another origin than the page.

## Goals / Non-Goals

**Goals:**

- The demo business is never shown on a page where the current source is configured.
- Every content load ends within a known time and leaves a state the visitor or host can recover from.
- No message mixes two content versions.

**Non-Goals:**

- Automatic retries, offline storage of content, or a new build setting for the timeout.
- Changing the engine's stop and reset logic, the model recovery bar, or the retrieval rules.
- Starting the model later when content is unavailable.

## Decisions

### 1. When the demo content applies

The built-in content is active only while the most recent request had no source. That means `content-src` is missing or blank, or was removed. As soon as a source is requested from that state, the active content becomes `null` until a load succeeds.

| Most recent request | Load result | Active content | Status |
| --- | --- | --- | --- |
| No source | none needed | built-in | `ready` |
| Source, nothing good before | pending | none | `loading` |
| Source, nothing good before | failed | none | `unavailable` |
| Source, after `unavailable` | pending | none | `retrying` |
| Source, good content before | pending or failed | last good | `ready` |
| Source | succeeded | new | `ready` |

"Last good" also applies when the failed source has a different URL. Removing the source discards the loaded content, because the host has explicitly stopped using it. A source that fails afterwards therefore leads to `unavailable`, not to the old file.

*Alternative:* keep the built-in content active during loading. Rejected: every reader would then have to know that it must not be used.

### 2. State in the existing content service

`content.ts` stays the page-wide owner. It gains:

- the current source and whether its last load failed;
- `contentStatus`, a read-only `shallowRef` in the style of `modelStatus`, with the four states above;
- `retryContent()`, which loads the current source again.

`getContent()` returns `Content | null`. `contentReady()` waits in a loop until the pending load is the same before and after the wait, then returns the active content or `null`.

*Alternative:* return the status through the element. Rejected: content is page-wide and several elements may show it.

### 3. Skip an unchanged source inside `loadContent`

`loadContent(src)` returns the pending promise when `src` equals the current source and its load is pending or succeeded. After a failure the same source is requested again. This covers moving, re-creating, the double request on registration, and repeated Retry clicks. `createWidgetElement.ts` needs no logic change.

Sources are compared as trimmed text. Resolving relative URLs first would refetch, probably from a wrong address, after a single-page application changes its path.

*Alternative:* remember the source in each element. Rejected: a re-created element would still refetch.

### 4. Timeout of 10 seconds for request and body

An `AbortController` and `setTimeout` cover both the request and the body, and the timer is cleared when the load settles. The abort reason is an `Error` with a readable text, so the existing warning explains the failure. The limit is a constant next to `MAX_CONTENT_SIZE`.

*Alternatives:* `AbortSignal.timeout`, rejected because Jest's fake timers do not control it. A build setting, rejected until a host needs it.

### 5. Limit the size in bytes while streaming

The body is read with a stream reader. When the received bytes exceed 262144, reading is cancelled and the load fails. Otherwise the bytes are decoded as UTF-8 and parsed. At most the limit plus one chunk is held in memory.

No `Content-Length` check is added. It may describe the compressed size or be missing, and streaming already bounds memory without it.

*Alternative:* keep counting UTF-16 units while decoding. Rejected: authors see file sizes in bytes, and the README can then simply say 256 KB.

### 6. System prompt limit of 4000 characters

The limit applies to the prompt after `{{contact}}` is replaced. Otherwise a long or repeated contact would bypass it. Validation calculates that length without building the prompt, because a small file can expand to many megabytes; the calculation and `buildSystemPrompt` share one definition of the placeholder. A longer prompt rejects the file with a reason that names the limit.

The number is an estimate, not a measurement. At 3 characters per token, 4000 prompt, 2400 knowledge and 1000 question characters plus 512 reply tokens use about 2980 of the model's 4096 tokens, so a first message fits. `tune-context-budget` may adjust it.

*Alternatives:* shortening the prompt, rejected because rules at the end would silently disappear. Accepting the file with only a warning is the fallback in open question 2.

### 7. One content version per message

`sendMessage` takes the content from `contentReady()`, passes its knowledge base to `retrieve` (which already accepts one) and builds the system prompt from the same object. A load that starts later affects the next message only.

With `null`, `sendMessage` throws a new `ContentUnavailableError` before retrieval and generation. The error is thrown inside the existing `try`, so a stop, new chat or destroy during the wait still wins and returns an aborted result. The interruptible wait from `fix-engine-failure-handling` is kept around `contentReady()`.

The default argument of `retrieve` becomes the active knowledge base or an empty one. Existing tests can keep calling it without that argument.

### 8. A separate notice in the chat window

While the status is `unavailable` or `retrying`, a `.content-status` row below the header shows the message and a Retry button. It reuses the look of the model's bar but is independent of it, because *Recovery bar* belongs to `fix-engine-failure-handling` and covers model states only. If both fail, both rows appear and each Retry repairs its own problem.

During a retry the row stays, its text changes to "Loading information…" and further clicks do nothing. The row disappears when content is available.

| Visitor action | While content is unavailable |
| --- | --- |
| Type, edit, close, reopen, New chat | Works as usual |
| Send | Nothing is sent; the draft stays |
| Retry | Loads the current source again |

A message sent during the first load is already in the list when that load fails. Its reply bubble then shows the same unavailable text, and the visitor can send the question again later. The draft is not sent automatically after recovery, as with the model today.

New texts, both added to `src/i18n/messages.ts`:

| Name | English | Polish |
| --- | --- | --- |
| `contentUnavailable` | Information is unavailable right now. Please try again. | Informacje są chwilowo niedostępne. Spróbuj ponownie. |
| `contentLoading` | Loading information… | Wczytywanie informacji… |

*Alternative:* one bar with a shared Retry. Rejected: it needs precedence rules and changes a requirement owned by another change.

### 9. How the chat recovers

- The visitor activates Retry.
- The host sets another `content-src`, or connects an element whose source failed last time.
- The host removes the source, which activates the built-in content.

Every content request uses `cache: "no-cache"`, so an unchanged file costs one short confirmation and a broken cached copy cannot outlive its repair. *Alternative:* only after a failure. Rejected: a page reload would still read the broken copy.

There is no timer-based retry. After a failed refresh with good content still active, the visitor sees no notice and the host gets the console warning.

### 10. Document the trust, do not restrict it (S1)

`content-src` is set by the page or by its script tag, and whoever controls those can already run code on the page. The README will state that whoever can edit the content file controls what the assistant says, including contact details and prices. It will recommend HTTPS and a host under the site owner's control, and mention that another origin needs CORS headers.

## Risks / Trade-offs

- [Slow connections may need more than 10 seconds for a file near 256 KB] → Retry is available, and the README recommends small files.
- [Hosts relied on re-adding the element to refresh content] → The README explains changing the URL.
- [Existing files with long prompts stop loading] → The warning names the limit, and it is marked as breaking. See open question 2.
- [An open chat still downloads the model while content is unavailable] → Accepted. Retry can then answer at once, and `add-download-consent` will change when the download starts.
- [Several elements with different sources share one content] → The latest request wins, as today. A later element without a source therefore switches the page to the demo content. The README asks for the same source on every element.
- [A pre-created element without `content-src` ignores the script tag's source and shows the demo content] → This is M10, handled by `support-cross-origin-embedding`.
- [The Retry button disappears after success and focus is lost, as with the model's Retry] → `improve-chat-accessibility` (B22) must include this button.
- [Merge conflicts in `aiEngine.ts` and `ChatWidget.ce.vue`] → Apply this change after `fix-engine-failure-handling`.

## Open Questions

1. Should content files be limited to the page's origin? Recommendation: no. This change is built without a restriction. If the answer is yes, `loadContent` also rejects a URL whose resolved origin differs from the page's, using the same failure path, and *Loading from a URL* is modified.
2. May an overlong system prompt reject the whole file? Recommendation: yes. If the answer is no, the file is accepted, one console warning names the limit, and *System prompt length* is changed accordingly.
