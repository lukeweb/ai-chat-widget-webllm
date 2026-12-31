# Design

## Context

The engine service is page-wide and owns the status, the running message and the model's history. Each mounted component holds its own visible messages, so the two can disagree.

Facts checked in the code:

| Fact | Evidence |
| --- | --- |
| Messages, the reset counter and the reset flag live in the component | `src/components/ChatWidget.ce.vue:44-48` |
| Errors are stored as translated text, and only when the reply has no text | `src/components/ChatWidget.ce.vue:220-224` |
| Removing any widget aborts the page's running reply | `src/components/ChatWidget.ce.vue:237-240` |
| Every change walks all messages (deep watcher) and scrolls to the end | `src/components/ChatWidget.ce.vue:228-234` |
| The bar shows the advice instead of the send notice in `error` and `cancelled` | `src/components/ChatWidget.ce.vue:287-293` |
| Only one message can run at a time; the flag is set synchronously | `src/services/aiEngine.ts:241-247` |
| Stopped partial text enters the history, a failed exchange does not | `src/services/aiEngine.ts:319-327` |
| New chat waits for the running message to settle, then clears the history | `src/services/aiEngine.ts:345-352` |
| An engine failure keeps the history; destroying the engine clears it | `src/services/aiEngine.ts:97-107`, `:361` |
| Vue unmounts a removed custom element one tick later, and not at all if it is connected again by then | `node_modules/@vue/runtime-dom/dist/runtime-dom.cjs.js:923-940` |
| A new element is mounted synchronously when it is connected | the same file, `:878-908` |
| `destroy()` removes the element and calls a function that `main.ts` passes in and loads on demand | `src/widget/createWidgetElement.ts:36-39`, `src/main.ts:20-22` |

Assumptions:

- A context overflow is reported before the first text, because the library checks the prompt first. If it came later, the reply would get the general incomplete sign.
- 24 px feels right for returning to the end with a wheel, a touchpad, touch and the keyboard. This needs a real browser.
- Reading `scrollHeight` after `v-show` has made the window visible gives the full height although the opening animation still runs, because a transform does not change it.

## Goals / Non-Goals

**Goals**

- What the visitor sees is one conversation, whichever widget shows it.
- One place writes the conversation.
- `src/services/aiEngine.ts` stays unchanged.

**Non-Goals**

- Storage across reloads, a retry button for replies, or a conversation per widget.
- Telling the visitor which old messages the model no longer receives (`tune-context-budget`).
- Moving focus, permanent live regions, and reacting to the page's `lang` (`improve-chat-accessibility`).

## Decisions

### 1. The conversation lives in a new service and only that service writes it

`src/services/conversation.ts` sits between the component and the engine service:

| Export | Purpose |
| --- | --- |
| `messages` | Read-only reactive list, without the greeting |
| `isResetting` | True while New chat waits for the engine |
| `send(text)` | Adds both messages, streams into the reply and settles it. Returns the reply to announce, or `null` when it was stopped or discarded |
| `newChat()` | Clears the list at once, then calls `startNewChat()` |
| `destroyChat()` | Clears the list, then calls `destroyEngine()` |
| `attachWidget()` | Counts a mounted widget and returns the function that releases it |

`main.ts` passes `destroyChat` as the element's `destroyEngine` dependency, still loaded on demand. The dependency keeps its name, so for the conversation `createWidgetElement.ts` changes only in its comments. Decision 7 adds an event there.

Clearing replaces the array. A `send` started earlier still writes to the old array, which nobody shows, so late text, results and errors need no checks. At the end, `send` compares the arrays and returns `null` if its own was discarded.

```ts
export interface Message {
  role: "user" | "assistant";
  text: string;
  /** Shown below the text, or instead of it when there is none. */
  notice?: MessageKey;
}

export const send = async (text: string): Promise<Message | null> => {
  const conversation = mutableMessages.value;
  conversation.push({ role: "user", text }, { role: "assistant", text: "" });
  // Taken from the reactive array: changing the plain object would not update the widgets.
  const reply = conversation[conversation.length - 1]!;
  try {
    const result = await sendMessage(text, (token) => {
      reply.text += token;
    });
    if (result.aborted) {
      if (!reply.text) conversation.splice(conversation.indexOf(reply), 1);
      return null;
    }
    if (!reply.text) reply.notice = "errorEmptyResponse";
    else if (result.truncated) reply.text += " …";
  } catch (error) {
    reply.notice = reply.text ? "replyIncomplete" : errorKey(error);
  }
  return mutableMessages.value === conversation ? reply : null;
};
```

`errorKey` is today's `sendErrorText` without the translation. The component keeps the checks before sending: empty text, running reply, reset, model and content. They cannot race, because the engine sets its flag synchronously.

*Alternatives:*

- **Put the messages into `aiEngine.ts`.** Rejected: the file already owns the worker, status and history. Every component test replaces it with a mock and would have to imitate the conversation.
- **Derive the messages from the model's history.** Rejected: the history has no failed or empty replies and drops old exchanges.
- **Clear the list by watching for the status `cancelled`.** Rejected: an explicit call is easier to follow and test.

### 2. A reply stops when the last widget leaves

Each component calls `attachWidget()` in its setup and releases it before unmounting. When the count reaches zero, the service calls `abort()`.

| Situation during a reply | Result |
| --- | --- |
| Widget moved in one step | Not unmounted: the reply, open state and draft stay |
| Widget replaced in one step | The new one is counted before the old one is released: the reply continues |
| Widget removed, a new one added later | The reply stops; the new widget shows the partial text |
| Widget removed, another one remains | The reply continues there, whichever widget started it |
| Stop or New chat in any widget | Ends the reply for all |

Without a widget nobody could stop the reply, and it would keep using the visitor's GPU. The partial text is stored in the history like any stopped reply, so the visible chat and the model agree.

*Alternatives:* always stop, as today, which lets one widget end another's reply; or never stop, which leaves work nobody can see or end.

### 3. What is shared and what is not

| Shared by the page | Kept by each widget |
| --- | --- |
| Messages, their notices, the reset flag | Open state, draft, "not sent" notice |
| Generation flag, model status, content status | Announcements, focus, scroll position, teaser |

**Announcements.** The widget that sent the message announces "typing" and the outcome that `send` returns. Two regions with the same text would be read twice. If that widget is removed, the reply is shown elsewhere but not announced; passing the role on is not worth the extra state.

A synchronous watcher on the identity of `messages` clears the announcement in every widget when the conversation is replaced. Without it, a widget that stays on the page after `destroy()` would still hold the last reply.

**New chat** clears the draft and the "not sent" notice only in the widget where it was activated, and does so at once.

### 4. Texts are translated when shown

The greeting is not part of the conversation. Each widget renders it as the first row in its own language. Errors and the incomplete sign are stored as message keys and translated in the template. The "not sent" notice becomes a flag.

Widgets with a different `lang`, or a re-created widget in another language, therefore show their own texts around the same conversation. The visitor's and the model's texts are never translated. An announcement is made once, in the language at that moment.

This solves the part of B27 about the greeting and notices. `improve-chat-accessibility` keeps the part about the page's `lang`.

*Alternative:* store the text of the widget that sent the message. Rejected: a Polish widget would show English errors.

### 5. Life of the messages

| Event | Visible messages | Model's history |
| --- | --- | --- |
| New chat | Cleared in all widgets | Cleared |
| `destroy()` | Cleared, also in widgets that stay | Cleared |
| Engine failure, then Retry | Stay | Completed exchanges stay; the failed one was never stored |
| History limit reached | Stay | Oldest exchanges dropped |
| Page reload | Gone | Gone |

Dropped exchanges stay visible because the limit protects the model, not the reader. No marker is added.

The drafts of other widgets are not part of the conversation and stay after `destroy()`. The README tells hosts with several widgets to call it on each of them when a user logs out.

### 6. The incomplete sign

A failed reply that has text gets the notice `replyIncomplete`. It is shown on its own line below the text, in the red of the recovery bar (`#b91c1c`). The meaning is in the words, not only in the colour.

| Ending | Stored as | Shown | Announced |
| --- | --- | --- | --- |
| Complete | text | text | text |
| Stopped, with text | text | text, no sign | region cleared |
| Stopped, no text | removed | nothing | region cleared |
| Shortened | text ending in " …" | text and ellipsis | the same |
| Empty | notice only | error text | error text |
| Failed, no text | notice only | error text | error text |
| Failed, with text | text and notice | text, then the sign | text, then the sign |

Stop has no sign because the visitor caused it. A shortened reply is not an error and keeps the ellipsis. The sign gives no advice: an engine failure already shows advice and Retry in the bar.

The typing indicator is shown for a reply with neither text nor notice, so it no longer depends on the generation flag. The bubble preserves white space, so the template must not add any around the text.

### 7. Following the reply

A plain variable `following` starts as true.

- One function updates it from the list's position. It remembers the last position and the last `scrollHeight` it saw (`lastTop`, `lastHeight`), and with `distance = scrollHeight - scrollTop - clientHeight`:
  - `scrollTop < lastTop`, `scrollTop < lastHeight - clientHeight - 1` and `distance > 1`: false, the visitor scrolled up;
  - otherwise, `distance <= 1`, or `scrollTop > lastTop` and `distance <= 24`: true, the list is at its end or the visitor returned;
  - otherwise unchanged. A second event at the same position must not turn following on again.
- The list's `scroll` event calls it. Scrolling to the end stores the position that the list really took and its height.
- Sending an accepted message sets it to true in the sending widget; an attempt that is not sent changes nothing.
- Replacing the conversation sets it to true in every widget, in the watcher on the identity of `messages` from decision 3. A list that was at its very top fires no scroll event when it becomes short.
- Opening sets it to true and scrolls to the end after the window has become visible, before the composer gets focus.
- A watcher on the number of messages and on the text and notice of the last one runs after rendering, if the window is open and `following` is true. It first calls the same function, because the visitor may have moved the list before the `scroll` event arrives, and scrolls to the end only if `following` is still true.
- Where sending or replacing the conversation sets it to true, `lastTop` becomes 0, so that the earlier position does not count as scrolling up.

The distance alone is not enough. Browsers scroll smoothly for a key press, and a touchpad or a finger moves the list a few pixels per frame. Each of these steps stays within 24 px, so at 20 to 30 parts per second or more every step was undone. This was measured in Chromium 156 with a scripted reply. The direction makes the visitor's intention clear at once.

The browser also moves the position up when the content becomes shorter or the list itself higher, for example when a draft of several lines is deleted. The list is then at its end (`distance` at most 1), or, if new text arrived before the check, at the end of the earlier content (`lastHeight - clientHeight`). Neither counts as scrolling up. 1 px covers rounding, so a drag of 1 px between two parts is still undone. 24 px is about one line of text (21 px) and is used only for returning to the end.

**Moved element.** A browser sets the position of a list to 0 when its element is taken out and inserted again, which would look like scrolling to the top. A `scroll` event that was already waiting then reports 0 as well. Only the element knows that it was moved, so `connectedCallback` in `createWidgetElement.ts` dispatches the event `reconnected` on the shadow root, which the host page does not see. The component listens on its root node while it is mounted and corrects the position at once if the window is open: to the end if `following` is true, else to `lastTop`. The first connection has no listener yet or a closed window, so it does nothing.

**Work per streamed part.** The scroll logic looks at one message instead of all. The layout is read only if the list follows, and not at all if the visitor has scrolled up or the window is closed. Vue still compares the rows when it renders; that is cheap next to generating a token. Batching per frame is left out: Vue already joins changes within a tick, and a local model produces fewer parts per second than the screen has frames.

**Hidden window.** `v-show` sets `display: none`, so all sizes are zero and scrolling has no effect. The watcher skips a closed window, and opening corrects the position. A `scroll` event caused by hiding can only set `following` to true, which opening does anyway.

### 8. One bar text for "not sent" and advice

The string `sendNotice` becomes the flag `notSent`. One computed text fills the bar, and the bar is shown when that text is not empty:

| Model state | Without `notSent` | With `notSent` |
| --- | --- | --- |
| `idle`, `preparing`, `initializing` | no bar | `noticeModelPreparing` |
| `error` | advice for the reason | `noticeNotSent` + advice for the reason |
| `cancelled` | `barCancelled` | `noticeNotSent` + `barCancelled` |
| `ready` | no bar | the flag is cleared |

The parts are joined with a space in one element, so they wrap as one text. Retry stays as it is.

The flag is set by a send attempt while the model is not ready. It is cleared when the model becomes ready, on Retry and on New chat in the same widget. It stays when loading turns into a failure, because the message is still unsent.

The model check moves before the content check in the component's `send`, so the notice also appears when the content is unavailable. The content notice is shown independently, as today.

New texts:

| Key | English | Polish |
| --- | --- | --- |
| `noticeNotSent` | Your message has not been sent. | Twoja wiadomość nie została wysłana. |
| `replyIncomplete` | This reply is incomplete because an error occurred. | Ta odpowiedź jest niepełna, ponieważ wystąpił błąd. |

The key `noticeModelError` is removed; its text was never visible.

Resulting bar after a send attempt:

| State | English | Polish |
| --- | --- | --- |
| `unsupported` | Your message has not been sent. Your browser or device cannot run the assistant. Update your browser, or try another browser or device. | Twoja wiadomość nie została wysłana. Ta przeglądarka lub to urządzenie nie obsługuje asystenta. Zaktualizuj przeglądarkę albo użyj innej przeglądarki lub innego urządzenia. |
| `network` | Your message has not been sent. The model could not be downloaded. Check your internet connection, then retry. | Twoja wiadomość nie została wysłana. Nie udało się pobrać modelu. Sprawdź połączenie z internetem i spróbuj ponownie. |
| `storage` | Your message has not been sent. The browser does not have enough space to store the model. Free up disk space or leave private browsing, then retry. | Twoja wiadomość nie została wysłana. Przeglądarka nie ma miejsca na zapisanie modelu. Zwolnij miejsce na dysku lub wyjdź z trybu prywatnego i spróbuj ponownie. |
| `gpu` | Your message has not been sent. The graphics processor stopped responding or ran out of memory. Close other tabs and apps, then retry. | Twoja wiadomość nie została wysłana. Układ graficzny przestał odpowiadać lub zabrakło mu pamięci. Zamknij inne karty i aplikacje, a potem spróbuj ponownie. |
| `unknown` | Your message has not been sent. The assistant could not start or stopped working. Retry, and if that does not help, reload the page. | Twoja wiadomość nie została wysłana. Asystent nie uruchomił się lub przestał działać. Spróbuj ponownie, a jeśli to nie pomoże, odśwież stronę. |
| `cancelled` | Your message has not been sent. Model loading was interrupted. | Twoja wiadomość nie została wysłana. Wczytywanie modelu zostało przerwane. |

## Existing tests that change

| File | Test | Change |
| --- | --- | --- |
| `tests/components/ChatWidgetFailures.test.ts` | "[Sending while failed / keeps draft and reason advice] does not send and retains GPU guidance" | Asserts the old behaviour: it must now expect "has not been sent" together with the advice |
| `tests/components/ChatWidgetRecovery.test.ts` | "[Reply failure / worker dies after partial text] keeps partial text and shows recovery advice" | Still passes; extended to expect the incomplete sign |
| `tests/components/ChatWidget.test.ts` | "does not dispose the shared engine when the element is removed, but aborts generation" | Still passes; renamed to say that the last widget was removed |

The conversation now outlives a mounted component, so the setup of these files changes, but not their assertions:

- `ChatWidget.test.ts`, `ChatWidgetFailures.test.ts`, `ChatWidgetContent.test.ts` and `ChatWidgetContentIntegration.test.ts`: after unmounting in `afterEach`, reset the engine mock with `startNewChat.mockReset().mockResolvedValue(undefined)` and then await `newChat()`. The reset is needed because one test leaves a mock that never settles, which would keep `isResetting` true for the tests after it.
- `ChatWidgetRecovery.test.ts`: call `destroyChat()` instead of `engine.destroyEngine()` in `beforeEach` and `afterEach`.

The engine service tests do not change.

## Updates needed in `add-download-consent`

That change is approved but not built. After this one is built, update:

1. **`specs/chat-ui/spec.md`, *Sending before the model is ready*:** it copies the old requirement. Copy the version from this change, then add its scenarios "Agreement not given yet" and "Question appears or is answered" again.
2. **`design.md`, decision 6, "Sending":** the notice is now the flag `notSent` and one computed bar text. `consent` needs its own branch there that shows `noticeConsent`; otherwise the bar says that the model is still preparing.
3. **`design.md`, decision 6, and task 4.2:** the watcher that clears the notice when the model is ready must also clear it when the status enters or leaves `consent`.
4. **`design.md`, decision 7, and task 4.3:** the live region is now also cleared whenever the conversation is replaced. The question must be announced again, or kept, when New chat is used while it is shown. Clearing on closing must apply only to the question, not to an announced reply.
5. **`design.md`, decision 8:** align the Polish `noticeConsent` with `noticeNotSent` ("Twoja wiadomość nie została wysłana."). The key `noticeModelError` no longer exists.
6. **`design.md`, decision 2:** add that `destroy()` also clears the conversation while the agreement stays.
7. **`design.md`, *Context*:** the line numbers of the component are outdated.
8. **`tasks.md`, task 4.4:** add `acceptDownload` to the engine mocks in the new test files `tests/components/ChatWidgetScrolling.test.ts`, `tests/widget/sharedConversation.test.ts` and `tests/widget/movedElementScrolling.test.ts` too. New component tests must reset the conversation after each test.
9. **`tasks.md` introduction, and *Order* in `proposal.md`:** add `fix-chat-reply-states` to the changes applied before it.

Its `model-engine` and `configuration-and-build` deltas are not affected.

## Risks / Trade-offs

- **The next user of a shared page sees the earlier conversation if the host does not call `destroy()`** → documented prominently in the README.
- **Widening the window during a reply may stop following** if the text becomes shorter and a new line arrives before the next check → position and height alone cannot tell this from scrolling up; it needs both within one frame, and scrolling down follows again.
- **The End key, or one flick of the wheel during a very fast reply, may stop short of the end** → the browser scrolls to where the end was when the key was pressed, and the list has grown since. Scrolling further, sending or reopening follows again. The earlier rule behaves the same.
- **The list can end slightly above the newest line when the bar appears without a new message** → the next change or opening corrects it; the same happens today.
- **The visible list has no size limit** → it holds only text and ends with the page.
- **State leaks between component tests** → every file resets the conversation, and the new service tests load the module fresh.
- **jsdom has no layout** → scrolling tests set the sizes by hand; real scrolling is checked manually.

## Open Questions

1. Should a reply stop when the last widget is removed? Recommendation: yes, as designed. Otherwise the count is dropped and the reply finishes in the background.
2. Should `destroy()` also clear drafts in other widgets? Recommendation: no; hosts with several widgets call it on each.
3. Can someone run the manual checks on a device with WebGPU? If not, scrolling and screen reader output are reported as not checked.
