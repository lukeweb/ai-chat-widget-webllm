# configuration-and-build Specification

## Purpose

Defines the public build-time settings with their defaults and validation, the structure of the production build, the development tooling, and the automated checks run locally and in CI.

## Requirements

### Requirement: Default configuration

The system SHALL use a built-in default for every setting that is absent, so the widget works without a `.env` file.

#### Scenario: No settings provided

- **WHEN** no `VITE_` setting is defined
- **THEN** the values are `VITE_MODEL_ID` Qwen2.5-1.5B-Instruct-q4f16_1-MLC, `VITE_MAX_HISTORY_MESSAGES` 12, `VITE_TEASER_DELAY_MS` 800, `VITE_TEASER_VISIBLE_MS` 10000, `VITE_WIDGET_TAG_NAME` ai-chat-widget, `VITE_MAX_OUTPUT_TOKENS` 512, `VITE_MAX_INPUT_CHARS` 1000, `VITE_MAX_HISTORY_CHARS` 6000 and `VITE_MODEL_SIZE_HINT` "about 1 GB"

#### Scenario: Settings provided

- **WHEN** valid values are defined
- **THEN** they replace the defaults

### Requirement: Numeric validation

The system SHALL accept only positive safe integers for numeric settings and throw an error that names the setting otherwise.

#### Scenario: Invalid number

- **WHEN** a numeric setting is empty, zero, negative, fractional, not a number or beyond the safe integer range
- **THEN** an error with the setting name and received value is thrown

#### Scenario: Alternative number notation

- **WHEN** a numeric setting is written as "1e3"
- **THEN** it is accepted as 1000

### Requirement: Text validation

The system SHALL trim text settings and reject values that are blank.

#### Scenario: Surrounding spaces

- **WHEN** a text setting has spaces around its value
- **THEN** the trimmed value is used

#### Scenario: Blank value

- **WHEN** a text setting is present but contains only spaces
- **THEN** an error that names the setting is thrown

### Requirement: Element name validation

The system SHALL accept a widget element name only when it is lowercase ASCII, starts with a letter, contains a hyphen and is not reserved by HTML.

#### Scenario: Valid name

- **WHEN** the name is "my-chat"
- **THEN** it is accepted

#### Scenario: Invalid or reserved name

- **WHEN** the name is "chat", "My-Chat" or "font-face"
- **THEN** an error that names the setting is thrown

### Requirement: Validation at page load

The system SHALL validate settings when the built script runs in the browser, not during the build.

#### Scenario: Build with an invalid value

- **WHEN** a setting has an invalid value and the project is built
- **THEN** no build step validates the value, and the entry script throws on page load before the widget is mounted

### Requirement: Unverified model choice

The system SHALL accept any non-blank model ID without checking that WebLLM knows it or that the size hint matches it.

#### Scenario: Unknown model

- **WHEN** `VITE_MODEL_ID` names a model WebLLM does not list
- **THEN** configuration succeeds and the failure appears only when the model is initialized

### Requirement: Production output

The system SHALL build a static site from `index.html` into `dist/`, with content-hashed scripts in `assets/`, on-demand chunks and a separate worker file.

#### Scenario: Production build

- **WHEN** `yarn build` succeeds
- **THEN** the output contains the HTML page, a hashed entry script, on-demand chunks for the chat code and WebLLM, and a separate hashed worker script

### Requirement: Relative asset addresses

The system SHALL use relative asset addresses so that chunks and the worker are resolved from the location of the widget script.

#### Scenario: Hosted in a subdirectory

- **WHEN** the output is served from a subdirectory
- **THEN** chunk and worker addresses are resolved relative to the script that references them

### Requirement: Custom element compilation

The system SHALL compile Vue components in custom element mode.

#### Scenario: Component styles

- **WHEN** the widget component is compiled
- **THEN** its styles are delivered with the component for use in the custom element

### Requirement: Development tools only in development

The system SHALL enable the Vue development tools only for the development server.

#### Scenario: Production build

- **WHEN** the project is built for production
- **THEN** the development tool, inspection and component inspector plugins are not applied

### Requirement: Type checking

The system SHALL type-check application and tooling code as part of `yarn build`, and test code through the separate `yarn test:type-check` command.

#### Scenario: Type error in application code

- **WHEN** application code has a type error
- **THEN** `yarn build` fails

#### Scenario: Type error in a test

- **WHEN** only a test file has a type error
- **THEN** `yarn build` does not report it and `yarn test:type-check` fails

### Requirement: Unit test environment

The system SHALL run tests with Jest in a Node environment by default, with the application configuration and the engine worker replaced by mocks.

#### Scenario: Test reads the configuration

- **WHEN** a tested module imports the application configuration through its alias
- **THEN** it receives fixed mock values, including a history limit of 4 messages

#### Scenario: Component test

- **WHEN** a test needs a DOM
- **THEN** it selects the jsdom environment in its own file

### Requirement: Continuous integration

The system SHALL lint, type-check the application and the tests, build without a `.env` file and run the tests on Node.js 22 for pushes and pull requests to `main`.

#### Scenario: Pull request to main

- **WHEN** a pull request targets `main`
- **THEN** dependencies are installed from the frozen lockfile and every check runs in sequence, with a failing step stopping the job

#### Scenario: Push to another branch

- **WHEN** a commit is pushed to a branch without a pull request to `main`
- **THEN** the workflow does not run

### Requirement: Supported runtime and package manager

The system SHALL declare Node.js `^22.18.0 || >=24.12.0` and Yarn 1.22.22 as its tooling requirements.

#### Scenario: Reading the requirements

- **WHEN** a tool reads the package manifest
- **THEN** it finds the supported Node.js range and the pinned Yarn version
