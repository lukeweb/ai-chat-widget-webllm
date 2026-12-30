export const normalizeText = (value: string): string =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/ł/g, "l");

export const POLISH_TERM_GROUPS: Record<string, string[]> = {
  hour: [
    "godzina",
    "godziny",
    "godzin",
    "godzinach",
    "godzinami",
    "godzinę",
    "godziną",
    "godzinny",
    "godzinnych",
    "godzinie",
    "otwarciu",
    "otwiera",
    "otwieracie",
    "otwieramy",
    "otwierają",
    "otwierać",
    "otworzyć",
    "zamyka",
    "zamykacie",
    "zamykamy",
    "zamykają",
    "zamykać",
    "zamknąć",
    "zamknięty",
    "zamknięta",
    "zamknięte",
    "zamknięcie",
    "zamknięcia",
    "pracujecie",
    "otwarty",
    "otwarta",
    "otwarte",
    "otwarci",
    "otwarcia",
    "otwarcie",
    "czynny",
    "czynna",
    "czynne",
    "czynni",
    "działa",
    "działają",
    "funkcjonuje",
  ],
  parking: ["parking", "parkingu", "parkingi", "parkować", "zaparkować", "parkowanie"],
  price: [
    "cena",
    "ceny",
    "cenie",
    "cenę",
    "cenach",
    "cennik",
    "cennika",
    "cenniku",
    "koszt",
    "kosztu",
    "koszty",
    "kosztów",
    "kosztuje",
    "kosztują",
    "kosztować",
    "opłata",
    "opłaty",
    "opłat",
  ],
  estimate: ["kosztorys", "kosztorysu", "kosztorysie", "wycena", "wyceny", "wycenę"],
  cash: ["gotówka", "gotówki", "gotówkę", "gotówką", "gotówce"],
  payment: ["płatność", "płatności", "płatnością", "płacić", "zapłacić", "zapłata", "zapłaty"],
  cancel: ["anulować", "anulowanie", "anulowania", "anulacja", "odwołać", "odwołanie"],
  booking: [
    "rezerwacja",
    "rezerwacji",
    "rezerwację",
    "rezerwacje",
    "rezerwacją",
    "rezerwować",
    "zarezerwować",
    "umówić",
    "umawiać",
  ],
  card: [
    "karta",
    "karty",
    "kartę",
    "kartą",
    "karcie",
    "kart",
    "kartami",
    "kartach",
    "visa",
    "visę",
    "mastercard",
  ],
  training: [
    "trening",
    "treningu",
    "treningi",
    "treningów",
    "treningom",
    "treningach",
    "treningiem",
  ],
  group: [
    "grupa",
    "grupy",
    "grupie",
    "grupę",
    "grupą",
    "grup",
    "grupach",
    "grupowy",
    "grupowa",
    "grupowe",
    "grupowych",
    "grupowego",
    "grupową",
    "grupowym",
    "grupowo",
  ],
  personal: [
    "personalny",
    "personalna",
    "personalne",
    "personalnych",
    "personalnego",
    "personalnym",
    "personalnie",
    "indywidualny",
    "indywidualna",
    "indywidualne",
    "indywidualnych",
    "indywidualnego",
    "indywidualnym",
    "indywidualnie",
  ],
  package: [
    "pakiet",
    "pakiety",
    "pakietów",
    "pakiecie",
    "pakietu",
    "pakietem",
    "karnet",
    "karnety",
    "karnetów",
    "karnecie",
    "karnetu",
  ],
  location: ["gdzie", "lokalizacja", "lokalizacji", "adres", "adresu", "adresie", "dojazd", "dojechać"],
  schedule: [
    "kiedy",
    "grafik",
    "grafiku",
    "grafiki",
    "grafikiem",
    "harmonogram",
    "harmonogramu",
    "harmonogramie",
    "rozkład",
    "rozkładu",
    "rozkładzie",
    "terminarz",
    "terminarza",
  ],
  trial: ["próbny", "próbna", "próbne", "próbnych", "próbnego", "próbnym", "próbnej", "próba"],
  kid: [
    "dziecko",
    "dziecka",
    "dziecku",
    "dzieci",
    "dzieciom",
    "dzieciach",
    "dziećmi",
    "dziecięcy",
    "dziecięca",
    "dziecięce",
    "dziecięcych",
  ],
  contact: ["kontakt", "kontaktu", "kontakty", "kontaktem", "kontaktować", "skontaktować"],
};

export const ENGLISH_TERM_GROUPS: Record<string, string[]> = {
  hour: ["hours", "open", "opens", "opened", "opening", "close", "closes", "closed", "closing"],
  parking: ["park", "parks", "parked"],
  cancel: [
    "cancels",
    "cancelled",
    "canceled",
    "cancelling",
    "canceling",
    "cancellation",
    "cancellations",
  ],
  payment: ["pay", "pays", "paid", "paying", "payments"],
  card: ["visa", "mastercard"],
  price: [
    "prices",
    "pricing",
    "cost",
    "costs",
    "fee",
    "fees",
    "charge",
    "charges",
    "rate",
    "rates",
    "tariff",
  ],
  booking: [
    "book",
    "books",
    "booked",
    "bookings",
    "reserve",
    "reserved",
    "reservation",
    "reservations",
    "appointment",
    "appointments",
  ],
  kid: ["kids", "child", "children", "childrens", "junior", "juniors"],
  package: ["packages", "bundle", "bundles"],
  schedule: ["schedules", "timetable", "timetables", "when"],
  location: ["where", "located", "location", "locations", "address", "addresses", "directions"],
};

// Polish forms that are also English words: they stay in their groups and match inside Polish
// entries, but must not make a message Polish ("Do you accept Visa?").
const POLISH_FORMS_ALSO_ENGLISH = new Set(["parking", "visa", "vise", "kart", "mastercard"]);

// Characteristic Polish word forms (not the internal group names), used as a language signal.
export const POLISH_TERM_FORMS = new Set(
  Object.values(POLISH_TERM_GROUPS)
    .flatMap((forms) => forms.map(normalizeText))
    .filter((form) => !POLISH_FORMS_ALSO_ENGLISH.has(form))
);

// Internal names start with "#", which no visitor word can contain: the tokenizer output is
// limited to words, numbers and times. So an English word such as "open" never equals one.
export const POLISH_CANONICAL_TERMS = new Map<string, string>(
  Object.entries(POLISH_TERM_GROUPS).flatMap(([name, forms]) =>
    forms.map((form) => [normalizeText(form), `#${name}`] as const)
  )
);

// Words that appear in almost every document of the domain and carry no ranking signal.
export const GENERIC_TOKENS = new Set(["training", "#training"]);

export const POLISH_STOP_WORDS = new Set([
  "a",
  "aby",
  "ale",
  "czy",
  "do",
  "i",
  "jak",
  "jaka",
  "jakie",
  "jakich",
  "jest",
  "na",
  "o",
  "od",
  "oraz",
  "po",
  "sie",
  "sa",
  "w",
  "we",
  "z",
  "ze",
  "ile",
  "jaki",
  "dostepne",
  "chce",
  "mi",
  "mozna",
  "dla",
  "co",
  "nie",
  "tak",
  "mam",
  "moge",
  "prosze",
  "czesc",
  "witam",
  "dzien",
  "dobry",
  "to",
  "ten",
  "ta",
  "te",
  "tu",
  "tam",
  "tez",
  "juz",
  "czym",
  "ktory",
  "ktora",
  "ktore",
  "byc",
  "bedzie",
  "przy",
  "pod",
  "przez",
  "chcialbym",
  "chcialabym",
  "potrzebuje",
  "wiedziec",
  "podaj",
  "ktorej",
  "mozesz",
  "mozecie",
  "powiedz",
  "powiedziec",
  "cos",
  "wiecej",
  "tym",
]);

// Polish stop words that are not also common English words, so they reliably signal Polish.
export const POLISH_LANGUAGE_MARKERS = new Set([
  "czy",
  "jak",
  "jaka",
  "jaki",
  "jakie",
  "jakich",
  "jest",
  "oraz",
  "sie",
  "sa",
  "ze",
  "ile",
  "dostepne",
  "chce",
  "mozna",
  "kiedy",
  "gdzie",
  "prosze",
  "czesc",
  "witam",
  "ktorej",
]);

// English function words that are not also Polish words ("a", "i", "do", "to", "on", "my", "by",
// "as", "we" and "was" are left out), so they reliably signal English.
export const ENGLISH_LANGUAGE_MARKERS = new Set([
  "are",
  "you",
  "your",
  "can",
  "could",
  "what",
  "which",
  "when",
  "where",
  "how",
  "the",
  "is",
  "of",
  "and",
  "does",
  "did",
  "there",
  "have",
  "has",
  "will",
  "would",
  "please",
  "tell",
  "about",
  "this",
  "that",
  "our",
  "with",
  "for",
  "from",
  "if",
  "or",
]);

export const ENGLISH_STOP_WORDS = new Set([
  "a",
  "an",
  "and",
  "are",
  "do",
  "for",
  "how",
  "i",
  "in",
  "is",
  "of",
  "the",
  "to",
  "what",
  "which",
  "with",
  "you",
  "your",
  "can",
  "could",
  "does",
  "did",
  "on",
  "at",
  "it",
  "my",
  "me",
  "about",
  "there",
  "have",
  "has",
  "be",
  "by",
  "from",
  "as",
  "or",
  "if",
  "this",
  "that",
  "we",
  "our",
  "us",
  "will",
  "would",
  "please",
  "tell",
  "am",
  "was",
  "were",
  "more",
  "explain",
  "detail",
  "details",
]);

/** Minimal English plural folding so that "brakes" matches "brake" and "days" matches "day". */
export const stemEnglish = (token: string): string => {
  if (token.length <= 3 || !/^[a-z]+$/.test(token)) return token;
  if (token.endsWith("ies")) return `${token.slice(0, -3)}y`;
  if (/(?:sses|shes|ches|xes)$/.test(token)) return token.slice(0, -2);
  if (token.endsWith("s") && !/(?:ss|us|is)$/.test(token)) return token.slice(0, -1);
  return token;
};

// Canonical names map onto themselves so that canonicalization is idempotent.
const ENGLISH_CANONICAL_TERMS = new Map<string, string>([
  ...Object.keys(ENGLISH_TERM_GROUPS).map((canonical) => [canonical, canonical] as const),
  ...Object.entries(ENGLISH_TERM_GROUPS).flatMap(([canonical, forms]) =>
    forms.map((form) => [form, canonical] as const)
  ),
]);

/** English canonical form: known synonym groups first, then plural folding. */
export const canonicalizeEnglish = (token: string): string =>
  ENGLISH_CANONICAL_TERMS.get(token) ?? stemEnglish(token);

const POLISH_PREFIX_LENGTH = 5;
const MIN_POLISH_STEM_LENGTH = 3;

/**
 * Minimal Polish stemmer: known domain forms map to a canonical term, other words are cut to
 * a fixed-length prefix so that inflections ("treningi", "treningów") share one token.
 * Idempotent: stemming an already stemmed token returns it unchanged.
 */
export const stemPolish = (token: string): string => {
  const canonical = POLISH_CANONICAL_TERMS.get(token);
  if (canonical) return canonical;

  if (!/^[a-z]+$/.test(token)) return token;

  // Dropping trailing vowels joins short stems that differ only by an ending
  // ("walka"/"walki", "grupa"/"grupie") and keeps the result a fixed point.
  const prefix = token.slice(0, POLISH_PREFIX_LENGTH);
  const stem = prefix.replace(/[aeiouy]+$/, "");

  return stem.length >= MIN_POLISH_STEM_LENGTH ? stem : prefix;
};

// "9:00", "09:00", "9 am", "9:00 a.m.", "6 p.m." in normalized text. Whether a match is a real
// time of day is decided in `parseTime`. The leading group keeps the end of a decimal ("3.5 pm")
// out, but accepts a list without spaces ("9:00,14:00").
const TIME_PATTERN = /(^|[^\d:.,]|[.,](?=\d{1,2}:))(\d{1,2})(?::(\d{2}))?(?!\d)(?:\s?([ap])\.?m\b\.?)?/g;

/** 24-hour form without a leading zero ("9:00", "18:00"), or undefined when it is not a time. */
const parseTime = (
  hourText: string,
  minuteText: string | undefined,
  meridiem: string | undefined
): string | undefined => {
  if (minuteText === undefined && meridiem === undefined) return undefined;

  let hour = Number(hourText);
  const minute = Number(minuteText ?? "0");
  if (minute > 59) return undefined;

  if (meridiem) {
    if (hour < 1 || hour > 12) return undefined;
    hour = (hour % 12) + (meridiem === "p" ? 12 : 0);
  } else if (hour > 23) {
    return undefined;
  }

  return `${hour}:${String(minute).padStart(2, "0")}`;
};

/** Takes the times out of normalized text; invalid ones such as "25:00" stay in the text. */
export const extractTimes = (text: string): { text: string; times: string[] } => {
  const times: string[] = [];
  const rest = text.replace(
    TIME_PATTERN,
    (match, prefix: string, hour: string, minute?: string, meridiem?: string) => {
      const time = parseTime(hour, minute, meridiem);
      if (time === undefined) return match;
      times.push(time);
      return `${prefix} `;
    }
  );

  return { text: rest, times };
};

/** True when normalized text has a valid time written with AM or PM, a sign of English. */
export const hasMeridiemTime = (text: string): boolean =>
  [...text.matchAll(TIME_PATTERN)].some(
    ([, , hour, minute, meridiem]) =>
      meridiem !== undefined && parseTime(hour as string, minute, meridiem) !== undefined
  );
