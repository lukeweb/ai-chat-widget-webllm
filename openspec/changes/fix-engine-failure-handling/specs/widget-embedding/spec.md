# Spec Delta

## MODIFIED Requirements

### Requirement: Explicit destruction

The system SHALL expose a `destroy()` method on the element that removes the element and requests disposal of the page-wide model, returning a promise that resolves after a loaded model has been unloaded.

#### Scenario: Host destroys the widget

- **WHEN** the host page calls `destroy()` on a connected element
- **THEN** the element is no longer in the document and unloading of the model is requested once

#### Scenario: Destroyed while the model loads

- **WHEN** the host page calls `destroy()` before the model has finished loading
- **THEN** the load and its downloads stop, and the promise resolves without waiting for the load to finish

#### Scenario: Unloading fails

- **WHEN** unloading the model fails
- **THEN** the failure is logged and the promise still resolves
