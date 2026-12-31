# Tasks

Apply after `fix-engine-failure-handling` and `harden-runtime-content-loading`, and before `add-download-consent`. Do the tasks in order: all of them change `src/components/ChatWidget.ce.vue`. Run a single test file with `yarn test <path>`. Confirm that each regression test fails without its fix.

## 1. One conversation per page

- **Covers:** B14, T9; *Greeting*, *New chat*, *Language change* (greeting and error texts), *Cleanup on removal*, *Page-wide chat state*, *Explicit destruction*; design decisions 1-5.
- **Files:** `src/services/conversation.ts` (new), `src/components/ChatWidget.ce.vue`, `src/main.ts`, `src/widget/createWidgetElement.ts` (comments only), `tests/services/conversation.test.ts` (new), `tests/widget/sharedConversation.test.ts` (new), `tests/main.test.ts`, the five files in `tests/components/`.
- **Depends on:** nothing. **Risk:** high, because it moves the state that every component test relies on.
- **Already covered:** the engine is kept on removal (`tests/widget/createWidgetElement.test.ts`), content is not requested again for a moved or re-created element (same file), and the history survives a failure (`tests/components/ChatWidgetRecovery.test.ts`).

- [x] 1.1 Add `src/services/conversation.ts` as in design decision 1. Until task 2, a failure after partial text sets no notice. Verify in `tests/services/conversation.test.ts`, with a mocked engine service and a fresh module per test:
  - text is appended in order;
  - each error name gives its key, and an empty reply gives its key, also when it is marked as shortened;
  - a stopped reply without text is removed, and one with text stays;
  - New chat and `destroyChat()` clear the list at once, and late text, results and errors do not appear;
  - a second New chat does not start while one is running, and a failed one still clears the list;
  - only releasing the last widget calls `abort`.
- [x] 1.2 Use the service in the component: greeting as the first row, translated notices, shared reset flag, announcement from the result of `send`, cleared when the conversation is replaced. Pass `destroyChat` in `src/main.ts`. Change the test setups listed in the design. Verify that all existing component tests pass with unchanged assertions, and add a case to `tests/main.test.ts`: `destroy()` on the mounted element calls `destroyChat` once.
- [x] 1.3 Add `tests/widget/sharedConversation.test.ts` with real custom elements and a controllable engine mock (T9). Verify:
  - a re-created element shows the earlier messages, is closed and has an empty composer;
  - an element replaced or moved in one step does not abort the reply, and later text appears;
  - removing the only element aborts, and removing one of two does not;
  - two elements show the same messages, and Stop and New chat work from the one that did not send;
  - the other element keeps its draft after New chat;
  - only the sending element announces, and no region holds an old reply after New chat or `destroy()`;
  - an English and a Polish element show the greeting and an error in their own language, and a change of `lang` updates both texts.

## 2. Incomplete replies

- **Covers:** B13, T6; *Reply errors*, *Screen reader support*, *Language change* (sign); design decision 6.
- **Files:** `src/services/conversation.ts`, `src/components/ChatWidget.ce.vue`, `src/i18n/messages.ts`, `tests/services/conversation.test.ts`, `tests/components/ChatWidgetFailures.test.ts`, `tests/components/ChatWidgetRecovery.test.ts`.
- **Depends on:** 1. **Risk:** low.
- **Already covered:** stopped before any text (`ChatWidgetFailures.test.ts`, `ChatWidgetRecovery.test.ts`), errors before any text (`ChatWidget.test.ts`, `ChatWidgetFailures.test.ts`), and the engine's result for stopped and shortened replies (`tests/services/aiEngine*.test.ts`).

- [x] 2.1 Add `replyIncomplete` in both languages, set it on a failure after partial text, and show it on its own line. Verify in `ChatWidgetFailures.test.ts`, in both languages: the text stays, the exact sign is shown, the live region holds the text and then the sign, and no technical text appears. Extend the test about a worker that dies after partial text in `ChatWidgetRecovery.test.ts` with the sign, and add that after Retry the sign stays and the next request does not contain the failed exchange.
- [x] 2.2 Add the missing outcomes to `ChatWidgetFailures.test.ts` (T6): stopped after partial text has no sign and clears the live region; a shortened reply ends with " …" and has no sign; an empty reply shows and announces its error.

## 3. Send notice and untested interactions

- **Covers:** B29, T7, T13 except scrolling; *Sending before the model is ready*, *Language change* (notice); design decision 8.
- **Files:** `src/components/ChatWidget.ce.vue`, `src/i18n/messages.ts`, `tests/components/ChatWidgetFailures.test.ts`, `tests/components/ChatWidgetContent.test.ts`, `tests/components/ChatWidget.test.ts`.
- **Depends on:** 1. **Risk:** low.
- **Already covered:** the draft is kept while failed (`ChatWidgetFailures.test.ts`); Shift+Enter (`ChatWidgetContentIntegration.test.ts`); teaser delay, hiding and opening before the delay (`ChatWidget.test.ts`, `tests/services/teaser.test.ts`); language fallback as a function (`tests/i18n/messages.test.ts`).

- [x] 3.1 Replace `sendNotice` with the flag and one computed bar text, add `noticeNotSent`, remove `noticeModelError`, and check the model before the content. Change the test about sending while failed. Verify in `ChatWidgetFailures.test.ts` (T7):
  - the exact bar text for every reason and for `cancelled`, in both languages, with Retry, the kept draft and no call to the engine;
  - the text for `preparing` and `initializing`;
  - a failure after the "still preparing" notice keeps "not sent";
  - the notice is cleared when the model is ready (without sending), on Retry and on New chat;
  - the notice follows a change of `lang`.

  In `ChatWidgetContent.test.ts`, verify that a send attempt with a failed model and unavailable content shows both notices.
- [x] 3.2 Add the missing interaction tests to `ChatWidget.test.ts` (T13): the teaser text opens the chat and hides the teaser; its close button hides it and leaves the chat closed; without the `lang` property the component uses the page's `lang`, then the browser language. Restore the changed page language after each test.

## 4. Scrolling, documentation and final checks

- **Covers:** B15, B26, P3, T13 (scrolling); *Automatic scrolling*; design decision 7; documentation for decisions 1 and 5.
- **Files:** `src/components/ChatWidget.ce.vue`, `src/widget/createWidgetElement.ts`, `tests/components/ChatWidgetScrolling.test.ts` (new), `tests/widget/movedElementScrolling.test.ts` (new), `README.md`, `AGENTS.md`.
- **Depends on:** 1, 2 and 3. **Risk:** medium, because jsdom has no layout.
- **Already covered:** nothing about scrolling.

- [x] 4.1 Replace the deep watcher with the rule from design decision 7. Verify in `ChatWidgetScrolling.test.ts`, with `scrollHeight`, `clientHeight` and `scrollTop` defined on the list:
  - it follows at the end, and stops after the visitor scrolled up by 2, 10 or 24 px, also in several small steps with text between them;
  - it stops when the visitor moved the list up by less than 24 px and text arrives before the `scroll` event, and stays stopped after that event, also when the text added no height;
  - it follows again after scrolling down to 24 px from the end, and not at 25 px;
  - sending while the visitor's step up has not fired its `scroll` event yet goes to the end;
  - moving the open element, with the position reset to 0 by the browser, keeps following or keeps the visitor's position (in `tests/widget/`);
  - it keeps following when the content became shorter or the list higher and its position moved up with it, also when text arrives before the `scroll` event;
  - an incomplete sign added near the end is scrolled into view;
  - sending after scrolling up goes to the end, and an attempt that is not sent does not scroll;
  - after the visitor scrolled to the top and the conversation was replaced, a message sent from another widget (not from this one, whose sending would follow anyway) is followed;
  - text that arrives while the window is closed does not read `scrollHeight`, and opening goes to the end;
  - opening goes to the end also when the visitor had scrolled up before closing;
  - while the visitor has scrolled up, a streamed part does not read `scrollHeight`.
- [x] 4.2 Update `README.md`. In *Embedding*: one conversation per page, kept in memory until New chat, `destroy()` or a reload; what happens on removal and with several widgets; and, clearly visible, that a site that logs users out without a reload must call `destroy()`, on each element if there are several. In *How it works*: the incomplete sign and the "not sent" text. Update the current state and the list of services in `AGENTS.md`. Verify each statement against the spec deltas.
- [x] 4.3 Run `yarn test`, `yarn test:type-check`, `yarn lint`, `yarn build` and `yarn test:e2e`. Verify that all succeed, and that a search for `noticeModelError` and `sendNotice` in `src` and `tests` finds nothing. Report any command that could not be run.
- [ ] 4.4 Check the build in a browser with WebGPU and record browser and version:
  - deleting a draft of several lines, and closing the phone keyboard, during a fast reply does not stop following;
  - scrolling up with wheel, touchpad, touch and arrow keys during a long reply is not pulled back, and returning to the end follows again; do this while a reply streams fast, because the first frames of a smooth scroll are within 24 px;
  - a reply that finishes while the chat is closed is at its end after opening;
  - removing and re-creating the element keeps the messages, and `destroy()` clears them;
  - a crashed GPU process during a reply (`chrome://gpucrash` in Chromium) shows the sign, and a screen reader reads the text and the sign once.

  Report every check that could not be done.
