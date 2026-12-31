export type Locale = "en" | "pl";

const en = {
  greeting: "Hello! How can I help?",
  headerTitle: "Assistant",
  dialogLabel: "Chat with the assistant",
  closeChat: "Close chat",
  openChat: "Open chat",
  newChat: "New chat",
  closeTip: "Close tip",
  messageLabel: "Message",
  placeholder: "Type a message…",
  send: "Send",
  stop: "Stop generation",
  typing: "Assistant is typing",
  statusIdle: "The model downloads when you open the chat ({size})",
  statusPreparing: "Preparing model: {percent}%",
  statusInitializing: "Preparing the model…",
  statusReady: "Ready to chat",
  statusError: "Model unavailable",
  statusCancelled: "Model initialization was cancelled",
  statusUnknown: "Model status unavailable",
  barErrorUnsupported:
    "Your browser or device cannot run the assistant. Update your browser, or try another browser or device.",
  barErrorNetwork: "The model could not be downloaded. Check your internet connection, then retry.",
  barErrorStorage:
    "The browser does not have enough space to store the model. Free up disk space or leave private browsing, then retry.",
  barErrorGpu:
    "The graphics processor stopped responding or ran out of memory. Close other tabs and apps, then retry.",
  barErrorUnknown:
    "The assistant could not start or stopped working. Retry, and if that does not help, reload the page.",
  barCancelled: "Model loading was interrupted.",
  retry: "Retry",
  noticeNotSent: "Your message has not been sent.",
  noticeModelPreparing: "The model is still preparing. Your message has not been sent.",
  contentUnavailable: "Information is unavailable right now. Please try again.",
  contentLoading: "Loading information…",
  errorMessageTooLong: "Your message is too long. Please shorten it and try again.",
  errorConversationTooLong: "This conversation is too long. Start a new chat to continue.",
  errorGeneric: "An error occurred while generating the response.",
  errorEmptyResponse: "Failed to generate a response.",
  replyIncomplete: "This reply is incomplete because an error occurred.",
  disclaimer: "The AI assistant runs locally in your browser. Responses may be inaccurate.",
  teaser: "Hello! Have a question? I'm happy to help.",
} as const;

export type MessageKey = keyof typeof en;

const pl: Record<MessageKey, string> = {
  greeting: "Cześć! W czym mogę pomóc?",
  headerTitle: "Asystent",
  dialogLabel: "Czat z asystentem",
  closeChat: "Zamknij czat",
  openChat: "Otwórz czat",
  newChat: "Nowy czat",
  closeTip: "Zamknij podpowiedź",
  messageLabel: "Wiadomość",
  placeholder: "Napisz wiadomość…",
  send: "Wyślij",
  stop: "Zatrzymaj generowanie",
  typing: "Asystent pisze",
  statusIdle: "Model zostanie pobrany po otwarciu czatu ({size})",
  statusPreparing: "Przygotowywanie modelu: {percent}%",
  statusInitializing: "Przygotowywanie modelu…",
  statusReady: "Gotowy do rozmowy",
  statusError: "Model niedostępny",
  statusCancelled: "Inicjalizacja modelu została anulowana",
  statusUnknown: "Stan modelu jest niedostępny",
  barErrorUnsupported:
    "Ta przeglądarka lub to urządzenie nie obsługuje asystenta. Zaktualizuj przeglądarkę albo użyj innej przeglądarki lub innego urządzenia.",
  barErrorNetwork:
    "Nie udało się pobrać modelu. Sprawdź połączenie z internetem i spróbuj ponownie.",
  barErrorStorage:
    "Przeglądarka nie ma miejsca na zapisanie modelu. Zwolnij miejsce na dysku lub wyjdź z trybu prywatnego i spróbuj ponownie.",
  barErrorGpu:
    "Układ graficzny przestał odpowiadać lub zabrakło mu pamięci. Zamknij inne karty i aplikacje, a potem spróbuj ponownie.",
  barErrorUnknown:
    "Asystent nie uruchomił się lub przestał działać. Spróbuj ponownie, a jeśli to nie pomoże, odśwież stronę.",
  barCancelled: "Wczytywanie modelu zostało przerwane.",
  retry: "Spróbuj ponownie",
  noticeNotSent: "Twoja wiadomość nie została wysłana.",
  noticeModelPreparing: "Model wciąż się przygotowuje. Twoja wiadomość nie została wysłana.",
  contentUnavailable: "Informacje są chwilowo niedostępne. Spróbuj ponownie.",
  contentLoading: "Wczytywanie informacji…",
  errorMessageTooLong: "Wiadomość jest zbyt długa. Skróć ją i spróbuj ponownie.",
  errorConversationTooLong: "Ta rozmowa jest zbyt długa. Rozpocznij nowy czat, aby kontynuować.",
  errorGeneric: "Wystąpił błąd podczas generowania odpowiedzi.",
  errorEmptyResponse: "Nie udało się wygenerować odpowiedzi.",
  replyIncomplete: "Ta odpowiedź jest niepełna, ponieważ wystąpił błąd.",
  disclaimer:
    "Asystent AI działa lokalnie w Twojej przeglądarce. Odpowiedzi mogą być nieprawidłowe.",
  teaser: "Cześć! Masz pytanie? Chętnie pomogę.",
};

export const dictionaries: Record<Locale, Record<MessageKey, string>> = { en, pl };

export interface LocaleSources {
  elementLang?: string;
  htmlLang?: string;
  navigatorLanguage?: string;
}

export const resolveLocale = (opts: LocaleSources): Locale => {
  const source = [opts.elementLang, opts.htmlLang, opts.navigatorLanguage].find(
    (value) => value !== undefined && value.trim() !== ""
  );
  return source !== undefined && source.trim().toLowerCase().startsWith("pl") ? "pl" : "en";
};

export const createTranslator =
  (locale: Locale) =>
  (key: MessageKey, params?: Record<string, string | number>): string => {
    const template = dictionaries[locale][key];
    if (!params) return template;
    return template.replace(/\{(\w+)\}/g, (match, name: string) =>
      name in params ? String(params[name]) : match
    );
  };
