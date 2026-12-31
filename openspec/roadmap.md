# Roadmap

Approved 2026-12-29. Based on the analysis of `main` at `e450586`. IDs refer to `docs/analysis/2026-12-29.md`. Each row
is one OpenSpec change; its spec changes modify the current-behaviour specs in `openspec/specs/`. Effort: S, M or L.

## Phase 1: correct answers, no dead ends

| Change | Outcome | Items | Specs | Effort |
| --- | --- | --- | --- | --- |
| `fix-common-question-retrieval` | Everyday English and Polish questions find the right entry | B2, B3, B16, B17, B18, B19, B31, B33, D5, D7, T2, T11, T12 | knowledge-retrieval | M |
| `fix-engine-failure-handling` | Every load or reply failure ends in a clear state with the right reason and a way to recover | B5, B6, B7, B8, B9, B12, M1, D4, T3, T4 | model-engine, chat-ui | L |
| `harden-runtime-content-loading` | Slow or broken content never blocks the chat or shows the demo business | B4, B11, B30, B32, S1, P4, P5, M8, D8, D9, T10 | runtime-content, widget-embedding | M |

## Phase 2: ready for host pages

| Change | Outcome | Items | Specs | Effort |
| --- | --- | --- | --- | --- |
| `support-cross-origin-embedding` | The README example works from another origin, with a stable script address | B1, F2, M5, M9, M10, D10, T1, T5 | widget-embedding, configuration-and-build | L |
| `validate-settings-at-build` | Invalid settings fail the build, not the visitor's page | F3, D2 | configuration-and-build | S |

## Phase 3: visitor trust and accessibility

| Change | Outcome | Items | Specs | Effort |
| --- | --- | --- | --- | --- |
| `add-download-consent` | Visitors see the size and agree before the download; unsuitable devices are told first | B10, B28, F1, M2, M3, T8 | chat-ui, model-engine | M |
| `fix-chat-reply-states` | Failed replies, scrolling and re-created widgets behave as visitors expect | B13, B14, B15, B26, B29, P3, T6, T7, T9, T13 | chat-ui, model-engine | M |
| `improve-chat-accessibility` | The chat works with a keyboard, a screen reader and a phone | B21, B22, B23, B24, B25, B27, M6, M7 | chat-ui | M |

## Phase 4: size, speed and supply chain

| Change | Outcome | Items | Specs | Effort |
| --- | --- | --- | --- | --- |
| `reduce-webllm-bundle` | WebLLM is downloaded once, saving about 6 MB | P1 | configuration-and-build, model-engine | M |
| `pin-model-assets` | Model and runtime files are pinned and verified | S2, D1 | model-engine | M |
| `tune-context-budget` | Long Polish conversations fit the model and replies start sooner | B20, P2 | model-engine | M |

## Later

| Change | Outcome | Items | Specs | Effort |
| --- | --- | --- | --- | --- |
| `extend-content-authoring` | Hosts adapt vocabulary and contact details without a rebuild, and can check their content | M4, F4, F5, F6, D6, S4, P6 | runtime-content, knowledge-retrieval | L |
| `polish-chat-ui` | Remembered teaser, basic formatting, dark theme | F7, F8, F9 | chat-ui | M |
| `improve-tooling` | Formatting check, coverage, Node.js 24 and pinned CI actions | D3, S3, T14 | configuration-and-build | S |

## Order

- `fix-engine-failure-handling` comes before `add-download-consent` and `fix-chat-reply-states`, which build on its error states.
- `support-cross-origin-embedding` comes before `reduce-webllm-bundle`: both change how the worker starts.

## Open items

- **T5, small screens and accessibility:** the browser test covers the worker, a second origin and the policy only. `improve-chat-accessibility` is the place for the rest.
- **Model hosts for `connect-src`:** the list in the README comes from the code, not from a real model load. It needs one load on a machine with WebGPU (task 4.2 of `support-cross-origin-embedding`).
