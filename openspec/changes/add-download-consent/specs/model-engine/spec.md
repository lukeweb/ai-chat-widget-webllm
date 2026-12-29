# Spec Delta

## ADDED Requirements

### Requirement: Agreement before the download

The system SHALL NOT load the WebLLM library, create a worker or contact a model host until the visitor has agreed or the browser already holds the complete model. An agreement SHALL apply to the whole page until the page is left, and SHALL NOT be stored.

#### Scenario: Start without agreement

- **WHEN** start is called on a suitable device, the visitor has not agreed and the browser does not hold the complete model
- **THEN** the start resolves, the status is waiting for agreement, and nothing has been requested from a model host

#### Scenario: Visitor agrees

- **WHEN** the visitor agrees while the status is waiting for agreement
- **THEN** loading starts once, and the browser is asked to keep the site's storage persistently

#### Scenario: Persistent storage refused

- **WHEN** the browser refuses, does not answer or does not support the request for persistent storage
- **THEN** loading continues unaffected

#### Scenario: Start again after agreement

- **WHEN** start is called after a failed load or a destroyed engine, and the visitor had agreed on the same page
- **THEN** loading starts without a new question

#### Scenario: Destroyed before an answer

- **WHEN** the engine is destroyed while it waits for agreement
- **THEN** the status is cancelled, and a later start waits for agreement again

### Requirement: Stored model detection

The system SHALL treat the model as stored only when the browser cache holds the weight index of the configured model and every weight file it lists. It SHALL check this without loading the WebLLM library and without a network request.

#### Scenario: Complete model stored

- **WHEN** start is called without agreement and all weight files of the configured model are stored
- **THEN** loading starts without waiting for agreement

#### Scenario: Incomplete download

- **WHEN** at least one weight file is missing
- **THEN** the status is waiting for agreement

#### Scenario: Another model stored

- **WHEN** only the files of a different model are stored
- **THEN** the status is waiting for agreement

#### Scenario: Cache cannot be read

- **WHEN** the browser cache is unavailable, refuses access or has unexpected content
- **THEN** the status is waiting for agreement and no error is reported

### Requirement: Storage check before asking

The system SHALL compare the free space reported by the browser with the size in `VITE_MODEL_SIZE_HINT` before it waits for agreement, and mark the status when the space is smaller. This SHALL NOT prevent loading.

#### Scenario: Too little space

- **WHEN** the size label is `~1 GB` and the browser reports 300 MB of free space
- **THEN** the status is waiting for agreement and marked as low on storage, and agreeing still starts loading

#### Scenario: Enough space

- **WHEN** the browser reports more free space than the size in the label
- **THEN** the status is waiting for agreement without that mark

#### Scenario: Unknown size or space

- **WHEN** the label contains no size in MB or GB, or the browser does not report its free space
- **THEN** the status is waiting for agreement without that mark

## MODIFIED Requirements

### Requirement: Observable model status

The system SHALL expose a read-only reactive model status that is one of idle, waiting for agreement (with a low-storage mark), preparing (with a progress fraction), initializing, ready, error (with a message and a reason) or cancelled.

#### Scenario: Before the first start

- **WHEN** the engine service has loaded and nobody has started the model
- **THEN** the status is idle

#### Scenario: Checks running

- **WHEN** start was called and the device, stored model or storage is being checked
- **THEN** the status is initializing

#### Scenario: Successful start

- **WHEN** initialization completes
- **THEN** the status is ready

#### Scenario: Failed start

- **WHEN** initialization fails
- **THEN** the status is error and holds the technical message and one failure reason

### Requirement: WebGPU check before loading

The system SHALL check for a WebGPU adapter, and for 16-bit shader support when the name of the configured model shows 16-bit weights (such as `q4f16`), before it asks for agreement or creates a worker. It SHALL fail initialization with the reason unsupported when either is missing.

#### Scenario: No adapter

- **WHEN** the browser has no WebGPU API, the adapter request returns nothing, or the request fails
- **THEN** initialization rejects, the status is error with a message that WebGPU is unavailable, and no worker is created

#### Scenario: Adapter without optional features

- **WHEN** an adapter lacks 16-bit shader floats and the configured model does not need them, such as a `q4f32` model
- **THEN** the check passes

#### Scenario: Required 16-bit shaders missing

- **WHEN** an adapter lacks 16-bit shader floats and the configured model needs them, such as the default model
- **THEN** initialization rejects with the reason unsupported, the visitor is not asked, and no worker is created

#### Scenario: Check repeated

- **WHEN** start is called again after such a failure and the device now passes, but the visitor has not agreed
- **THEN** the status is waiting for agreement and no download starts, unless the model is already stored

### Requirement: Model loading in a worker

The system SHALL load the WebLLM library on demand and create the model configured by `VITE_MODEL_ID` in a dedicated Web Worker, both when the widget files are served from the page's origin and when they are served from another origin with CORS headers.

#### Scenario: Start with an available adapter

- **WHEN** initialization starts on a suitable device, and the visitor has agreed or the model is already stored
- **THEN** one worker is created and WebLLM is asked to load the configured model in it

#### Scenario: Widget files on another origin

- **WHEN** loading starts on a page whose origin differs from the origin of the widget files, and those files are served with CORS headers
- **THEN** the worker starts without a security error and begins to load the configured model

#### Scenario: Widget files on the page's origin

- **WHEN** loading starts on a page that shares its origin with the widget files and whose policy allows workers only from that origin
- **THEN** the worker is loaded directly from its file and starts without a policy violation

### Requirement: Shared initialization

The system SHALL share one start, including its checks, between concurrent start calls. It SHALL do nothing when the model is already ready or already waits for an answer.

#### Scenario: Two concurrent starts

- **WHEN** start is called twice before the first call has settled
- **THEN** the checks run once, at most one engine is created, and both calls settle with the same outcome

#### Scenario: Restart while old checks are running

- **WHEN** the engine is destroyed during the checks, start is called again, and the old checks finish afterwards
- **THEN** the old start rejects as cancelled, creates no worker and does not change the status of the new start

#### Scenario: Start when ready

- **WHEN** start is called while the status is ready
- **THEN** the call resolves without creating another engine

#### Scenario: Start while waiting for agreement

- **WHEN** start is called while the status is waiting for agreement and the visitor has not agreed
- **THEN** the call resolves, the status does not change and no download starts
