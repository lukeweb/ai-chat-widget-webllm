# Spec Delta

## MODIFIED Requirements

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
- **THEN** any send notice is cleared and initialization is requested again

#### Scenario: Normal states

- **WHEN** the model is loading or ready and there is no send notice
- **THEN** the bar is not shown

### Requirement: Reply errors

The system SHALL show a localized error in the assistant bubble when generation fails before any text has arrived, without showing technical details.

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
- **THEN** the partial text stays and no error is shown in the bubble

### Requirement: Stopping a reply

The system SHALL replace the send button with a stop button while a reply is being generated, and SHALL make sending available again as soon as the visitor stops the reply.

#### Scenario: Stopped after partial text

- **WHEN** the visitor stops a reply that already has text
- **THEN** the partial text stays without an error or stop marker

#### Scenario: Stopped before any text

- **WHEN** the visitor stops a reply that has no text
- **THEN** the empty assistant bubble is removed and the visitor's message stays

#### Scenario: Stopped while content is loading

- **WHEN** the visitor stops a reply that is still waiting for the content file
- **THEN** the send button returns without waiting for that file, and the empty assistant bubble is removed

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
- **THEN** the text stays in the composer and the bar continues to show the advice for the failure reason
