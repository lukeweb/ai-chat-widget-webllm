# Spec Delta

## ADDED Requirements

### Requirement: Failure reasons

The system SHALL give every error status exactly one reason: unsupported, network, storage, gpu or unknown. It SHALL derive the reason from the failure whether that arrives as an error object or as plain text, and use unknown when no other reason fits.

#### Scenario: Device cannot run the model

- **WHEN** no WebGPU adapter is available, or the library reports a missing GPU feature or an insufficient GPU limit
- **THEN** the reason is unsupported

#### Scenario: Download fails

- **WHEN** loading fails because a model file or the library cannot be fetched
- **THEN** the reason is network

#### Scenario: Browser storage is full

- **WHEN** loading fails because the storage quota is exceeded, or a downloaded file is missing from the browser cache
- **THEN** the reason is storage

#### Scenario: GPU fails

- **WHEN** the GPU device is lost or memory runs out, during loading or later
- **THEN** the reason is gpu

#### Scenario: Unrecognised failure

- **WHEN** a failure matches none of these cases
- **THEN** the reason is unknown and the original failure is logged to the console

### Requirement: Engine failure after loading

The system SHALL treat a worker failure, a lost GPU device, or a model request that fails for any cause other than a context overflow as a failure of the loaded engine. It SHALL then set the error status with a reason, log the failure, terminate the worker, end a running reply with an error, keep the conversation history and allow a new start.

#### Scenario: GPU device lost while idle

- **WHEN** the GPU device is lost after loading and no reply is being generated
- **THEN** the status changes from ready to error with the reason gpu, without waiting for the next message

#### Scenario: Worker fails during a reply

- **WHEN** the worker fails while a reply is streaming
- **THEN** the message is rejected, the generation flag becomes false, and the status is error

#### Scenario: Model request fails

- **WHEN** a model request is rejected for a cause other than a context overflow and was not stopped
- **THEN** the message is rejected, the status is error and the worker is terminated

#### Scenario: Restart after a failure

- **WHEN** start is called after such a failure and loading succeeds
- **THEN** a new worker is used, the status is ready, and the next message is sent with the earlier completed exchanges

## MODIFIED Requirements

### Requirement: Observable model status

The system SHALL expose a read-only reactive model status that is one of idle, preparing (with a progress fraction), initializing, ready, error (with a message and a reason) or cancelled.

#### Scenario: Before the first start

- **WHEN** the engine service has loaded and nobody has started the model
- **THEN** the status is idle

#### Scenario: Successful start

- **WHEN** initialization completes
- **THEN** the status is ready

#### Scenario: Failed start

- **WHEN** initialization fails
- **THEN** the status is error and holds the technical message and one failure reason

### Requirement: Initialization failure and retry

The system SHALL set the error status, log the failure to the console, terminate the worker and allow a new attempt when initialization fails, including when the worker itself fails.

#### Scenario: Load fails, then succeeds

- **WHEN** the first load rejects and start is called again
- **THEN** the first call rejects with the status error and its message, and the second call creates a new worker and can reach ready

#### Scenario: Worker script never answers

- **WHEN** the worker is created but the browser reports that its script failed to load or crashed
- **THEN** initialization rejects, the status is error, the worker is terminated, and a later start creates a new worker

#### Scenario: Unreadable worker message

- **WHEN** the browser reports during initialization that a message from the worker could not be read
- **THEN** initialization rejects and the status is error

### Requirement: Cancellation during initialization

The system SHALL, when the engine is destroyed during initialization, set the status to cancelled, terminate a worker that was already created, reject the pending start without waiting for the load, and ignore later events from that attempt.

#### Scenario: Destroyed during the adapter check

- **WHEN** the engine is destroyed before the adapter request resolves
- **THEN** the pending start rejects, no worker is created, and the status stays cancelled

#### Scenario: Destroyed while the model loads

- **WHEN** the engine is destroyed while WebLLM is still loading
- **THEN** the worker is terminated at once so that the download stops, the pending start rejects, and the status stays cancelled

#### Scenario: Restart after destruction during loading

- **WHEN** start is called after the engine was destroyed during loading
- **THEN** one new worker loads the model while the earlier worker is already terminated, and events of the earlier attempt do not change the status

### Requirement: Generation state

The system SHALL expose a read-only reactive flag that is true from the acceptance of a message until it settles, and every message SHALL settle when it is stopped, when the engine is destroyed or when the engine fails.

#### Scenario: Flag during a message

- **WHEN** a message is being processed and then finishes or fails
- **THEN** the flag is true during processing and false afterwards

#### Scenario: Model no longer answers

- **WHEN** the engine is destroyed or fails while a message waits for a model answer that never arrives
- **THEN** the message settles and the flag becomes false

### Requirement: Stopping a reply

The system SHALL end a generation as soon as stop is requested, without waiting for content, knowledge or the model. It SHALL return the text received so far marked as aborted, deliver no later text, and make the model give up the stopped reply.

#### Scenario: Stop before the model is called

- **WHEN** stop is requested while content or knowledge is still being fetched, even if that request never completes
- **THEN** the result is returned at once, empty and aborted, and the model is not called

#### Scenario: Stop during streaming

- **WHEN** stop is requested after some text has arrived
- **THEN** the model is interrupted, the result is marked aborted, and any partial text is stored in the history

#### Scenario: Stop just before the first chunk

- **WHEN** stop is requested after the model was called but before its first text arrives
- **THEN** the result is empty and aborted, no text is delivered later, and the model does not generate the full reply

#### Scenario: Message after a stop

- **WHEN** a new message is sent right after a stopped one
- **THEN** it is accepted and its reply contains no text of the stopped reply

#### Scenario: Stop when the reply has just finished

- **WHEN** stop is requested after the last text arrived but before the message settles
- **THEN** the message settles once, with its text marked as aborted

#### Scenario: Stop when idle

- **WHEN** stop is requested and nothing is being generated
- **THEN** nothing happens

### Requirement: Generation errors

The system SHALL report a context-overflow error when the model rejects a message because the conversation exceeds its context window, whether the failure arrives as an error object or as plain text. It SHALL pass every other failure to the caller unchanged.

#### Scenario: Overflow reported as an Error object

- **WHEN** generation rejects with an `Error` whose name or message identifies a context window overflow
- **THEN** the caller receives a context-overflow error with the original as its cause

#### Scenario: Overflow reported as text

- **WHEN** generation rejects with a plain string that identifies a context window overflow, as the WebLLM worker client does
- **THEN** the caller receives a context-overflow error with that string as its cause

#### Scenario: Model after an overflow

- **WHEN** a message was rejected because of a context overflow
- **THEN** the status stays ready, and a message sent after a new chat is processed

#### Scenario: Other failure

- **WHEN** generation rejects for any other cause
- **THEN** the caller receives the original failure

### Requirement: New chat

The system SHALL stop any active generation, wait for it to settle, and then clear the history. The wait SHALL NOT depend on content, knowledge or the model answering.

#### Scenario: New chat during a generation

- **WHEN** a new chat starts while a reply is streaming
- **THEN** the model is interrupted, the reply settles as aborted, and the next message is sent without history

#### Scenario: New chat while content is loading

- **WHEN** a new chat starts while a message waits for content that never arrives
- **THEN** the message settles as aborted and the new chat completes

#### Scenario: New chat when idle

- **WHEN** a new chat starts and nothing is being generated
- **THEN** the history is cleared immediately

### Requirement: Engine destruction

The system SHALL clear the history, set the status to cancelled, end a running message as aborted, unload a loaded model and terminate its worker when the engine is destroyed.

#### Scenario: Destroy a loaded engine

- **WHEN** the engine is destroyed after loading
- **THEN** the model is unloaded, the worker is terminated, and a later start creates a new engine

#### Scenario: Unload fails

- **WHEN** unloading rejects
- **THEN** the failure is logged, the worker is still terminated, and destruction resolves

#### Scenario: Destroyed during retrieval

- **WHEN** the engine is destroyed while a message waits for retrieval
- **THEN** the model is not called and the message result is marked aborted

#### Scenario: Destroyed while a reply is streaming

- **WHEN** the engine is destroyed while a message waits for the next part of its reply
- **THEN** the message settles at once as aborted, its text is not stored in the history, and the status stays cancelled

#### Scenario: Destroy before any start

- **WHEN** the engine is destroyed while the status is idle
- **THEN** the status becomes cancelled
