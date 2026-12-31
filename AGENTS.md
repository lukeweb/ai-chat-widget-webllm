# AGENTS.md

# Project overview

A small project that adds a simple AI assistant to a website. The LLM runs directly in the user's browser, on the client side. The project does not use external LLM APIs; the model runs locally in the browser.

## Technology stack

- Languages: JavaScript, TypeScript
- Framework: Vue 3
- Styling: CSS
- Package manager: Yarn
- Build tool and development server: Vite

## Current state

- Status: MVP — core functionality is implemented.
- Implemented features: The chat UI mounts immediately; model initialization runs asynchronously through the AI engine service and Web Worker. The service exposes model status for the UI, including preparation progress when available, readiness, errors, and retry support. Messages can be drafted during initialization but are sent only when the model is ready. The model loads lazily, when the chat is first opened. The engine is a page-wide singleton with an explicit `startEngine()`/`destroyEngine()` API: removing or moving the widget element does not unload the model, and the element exposes `destroy()` for hosts, which also clears the conversation and stops a running download or reply. The conversation is page-wide (`src/services/conversation.ts`): all widgets show the same messages, a re-created widget shows the earlier ones, and it is kept only in memory until New chat, `destroyChat()` (used by `destroy()`) or a reload; removing the last widget stops a running reply. A reply that fails after some text keeps it with an announced "incomplete" sign (`notice`), and the failed exchange stays out of the model's history. A send attempt while the model failed or was cancelled shows "not sent" next to the advice. The list follows a reply only while the visitor has not scrolled up: scrolling up stops it, scrolling down to within 24 px of the end follows again; sending and opening always scroll to the end. Failures carry a reason (`unsupported`, `network`, `storage`, `gpu`, `unknown`, from `src/services/engineErrors.ts`) that selects the localized text of the recovery bar; the bar has Retry and also appears when a loaded engine fails. Raw error texts go only to the console and the status `message`. Stop and "New chat" act at once. The system prompt and knowledge base can be loaded at runtime from a JSON file (`content-src`); the built-in defaults apply only when no source is set. If a configured source fails, the last good content stays active, or the chat shows an unavailable notice with Retry and sends nothing. The UI is available in English and Polish, has a "New chat" control, and input, output, and history sizes are limited through configuration. Configuration has built-in defaults, so the widget works without a `.env` file. An invalid setting stops `yarn build` and `yarn dev`: a plugin in `vite.config.ts` passes the resolved `config.env` to `checkSettings` (`src/config/checkSettings.ts`), which lists every invalid setting with the page's own rules; unknown `VITE_` names only give a warning without the value; `vite preview` is not checked. The page validates again at load. To add a setting: add its name to `SETTING_NAMES` and its parsing to `createAppConfig.ts`, then its default to `.env.example` (`tests/config/envExample.test.ts` compares them) and to `README.md`. Files that `vite.config.ts` imports use relative imports that end in `.ts`, not `@/`. The widget can be hosted on another origin than the page: the build entry is `dist/widget.js` (stable name, no query string), the worker and chunks are hashed files in `dist/assets/`, and `src/services/engineWorker.ts` starts the worker directly for the same origin or through a same-origin `blob:` import for another origin. The `nonce` of the script marked `data-ai-chat-widget` is applied to the widget's styles. The embedding and Content Security Policy rules are in `README.md`. Browser tests in `e2e/` (Playwright, Chromium) run against the built `dist/`: `yarn build`, then `yarn test:e2e`; once, `yarn playwright install --with-deps chromium`. CI runs them after the build. The LLM runs directly in the user's browser.
- Known limitations: Browser and device compatibility may be limited and should be verified when developing or modifying features. Without WebGPU, the chat remains visible but generation is unavailable.

## Repository structure

├── AGENTS.md
├── README.md
├── .env.example — sample public build-time configuration.
├── env.d.ts — environment and type declarations.
├── e2e — Playwright browser tests of the built widget (not run by Jest).
├── index.html — HTML entry point used by Vite; also the demo page (pre-created element with an accent colour, embed snippet as text).
├── jest.config.cjs — Jest configuration.
├── package.json
├── playwright.config.ts — Playwright configuration (Chromium, `vite preview` of `dist/`).
├── public — static assets.
│   └── favicon.ico
├── src — application source code.
│   ├── components — Vue components.
│   ├── config — application configuration (`createAppConfig` holds the testable logic) and utilities.
│   ├── i18n — English and Polish UI messages and locale resolution.
│   ├── main.ts — application entry point.
│   ├── services — AI engine, page-wide conversation, worker, retriever, runtime content loader, prompt builder, teaser scheduler, and related helpers.
│   └── widget — custom element wrapper (content source, destroy) and embed attribute helpers.
├── tests — automated tests and test support files.
│   ├── components — component tests (jsdom and @vue/test-utils).
│   ├── config — configuration tests.
│   ├── i18n — i18n tests.
│   ├── mocks — mocks and the Vue SFC Jest transformer used by tests.
│   ├── services — service tests.
│   └── widget — custom element wrapper and embed attribute tests.
├── tsconfig.app.json — application TypeScript configuration.
├── tsconfig.json — base TypeScript configuration.
├── tsconfig.node.json — TypeScript configuration for Node.js tooling.
├── tsconfig.test.json — TypeScript configuration for tests.
├── vite.config.ts — Vite configuration.
└── yarn.lock

## Development instructions

### Package management

- Always use Yarn to install, add, remove, or update dependencies.
- Never use npm or pnpm to manage project dependencies.
- Do not edit yarn.lock manually.
- When adding a dependency, verify that it is necessary and compatible with the existing project.
- Avoid introducing a new dependency when the existing stack or standard library provides a suitable solution.

### Implementation

- Inspect the relevant source code and existing tests before making changes.
- Follow the existing project structure, coding conventions, and implementation patterns.
- Use TypeScript types to make interfaces and data contracts explicit.
- Handle errors explicitly where operations can fail.
- Do not introduce unrelated changes while implementing a feature or fixing a bug.
- Do not add abstractions unless they solve a concrete problem.

### Testing

- Every new feature must include appropriate automated tests.
- Every new function containing non-trivial or business logic must have unit tests.
- Update existing tests when changing established behavior.
- Run the full test suite before completing a change when practical.
- Never claim that tests pass unless they have actually been executed successfully.
- If tests cannot be run, explain why and identify which tests remain unverified.
- Bug fixes must include a regression test when the bug can be reproduced through an automated test.

### Code quality

- Avoid duplicating existing logic.
- Prefer clear names that communicate intent.
- Keep code consistent with the existing Vue 3 and TypeScript patterns.
- Do not weaken TypeScript checks or disable tests to make a change pass.
- Update documentation when a change affects documented behavior or development workflows.

### Change verification

- Summarize the changes made and the tests executed.
- Report any known limitations or outstanding verification steps.
