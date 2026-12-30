# Tasks

Built before `support-cross-origin-embedding`, by decision of 2026-12-30: both change only different parts of `vite.config.ts`. Run a single test file with `yarn test <path>`.

## 1. One source for the settings

- [x] 1.1 In `src/config/createAppConfig.ts`, replace the two `@/` imports with relative imports that end in `.ts`, and add a comment with the reason (design, decision 7). Verify: `yarn type-check`, `yarn test:type-check` and the existing tests in `tests/config/` pass without changes.
- [x] 1.2 In the same file, export `SETTING_NAMES` and derive `RawAppEnv` from it. In `env.d.ts`, extend `ImportMetaEnv` from `RawAppEnv` instead of listing the names, with one ESLint exception. Verify: `yarn type-check` and `yarn lint` pass, and temporarily removing a name from the list gives a type error in `createAppConfig.ts`.
- [x] 1.3 Add `tests/config/envExample.test.ts`. Cover: `.env.example` has exactly the names in `SETTING_NAMES`, and its parsed values give the same configuration as an empty environment. Verify: the test passes, and fails when a line is temporarily removed or a value changed.

## 2. The check

- [x] 2.1 Add `src/config/checkSettings.ts` (design, decision 2). Verify in the new `tests/config/checkSettings.test.ts`: no settings and valid settings give no errors; every setting with an invalid value is reported by name; several invalid settings are all reported in one result; an unknown `VITE_` name is returned without its value; names without the prefix, such as `MODE`, are ignored; an unknown model ID is accepted.

## 3. Build and development server

- [x] 3.1 Add the plugin to `vite.config.ts` (design, decisions 1, 3 and 5), importing `checkSettings` with a relative path that ends in `.ts`. Verify: `yarn type-check` passes, and `yarn build` without a `.env` file succeeds, prints no warning about unsupported config features and prints no warning about unknown names.
- [x] 3.2 Add `tests/config/viteSettingsCheck.test.ts`, which starts `node_modules/vite/bin/vite.js` in a child process with a time limit, a longer Jest timeout and a temporary output folder. Cover: `build` with two invalid settings and one unknown name exits with an error, names both settings and writes no output; starting the development server with an invalid setting exits with an error. Verify: both cases fail when the plugin is temporarily removed.
- [x] 3.3 Check by hand what the tests do not cover, and record the results in the pull request:
  - an invalid value in `.env.settings-check.local` fails `yarn build-only --mode settings-check`, while `yarn build-only` succeeds; delete the file afterwards;
  - a misspelled name in the environment gives one warning without its value, and the build succeeds;
  - an invalid value saved while `yarn dev` runs is reported, and the page still works; correcting it restarts the server;
  - `yarn preview` serves an existing build when a setting is invalid.

## 4. Documentation

- [x] 4.1 Update the settings part of `README.md`: invalid settings stop the build and the development server; all are listed at once; the `.env` files by mode and the precedence of the process environment; unknown names give a warning but still reach the public bundle; a failed build leaves the previous `dist/` in place. Replace the sentence "fails at startup", and correct step 4 of *How it works*, which mentions only `.env`. Verify: each statement matches the spec delta, and the listed values match `.env.example`.
- [x] 4.2 Update `AGENTS.md`: the settings check in the current state, and for a new setting the places to change (`createAppConfig.ts`, `.env.example`, `README.md`). Verify: read against the final code.

## 5. Final verification

- [x] 5.1 Run `yarn lint`, `yarn type-check`, `yarn test:type-check`, `yarn build` without a `.env` file, and `yarn test`. Verify: all pass; report anything not run.
