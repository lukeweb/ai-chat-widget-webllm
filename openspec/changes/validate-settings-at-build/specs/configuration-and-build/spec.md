# Spec Delta

## ADDED Requirements

### Requirement: Settings check during the build

The system SHALL stop the production build with an error when a setting is invalid, using the same rules and the same values as the page. Values come from the `.env` files for the build mode and from the process environment, which takes precedence. The error SHALL list every invalid setting.

#### Scenario: One invalid setting

- **WHEN** `VITE_MAX_INPUT_CHARS` is "0" and `yarn build` is run
- **THEN** the command fails with an error that names the setting, the rule and the received value, and the files in `dist/` are not changed

#### Scenario: Several invalid settings

- **WHEN** two or more settings are invalid and `yarn build` is run
- **THEN** one error lists all of them

#### Scenario: Value from a file for the mode

- **WHEN** a setting is invalid only in the `.env` file of one mode
- **THEN** a build in that mode fails, and a build in another mode succeeds

#### Scenario: Value from the process environment

- **WHEN** a setting is valid in `.env` and invalid in the process environment
- **THEN** the build fails

#### Scenario: Preview of an existing build

- **WHEN** a setting is invalid and `yarn preview` is run
- **THEN** the existing build is served, because the settings no longer affect it

### Requirement: Settings check during development

The system SHALL apply the same settings check when the development server starts and when a settings file changes.

#### Scenario: Start with an invalid setting

- **WHEN** a setting is invalid and `yarn dev` is run
- **THEN** the server does not start, and the error lists every invalid setting

#### Scenario: Setting becomes invalid while the server runs

- **WHEN** a settings file is saved with an invalid value while the server runs
- **THEN** the error is shown in the terminal and the server keeps running with the last valid settings

### Requirement: Unknown setting names

The system SHALL warn in the terminal about each `VITE_` name that is not a setting of the widget, without showing its value and without stopping the build or the development server.

#### Scenario: Misspelled name

- **WHEN** `VITE_MAX_INPUT_CHAR` is defined and the project is built
- **THEN** the build succeeds with a warning that contains the name but not the value, and the default for `VITE_MAX_INPUT_CHARS` is used

#### Scenario: Variable without the prefix

- **WHEN** the environment contains a variable that does not start with `VITE_`
- **THEN** neither its name nor its value is shown by the check

### Requirement: Example settings file

The system SHALL provide the file `.env.example` that lists every setting of the widget with its built-in default, and no other setting.

#### Scenario: Copied without changes

- **WHEN** `.env.example` is copied to `.env` without changes
- **THEN** the widget has the same configuration as without a `.env` file

#### Scenario: Example out of step

- **WHEN** a setting or a default differs between the example file and the built-in configuration
- **THEN** `yarn test` fails

## MODIFIED Requirements

### Requirement: Validation at page load

The system SHALL validate settings again when the built script runs in the browser, with the same rules as the build.

#### Scenario: Build with an invalid value

- **WHEN** a setting has an invalid value and the project is built
- **THEN** the build fails, so no script with that value is produced

#### Scenario: Script built without the check

- **WHEN** a script that contains an invalid value was produced without the settings check and runs on a page
- **THEN** the entry script throws an error that names the setting before the widget is mounted
