<script setup lang="ts">
import { computed, ref, watch, nextTick, onMounted, onBeforeUnmount } from "vue";
import {
  MAX_INPUT_CHARS,
  MODEL_SIZE_HINT,
  TEASER_DELAY_MS,
  TEASER_VISIBLE_MS,
} from "@/config/appConfig";
import { startEngine, isGenerating, modelStatus, abort } from "@/services/aiEngine";
import { contentStatus, retryContent } from "@/services/content";
import {
  attachWidget,
  isResetting,
  messages,
  newChat as resetConversation,
  send as sendToConversation,
} from "@/services/conversation";
import type { Message } from "@/services/conversation";
import { createTeaserScheduler } from "@/services/teaser";
import { createTranslator, resolveLocale } from "@/i18n/messages";
import type { MessageKey } from "@/i18n/messages";
import type { FailureReason } from "@/services/engineErrors";

const props = defineProps<{ lang?: string }>();

const open = ref(false);
const teaser = ref(false);
const input = ref("");
const listEl = ref<HTMLElement | null>(null);
const inputEl = ref<HTMLTextAreaElement | null>(null);
const launcherEl = ref<HTMLButtonElement | null>(null);
const announcement = ref("");

// About one line of text (21 px). It is used only for returning to the end: a smaller step up is
// the visitor scrolling, and the direction tells it apart from the list changing its size.
const FOLLOW_DISTANCE_PX = 24;
// Plain variables: they are read only by the scroll logic, never by the template. The last position
// and height are what the list had when `following` was last updated.
let following = true;
let lastTop = 0;
let lastHeight = 0;

const locale = computed(() =>
  resolveLocale({
    elementLang: props.lang,
    htmlLang: document.documentElement.lang,
    navigatorLanguage: navigator.language,
  })
);
const t = computed(() => createTranslator(locale.value));

// A notice replaces an empty text; after some text it is the sign, shown apart from the text.
const messageText = (message: Message): string =>
  message.notice && !message.text ? t.value(message.notice) : message.text;
const messageSign = (message: Message): string =>
  message.notice && message.text ? t.value(message.notice) : "";

const releaseWidget = attachWidget();

const teaserScheduler = createTeaserScheduler({
  delayMs: TEASER_DELAY_MS,
  visibleMs: TEASER_VISIBLE_MS,
  setVisible: (visible) => {
    teaser.value = visible;
  },
  canShow: () => !open.value,
});

const BAR_ERROR_KEYS: Record<FailureReason, MessageKey> = {
  unsupported: "barErrorUnsupported",
  network: "barErrorNetwork",
  storage: "barErrorStorage",
  gpu: "barErrorGpu",
  unknown: "barErrorUnknown",
};

const modelStatusLabel = computed(() => {
  switch (modelStatus.value.state) {
    case "idle":
      return t.value("statusIdle", { size: MODEL_SIZE_HINT });
    case "preparing":
      return t.value("statusPreparing", {
        percent: Math.floor(modelStatus.value.progress * 100),
      });
    case "initializing":
      return t.value("statusInitializing");
    case "ready":
      return t.value("statusReady");
    case "error":
      return t.value("statusError");
    case "cancelled":
      return t.value("statusCancelled");
    default:
      return t.value("statusUnknown");
  }
});

// Set by a send attempt while the model is not ready; the draft stays in the composer.
const notSent = ref(false);
const barText = computed(() => {
  const status = modelStatus.value;
  const parts: string[] = [];
  if (status.state === "error" || status.state === "cancelled") {
    if (notSent.value) parts.push(t.value("noticeNotSent"));
    parts.push(t.value(status.state === "error" ? BAR_ERROR_KEYS[status.reason] : "barCancelled"));
  } else if (notSent.value && status.state !== "ready") {
    parts.push(t.value("noticeModelPreparing"));
  }
  return parts.join(" ");
});
const showStatusBar = computed(() => barText.value !== "");
const retryInitialization = async () => {
  notSent.value = false;
  try {
    await startEngine();
  } catch {
    // The manager retains the failure details in modelStatus and logs the original error.
  }
};

// Independent of the model's bar: it covers the content file only and has its own Retry.
const contentRetrying = computed(() => contentStatus.value === "retrying");
const showContentNotice = computed(
  () => contentStatus.value === "unavailable" || contentStatus.value === "retrying"
);
const retryLoadingContent = () => {
  // The service logs the failure and keeps contentStatus up to date.
  retryContent().catch(() => {});
};

watch(
  modelStatus,
  (status) => {
    if (status.state === "ready") notSent.value = false;
  },
  { immediate: true }
);

// The model stays idle until the chat is opened, so the teaser cannot wait for "ready".
onMounted(() => teaserScheduler.schedule());

let engineRequested = false;

const rememberPosition = (list: HTMLElement) => {
  lastTop = list.scrollTop;
  lastHeight = list.scrollHeight;
};

const scrollToEnd = () => {
  const list = listEl.value;
  if (!list) return;
  list.scrollTop = list.scrollHeight;
  rememberPosition(list);
};

// Moving up by more than 1 px is the visitor scrolling, unless the list only shrank: then the
// browser moves it to its end or to the end of the earlier content. 1 px covers rounding.
const updateFollowing = () => {
  const list = listEl.value;
  if (!list) return;
  const { scrollTop, scrollHeight, clientHeight } = list;
  const distance = scrollHeight - scrollTop - clientHeight;
  if (scrollTop < lastTop && scrollTop < lastHeight - clientHeight - 1 && distance > 1) {
    following = false;
  } else if (distance <= 1 || (scrollTop > lastTop && distance <= FOLLOW_DISTANCE_PX)) {
    following = true;
  }
  rememberPosition(list);
};

const toggle = async () => {
  open.value = !open.value;
  if (open.value && !engineRequested) {
    engineRequested = true;
    // Failures are recorded in modelStatus by the service
    startEngine().catch(() => {});
  }
  teaserScheduler.hide();
  await nextTick();
  if (open.value) {
    following = true;
    scrollToEnd();
    inputEl.value?.focus();
  } else {
    launcherEl.value?.focus();
  }
};

const close = () => {
  if (open.value) void toggle();
};

// Ignore Enter while an IME composition is being confirmed
const onEnter = (event: KeyboardEvent) => {
  if (event.isComposing || event.keyCode === 229) return;
  event.preventDefault();
  void send();
};

const newChat = async () => {
  if (isResetting.value) return;
  notSent.value = false;
  input.value = "";
  await resetConversation();
};

// Any widget or the host page can replace the conversation. Synchronous, so that it cannot clear
// the announcement of a message sent right afterwards.
watch(
  messages,
  () => {
    announcement.value = "";
    following = true;
    lastTop = 0;
  },
  { flush: "sync" }
);

const send = async () => {
  const text = input.value.trim();
  if (!text || isGenerating.value || isResetting.value) return;
  // The draft stays in the composer; the notices explain why nothing is sent.
  if (modelStatus.value.state !== "ready") {
    notSent.value = true;
    return;
  }
  if (showContentNotice.value) return;
  input.value = "";
  notSent.value = false;
  following = true;
  lastTop = 0;

  announcement.value = t.value("typing");
  const reply = await sendToConversation(text);
  announcement.value = reply
    ? [messageText(reply), messageSign(reply)].filter(Boolean).join(" ")
    : "";
};

// Keep the end of the list in view while the visitor is at the end. Only the last message changes
// while a reply streams, so only it is read. A closed window has no layout to scroll. The visitor
// may have moved the list before its `scroll` event arrives, so the position is checked first.
watch(
  [
    () => messages.value.length,
    () => messages.value[messages.value.length - 1]?.text,
    () => messages.value[messages.value.length - 1]?.notice,
  ],
  () => {
    if (!open.value || !following) return;
    updateFollowing();
    if (following) scrollToEnd();
  },
  { flush: "post" }
);

// The browser resets the list to the top when the element is moved, which is not the visitor
// scrolling. The element announces it with "reconnected" (same name in createWidgetElement.ts).
const restorePosition = () => {
  const list = listEl.value;
  if (!open.value || !list) return;
  if (following) scrollToEnd();
  else list.scrollTop = lastTop;
};
let rootNode: Node | null = null;
onMounted(() => {
  rootNode = listEl.value?.getRootNode() ?? null;
  rootNode?.addEventListener("reconnected", restorePosition);
});

// The engine is a page-wide singleton: removing or moving the element must not unload the model.
onBeforeUnmount(() => {
  rootNode?.removeEventListener("reconnected", restorePosition);
  teaserScheduler.dispose();
  releaseWidget();
});
</script>

<template>
  <div class="root">
    <Transition name="window">
      <section
        v-show="open"
        class="window"
        role="dialog"
        :aria-label="t('dialogLabel')"
        @keydown.esc="close"
      >
        <header class="header">
          <div class="avatar" aria-hidden="true">
            <svg class="icon" viewBox="0 0 24 24">
              <path
                d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"
              />
            </svg>
          </div>
          <div class="title">
            <strong>{{ t("headerTitle") }}</strong>
            <span class="status" :class="`model-${modelStatus.state}`">
              <i class="dot"></i>{{ modelStatusLabel }}
            </span>
          </div>
          <button
            type="button"
            class="icon-btn"
            :aria-label="t('newChat')"
            :title="t('newChat')"
            :disabled="isResetting"
            @click="newChat"
          >
            <svg class="icon" viewBox="0 0 24 24">
              <path d="M12 20h9" />
              <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5z" />
            </svg>
          </button>
          <button class="icon-btn" :aria-label="t('closeChat')" @click="toggle">
            <svg class="icon" viewBox="0 0 24 24"><path d="M18 6 6 18M6 6l12 12" /></svg>
          </button>
        </header>

        <!-- Progress is shown in the header; this bar only carries notices and recovery actions. -->
        <div v-if="showStatusBar" class="model-status" role="status" aria-live="polite">
          <span>{{ barText }}</span>
          <button
            v-if="modelStatus.state === 'error' || modelStatus.state === 'cancelled'"
            type="button"
            class="retry"
            @click="retryInitialization"
          >
            {{ t("retry") }}
          </button>
        </div>

        <div v-if="showContentNotice" class="content-status" role="status" aria-live="polite">
          <span>{{ contentRetrying ? t("contentLoading") : t("contentUnavailable") }}</span>
          <button type="button" class="retry" :disabled="contentRetrying" @click="retryLoadingContent">
            {{ t("retry") }}
          </button>
        </div>

        <div ref="listEl" class="messages" role="log" aria-live="off" @scroll="updateFollowing">
          <div class="row assistant">
            <div class="bubble">{{ t("greeting") }}</div>
          </div>
          <div v-for="(m, i) in messages" :key="i" class="row" :class="m.role">
            <div class="bubble">
              <span
                v-if="messageText(m) === ''"
                class="typing"
                :aria-label="t('typing')"
              >
                <i></i><i></i><i></i>
              </span>
              <template v-else>{{ messageText(m) }}</template>
              <span v-if="messageSign(m)" class="sign">{{ messageSign(m) }}</span>
            </div>
          </div>
        </div>

        <form class="composer" @submit.prevent="send">
          <textarea
            ref="inputEl"
            v-model="input"
            rows="1"
            :placeholder="t('placeholder')"
            :aria-label="t('messageLabel')"
            :maxlength="MAX_INPUT_CHARS"
            @keydown.enter.exact="onEnter"
          ></textarea>
          <button
            v-if="isGenerating"
            type="button"
            class="send"
            :aria-label="t('stop')"
            @click="abort()"
          >
            <svg class="icon icon-fill" viewBox="0 0 24 24">
              <rect x="6" y="6" width="12" height="12" rx="2" />
            </svg>
          </button>
          <button v-else type="submit" class="send" :aria-label="t('send')" :disabled="!input.trim()">
            <svg class="icon" viewBox="0 0 24 24">
              <path d="M22 2 11 13" />
              <path d="M22 2 15 22l-4-9-9-4 20-7z" />
            </svg>
          </button>
        </form>

        <p class="disclaimer">
          {{ t("disclaimer") }}
        </p>
      </section>
    </Transition>

    <Transition name="pop">
      <div v-if="teaser && !open" class="teaser" role="status">
        <button class="teaser-body" @click="toggle">
          {{ t("teaser") }}
        </button>
        <button class="teaser-close" :aria-label="t('closeTip')" @click="teaserScheduler.hide()">
          <svg class="icon" viewBox="0 0 24 24"><path d="M18 6 6 18M6 6l12 12" /></svg>
        </button>
      </div>
    </Transition>

    <!-- Announces generation start and the finished reply instead of every streamed token -->
    <div class="sr-only" role="status" aria-live="polite">{{ announcement }}</div>

    <button
      ref="launcherEl"
      class="launcher"
      :aria-label="open ? t('closeChat') : t('openChat')"
      :aria-expanded="open"
      @click="toggle"
    >
      <svg v-if="!open" class="icon icon-lg" viewBox="0 0 24 24">
        <path
          d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"
        />
      </svg>
      <svg v-else class="icon icon-lg" viewBox="0 0 24 24"><path d="M18 6 6 18M6 6l12 12" /></svg>
    </button>
  </div>
</template>

<style>
/* Reset everything inherited from the host page */
:host {
  all: initial;
}

.root {
  /* The host page can override the accent: ai-chat-widget { --aiw-accent: #0f766e } */
  --accent: var(--aiw-accent, #2563eb);
  --bg: #ffffff;
  --surface: #f3f4f6;
  --text: #111827;
  --muted: #6b7280;
  --border: #e5e7eb;

  position: fixed;
  right: 24px;
  bottom: 24px;
  z-index: 2147483000;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 12px;
  font:
    14px/1.5 system-ui,
    -apple-system,
    "Segoe UI",
    Roboto,
    "Helvetica Neue",
    Arial,
    sans-serif;
  color: var(--text);
}

.root *,
.root *::before,
.root *::after {
  box-sizing: border-box;
}

button,
textarea {
  font: inherit;
  color: inherit;
}

button {
  cursor: pointer;
}

:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.icon {
  width: 20px;
  height: 20px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.icon-lg {
  width: 26px;
  height: 26px;
}

.icon-fill {
  fill: currentColor;
  stroke: none;
}

/* Launcher */
.launcher {
  display: grid;
  place-items: center;
  width: 56px;
  height: 56px;
  border: 0;
  border-radius: 50%;
  background: var(--accent);
  color: #fff;
  box-shadow: 0 6px 18px rgba(17, 24, 39, 0.28);
  transition:
    transform 0.15s ease,
    box-shadow 0.15s ease;
}

.launcher:hover {
  transform: translateY(-2px);
  box-shadow: 0 10px 24px rgba(17, 24, 39, 0.32);
}

/* Teaser bubble */
.teaser {
  position: relative;
  max-width: 260px;
  background: var(--bg);
  border-radius: 14px;
  box-shadow: 0 8px 24px rgba(17, 24, 39, 0.18);
}

.teaser::after {
  content: "";
  position: absolute;
  right: 22px;
  bottom: -6px;
  width: 12px;
  height: 12px;
  background: var(--bg);
  transform: rotate(45deg);
  border-radius: 2px;
}

.teaser-body {
  display: block;
  width: 100%;
  padding: 12px 36px 12px 14px;
  border: 0;
  background: none;
  text-align: left;
}

.teaser-close {
  position: absolute;
  top: 6px;
  right: 6px;
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  border: 0;
  border-radius: 50%;
  background: none;
  color: var(--muted);
}

.teaser-close:hover {
  background: var(--surface);
}

.teaser-close .icon {
  width: 14px;
  height: 14px;
}

/* Chat window */
.window {
  display: flex;
  flex-direction: column;
  width: 380px;
  height: min(560px, calc(100vh - 120px));
  background: var(--bg);
  border: 1px solid var(--border);
  border-radius: 16px;
  box-shadow: 0 16px 48px rgba(17, 24, 39, 0.22);
  overflow: hidden;
  transform-origin: bottom right;
}

.header {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 14px 16px;
  background: var(--accent);
  color: #fff;
}

.avatar {
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.2);
}

.title {
  display: flex;
  flex: 1;
  flex-direction: column;
  line-height: 1.25;
}

.status {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  opacity: 0.9;
}

.model-error {
  color: #fee2e2;
}

.model-preparing .dot,
.model-initializing .dot,
.model-idle .dot,
.model-cancelled .dot {
  background: #facc15;
}

.model-error .dot {
  background: #fca5a5;
}

.model-ready .dot {
  background: #4ade80;
}

.model-status {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 7px 12px;
  border-bottom: 1px solid var(--border);
  color: var(--muted);
  font-size: 12px;
  text-align: center;
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}

.model-status:has(.retry),
.content-status {
  color: #b91c1c;
}

.content-status {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 7px 12px;
  border-bottom: 1px solid var(--border);
  font-size: 12px;
  text-align: center;
}

.retry {
  flex-shrink: 0;
  padding: 3px 9px;
  border: 1px solid currentColor;
  border-radius: 8px;
  background: transparent;
  color: inherit;
  font-size: 12px;
}

.retry:hover {
  background: var(--surface);
}

.retry:disabled {
  opacity: 0.5;
  cursor: default;
}

.dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #4ade80;
}

.icon-btn {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border: 0;
  border-radius: 8px;
  background: none;
  color: #fff;
}

.icon-btn:hover {
  background: rgba(255, 255, 255, 0.18);
}

.messages {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 16px;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-width: thin;
}

.row {
  display: flex;
}

.row.user {
  justify-content: flex-end;
}

.bubble {
  max-width: 82%;
  padding: 9px 13px;
  border-radius: 16px;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.row.assistant .bubble {
  background: var(--surface);
  border-bottom-left-radius: 4px;
}

.row.user .bubble {
  background: var(--accent);
  color: #fff;
  border-bottom-right-radius: 4px;
}

/* Block, so that it stands on its own line without adding white space to the preserved text */
.sign {
  display: block;
  color: #b91c1c;
}

.typing {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 20px;
}

.typing i {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--muted);
  animation: blink 1.2s infinite ease-in-out;
}

.typing i:nth-child(2) {
  animation-delay: 0.15s;
}

.typing i:nth-child(3) {
  animation-delay: 0.3s;
}

@keyframes blink {
  0%,
  80%,
  100% {
    opacity: 0.25;
  }
  40% {
    opacity: 1;
  }
}

.composer {
  display: flex;
  align-items: flex-end;
  gap: 8px;
  padding: 10px 12px;
  border-top: 1px solid var(--border);
}

.composer textarea {
  flex: 1;
  min-width: 0;
  min-height: 40px;
  max-height: 120px;
  padding: 9px 12px;
  border: 1px solid var(--border);
  border-radius: 12px;
  background: var(--bg);
  resize: none;
  /* Auto-grows in browsers that support it, otherwise stays one line */
  field-sizing: content;
}

.composer textarea:focus {
  outline: none;
  border-color: var(--accent);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 20%, transparent);
}

.send {
  display: grid;
  place-items: center;
  flex-shrink: 0;
  width: 40px;
  height: 40px;
  border: 0;
  border-radius: 12px;
  background: var(--accent);
  color: #fff;
}

.send:disabled {
  opacity: 0.4;
  cursor: default;
}

.disclaimer {
  margin: 0;
  padding: 0 16px 10px;
  color: var(--muted);
  font-size: 11px;
  text-align: center;
}

/* Transitions */
.window-enter-active,
.window-leave-active {
  transition:
    opacity 0.2s ease,
    transform 0.2s ease;
}

.window-enter-from,
.window-leave-to {
  opacity: 0;
  transform: translateY(12px) scale(0.96);
}

.pop-enter-active,
.pop-leave-active {
  transition:
    opacity 0.25s ease,
    transform 0.25s ease;
}

.pop-enter-from,
.pop-leave-to {
  opacity: 0;
  transform: translateY(8px);
}

/* Small screens: the window nearly fills the width */
@media (max-width: 480px) {
  .root {
    right: 12px;
    bottom: 12px;
  }

  .window {
    width: calc(100vw - 24px);
    height: calc(100vh - 96px);
    height: calc(100dvh - 96px);
  }
}

@media (prefers-reduced-motion: reduce) {
  .window-enter-active,
  .window-leave-active,
  .pop-enter-active,
  .pop-leave-active,
  .launcher {
    transition: none;
  }

  .typing i {
    animation: none;
    opacity: 0.6;
  }
}
</style>
