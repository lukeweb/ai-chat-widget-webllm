# Spec Delta

## ADDED Requirements

### Requirement: Content unavailable notice

The system SHALL show a localized notice with its own Retry button in the chat window while content is unavailable, separately from the model's recovery bar and without technical details.

#### Scenario: First load failed

- **WHEN** the configured content could not be loaded and there is no earlier content
- **THEN** the chat window says that information is unavailable and offers Retry, and shows nothing from the demo business

#### Scenario: Retry in progress

- **WHEN** the visitor activates Retry in the notice
- **THEN** the content is requested again, the notice says that information is loading, and further activations start no second request

#### Scenario: Content recovered

- **WHEN** content becomes available through Retry or a change made by the host
- **THEN** the notice disappears

#### Scenario: Retry failed

- **WHEN** the repeated load fails
- **THEN** the notice says again that information is unavailable and Retry can be used again

#### Scenario: Model failed too

- **WHEN** both the model and the content failed to load
- **THEN** the notice and the model's recovery bar are both shown, and each Retry repeats only its own load

#### Scenario: Earlier content still active

- **WHEN** a later load fails while earlier loaded content is active
- **THEN** no notice is shown and the visitor can continue chatting

### Requirement: Chatting while content is unavailable

The system SHALL NOT send a message while the content notice is shown, even when the model is ready, and SHALL keep the drafted text and all other controls usable.

#### Scenario: Sending is attempted

- **WHEN** the visitor presses Enter or activates the send button while the notice is shown
- **THEN** the text stays in the composer, no message is added to the list and the notice stays

#### Scenario: Other controls

- **WHEN** the notice is shown
- **THEN** the visitor can still type, close and reopen the window, and start a new chat

#### Scenario: Draft after recovery

- **WHEN** content becomes available again
- **THEN** the draft is still in the composer, is not sent automatically and can be sent

#### Scenario: Message sent during the first load

- **WHEN** a message was sent while content was loading and that load fails without earlier content
- **THEN** its assistant bubble says that information is unavailable, and the visitor can send a message again after recovery

## MODIFIED Requirements

### Requirement: Sending a message

The system SHALL send the trimmed composer text when the visitor presses Enter without modifiers or activates the send button.

#### Scenario: Enter

- **WHEN** the model is ready, no content notice is shown and the visitor presses Enter with text in the composer
- **THEN** the composer is cleared, the message is added to the list and it is sent to the model

#### Scenario: Enter with a modifier

- **WHEN** the visitor presses Enter together with Shift or another modifier
- **THEN** the message is not sent by that shortcut

#### Scenario: IME composition

- **WHEN** Enter confirms an input method composition
- **THEN** the message is not sent

#### Scenario: Empty text

- **WHEN** the composer is empty or contains only whitespace
- **THEN** the send button is disabled and Enter sends nothing

#### Scenario: Reply or reset in progress

- **WHEN** the visitor presses Enter while a reply is being generated or a new chat is being prepared
- **THEN** nothing is sent and the drafted text stays in the composer at that moment

### Requirement: New chat

The system SHALL provide a New chat button that resets the conversation and restores the interface to the greeting.

#### Scenario: Reset

- **WHEN** the visitor activates New chat
- **THEN** the conversation is reset, only the greeting is shown, the composer and send notices are cleared, and a content notice stays while content is unavailable

#### Scenario: Reply in flight

- **WHEN** New chat is activated while a reply is being generated
- **THEN** later text, results and errors of that reply are ignored

#### Scenario: Reset in progress

- **WHEN** a reset has not finished
- **THEN** the button is disabled and a second reset is not started

#### Scenario: Reset fails

- **WHEN** resetting the model conversation fails
- **THEN** the visible conversation is still cleared
