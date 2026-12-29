# Spec Delta

## ADDED Requirements

### Requirement: Demonstration page

The system SHALL provide an HTML page, in development and in the production build, that shows a working widget with element settings and the script tag needed to embed it.

#### Scenario: Opening the page

- **WHEN** the page is opened from the development server or the production build, built with the default element name
- **THEN** one widget is shown with the language and accent colour set in the page, next to a readable embed example

## MODIFIED Requirements

### Requirement: Production output

The system SHALL build a static site from `index.html` into `dist/`, with the entry script at the fixed address `widget.js`, and with content-hashed on-demand chunks and a separate content-hashed worker file in `assets/`.

#### Scenario: Production build

- **WHEN** `yarn build` succeeds
- **THEN** the output contains the HTML page, the entry script `widget.js`, hashed on-demand chunks for the chat code and WebLLM, and a separate hashed worker script

#### Scenario: New release

- **WHEN** the source code changes and the project is built again
- **THEN** the entry script keeps the address `widget.js`, so host pages need no change

### Requirement: Relative asset addresses

The system SHALL use relative asset addresses so that chunks and the worker are resolved from the location of the widget script, not from the host page.

#### Scenario: Hosted in a subdirectory

- **WHEN** the output is served from a subdirectory
- **THEN** chunk and worker addresses are resolved relative to the script that references them

#### Scenario: Hosted on another origin

- **WHEN** a page loads the widget script from another origin
- **THEN** the chunks and the worker file are requested from the script's origin

### Requirement: Unit test environment

The system SHALL run tests with Jest in a Node environment by default, with the application configuration and the engine worker replaced by mocks, except in tests that target those modules directly.

#### Scenario: Test reads the configuration

- **WHEN** a tested module imports the application configuration through its alias
- **THEN** it receives fixed mock values, including a history limit of 4 messages

#### Scenario: Test of the real configuration

- **WHEN** a test targets the application configuration module itself
- **THEN** it runs the real module with settings chosen by the test

#### Scenario: Component test

- **WHEN** a test needs a DOM
- **THEN** it selects the jsdom environment in its own file
