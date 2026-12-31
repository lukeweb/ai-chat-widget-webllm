# Spec Delta

## MODIFIED Requirements

### Requirement: Greeting

The system SHALL show one assistant greeting above the messages of the conversation, in the language of the widget that shows it.

#### Scenario: Widget mounted

- **WHEN** the widget is mounted and the page has no conversation yet
- **THEN** the message list contains only the greeting

#### Scenario: Widget mounted during a conversation

- **WHEN** the widget is mounted on a page that already has a conversation
- **THEN** the message list contains one greeting followed by the earlier messages

#### Scenario: Widgets in different languages

- **WHEN** an English and a Polish widget show the same conversation
- **THEN** each shows the greeting in its own language

### Requirement: Recovery bar

The system SHALL show a status bar with a Retry button when the model state is failed or cancelled. For a failure, the bar SHALL show localized advice that matches the failure reason, without the technical error text.

#### Scenario: Initialization failed

- **WHEN** the model state is failed
- **THEN** the bar shows the advice for the failure reason and Retry, without the technical error text

#### Scenario: Unsupported browser or device

- **WHEN** the model state is failed because the browser or device cannot run the model
- **THEN** the bar advises updating the browser or using another browser or device, and offers Retry

#### Scenario: Download failed

- **WHEN** the model state is failed because of the network
- **THEN** the bar says that the model could not be downloaded, advises checking the internet connection and offers Retry

#### Scenario: Not enough storage

- **WHEN** the model state is failed because the browser could not store the model
- **THEN** the bar advises freeing disk space or leaving private browsing, and offers Retry

#### Scenario: GPU failure

- **WHEN** the model state is failed because the GPU stopped responding or ran out of memory
- **THEN** the bar advises closing other tabs and apps, and offers Retry

#### Scenario: Unknown failure

- **WHEN** the model state is failed for an unknown reason
- **THEN** the bar advises retrying and then reloading the page, does not mention WebGPU, and offers Retry

#### Scenario: Failure after the model was ready

- **WHEN** the model state changes from ready to failed
- **THEN** the bar appears with the advice for that reason, and the visible conversation and the draft stay

#### Scenario: Polish interface

- **WHEN** the interface is Polish and the model state is failed
- **THEN** the advice for the reason is shown in Polish

#### Scenario: Initialization cancelled

- **WHEN** the model state is cancelled
- **THEN** the bar says that loading was interrupted and offers Retry

#### Scenario: Retry

- **WHEN** the visitor activates Retry
- **THEN** the send notice of that widget is cleared and initialization is requested again, while other widgets keep their send notices until the model is ready

#### Scenario: Normal states

- **WHEN** the model is loading or ready and there is no send notice
- **THEN** the bar is not shown

### Requirement: Sending before the model is ready

The system SHALL keep the drafted text and not send it while the model is not ready, and SHALL say in the status bar that the message has not been sent.

#### Scenario: Model still loading

- **WHEN** the visitor sends a message while the model is preparing or initializing
- **THEN** the text stays in the composer and the bar says that the message has not been sent

#### Scenario: Model becomes ready

- **WHEN** the model becomes ready after such a notice
- **THEN** the notice disappears and the draft is not sent automatically

#### Scenario: Model failed

- **WHEN** the visitor sends a message while the model state is failed
- **THEN** the text stays in the composer, and the bar says that the message has not been sent, followed by the advice for the failure reason and Retry

#### Scenario: Model cancelled

- **WHEN** the visitor sends a message while the model state is cancelled
- **THEN** the text stays in the composer, and the bar says that the message has not been sent, followed by the text that loading was interrupted and Retry

#### Scenario: Model fails after the notice

- **WHEN** the model state changes to failed while the bar says that the model is still preparing and the message has not been sent
- **THEN** the bar still says that the message has not been sent, now with the advice for the failure reason and Retry

#### Scenario: Notice cleared

- **WHEN** the visitor activates Retry or New chat in the widget that shows the notice
- **THEN** the text that the message has not been sent disappears

#### Scenario: Content unavailable too

- **WHEN** the visitor sends a message while the model is not ready and the content notice is shown
- **THEN** the bar says that the message has not been sent, and the content notice stays

### Requirement: Reply errors

The system SHALL show a localized error in the assistant bubble when generation fails before any text has arrived, and SHALL mark a reply that fails after some text has arrived as incomplete. Neither SHALL show technical details.

#### Scenario: Message too long

- **WHEN** the message is rejected as too long
- **THEN** the bubble asks the visitor to shorten the message

#### Scenario: Conversation too long

- **WHEN** the conversation no longer fits the model context
- **THEN** the bubble asks the visitor to start a new chat, and the recovery bar is not shown

#### Scenario: Other error

- **WHEN** any other error occurs
- **THEN** the bubble shows a generic error text

#### Scenario: Engine fails during a reply

- **WHEN** the model state changes to failed before any text of the reply has arrived
- **THEN** the bubble shows the generic error text, the typing indicator disappears, and the recovery bar offers Retry

#### Scenario: Failure after partial text

- **WHEN** generation fails after some text has arrived
- **THEN** the partial text stays, and the bubble says below it that the reply is incomplete because an error occurred

#### Scenario: Conversation continued after a partial failure

- **WHEN** the model works again after such a failure and the visitor sends another message
- **THEN** the incomplete reply and its sign stay visible, and the model does not receive the failed exchange

#### Scenario: Other endings have no sign

- **WHEN** a reply with text was stopped by the visitor, or was shortened by the output limit
- **THEN** the bubble has no incomplete sign; the stopped reply ends with its text and the shortened one with an ellipsis

### Requirement: New chat

The system SHALL provide a New chat button that resets the conversation of the page and restores the interface to the greeting.

#### Scenario: Reset

- **WHEN** the visitor activates New chat
- **THEN** the conversation is reset, only the greeting is shown, the composer and send notices are cleared, and a content notice stays while content is unavailable

#### Scenario: Several widgets

- **WHEN** New chat is activated in one of several widgets
- **THEN** all of them show only the greeting and no longer announce the earlier reply, while the other widgets keep their drafts and send notices

#### Scenario: Reply in flight

- **WHEN** New chat is activated while a reply is being generated
- **THEN** later text, results and errors of that reply are ignored

#### Scenario: Reset in progress

- **WHEN** a reset has not finished
- **THEN** the button is disabled in every widget, a second reset is not started and no message can be sent

#### Scenario: Reset fails

- **WHEN** resetting the model conversation fails
- **THEN** the visible conversation is still cleared

### Requirement: Automatic scrolling

The system SHALL keep the end of the message list in view after a change to the messages only when the window is open and the list follows the conversation. The list SHALL stop following when the visitor scrolls up by more than 1 px, and SHALL follow again when the visitor scrolls down to at most 24 px away from the end, or when the list is at its end. It SHALL always scroll to the end when the visitor sends a message or opens the window.

#### Scenario: Reply streaming

- **WHEN** text is added to a reply while the list follows the conversation
- **THEN** the list scrolls to the end

#### Scenario: Visitor reads earlier messages

- **WHEN** text is added to a reply, or the reply ends, after the visitor has scrolled up, also by only a few pixels at a time and while text arrives quickly
- **THEN** the list keeps its position

#### Scenario: Size of the list changes

- **WHEN** the list or its content becomes higher or shorter while the list follows and the visitor has not scrolled
- **THEN** the list keeps following

#### Scenario: Open widget moved in the page

- **WHEN** the host moves an open widget element to another place in the page in one step, also during a reply
- **THEN** a list that follows is still at its end and keeps following, and a list whose visitor has scrolled up keeps its position

#### Scenario: Visitor returns to the end

- **WHEN** the visitor scrolls back down to within 24 px of the end during a reply
- **THEN** the list follows the reply again

#### Scenario: Message sent

- **WHEN** the visitor sends a message after scrolling up, and the message is accepted for sending
- **THEN** the list of that widget scrolls to the end and follows the reply

#### Scenario: Conversation replaced

- **WHEN** the conversation is cleared by New chat in any widget or by `destroy()` after the visitor had scrolled up
- **THEN** the list follows the messages of the new conversation

#### Scenario: Window opened

- **WHEN** the visitor opens the window, also after a reply arrived while it was closed or after scrolling up before closing it
- **THEN** the list is scrolled to its end

#### Scenario: Window closed

- **WHEN** text is added to a reply while the window is closed
- **THEN** the list is not scrolled until the window is opened

### Requirement: Screen reader support

The system SHALL expose the window as a labelled dialog and announce the start and the final text of a reply instead of each streamed part. Only the widget in which the message was sent SHALL announce the reply.

#### Scenario: Reply announced

- **WHEN** a reply starts and later completes
- **THEN** a polite live region contains the typing text and then the complete reply

#### Scenario: Incomplete reply announced

- **WHEN** a reply fails after some text has arrived
- **THEN** the live region contains the partial text followed by the text that the reply is incomplete

#### Scenario: Several widgets

- **WHEN** a message is sent in one of several widgets
- **THEN** only the live region of that widget contains the typing text and the reply

#### Scenario: Sending widget removed

- **WHEN** the widget in which the message was sent is removed and the reply continues in another widget
- **THEN** the reply is shown there without an announcement

#### Scenario: Message list

- **WHEN** reply text is streaming
- **THEN** the message list has live announcements turned off

#### Scenario: Stopped reply

- **WHEN** the visitor stops a reply in any widget
- **THEN** the live region is cleared

#### Scenario: Control names

- **WHEN** assistive technology reads the icon buttons
- **THEN** each has a localized label, and the launcher also exposes whether the chat is expanded

### Requirement: Language change

The system SHALL update labels, model status texts, placeholders, the greeting, error texts in bubbles, the incomplete sign and a visible send notice when the element's `lang` changes after mounting.

#### Scenario: Element language changed

- **WHEN** `lang` changes from `en` to `pl` on a mounted element
- **THEN** the control labels, the greeting, error texts in bubbles, the incomplete sign and a visible send notice switch to Polish, while the visitor's messages, the text written by the model and the announced text stay as they are

#### Scenario: Page language changed

- **WHEN** only the `lang` of the host page's root element changes after mounting
- **THEN** that change alone does not trigger an interface update

### Requirement: Cleanup on removal

The system SHALL cancel pending teaser timers when the interface is unmounted, and SHALL stop a running reply when no other widget is left on the page.

#### Scenario: Removed during generation

- **WHEN** the only widget on the page is unmounted while a reply is being generated
- **THEN** the reply is asked to stop, the text received so far stays in the conversation, and the model is not unloaded

#### Scenario: Another widget remains

- **WHEN** a widget is unmounted while a reply is being generated and another widget is on the page
- **THEN** the reply continues in the other widget, whichever widget started it
