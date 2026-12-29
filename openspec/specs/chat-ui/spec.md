# chat-ui Specification

## Purpose

Describes the chat interface the visitor sees and operates: launcher, teaser, chat window, message list, composer, model status and recovery, together with language selection, accessibility, keyboard use and behaviour on small screens.

## Requirements

### Requirement: Launcher and chat window

The system SHALL show a floating launcher button in the bottom right corner that opens and closes the chat window, which is closed initially.

#### Scenario: Open and close

- **WHEN** the visitor activates the launcher twice
- **THEN** the chat window opens and then closes

#### Scenario: Close from the header

- **WHEN** the visitor activates the close button in the window header
- **THEN** the chat window closes

#### Scenario: Conversation kept while closed

- **WHEN** the visitor closes and reopens the window of the same mounted widget
- **THEN** messages and drafted text are still there, and closing has not stopped a running reply

### Requirement: Model start on first open

The system SHALL request model initialization the first time the chat window is opened, and SHALL NOT request it again on later openings of the same mounted widget.

#### Scenario: First open

- **WHEN** the visitor opens the chat for the first time
- **THEN** model initialization is requested once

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

- **WHEN** the model is idle
- **THEN** the header inside the closed window holds a label with the size hint from `VITE_MODEL_SIZE_HINT` (default `about 1 GB`)

### Requirement: Recovery bar

The system SHALL show a status bar with a Retry button when the model state is failed or cancelled, without showing the technical error text.

#### Scenario: Initialization failed

- **WHEN** the model state is failed
- **THEN** the bar says that the model could not be loaded, suggests checking WebGPU support and offers Retry

#### Scenario: Initialization cancelled

- **WHEN** the model state is cancelled
- **THEN** the bar says that loading was interrupted and offers Retry

#### Scenario: Retry

- **WHEN** the visitor activates Retry
- **THEN** any send notice is cleared and initialization is requested again

#### Scenario: Normal states

- **WHEN** the model is loading or ready and there is no send notice
- **THEN** the bar is not shown

### Requirement: Greeting

The system SHALL start every conversation with one localized assistant greeting.

#### Scenario: Widget mounted

- **WHEN** the widget is mounted
- **THEN** the message list contains only the greeting

### Requirement: Sending a message

The system SHALL send the trimmed composer text when the visitor presses Enter without modifiers or activates the send button.

#### Scenario: Enter

- **WHEN** the model is ready and the visitor presses Enter with text in the composer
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

### Requirement: Input length limit

The system SHALL limit the composer to the number of characters set by `VITE_MAX_INPUT_CHARS`, which defaults to 1000.

#### Scenario: Default limit

- **WHEN** the widget uses the default configuration
- **THEN** the text field has a maximum length of 1000

### Requirement: Sending before the model is ready

The system SHALL keep the drafted text and not send it while the model is not ready.

#### Scenario: Model still loading

- **WHEN** the visitor sends a message while the model is preparing or initializing
- **THEN** the text stays in the composer and the bar says that the message has not been sent

#### Scenario: Model becomes ready

- **WHEN** the model becomes ready after such a notice
- **THEN** the notice disappears and the draft is not sent automatically

#### Scenario: Model failed

- **WHEN** the visitor sends a message while the model state is failed
- **THEN** the text stays in the composer and the bar continues to show the general failure text

### Requirement: Streaming replies

The system SHALL add an assistant bubble when a message is sent and append reply text to it as it arrives.

#### Scenario: Waiting for text

- **WHEN** a reply is being generated and no text has arrived
- **THEN** the bubble shows an animated typing indicator

#### Scenario: Text arrives

- **WHEN** parts of the reply arrive
- **THEN** they are appended to the bubble in order

### Requirement: Plain text messages

The system SHALL render visitor and assistant messages as plain text with line breaks preserved.

#### Scenario: Markup in a message

- **WHEN** a message contains HTML or Markdown syntax
- **THEN** the characters are shown literally and are not interpreted

### Requirement: Reply completion

The system SHALL mark shortened replies and replace empty replies with a localized message.

#### Scenario: Length limit reached

- **WHEN** a reply ends because it reached the output limit
- **THEN** a space and an ellipsis are appended to it

#### Scenario: Empty reply

- **WHEN** generation completes without any text and was not stopped
- **THEN** the bubble says that no response could be generated

### Requirement: Reply errors

The system SHALL show a localized error in the assistant bubble when generation fails before any text has arrived, without showing technical details.

#### Scenario: Message too long

- **WHEN** the message is rejected as too long
- **THEN** the bubble asks the visitor to shorten the message

#### Scenario: Conversation too long

- **WHEN** the conversation no longer fits the model context
- **THEN** the bubble asks the visitor to start a new chat

#### Scenario: Other error

- **WHEN** any other error occurs
- **THEN** the bubble shows a generic error text

#### Scenario: Failure after partial text

- **WHEN** generation fails after some text has arrived
- **THEN** the partial text stays and no error is shown

### Requirement: Stopping a reply

The system SHALL replace the send button with a stop button while a reply is being generated.

#### Scenario: Stopped after partial text

- **WHEN** the visitor stops a reply that already has text
- **THEN** the partial text stays without an error or stop marker

#### Scenario: Stopped before any text

- **WHEN** the visitor stops a reply that has no text
- **THEN** the empty assistant bubble is removed and the visitor's message stays

### Requirement: New chat

The system SHALL provide a New chat button that resets the conversation and restores the interface to the greeting.

#### Scenario: Reset

- **WHEN** the visitor activates New chat
- **THEN** the conversation is reset, only the greeting is shown, and the composer and notices are cleared

#### Scenario: Reply in flight

- **WHEN** New chat is activated while a reply is being generated
- **THEN** later text, results and errors of that reply are ignored

#### Scenario: Reset in progress

- **WHEN** a reset has not finished
- **THEN** the button is disabled and a second reset is not started

#### Scenario: Reset fails

- **WHEN** resetting the model conversation fails
- **THEN** the visible conversation is still cleared

### Requirement: Automatic scrolling

The system SHALL scroll the message list to its end after every change to the messages while the window is open.

#### Scenario: Reply streaming

- **WHEN** text is added to a reply while the window is open
- **THEN** the list scrolls to the end, even if the visitor had scrolled up

#### Scenario: Window opened

- **WHEN** the visitor opens the window
- **THEN** opening it does not scroll the list

### Requirement: Teaser

The system SHALL show a teaser bubble once per mount after `VITE_TEASER_DELAY_MS` (default 800) and hide it after `VITE_TEASER_VISIBLE_MS` (default 10000), regardless of the model state.

#### Scenario: Not opened

- **WHEN** the chat stays closed
- **THEN** the teaser appears after the delay and disappears after the visible time

#### Scenario: Opened before the delay

- **WHEN** the visitor opens the chat before the delay ends
- **THEN** the teaser does not appear, even after the chat is closed

#### Scenario: Teaser activated

- **WHEN** the visitor activates the teaser text
- **THEN** the chat opens and the teaser disappears

#### Scenario: Teaser dismissed

- **WHEN** the visitor activates the teaser's close button
- **THEN** the teaser disappears and the chat stays closed

### Requirement: Focus and Escape

The system SHALL move focus to the composer when the chat opens and to the launcher when it closes, and at no other time.

#### Scenario: Open and close

- **WHEN** the visitor opens and then closes the chat
- **THEN** focus moves to the composer and then to the launcher

#### Scenario: Escape inside the window

- **WHEN** the visitor presses Escape while focus is inside the chat window
- **THEN** the chat closes and the launcher receives focus

#### Scenario: Escape outside the window

- **WHEN** the visitor presses Escape while focus is on the launcher or in the host page
- **THEN** the chat stays open

#### Scenario: Focused control removed

- **WHEN** the visitor activates Send, Stop or Retry with the keyboard and that button is then removed
- **THEN** focus leaves the chat window, and Escape does not close the chat until focus returns to it

### Requirement: Screen reader support

The system SHALL expose the window as a labelled dialog and announce the start and the final text of a reply instead of each streamed part.

#### Scenario: Reply announced

- **WHEN** a reply starts and later completes
- **THEN** a polite live region contains the typing text and then the complete reply

#### Scenario: Message list

- **WHEN** reply text is streaming
- **THEN** the message list has live announcements turned off

#### Scenario: Stopped reply

- **WHEN** the visitor stops a reply
- **THEN** the live region is cleared

#### Scenario: Control names

- **WHEN** assistive technology reads the icon buttons
- **THEN** each has a localized label, and the launcher also exposes whether the chat is expanded

### Requirement: Language selection

The system SHALL select Polish or English from the first non-blank value among the element's `lang`, the `lang` of the host page's root element and the browser language.

#### Scenario: Element language wins

- **WHEN** the element has `lang="pl"` and the page has `lang="en"`
- **THEN** the interface is Polish

#### Scenario: Polish variants

- **WHEN** the selected value starts with `pl` in any letter case, for example `pl-PL`
- **THEN** the interface is Polish

#### Scenario: Unsupported language

- **WHEN** the first non-blank value is another language, for example `de`
- **THEN** the interface is English and later sources are not considered

#### Scenario: No language available

- **WHEN** all sources are blank or missing
- **THEN** the interface is English

### Requirement: Language change

The system SHALL update labels, model status texts and placeholders when the element's `lang` changes after mounting.

#### Scenario: Element language changed

- **WHEN** `lang` changes from `en` to `pl` on a mounted element
- **THEN** the control labels switch to Polish, while existing messages, including the greeting, a visible send notice and the announced text keep their language

#### Scenario: Page language changed

- **WHEN** only the `lang` of the host page's root element changes after mounting
- **THEN** that change alone does not trigger an interface update

### Requirement: Small screens and reduced motion

The system SHALL adapt its layout to viewports up to 480 px wide and reduce animation when the visitor prefers reduced motion.

#### Scenario: Narrow viewport

- **WHEN** the viewport is at most 480 px wide
- **THEN** the window is the viewport width minus 24 px and the dynamic viewport height minus 96 px, with 12 px side margins and the launcher below it

#### Scenario: Wider viewport

- **WHEN** the viewport is wider than 480 px
- **THEN** the window is 380 px wide and at most 560 px high, limited to the viewport height minus 120 px

#### Scenario: Reduced motion

- **WHEN** the visitor prefers reduced motion
- **THEN** window, teaser and launcher transitions and the typing animation are turned off

### Requirement: Accent colour

The system SHALL use the `--aiw-accent` CSS custom property from the host page as its accent colour, with `#2563eb` as the default.

#### Scenario: Host sets the accent

- **WHEN** the host page sets `--aiw-accent` on the widget element
- **THEN** the launcher, header, visitor bubbles and send button use that colour

### Requirement: Cleanup on removal

The system SHALL cancel pending teaser timers and stop a running reply when the interface is unmounted.

#### Scenario: Removed during generation

- **WHEN** the widget interface is unmounted while a reply is being generated
- **THEN** the reply running on the page is asked to stop, also when another widget started it, and the model is not unloaded

### Requirement: Accuracy notice

The system SHALL show a localized notice below the composer that the assistant runs locally and that its answers may be inaccurate.

#### Scenario: Chat open

- **WHEN** the visitor opens the chat
- **THEN** the notice is visible below the composer
