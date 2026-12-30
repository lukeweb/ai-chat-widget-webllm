# Proposal

## Why

An invalid `VITE_` setting passes the build today and stops the widget only in the visitor's browser, where the site owner may not notice it. The settings' names are also declared twice, and nothing checks that the example file matches the defaults.

## What Changes

- **BREAKING**: `yarn build` fails when a setting is invalid. Such a build succeeded before, but its widget never appeared.
- The error lists all invalid settings at once, each with its name, the rule and the received value.
- The development server applies the same check when it starts and when a settings file changes.
- A `VITE_` name that the widget does not know, such as a typo, gives a warning with the name only. It does not stop the build.
- The check in the browser stays as a second safeguard, with the same rules.
- The settings' types have one source, and a test keeps `.env.example` in step with the built-in defaults.

Out of scope:

- checking that WebLLM knows the model ID;
- new settings or changed defaults (`add-download-consent` changes the size label);
- checking the content file (`extend-content-authoring`).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `configuration-and-build`: settings are checked by the build and the development server, unknown names are reported, and the example file must match the defaults.

## Impact

- **Site owners:** a build with an invalid setting now fails and names what to correct. Valid configurations build as before.
- **Code:** `vite.config.ts`, `src/config/createAppConfig.ts`, new `src/config/checkSettings.ts`, `env.d.ts`.
- **Tests:** new files in `tests/config/`.
- **Documentation:** `README.md`, `AGENTS.md`.
- **Dependencies and CI:** no change. The existing CI steps run the new tests and the build.
- **Order:** before `support-cross-origin-embedding`, which also edits `vite.config.ts`, and before `add-download-consent`.
