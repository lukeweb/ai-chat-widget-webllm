# Spec Delta

## MODIFIED Requirements

### Requirement: Model loading in a worker

The system SHALL load the WebLLM library on demand and create the model configured by `VITE_MODEL_ID` in a dedicated Web Worker, both when the widget files are served from the page's origin and when they are served from another origin with CORS headers.

#### Scenario: Start with an available adapter

- **WHEN** initialization starts and an adapter is available
- **THEN** one worker is created and WebLLM is asked to load the configured model in it

#### Scenario: Widget files on another origin

- **WHEN** initialization starts on a page whose origin differs from the origin of the widget files, and those files are served with CORS headers
- **THEN** the worker starts without a security error and begins to load the configured model

#### Scenario: Widget files on the page's origin

- **WHEN** initialization starts on a page that shares its origin with the widget files and whose policy allows workers only from that origin
- **THEN** the worker is loaded directly from its file and starts without a policy violation
