# AI Chat Widget

A small, embeddable chat widget built with Vue 3 and Vite. It uses [WebLLM](https://github.com/mlc-ai/web-llm) to run a language model in the browser with WebGPU, so chat generation runs on the visitor's device.

The widget is registered as a custom element and is added to the page automatically when the application script loads. Its interface appears immediately while the model initializes asynchronously. If WebGPU is unavailable or initialization fails, the chat remains visible and displays the error with an option to retry. The first model load may take time while the browser fetches the model assets.

**NOTE:**
**This project was created with OpenAI Codex as a learning exercise in building simple applications with minimal coding and using AI to diagnose and fix code errors.**

## Requirements

- Node.js `^22.18.0` or `>=24.12.0`
- Yarn 1.x
- A browser with WebGPU support to use the chat widget

## Setup

Install the dependencies:

```sh
yarn install
```

Optionally copy `.env.example` to `.env` in the project root (`.env` is gitignored) to override the defaults. Every setting has the default shown below, so the widget also works when `.env` is missing.

```dotenv
VITE_MODEL_ID=Qwen2.5-1.5B-Instruct-q4f16_1-MLC
VITE_MAX_HISTORY_MESSAGES=12
VITE_TEASER_DELAY_MS=800
VITE_TEASER_VISIBLE_MS=10000
VITE_WIDGET_TAG_NAME=ai-chat-widget
VITE_MAX_OUTPUT_TOKENS=512
VITE_MAX_INPUT_CHARS=1000
VITE_MAX_HISTORY_CHARS=6000
VITE_MODEL_SIZE_HINT=about 1 GB
```

`VITE_MAX_OUTPUT_TOKENS` limits the length of a reply, `VITE_MAX_INPUT_CHARS` limits a user message (also enforced as the textarea `maxlength`), `VITE_MAX_HISTORY_CHARS` is the character budget for remembered conversation (oldest exchanges are dropped first), and `VITE_MODEL_SIZE_HINT` is the download size shown to visitors before the model loads.

These are public build-time settings, not secrets. Vite embeds them in the application bundle. Numeric settings must be positive integers, and `VITE_WIDGET_TAG_NAME` must be a valid custom element name (lowercase, with a hyphen).

Vite reads the settings from `.env`, `.env.local`, `.env.<mode>` and `.env.<mode>.local`. A value in the process environment wins over the files.

An invalid setting stops `yarn build` and `yarn dev` with an error. The error lists every invalid setting with its rule and, unless the value is blank, the received value. A failed build leaves the previous `dist/` as it was, so do not deploy after a failed build. If you save an invalid value while `yarn dev` runs, the error appears in the terminal and the server keeps the last valid settings. `yarn preview` serves the existing build and does not check the settings.

A `VITE_` name that is not a setting of the widget gives a warning in the terminal. The warning shows the name and never the value. The build still succeeds, the default is used for the setting you meant, and Vite still includes the value in the public bundle. Check the name for a typo.

The page checks the settings again when the script runs. A script built without the check throws an error that names the invalid setting, and the widget is not mounted.

## Commands

Start the development server:

```sh
yarn dev
```

Run the unit tests:

```sh
yarn test
```

Run ESLint:

```sh
yarn lint
```

Type-check the test files:

```sh
yarn test:type-check
```

Run the browser tests (they serve the built `dist/`, so run `yarn build` first; once, install Chromium with `yarn playwright install --with-deps chromium`):

```sh
yarn test:e2e
```

Type-check the application and create a production build:

```sh
yarn build
```

Preview the production build locally after building:

```sh
yarn preview
```

The production files are written to `dist/` and use relative asset URLs. The entry script is `dist/widget.js`. It is small: it loads the chat code on demand, registers the configured custom element and appends it to the page. WebLLM (about 6 MB) is a separate chunk and the Web Worker is a separate file; both are in `dist/assets/` with hashed names and are fetched from next to the entry script.

- **Entry address:** `widget.js` keeps its name in every release. Use the address as it is, **without a query string**: chunks may import code from `widget.js`, and `widget.js?v=2` could run the entry twice or mix two releases.
- **Caching:** let browsers revalidate `widget.js` (for example `Cache-Control: no-cache`). Files in `assets/` have a hash in the name, so they can be cached for a long time. Keep the previous release's `assets/` on the server for as long as visitors may still have a page open that loaded the older `widget.js`, for example a few days: such a page loads its chunks only when they are needed, and the chat fails to open if they are gone.
- **CORS:** when the widget is hosted on another origin than the page, send CORS headers (`Access-Control-Allow-Origin`) on **all** script files: `widget.js`, the chunks and the worker file in `assets/`. They are loaded as modules.
- **Migration:** earlier builds had a hashed entry file (`assets/index-XXXX.js`). That address no longer exists. Change the `src` of your script tag to the `widget.js` address.

## Embedding

Load `widget.js` from the build as a module script, ideally marking it so the widget can read its settings:

```html
<script type="module" src="https://example.com/widget/widget.js"
        data-ai-chat-widget data-content-src="/chat-content.json" data-lang="pl"></script>
```

- `data-content-src` (or a `content-src` attribute on a pre-created `<ai-chat-widget>` element) points to a JSON file with the system prompt and knowledge base, so the widget can be reused without a rebuild. Changing the `content-src` attribute later loads the new source.
- `data-lang` (or a `lang` attribute on the element) selects the interface language (`en` or `pl`). Without it the widget uses `<html lang>`, then the browser language, then English.
- The content file is `{ "systemPrompt": "... {{contact}} ...", "contact": "Phone: ...", "knowledgeBase": { "en": [{ "title", "content", "keywords": [] }], "pl": [...] } }`. `contact` is the single source of contact details: it is inserted into the prompt through `{{contact}}` and added to the knowledge base as a generated entry, so do not repeat contact details in other entries. An empty `pl` list counts as absent: Polish questions then use the English entries. `null` is invalid.
- **When the built-in demo content applies:** only while no `content-src` is set (or it is blank or was removed). When a source is set, the demo business is never shown.
- **Limits:** the file may be at most 256 KB (262144 bytes), the system prompt at most 4000 characters after `{{contact}}` is inserted, and the request with its body must finish within 10 seconds. One invalid entry rejects the whole file, as does an overlong system prompt. Requests use `cache: "no-cache"`, so an unchanged file costs one short confirmation. Keep the file small.
- **Failures:** the failure is logged as a console warning that contains the URL, so the URL must not hold secrets. If earlier content was loaded, it stays active and the visitor sees no notice. If there is none, the visitor sees an "information is unavailable" notice with a Retry button; messages are not sent while it is shown, and the draft is kept. The widget does not retry on its own.
- **Updating the content:** change the URL (for example `/chat-content.json?v=2`) to publish an update; re-adding the element does not reload a source that is already loaded. Content applies to the whole page (one model per page), so use the same `content-src` on every element: the latest request wins, and an element without a source switches the page to the demo content.
- **Trust:** whoever can edit the content file controls what the assistant says, including contact details and prices. Serve it over HTTPS from a host you control. A file on another origin needs CORS headers.
- **Conversation:** a page has one conversation. Every widget on the page shows it, and so does an element that is added again after one was removed. It is kept only in memory, until "New chat", `destroy()` or a page reload. A running reply stops when the last widget is removed; the text received so far stays. Each widget keeps its own draft, and `destroy()` clears the draft of its own element only. **A site that logs users out without reloading the page must call `destroy()`, on each element if there are several, or the next visitor sees the earlier chat.**
- Hosts that want to unload the model call `document.querySelector("ai-chat-widget").destroy()`. Removing or moving the element never unloads the model. `destroy()` removes the element, clears the conversation, and stops a download or a reply that is still running.
- **Accent colour:** set `--aiw-accent` on the widget element with a stylesheet rule, for example `ai-chat-widget { --aiw-accent: #0f766e; }`. Do not use a `style` attribute: a strict Content Security Policy blocks it.
- **Element already in the page:** if the page has its own `<ai-chat-widget>` element, `data-content-src` and `data-lang` on the script tag are ignored. Set `content-src` and `lang` on the element. The nonce of the script tag is still used.

### Content Security Policy and hosting

`WIDGET` is the origin that serves `widget.js`. "Same origin" means the page and `WIDGET` are one origin.

| Directive | Same origin | Another origin |
| --- | --- | --- |
| `script-src` | `'self'` | `WIDGET 'wasm-unsafe-eval'` |
| `worker-src` | `'self'` | `blob: WIDGET` |
| `style-src` | nonce of the marked script, or `'unsafe-inline'` | the same |
| `connect-src` | origin of the content file | origin of the content file and the model hosts |

- **Model hosts:** `https://huggingface.co`, the hosts it redirects downloads to, and `https://raw.githubusercontent.com`. **NOT verified:** this list has not been checked with a real model load. The redirect hosts are not known from the code, so check the list in a browser with WebGPU before you rely on it.
- **Nonce:** put `nonce="..."` on the first script marked `data-ai-chat-widget`. The widget gives it to its style elements, so `style-src` does not need `'unsafe-inline'`.
- **`'strict-dynamic'`:** it ignores host lists in `script-src`, so the script tag also needs the page's nonce. Set `worker-src` explicitly.
- **Trusted Types:** `require-trusted-types-for 'script'` is not supported.
- **Workers and policy:** a worker started from another origin goes through a `blob:` address, so it inherits the page's policy. A same-origin worker follows the policy sent with its own file. If your server adds a policy to script files, that policy needs `'wasm-unsafe-eval'` and the model hosts in `connect-src`.
- **`blob:`:** allow it only in `worker-src`, and only for cross-origin hosting. Do not add it to `script-src`.
- **Trust:** the widget origin runs code with the page's full rights. Host the build only on an origin you control.
- **Integrity:** an `integrity` value on the `widget.js` script tag breaks at each release, because the file changes. It does not cover the chunks or the worker.
- **Sandboxed frames:** a frame sandboxed without `allow-same-origin` sends `Origin: null`. The widget files then need CORS headers that accept it (`Access-Control-Allow-Origin: *`), and the page's policy needs `blob:` in `worker-src`.
- Cross-origin hosting is not tested with a real model load.

## How it works

1. The entry point registers the widget using the configured custom element name and mounts it on the page. The model is not downloaded at page load.
2. When the visitor first opens the chat, the AI engine checks for a WebGPU adapter and initializes the configured WebLLM model in a web worker. The widget observes the engine status and shows preparation progress when available, initialization state, or an error with a retry option. The error bar gives advice for the failure reason (`unsupported`, `network`, `storage`, `gpu` or `unknown`), in the visitor's language and without the technical text, which goes only to the console and to the status `message` for developers. The same bar appears if the model fails after it was ready; the conversation and the draft stay. Stop and "New chat" take effect at once, even while the model or the content file is still being waited for.
3. User messages are sent to the local model. Response tokens stream into the chat, and recent exchanges are kept in memory for conversation context. A reply that fails after some text keeps the text and shows a sign that it is incomplete; the model does not remember that exchange. If the visitor tries to send while the model failed or was interrupted, the chat says that the message was not sent, next to the advice and Retry, and the draft stays. The list follows a reply only while the visitor is at its end; sending a message or opening the chat scrolls to the end.
4. The settings (model ID, limits, teaser timings, element name) are read from the `.env` files for the build mode and from the process environment during the Vite build. The build checks them first and stops when one is invalid.

The default system prompt and knowledge base live in `src/config/systemPrompt.ts` and `src/config/knowledgeBase.ts`; they can be replaced at runtime through the content file described above. The interface is available in English and Polish (`src/i18n/messages.ts`), and a "New chat" button clears the conversation.

### Knowledge base retrieval

Up to three entries are selected per question and pasted into the prompt (at most 2400 characters, best match first). Matching is keyword-based: Polish and English words are reduced to a common form (Polish prefix stemming plus synonym groups in `src/services/retriever.helpers.ts`), and words found in many entries count less. More rules:

- **Language:** Polish diacritics, common Polish words and listed Polish word forms select the Polish entries. Otherwise common English words (such as "are" or "you") or a time with AM or PM select the English ones. Without such a signal, the language whose entries match clearly better is used, then automatic detection. Words used in both languages, such as "Visa", are not a signal.
- **Times:** Times with a colon or with AM or PM match in any notation: `9 AM`, `9:00 AM` and `09:00` are the same time, and so are `6 p.m.` and `18:00`.
- **Typos:** A word with one wrong, missing or extra letter still matches when both words have at least six letters (without an English plural ending). It counts half as much as an exact match in the ranking.
- **Follow-ups:** A message with at most two informative words also uses the previous question, at half weight. A longer message never does, so it returns nothing when it matches nothing.

Tips for writing a knowledge base:

- Keep each entry about one topic, and keep entries short; split long ones.
- Name the topic in the `title` or in `keywords`, using the words visitors use, in both languages. A word that occurs only once, in an entry's content, does not select the entry. For example, an entry titled "Cash and cards" does not answer "How can I pay?" until you add the keyword "payment". Keep prices, durations and contact details identical in paired entries (`tests/config/knowledgeBase.test.ts` checks the default content).
- Add domain synonyms for your own vocabulary to `POLISH_TERM_GROUPS` / `ENGLISH_TERM_GROUPS`, and words that appear in nearly every entry to `GENERIC_TOKENS`. There, write the name of a Polish group with a `#` prefix: `training` for the English word, `#training` for the Polish group.
- Unlisted Polish words that share their first five letters are treated as the same word. When that joins unrelated words, such as "gotówka" (cash) and "gotowy" (ready), add a group to `POLISH_TERM_GROUPS` for one of them.

Model status is displayed in the chat interface. The browser console also logs model initialization failures. A percentage is shown only when the runtime reports download progress; other initialization work is presented without an estimated percentage.

## Production considerations

- **Browser and device support:** Chat UI remains visible without WebGPU, but model initialization reports an error and generation is unavailable. Lower-powered compatible devices may generate responses slowly.
- **Download and memory use:** The model is large (about 1 GB by default) and is downloaded only after the visitor opens the chat. The first load can take time and use significant bandwidth, storage, and GPU memory. Inference runs locally, but the model weights and WASM runtime are fetched from external hosts the first time. Test startup time and memory use on the devices your audience uses.
- **Client-side configuration:** Vite embeds `VITE_` settings in the public bundle. The model configuration, system prompt, and any knowledge base included in the app can be inspected by users; do not put secrets or private data in them.
- **No server-side controls:** Inference runs in the visitor's browser. Add a server-side service if production needs centralized access control, rate limiting, monitoring, or moderation.
- **Model output:** Responses can be inaccurate or unsuitable for a particular use. Validate the model and user experience for your application before release.
