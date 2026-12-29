# Design

## Context

Facts checked in the code. Vite lines refer to `node_modules/vite/dist/node/chunks/node.js`, version 8.3.5.

| Fact | Evidence |
| --- | --- |
| Settings are parsed only when the page imports the configuration module; the first invalid one throws | `src/config/appConfig.ts:3`, `src/config/createAppConfig.ts:30-56` |
| Vite reads `.env`, `.env.local`, `.env.MODE` and `.env.MODE.local`; the process environment takes precedence | `:6090-6096`, `:6126-6128` |
| The resolved configuration holds these values in `env`, limited to `VITE_` names plus Vite's own fields such as `MODE` | `:37792`, `:37910-37916` |
| The build embeds the values from the same `env` object | `:17086-17090` |
| The page passes the whole `import.meta.env` object, which contains every `VITE_` variable, known or not | `src/config/appConfig.ts:3`, `:17108-17112`, `:17138` |
| An error in a plugin's `configResolved` hook rejects the configuration, before the output folder is emptied | `:37974`, `:34405` |
| The command line then prints the error and exits with code 1 | `vite/dist/node/cli.js:768-773`, `:792-794` |
| The development server restarts when an `.env` file or a file imported by the config changes; if that fails, it logs the message and keeps the old server | `:25439-25454`, `:25251-25262` |
| `vite preview` resolves the configuration too, and marks it with `isPreview` | `:35775`, `:37660-37665` |
| Vite bundles `vite.config.ts` with the relative files it imports, without an alias and with `tsconfig: false` | `:38123-38137` |
| A relative import without a file extension in that bundle prints a compatibility warning on every run | `:35371-35374`, `:35459`, `:38107` |
| When an `.env` file sets `NODE_ENV`, Vite adds `VITE_USER_NODE_ENV` itself | `:6118` |

**The alias does not work in the config.** `createAppConfig.ts:1-2` imports its parsers through `@/`. The alias in `vite.config.ts` applies to the application only. In the config bundle, `@/config/...` is looked up as a package and not found (`:38144-38167`, `:29492-29501`).

**File extensions are allowed.** Both TypeScript projects accept imports that end in `.ts` (`tsconfig.node.json:16`, `node_modules/@vue/tsconfig/tsconfig.json:18`). Jest compiles each file separately (`jest.config.cjs:19`), so it should accept them too; task 1.1 confirms this.

## Goals / Non-Goals

**Goals**

- The build and the page can never disagree about a value or a rule.
- One run shows everything that must be corrected.
- One place declares the names of the settings.

**Non-Goals**

- Checking model IDs against WebLLM.
- Saying which file an invalid value came from. Vite does not report it.
- Generating the README list or `.env.example`.

## Decisions

### 1. A small plugin reads the values Vite has resolved

`vite.config.ts` gets an inline plugin with two parts:

- `apply` returns false for `vite preview`, whose files are already built;
- `configResolved` passes `config.env` to the check, throws one error for invalid settings and logs a warning for unknown names.

This is the object Vite embeds, so mode, file order and precedence are right without any code of our own.

*Alternatives:*

- **Call `loadEnv` in a config function.** Rejected: it loads the files a second time and must repeat the mode and folder. Vite also puts "failed to load config" in front of the error, which points to the wrong cause.
- **A separate script before `vite build`.** Rejected: it would not cover `yarn dev` or `yarn build-only`, and would have to repeat the loading.

### 2. The check calls the page's own function, one setting at a time

New file `src/config/checkSettings.ts` exports `checkSettings(env)`, which returns `errors` and `unknown`:

- for each known name, it calls `createAppConfig` with only that setting and collects the error message;
- unknown names are those that start with `VITE_` and are not in the list. Vite's own fields such as `MODE` have no prefix and are skipped.

The parsers and `createAppConfig` keep their behaviour, so the page still stops at the first invalid value. The new file is imported only by `vite.config.ts` and tests, and is not part of the bundle.

*Alternative:* a table of parsers and defaults that produces both results. Rejected: it rewrites working code and needs type casts, for the same result.

*Limit:* a future rule that compares two settings would need one more call with all values.

### 3. The error message

The error starts with a line that names the mode and the possible sources, followed by one line per setting with the existing parser message:

```text
Invalid settings for mode "production" (from .env files or the environment):
  - VITE_MAX_INPUT_CHARS must be a positive integer; received: 0
  - VITE_WIDGET_TAG_NAME must be a valid custom element name (lowercase, containing a hyphen); received: chat
```

Received values are shown because known settings are public. Vite prints a stack trace below the message; this is accepted.

### 4. The development server uses the same rule

An invalid setting stops the start. A running server survives a bad edit, because Vite keeps the old one when a restart fails.

*Alternative:* only warn. Rejected: the page would throw anyway and show no widget, with the reason only in the browser console.

### 5. Unknown names give a warning

The warning says that the name is not a setting of this widget and that its value is still included in the public bundle. It never prints the value, which could be private and set by mistake.

*Alternatives:*

- **An error.** Rejected: other tools and Vite itself define `VITE_` names in the environment, and a correct build would fail.
- **Ignore them.** Rejected: a typo would silently use the default.

### 6. The check in the browser stays

`createAppConfig` produces the values, so parsing is needed there anyway. It also covers scripts built with another Vite configuration. The scenario *Invalid build setting* in `widget-embedding` stays true and is not changed.

### 7. Relative imports with extensions

`createAppConfig.ts`, `checkSettings.ts` and `vite.config.ts` import from `src/config` with relative paths that end in `.ts`. This works in the config bundle, the application and Jest, and avoids Vite's compatibility warning. A short comment explains why these files do not use `@/`. All other files keep the alias.

*Alternative:* add an alias for the config bundle. Vite offers none.

### 8. One list for names and types

`createAppConfig.ts` exports `SETTING_NAMES`, a constant list, and derives `RawAppEnv` from it. `env.d.ts` extends `ImportMetaEnv` from `RawAppEnv` through an `import()` type instead of repeating the names. The interface has no members of its own, so it needs one ESLint exception for `no-empty-object-type`, as in Vite's own type file (`vite/types/importMeta.d.ts:6`).

A setting used in `createAppConfig` but missing from the list is then a type error. Defaults stay in `createAppConfig`.

*Alternative:* remove the names from `env.d.ts` completely. Rejected: `import.meta.env` would then share no known name with `RawAppEnv`, and passing it would need a type cast.

### 9. Tests

- **Rules:** `tests/config/checkSettings.test.ts` tests the function directly.
- **Example file:** `tests/config/envExample.test.ts` reads `.env.example` with `parseEnv` from `node:util`, the parser Vite uses (`:12`, `:6114`). It compares the names with `SETTING_NAMES` and the parsed result with the defaults.
- **Connection to Vite:** `vite.config.ts` cannot be imported in Jest. `tests/config/viteSettingsCheck.test.ts` therefore starts the installed Vite in a child process with invalid values in the environment. The check fails before bundling starts, so the test is short. Output goes to a temporary folder in case the check is missing.

The README keeps its list for readers and is not tested. Its values are compared by hand in task 4.1.

## Risks / Trade-offs

- **Existing pipelines with an invalid value start to fail** → intended; their widget never worked. The proposal marks it as BREAKING.
- **A harmless warning for names that Vite or other tools define, such as `VITE_USER_NODE_ENV`** → only a warning; no list of exceptions to maintain.
- **A failed build leaves the previous files in `dist/`** → the command exits with an error, so a pipeline must not deploy after it. The README says so.
- **A developer's own `.env` could affect the child process test** → the process environment takes precedence, and the test looks only for the settings it sets.
- **`vite.config.ts` is also changed by `support-cross-origin-embedding`** → this change comes later and only adds a plugin.

## Open Questions

1. Should an invalid setting stop the development server? Recommendation: yes. Otherwise, the plugin logs the same message as a warning when the command is `serve`.
2. Should an unknown `VITE_` name stop the build? Recommendation: no, only warn. Otherwise, names that Vite defines need a list of exceptions.
