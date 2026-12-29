# Spec Delta

## ADDED Requirements

### Requirement: Download question

The system SHALL show a localized question with the size from `VITE_MODEL_SIZE_HINT`, a button to agree and a "Not now" button in the chat window while the model waits for the visitor's agreement.

#### Scenario: First visit

- **WHEN** the visitor opens the chat on a suitable device whose browser does not hold the model
- **THEN** the open window visibly shows the question with the download size and both buttons, and no download has started

#### Scenario: Model already in the browser

- **WHEN** the visitor opens the chat and the browser already holds the complete model
- **THEN** no question is shown and the model starts

#### Scenario: Unsuitable device

- **WHEN** the visitor opens the chat on a device that cannot run the model
- **THEN** the recovery bar shows the advice for an unsupported device, and no question is shown

#### Scenario: Little free storage

- **WHEN** the question is shown and the browser reports less free space than the model needs
- **THEN** the question also warns that space may be insufficient, and the visitor can still agree

#### Scenario: Content unavailable too

- **WHEN** the model waits for agreement while the content unavailable notice is shown
- **THEN** the notice and the question are both visible and usable, and agreeing starts the model while the notice stays until content is available

#### Scenario: Polish interface

- **WHEN** the interface is Polish, or changes to Polish while the question is shown
- **THEN** the question and its buttons are in Polish, and the default size label contains no English words

### Requirement: Answering the download question

The system SHALL start the download only when the visitor agrees, and SHALL keep the question available in the chat window until then.

#### Scenario: Visitor agrees

- **WHEN** the visitor activates the agree button
- **THEN** the question disappears, loading starts and the header shows its progress

#### Scenario: Visitor declines

- **WHEN** the visitor activates "Not now"
- **THEN** the chat window closes and nothing is downloaded

#### Scenario: Agreeing later

- **WHEN** the visitor reopens the chat after declining or after closing it without an answer
- **THEN** the question is shown again, and a drafted text is still in the composer

#### Scenario: Question ignored

- **WHEN** the visitor does not answer the question
- **THEN** nothing is downloaded, and typing, New chat and closing the window work as usual

#### Scenario: Retry after agreement

- **WHEN** loading fails after the visitor agreed and the visitor activates Retry
- **THEN** loading starts again without a new question

#### Scenario: Several widgets

- **WHEN** the visitor agrees in one of several widgets on the page
- **THEN** the question disappears in all of them

### Requirement: Download question accessibility

The system SHALL make the question usable with the keyboard and announce it to screen readers without moving focus when it appears.

#### Scenario: Question appears

- **WHEN** the question appears while the chat window is open
- **THEN** focus stays where it is, and a polite live region contains the question with the size and any storage warning

#### Scenario: Window reopened

- **WHEN** the visitor reopens the window while the question is unanswered
- **THEN** the question is announced again

#### Scenario: Keyboard use

- **WHEN** the visitor moves backwards with the keyboard from the composer
- **THEN** focus reaches both buttons of the question, which form a group with a localized label

## MODIFIED Requirements

### Requirement: Model start on first open

The system SHALL request the model start the first time the chat window is opened, and SHALL NOT request it again on later openings of the same mounted widget. The request SHALL NOT start a download without the visitor's agreement.

#### Scenario: First open

- **WHEN** the visitor opens the chat for the first time
- **THEN** the model start is requested once, which leads to loading, to the download question or to a failure

#### Scenario: Reopening

- **WHEN** the visitor closes and reopens the chat, even after a failed initialization
- **THEN** initialization is not requested again automatically

#### Scenario: Start fails

- **WHEN** the initialization request fails
- **THEN** the chat window stays open

### Requirement: Model status label

The system SHALL show a localized label for the current model state in the window header.

#### Scenario: Download progress

- **WHEN** the model is preparing with a progress of 0.5
- **THEN** the header shows `Preparing model: 50%`, with percentages rounded down

#### Scenario: Other states

- **WHEN** the model is initializing, ready, failed or cancelled
- **THEN** the header shows the label for that state without a percentage

#### Scenario: Idle state

- **WHEN** the model is idle or waits for the visitor's agreement
- **THEN** the header label says that the model has not been started, without a size and without announcing a download on opening

### Requirement: Sending before the model is ready

The system SHALL keep the drafted text and not send it while the model is not ready.

#### Scenario: Model still loading

- **WHEN** the visitor sends a message while the model is preparing or initializing
- **THEN** the text stays in the composer and the bar says that the message has not been sent

#### Scenario: Agreement not given yet

- **WHEN** the visitor sends a message while the download question is shown
- **THEN** the text stays in the composer, the bar says that the message has not been sent and that the download needs agreement first, and no download starts

#### Scenario: Question appears or is answered

- **WHEN** the download question appears or is answered while a send notice is shown
- **THEN** the notice disappears and the draft stays

#### Scenario: Model becomes ready

- **WHEN** the model becomes ready after such a notice
- **THEN** the notice disappears and the draft is not sent automatically

#### Scenario: Model failed

- **WHEN** the visitor sends a message while the model state is failed
- **THEN** the text stays in the composer and the bar continues to show the advice for the failure reason

### Requirement: Focus and Escape

The system SHALL move focus to the composer when the chat opens or the visitor agrees to the download, and to the launcher when the chat closes, and at no other time.

#### Scenario: Open and close

- **WHEN** the visitor opens and then closes the chat
- **THEN** focus moves to the composer and then to the launcher

#### Scenario: Download question answered

- **WHEN** the visitor agrees to the download, or declines it with "Not now"
- **THEN** focus moves to the composer after agreeing, and to the launcher after declining

#### Scenario: Escape inside the window

- **WHEN** the visitor presses Escape while focus is inside the chat window
- **THEN** the chat closes and the launcher receives focus

#### Scenario: Escape outside the window

- **WHEN** the visitor presses Escape while focus is on the launcher or in the host page
- **THEN** the chat stays open

#### Scenario: Focused control removed

- **WHEN** the visitor activates Send, Stop or Retry with the keyboard and that button is then removed
- **THEN** focus leaves the chat window, and Escape does not close the chat until focus returns to it
