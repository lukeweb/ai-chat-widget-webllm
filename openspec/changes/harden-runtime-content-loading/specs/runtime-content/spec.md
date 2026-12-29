# Spec Delta

## ADDED Requirements

### Requirement: Load timeout

The system SHALL end a content load as failed when the request and the reading of its body have not completed within 10 seconds.

#### Scenario: Server never answers

- **WHEN** the server has not answered 10 seconds after the request
- **THEN** the request is cancelled, the load counts as failed and the console warning says that it timed out

#### Scenario: Body stalls

- **WHEN** the response starts but its body is not complete after 10 seconds
- **THEN** the load counts as failed in the same way

#### Scenario: Message waiting for the content

- **WHEN** a visitor's message waits for a load that times out
- **THEN** the wait ends and the message is answered from the last good content or reported as unanswerable

### Requirement: Unavailable content

The system SHALL report content as unavailable when a configured source has failed and no loaded content is active, SHALL NOT send messages to the model in that state, and SHALL allow the current source to be loaded again.

#### Scenario: First load fails

- **WHEN** the first load of a configured source fails
- **THEN** content is reported as unavailable and no prompt, contact or knowledge is active

#### Scenario: Message sent without content

- **WHEN** a message is waiting for a load that fails and no loaded content is active
- **THEN** the message fails with a content-unavailable error, the model is not called and the conversation history does not change

#### Scenario: Retry succeeds

- **WHEN** the current source is loaded again and the file is valid
- **THEN** its content becomes active and later messages are answered

#### Scenario: Retry fails

- **WHEN** the current source is loaded again and fails
- **THEN** content stays unavailable and another retry is possible

### Requirement: Repeated requests for the same source

The system SHALL NOT fetch a source again when it is the most recently requested one and is still loading or was loaded successfully.

#### Scenario: Source already active

- **WHEN** a load is requested for the source that was loaded last
- **THEN** no request is made and the active content stays

#### Scenario: Source still loading

- **WHEN** a load is requested for the source that is currently loading
- **THEN** no second request is made and the caller waits for the load in progress

#### Scenario: Source failed

- **WHEN** a load is requested for the most recent source after its load failed
- **THEN** the source is fetched again

### Requirement: One content version per message

The system SHALL build a message's system prompt and knowledge from the same content version.

#### Scenario: Content replaced while a message is prepared

- **WHEN** new content becomes active after knowledge retrieval for a message has started
- **THEN** that message uses the earlier version for both parts, and the next message uses the new version

### Requirement: System prompt length

The system SHALL reject content whose system prompt is longer than 4000 characters after the contact string has been inserted.

#### Scenario: At and over the limit

- **WHEN** one prompt has exactly 4000 characters and another has one more
- **THEN** the first is accepted, and the second is rejected with a warning that names the limit

#### Scenario: Long contact string

- **WHEN** the prompt exceeds the limit only because the contact string is inserted
- **THEN** the whole file is rejected

## MODIFIED Requirements

### Requirement: Built-in defaults

The system SHALL provide a built-in system prompt, contact string and English and Polish knowledge bases for the fictional "Bluebird Bike Workshop", and SHALL use them only while the most recent content request had no source.

#### Scenario: No source configured

- **WHEN** no content source has been requested, or the configured source is blank
- **THEN** the built-in prompt, contact and both knowledge bases are active

#### Scenario: Configured source is loading

- **WHEN** the first load of a configured source has not finished
- **THEN** the built-in content is not active and no message is answered from it

#### Scenario: Configured source fails

- **WHEN** a load of a configured source fails
- **THEN** the built-in content does not become active

### Requirement: Restoring defaults

The system SHALL restore the built-in content immediately, and discard loaded content, when loading is requested without a source.

#### Scenario: Source removed

- **WHEN** loaded content is active and a load without a source is requested
- **THEN** the built-in content becomes active without a warning

#### Scenario: Source removed while content is unavailable

- **WHEN** content is unavailable and a load without a source is requested
- **THEN** the built-in content becomes active and content is no longer reported as unavailable

#### Scenario: New source fails after defaults were restored

- **WHEN** loaded content was discarded by restoring the defaults and a newly configured source then fails
- **THEN** content is unavailable, and neither the discarded nor the built-in content is used

### Requirement: Knowledge-base validation

The system SHALL require a non-empty English list, accept an optional Polish list, treat an empty Polish list as absent, and reject the whole file if any entry lacks a non-blank title, non-blank content or an array of string keywords.

#### Scenario: One invalid Polish entry

- **WHEN** the English entries are valid and one Polish entry has an empty title
- **THEN** the whole file is rejected

#### Scenario: Empty keyword list

- **WHEN** an entry has an empty array of keywords
- **THEN** the entry is accepted

#### Scenario: Empty Polish list

- **WHEN** the Polish list is an empty array
- **THEN** the file is accepted as content without Polish entries, and no Polish contact entry is generated

#### Scenario: Null Polish list

- **WHEN** the Polish list is null
- **THEN** the whole file is rejected

### Requirement: Size limit

The system SHALL reject a response body larger than 262144 bytes, counted after any transfer compression is removed, and SHALL stop reading once the limit is exceeded.

#### Scenario: At and over the limit

- **WHEN** one body has exactly 262144 bytes and another has one more
- **THEN** the first is accepted and the second is rejected

#### Scenario: Very large file

- **WHEN** the body is much larger than the limit
- **THEN** the download is cancelled after the limit is passed, without reading the rest

#### Scenario: Non-ASCII text

- **WHEN** a body has fewer than 262144 characters but more than 262144 bytes
- **THEN** it is rejected

### Requirement: Fallback on failure

The system SHALL, when the latest load fails because of the network, a timeout, an HTTP error status, invalid JSON, size or validation, keep the last successfully loaded content active, log one console warning with the source and reason, and not reject. Without such content, it SHALL report content as unavailable.

#### Scenario: HTTP error

- **WHEN** the first load is answered with status 404
- **THEN** content is unavailable and the warning contains "HTTP 404"

#### Scenario: Failure after a successful load

- **WHEN** loaded content is active and a later load fails, from the same or another source
- **THEN** the previously loaded content stays active and one warning is logged

### Requirement: Readiness signal

The system SHALL let consumers wait until no content load is pending, including loads that start during the wait, and that wait SHALL end whether the loads succeed or fail.

#### Scenario: Load in progress

- **WHEN** a consumer waits during a load
- **THEN** the wait ends after the load has settled

#### Scenario: Newer load starts during the wait

- **WHEN** a newer load starts after the consumer began waiting
- **THEN** the wait ends only after the newer load has settled, and the consumer gets the content active at that time

### Requirement: Loading from a URL

The system SHALL fetch the given URL so that a cached copy is used only after the server has confirmed it and, when the response is valid, replace the prompt, contact and knowledge base together.

#### Scenario: Valid file

- **WHEN** a valid content file is loaded
- **THEN** all three parts come from the file and no warning is logged

#### Scenario: Broken file repaired

- **WHEN** a cached content file was invalid, the host has repaired it, and the visitor activates Retry or reloads the page
- **THEN** the repaired file is loaded

#### Scenario: File from another origin

- **WHEN** the URL points to another origin and the browser allows the request
- **THEN** the content is accepted without an origin or integrity check

## REMOVED Requirements

### Requirement: No load timeout

**Reason**: A request that never answers blocked the chat without a time limit.

**Migration**: Replaced by *Load timeout*. Hosts whose content file needs more than 10 seconds to load should make it smaller or serve it from a faster host.
