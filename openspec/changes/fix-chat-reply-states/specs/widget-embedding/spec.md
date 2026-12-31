# Spec Delta

## MODIFIED Requirements

### Requirement: Explicit destruction

The system SHALL expose a `destroy()` method on the element that removes the element, clears the page's conversation and requests disposal of the page-wide model, returning a promise that resolves after a loaded model has been unloaded.

#### Scenario: Host destroys the widget

- **WHEN** the host page calls `destroy()` on a connected element
- **THEN** the element is no longer in the document and unloading of the model is requested once

#### Scenario: Conversation cleared

- **WHEN** the host page calls `destroy()` after a conversation, also while a reply is running
- **THEN** a widget added later and any widget still on the page show only the greeting, no live region holds an earlier reply, and the model receives none of the earlier messages

#### Scenario: Destroyed while the model loads

- **WHEN** the host page calls `destroy()` before the model has finished loading
- **THEN** the load and its downloads stop, and the promise resolves without waiting for the load to finish

#### Scenario: Unloading fails

- **WHEN** unloading the model fails
- **THEN** the failure is logged and the promise still resolves

### Requirement: Page-wide chat state

The system SHALL share the model, the visible conversation, the model's conversation history and the generation state between all widget elements on a page. Each element SHALL keep its own open state, draft, send notice, announcements, focus and scroll position. The conversation SHALL be kept only in memory, until New chat, `destroy()` or the end of the page.

#### Scenario: Element removed and added again

- **WHEN** a widget element is removed and a new one is added
- **THEN** the new one is closed, has an empty composer and shows the greeting and the earlier messages, and the model still receives the earlier exchanges within its history limits

#### Scenario: Element replaced during a reply

- **WHEN** a widget element is removed during a reply and a new one is added in the same step
- **THEN** the reply continues and is shown in the new element

#### Scenario: Element moved during a reply

- **WHEN** a widget element is moved to another place in the page in one step during a reply
- **THEN** the reply continues, and the element keeps its open state and draft

#### Scenario: Two elements on one page

- **WHEN** a message is sent in one of two widgets
- **THEN** both show the message and the streaming reply, both show a stop button, neither can send, and Stop or New chat in either one ends the reply

#### Scenario: Model fails and is restarted

- **WHEN** the model fails and is started again through Retry
- **THEN** all earlier messages stay visible in every widget

#### Scenario: History limit reached

- **WHEN** the model's history limits drop an old exchange
- **THEN** its messages stay visible, although the model no longer receives them

#### Scenario: Page reloaded

- **WHEN** the page is reloaded
- **THEN** the conversation is empty
