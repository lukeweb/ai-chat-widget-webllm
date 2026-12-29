# model-engine Specification

## Purpose

Runs one page-wide language model in a Web Worker through WebLLM and WebGPU. It exposes the model status, streams replies, keeps a bounded conversation history, and handles stop, new chat and destroy.

## Requirements

### Requirement: Observable model status

The system SHALL expose a read-only reactive model status that is one of idle, preparing (with a progress fraction), initializing, ready, error (with a message) or cancelled.

#### Scenario: Before the first start

- **WHEN** the engine service has loaded and nobody has started the model
- **THEN** the status is idle

#### Scenario: Successful start

- **WHEN** initialization completes
- **THEN** the status is ready

### Requirement: WebGPU check before loading

The system SHALL request a WebGPU adapter before it creates a worker, and fail initialization when no adapter is available.

#### Scenario: No adapter

- **WHEN** the browser has no WebGPU API, the adapter request returns nothing, or the request fails
- **THEN** initialization rejects, the status is error with a message that WebGPU is unavailable, and no worker is created

#### Scenario: Adapter without optional features

- **WHEN** an adapter exists but lacks a feature the model may need, such as 16-bit shader floats
- **THEN** the check passes and loading starts

### Requirement: Model loading in a worker

The system SHALL load the WebLLM library on demand and create the model configured by `VITE_MODEL_ID` in a dedicated Web Worker.

#### Scenario: Start with an available adapter

- **WHEN** initialization starts and an adapter is available
- **THEN** one worker is created and WebLLM is asked to load the configured model in it

### Requirement: Progress reporting

The system SHALL report the preparing status only for progress texts that start with "Fetching param cache", and the initializing status for all other progress.

#### Scenario: Weights are downloading

- **WHEN** WebLLM reports "Fetching param cache" with progress 0.37
- **THEN** the status is preparing with progress 0.37

#### Scenario: Loading from cache or compiling shaders

- **WHEN** WebLLM reports progress with any other text
- **THEN** the status is initializing without a percentage

### Requirement: Shared initialization

The system SHALL share one initialization between concurrent start calls and do nothing when the model is already ready.

#### Scenario: Two concurrent starts

- **WHEN** start is called twice before loading finishes
- **THEN** one engine is created and both calls settle with the same outcome

#### Scenario: Start when ready

- **WHEN** start is called while the status is ready
- **THEN** the call resolves without creating another engine

### Requirement: Initialization failure and retry

The system SHALL set the error status, log the failure to the console, terminate the worker and allow a new attempt when initialization fails.

#### Scenario: Load fails, then succeeds

- **WHEN** the first load rejects and start is called again
- **THEN** the first call rejects with the status error and its message, and the second call creates a new worker and can reach ready

#### Scenario: Worker script never answers

- **WHEN** the worker is created but its script fails to load, so it never replies
- **THEN** initialization does not settle, the status stays initializing, and no error status is set

### Requirement: Cancellation during initialization

The system SHALL set the status to cancelled when the engine is destroyed during initialization, and ignore later progress from that attempt.

#### Scenario: Destroyed during the adapter check

- **WHEN** the engine is destroyed before the adapter request resolves
- **THEN** the pending start rejects, no worker is created, and the status stays cancelled

#### Scenario: Destroyed while the model loads

- **WHEN** the engine is destroyed while WebLLM is still loading
- **THEN** the worker keeps loading; when loading completes the new engine is unloaded, its worker is terminated, the pending start rejects, and the status stays cancelled

### Requirement: Message preconditions

The system SHALL reject a message when the engine is not initialized, when another generation is active, or when the text exceeds `VITE_MAX_INPUT_CHARS` (default 1000).

#### Scenario: Engine not initialized

- **WHEN** a message is sent before the engine exists
- **THEN** it is rejected without retrieval or generation

#### Scenario: Concurrent message

- **WHEN** a second message is sent during a generation
- **THEN** the second message is rejected and the first continues

#### Scenario: Length limit

- **WHEN** a message has 1001 characters with the default limit
- **THEN** it is rejected with an input-too-long error before retrieval, while a message of exactly 1000 characters is accepted

### Requirement: Prompt composition

The system SHALL wait for pending runtime content, retrieve knowledge for the message and the previous user message, and send the system prompt, the history and the new message to the model.

#### Scenario: Follow-up message

- **WHEN** a message is sent after an earlier exchange
- **THEN** the request holds the system prompt, the earlier exchange as plain text, and the new question together with its retrieved knowledge

#### Scenario: Retrieval fails

- **WHEN** retrieval rejects
- **THEN** the message is rejected, the model is not called, and a later message can be sent

### Requirement: Streamed reply

The system SHALL pass each piece of reply text to the caller as it arrives and return the full text at the end.

#### Scenario: Reply in two chunks

- **WHEN** the model streams "Hello" and " there"
- **THEN** the caller receives both pieces in order and the final text is "Hello there"

### Requirement: Reply length limit

The system SHALL limit each reply to `VITE_MAX_OUTPUT_TOKENS` (default 512) and mark a reply as truncated when the model stops because of length.

#### Scenario: Reply cut by length

- **WHEN** the stream ends with the finish reason "length"
- **THEN** the result is marked as truncated

### Requirement: Generation state

The system SHALL expose a read-only reactive flag that is true from the acceptance of a message until it settles.

#### Scenario: Flag during a message

- **WHEN** a message is being processed and then finishes or fails
- **THEN** the flag is true during processing and false afterwards

### Requirement: Stopping a reply

The system SHALL ask the model to interrupt when stop is requested during a generation, and return the text received so far marked as aborted.

#### Scenario: Stop before the model is called

- **WHEN** stop is requested while content or knowledge is still being fetched
- **THEN** once that wait ends, the model is not called and the result is empty and aborted

#### Scenario: Stop during streaming

- **WHEN** stop is requested after some text has arrived
- **THEN** the model is interrupted, the result is marked aborted, and any partial text is stored in the history

#### Scenario: Stop just before the first chunk

- **WHEN** the interrupt reaches the worker after the request is registered but before its first chunk is requested
- **THEN** the library clears the interrupt and the reply continues to be generated and delivered

#### Scenario: Stop when idle

- **WHEN** stop is requested and nothing is being generated
- **THEN** nothing happens

### Requirement: Conversation history

The system SHALL keep completed exchanges in page-wide memory as the plain user text and the reply text, and skip exchanges with an empty reply.

#### Scenario: Empty reply

- **WHEN** the model returns no text
- **THEN** neither the question nor the reply is stored

#### Scenario: Generation error after partial text

- **WHEN** the stream fails without a stop request
- **THEN** the error is passed to the caller and the partial exchange is not stored

### Requirement: History limits

The system SHALL drop the oldest user and assistant pairs while the history exceeds `VITE_MAX_HISTORY_MESSAGES` (default 12) or `VITE_MAX_HISTORY_CHARS` (default 6000).

#### Scenario: Message limit exceeded

- **WHEN** the limit is 4 messages and a third exchange completes
- **THEN** the oldest exchange is removed as a whole pair

#### Scenario: Character limit exceeded

- **WHEN** two exchanges together exceed the character budget
- **THEN** the oldest exchange is removed

#### Scenario: Limit smaller than one exchange

- **WHEN** the message limit is 1, or a single exchange exceeds the character budget
- **THEN** that exchange is removed too and no history remains

### Requirement: Generation errors

The system SHALL convert an `Error` object that describes a context window overflow into a context-overflow error, and pass every other failure to the caller unchanged.

#### Scenario: Overflow reported as an Error object

- **WHEN** generation rejects with an `Error` whose name or message identifies a context window overflow
- **THEN** the caller receives a context-overflow error with the original as its cause

#### Scenario: Overflow reported as text

- **WHEN** generation rejects with a plain string, as the WebLLM worker client does
- **THEN** the caller receives that string unchanged

### Requirement: New chat

The system SHALL stop any active generation, wait for it to settle, and then clear the history.

#### Scenario: New chat during a generation

- **WHEN** a new chat starts while a reply is streaming
- **THEN** the model is interrupted, the operation waits for the reply to settle, and the next message is sent without history

#### Scenario: New chat when idle

- **WHEN** a new chat starts and nothing is being generated
- **THEN** the history is cleared immediately

### Requirement: Engine destruction

The system SHALL clear the history, set the status to cancelled, unload a loaded model and terminate its worker when the engine is destroyed.

#### Scenario: Destroy a loaded engine

- **WHEN** the engine is destroyed after loading
- **THEN** the model is unloaded, the worker is terminated, and a later start creates a new engine

#### Scenario: Unload fails

- **WHEN** unloading rejects
- **THEN** the failure is logged, the worker is still terminated, and destruction resolves

#### Scenario: Destroyed during retrieval

- **WHEN** the engine is destroyed while a message waits for retrieval
- **THEN** the model is not called and the message result is marked aborted

#### Scenario: Destroy before any start

- **WHEN** the engine is destroyed while the status is idle
- **THEN** the status becomes cancelled
