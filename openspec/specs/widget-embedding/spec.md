# widget-embedding Specification

## Purpose

Describes how the chat widget gets onto a host page: automatic mounting from one module script, registration of the custom element, settings read from the script tag or element attributes, and the element's lifecycle, including explicit destruction.

## Requirements

### Requirement: Automatic mounting

The system SHALL append one widget element to the end of the document body when the entry script runs and the page contains no element with the configured name.

#### Scenario: Page without a widget element

- **WHEN** the entry script runs on a page that has no widget element
- **THEN** the custom element is registered and one instance is appended to the document body

#### Scenario: Document still being parsed

- **WHEN** the entry script runs while the document is still loading
- **THEN** mounting starts once, after the `DOMContentLoaded` event

#### Scenario: Document already parsed

- **WHEN** the entry script runs after the document has been parsed
- **THEN** mounting starts immediately

### Requirement: Configured element name

The system SHALL register and look up the widget under the element name set by `VITE_WIDGET_TAG_NAME`, which defaults to `ai-chat-widget`.

#### Scenario: Default name

- **WHEN** the widget is built without `VITE_WIDGET_TAG_NAME`
- **THEN** the element is registered as `ai-chat-widget`

### Requirement: Repeated script execution

The system SHALL NOT register the element name twice or append a second element when the entry script runs more than once.

#### Scenario: Script loaded twice

- **WHEN** the entry script runs twice on the same page
- **THEN** the element name is registered once and only one element is added automatically

#### Scenario: Name already registered

- **WHEN** the configured element name is already registered before the script runs
- **THEN** the existing registration is kept and the chat code is not loaded for registration

### Requirement: On-demand loading

The system SHALL load the chat interface code dynamically during mounting and SHALL NOT start the model as part of mounting.

#### Scenario: Page load without interaction

- **WHEN** the widget is mounted and the visitor does not open the chat
- **THEN** the interface code has been loaded but model initialization has not been requested

### Requirement: Mount failure reporting

The system SHALL log a mounting failure to the browser console with the prefix `[ai-widget]` and leave the host page without an automatically added widget.

#### Scenario: Chat code cannot be loaded

- **WHEN** loading the chat code fails during mounting
- **THEN** an error is logged to the console and no element is appended

#### Scenario: Invalid build setting

- **WHEN** the script was built with an invalid setting
- **THEN** it fails with an uncaught error without the `[ai-widget]` prefix, and nothing is mounted

### Requirement: Script tag settings

The system SHALL copy settings from the first script tag marked with `data-ai-chat-widget` to the element it creates: `data-content-src` becomes `content-src` and `data-lang` becomes `lang`.

#### Scenario: Marked script with settings

- **WHEN** the marked script has `data-content-src=" /kb.json "` and `data-lang="pl"`
- **THEN** the created element has `content-src` set to `/kb.json` and `lang` set to `pl`

#### Scenario: Blank values

- **WHEN** a setting on the marked script is empty or contains only whitespace
- **THEN** the corresponding attribute is not set

#### Scenario: Unmarked script

- **WHEN** a script has `data-content-src` or `data-lang` but no `data-ai-chat-widget`
- **THEN** its settings are ignored

### Requirement: Pre-created element

The system SHALL use a widget element already present in the page instead of creating one, and SHALL then ignore the settings on the script tag.

#### Scenario: Element placed in the host markup

- **WHEN** the page already contains the widget element and the marked script also has settings
- **THEN** no second element is added and only the element's own attributes apply

#### Scenario: Element that is not detected

- **WHEN** the host's widget element is inside a shadow root or is added after the check made during mounting
- **THEN** it is not detected and the script adds a second element

### Requirement: Content source on connect

The system SHALL request the page-wide content each time the element is connected, using the trimmed `content-src` attribute. Loading and validation belong to the runtime content capability.

#### Scenario: Source given

- **WHEN** an element with `content-src=" /kb.json "` is connected
- **THEN** content is requested from `/kb.json`

#### Scenario: Element in the page before registration

- **WHEN** the script registers the widget while an element with a `content-src` is already in the page
- **THEN** the content is requested twice and the later request wins

#### Scenario: Source missing or blank

- **WHEN** an element without a `content-src` value is connected
- **THEN** the built-in default content is requested for the whole page

#### Scenario: Element moved

- **WHEN** a connected element is moved to another place in the page
- **THEN** the content is requested again

### Requirement: Content source change

The system SHALL request the content again when `content-src` is set, changed or removed on a connected element.

#### Scenario: Attribute changed while connected

- **WHEN** `content-src` changes on a connected element
- **THEN** content is requested from the new source

#### Scenario: Attribute changed while detached

- **WHEN** `content-src` changes on an element that is not in the document
- **THEN** nothing is requested until the element is connected

### Requirement: Removal keeps the model

The system SHALL NOT unload the model when the widget element is removed from the page.

#### Scenario: Host removes the element

- **WHEN** the host page removes the element without calling `destroy()`
- **THEN** the page-wide model is not unloaded

### Requirement: Explicit destruction

The system SHALL expose a `destroy()` method on the element that removes the element and requests disposal of the page-wide model, returning a promise that resolves after a loaded model has been unloaded.

#### Scenario: Host destroys the widget

- **WHEN** the host page calls `destroy()` on a connected element
- **THEN** the element is no longer in the document and unloading of the model is requested once

#### Scenario: Destroyed while the model loads

- **WHEN** the host page calls `destroy()` before the model has finished loading
- **THEN** the promise resolves without waiting for the load, which continues and is released when it finishes

#### Scenario: Unloading fails

- **WHEN** unloading the model fails
- **THEN** the failure is logged and the promise still resolves

### Requirement: Page-wide chat state

The system SHALL share the model, the model's conversation history and the generation state between all widget elements on a page, while each element keeps its own visible messages.

#### Scenario: Element removed and added again

- **WHEN** a widget element is removed and a new one is added
- **THEN** the new one shows only the greeting, while the model still receives the earlier exchanges

#### Scenario: Two elements on one page

- **WHEN** one widget is generating a reply
- **THEN** the other also shows a stop button, cannot send, and can end that reply through Stop, New chat or its own removal

### Requirement: Style isolation

The system SHALL render the widget in a shadow root with its own font and colours, in a fixed layer above the host content at z-index 2147483000.

#### Scenario: Host page with its own styles

- **WHEN** the host page styles general elements such as buttons
- **THEN** those rules do not apply inside the widget, while rules that target the widget element itself can still override its reset
