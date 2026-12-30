<script setup lang="ts">
import { computed, ref, watch, nextTick, onMounted, onBeforeUnmount } from "vue";
import {
  MAX_INPUT_CHARS,
  MODEL_SIZE_HINT,
  TEASER_DELAY_MS,
  TEASER_VISIBLE_MS,
} from "@/config/appConfig";
import {
  startEngine,
  startNewChat,
  isGenerating,
  modelStatus,
  sendMessage,
  abort,
} from "@/services/aiEngine";
import { contentStatus, retryContent } from "@/services/content";
import { createTeaserScheduler } from "@/services/teaser";
import { createTranslator, resolveLocale } from "@/i18n/messages";
import type { MessageKey } from "@/i18n/messages";
import type { FailureReason } from "@/services/engineErrors";

const props = defineProps<{ lang?: string }>();

type Msg = { role: "user" | "assistant"; text: string };

const open = ref(false);
const teaser = ref(false);
const input = ref("");
const listEl = ref<HTMLElement | null>(null);
const inputEl = ref<HTMLTextAreaElement | null>(null);
const launcherEl = ref<HTMLButtonElement | null>(null);
const announcement = ref("");

const locale = computed(() =>
  resolveLocale({
    elementLang: props.lang,
    htmlLang: document.documentElement.lang,
    navigatorLanguage: navigator.language,
  })
);
const t = computed(() => createTranslator(locale.value));

const greeting = (): Msg => ({ role: "assistant", text: t.value("greeting") });
const messages = ref<Msg[]>([greeting()]);
// Incremented on every reset so that a send() started earlier can detect it is stale
let conversationId = 0;
const resetting = ref(false);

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

const sendNotice = ref("");
const showStatusBar = computed(
  () =>
    modelStatus.value.state === "error" ||
    modelStatus.value.state === "cancelled" ||
    sendNotice.value !== ""
);
const retryInitialization = async () => {
  sendNotice.value = "";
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
    if (status.state === "ready") sendNotice.value = "";
  },
  { immediate: true }
);

// The model stays idle until the chat is opened, so the teaser cannot wait for "ready".
onMounted(() => teaserScheduler.schedule());

let engineRequested = false;

const toggle = async () => {
  open.value = !open.value;
  if (open.value && !engineRequested) {
    engineRequested = true;
    // Failures are recorded in modelStatus by the service
    startEngine().catch(() => {});
  }
  teaserScheduler.hide();
  await nextTick();
  if (open.value) inputEl.value?.focus();
  else launcherEl.value?.focus();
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

const sendErrorText = (error: unknown): string => {
  switch (error instanceof Error ? error.name : "") {
    case "ContentUnavailableError":
      return t.value("contentUnavailable");
    case "InputTooLongError":
      return t.value("errorMessageTooLong");
    case "ContextOverflowError":
      return t.value("errorConversationTooLong");
    default:
      return t.value("errorGeneric");
  }
};

const newChat = async () => {
  if (resetting.value) return;
  resetting.value = true;
  conversationId++;
  try {
    await startNewChat();
  } catch {
    // The visible conversation is reset regardless of service failures.
  } finally {
    messages.value = [greeting()];
    sendNotice.value = "";
    announcement.value = "";
    input.value = "";
    resetting.value = false;
  }
};

const send = async () => {
  const text = input.value.trim();
  if (!text || isGenerating.value || resetting.value) return;
  // The draft stays in the composer; the notice already explains why nothing is sent.
  if (showContentNotice.value) return;
  if (modelStatus.value.state !== "ready") {
    sendNotice.value =
      modelStatus.value.state === "error"
        ? t.value("noticeModelError")
        : t.value("noticeModelPreparing");
    return;
  }
  input.value = "";
  sendNotice.value = "";

  messages.value.push({ role: "user", text });
  messages.value.push({ role: "assistant", text: "" });
  // Take the reactive proxy from the array, mutating a plain object would not update the UI
  const reply = messages.value[messages.value.length - 1];

  if (!reply) return;

  const id = conversationId;
  const isStale = () => id !== conversationId;
  announcement.value = t.value("typing");
  try {
    const result = await sendMessage(text, (token) => {
      if (!isStale()) reply.text += token;
    });
    if (isStale()) return;
    if (result.aborted) {
      const replyIndex = messages.value.indexOf(reply);
      if (!reply.text && replyIndex !== -1) messages.value.splice(replyIndex, 1);
      announcement.value = "";
      return;
    }
    if (result.truncated) reply.text += " …";
    if (!reply.text) reply.text = t.value("errorEmptyResponse");
    announcement.value = reply.text;
  } catch (error) {
    if (isStale()) return;
    reply.text ||= sendErrorText(error);
    announcement.value = reply.text;
  }
};

// Keep the newest message in view while tokens stream in
watch(
  messages,
  () => {
    if (listEl.value) listEl.value.scrollTop = listEl.value.scrollHeight;
  },
  { deep: true, flush: "post" }
);

// The engine is a page-wide singleton: removing or moving the element must not unload the model.
onBeforeUnmount(() => {
  teaserScheduler.dispose();
  abort();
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
            :disabled="resetting"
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
          <span v-if="modelStatus.state === 'error'">
            {{ t(BAR_ERROR_KEYS[modelStatus.reason]) }}
          </span>
          <span v-else-if="modelStatus.state === 'cancelled'">
            {{ t("barCancelled") }}
          </span>
          <span v-else-if="sendNotice">{{ sendNotice }}</span>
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

        <div ref="listEl" class="messages" role="log" aria-live="off">
          <div v-for="(m, i) in messages" :key="i" class="row" :class="m.role">
            <div class="bubble">
              <span
                v-if="m.text === '' && isGenerating"
                class="typing"
                :aria-label="t('typing')"
              >
                <i></i><i></i><i></i>
              </span>
              <template v-else>{{ m.text }}</template>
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
