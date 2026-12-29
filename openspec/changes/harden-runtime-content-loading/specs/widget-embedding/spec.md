# Spec Delta

## MODIFIED Requirements

### Requirement: Content source on connect

The system SHALL apply the element's trimmed `content-src` as the page-wide content source each time the element is connected, without fetching a source again that is already loading or active. Loading and validation belong to the runtime content capability.

#### Scenario: Source given

- **WHEN** an element with `content-src=" /kb.json "` is connected
- **THEN** content is requested from `/kb.json`

#### Scenario: Element in the page before registration

- **WHEN** the script registers the widget while an element with a `content-src` is already in the page
- **THEN** the content is requested once

#### Scenario: Source missing or blank

- **WHEN** an element without a `content-src` value is connected
- **THEN** the built-in default content becomes active for the whole page

#### Scenario: Element moved

- **WHEN** a connected element is moved to another place in the page and its source is loading or active
- **THEN** the content is not requested again

#### Scenario: Element re-created

- **WHEN** an element is removed and a new one with the same active source is added
- **THEN** the content is not requested again

#### Scenario: Reconnected after a failure

- **WHEN** an element is connected and the most recent load of its source failed
- **THEN** the content is requested again

### Requirement: Content source change

The system SHALL apply the new source when `content-src` is set, changed or removed on a connected element, without fetching a source again that is already loading or active.

#### Scenario: Attribute changed while connected

- **WHEN** `content-src` changes to another source on a connected element
- **THEN** content is requested from the new source

#### Scenario: Attribute set to the same value

- **WHEN** `content-src` is set to the source that is already active
- **THEN** the content is not requested again

#### Scenario: Attribute removed while connected

- **WHEN** `content-src` is removed from a connected element
- **THEN** the built-in default content becomes active for the whole page

#### Scenario: Attribute changed while detached

- **WHEN** `content-src` changes on an element that is not in the document
- **THEN** nothing is requested until the element is connected
