// The output check (docs/contract.md, section 9): code decides whether a model's sentence may
// be shown. Pure: the task, the facts and the text in; a verdict with a reason out.
//
// An output is rejected when
//   1. it is longer than the task's limit;
//   2. it is not in English;
//   3. it contains a word from the contract's block list of medical claims;
//   4. a number in it is not a number in the facts;
//   5. a capitalised name in it is not the member's first name, "Tufi", "Mo", "Alan" or a
//      day label from the facts.
// A rejected output is replaced by the template (./interpret.ts). The check errs on that
// side: when it cannot tell whether a word is a name, the template is shown. The comments
// below say where it is deliberately lenient so that a good sentence passes.
import { ALLOWED_NAMES, BLOCKED_WORDS, type FactsFor, type ModelTask } from "@/contract";

export type Verdict = { ok: true } | { ok: false; reason: string };
export type CheckConfig = {
  /** Lower-case ordinary words a sentence may begin with (data/sentence-starters.json). */
  sentenceStarters: ReadonlySet<string>;
};

/** The contract's limits: 240 characters for the slot sentence, 280 for the two comparison sentences together. */
export const LENGTH_LIMITS: Record<ModelTask, number> = { slot_sentence: 240, day_comparison: 280 };

const reject = (reason: string): Verdict => ({ ok: false, reason });

// --- What the facts hold ---------------------------------------------------------------------

type FactsContent = {
  /** Every number value, and every digit group inside a label ("25 Nov" gives 25). */
  numbers: Set<number>;
  /** Clock times inside labels, as written and without a leading zero: "07:00" and "7:00". */
  times: Set<string>;
  /** The hour of each time that is on the hour: "10:00" allows "at 10". */
  fullHours: Set<number>;
  /** Capitalised words inside any string of the facts: the member's first name and day labels. */
  names: Set<string>;
};

const TIME = /\b(\d{1,2}):(\d{2})\b/g;

function readFacts(facts: unknown, into: FactsContent = { numbers: new Set(), times: new Set(), fullHours: new Set(), names: new Set() }): FactsContent {
  if (typeof facts === "number") into.numbers.add(facts);
  else if (typeof facts === "string") {
    for (const [, hours, minutes] of facts.matchAll(TIME)) {
      into.times.add(`${Number(hours)}:${minutes}`);
      if (minutes === "00") into.fullHours.add(Number(hours));
    }
    for (const digits of facts.replace(TIME, " ").match(/\d+/g) ?? []) into.numbers.add(Number(digits));
    for (const word of facts.match(/\b[A-Z][A-Za-z]*/g) ?? []) into.names.add(word);
  } else if (Array.isArray(facts)) for (const item of facts) readFacts(item, into);
  else if (facts !== null && typeof facts === "object") for (const value of Object.values(facts)) readFacts(value, into);
  return into;
}

// --- 2. English ---------------------------------------------------------------------------------

// Letters, digits and punctuation of plain English text, with typographic quotes and dashes.
const NOT_ENGLISH_TEXT = /[^\x20-\x7E\n‘’“”–—…]/u;
// Function words of French and Spanish that are not English words. Two different ones are enough.
const FOREIGN_WORDS = ["le", "les", "des", "une", "est", "vous", "votre", "vos", "pour", "avec", "et", "aujourd", "sont", "el", "los", "las", "para", "con", "hoy", "usted", "tu", "tus", "y"];

function notEnglish(text: string): string | null {
  const odd = text.match(NOT_ENGLISH_TEXT);
  if (odd) return `not plain English text: contains "${odd[0]}"`;
  const words = new Set(text.toLowerCase().match(/[a-z]+/g) ?? []);
  const foreign = FOREIGN_WORDS.filter((word) => words.has(word));
  return foreign.length >= 2 ? `not in English: contains "${foreign[0]}" and "${foreign[1]}"` : null;
}

// --- 3. Blocked words ---------------------------------------------------------------------------

/** The word itself and its plain inflections: "heal", "heals", "healed", "healing"; "injury", "injuries". Not "health". */
function blockedWord(text: string): string | null {
  for (const word of BLOCKED_WORDS) {
    const stem = word.endsWith("y") ? `${word.slice(0, -1)}(?:y|ies)` : word;
    if (new RegExp(`\\b${stem}(?:s|es|d|ed|ing)?\\b`, "i").test(text)) return word;
  }
  return null;
}

// --- 4. Numbers ---------------------------------------------------------------------------------

const UNITS: Record<string, number> = {
  zero: 0, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
  dozen: 12, couple: 2, hundred: 100, thousand: 1000,
};
const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const SMALL: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9 };
// "one" is a number only when it counts something: "one exercise". Elsewhere it is a pronoun ("no one", "one of them").
const ONE_COUNTED = /\bone\s+(?:more\s+)?(?:exercise|rep|minute|berry|set|day|session|slot|time)s?\b/i;

/** The first number in the text that is not in the facts, as the text wrote it. Null when every number is. */
function inventedNumber(text: string, facts: FactsContent): string | null {
  // Clock times first: "10:00" must be a time written in the facts; "10:30" is not "10" and "30".
  for (const [written, hours, minutes] of text.matchAll(TIME)) {
    if (!facts.times.has(`${Number(hours)}:${minutes}`)) return written;
  }
  const rest = text.replace(TIME, (time) => " ".repeat(time.length));

  // Digits: "3", "18", "1,000", "2.5", "83%", "2nd". Compared as numbers, so "03" is 3.
  for (const match of rest.matchAll(/\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?/g)) {
    const value = Number(match[0].replaceAll(",", ""));
    if (facts.numbers.has(value)) continue;
    // "at 10" or "10 am" for a slot at 10:00 is the facts' own time, said shorter.
    const before = rest.slice(Math.max(0, match.index - 3), match.index).toLowerCase();
    const after = rest.slice(match.index + match[0].length, match.index + match[0].length + 8).toLowerCase();
    if (facts.fullHours.has(value) && (before === "at " || /^\s?(?:am|pm|a\.m\.|p\.m\.|o'clock|o’clock)\b/.test(after))) continue;
    return match[0] + (after.startsWith("%") ? "%" : "");
  }

  // Number words: "three exercises", "fifteen of eighteen", "twenty-one". Right when the number is in the facts.
  const lower = rest.toLowerCase();
  const words = [...lower.matchAll(/[a-z]+/g)];
  for (let i = 0; i < words.length; i += 1) {
    const word = words[i][0];
    const next = words[i + 1];
    // "twenty-one" or "twenty one" is one number.
    const joined = next !== undefined && /^[- ]$/.test(lower.slice(words[i].index + word.length, next.index));
    if (word in TENS && joined && next[0] in SMALL) {
      if (!facts.numbers.has(TENS[word] + SMALL[next[0]])) return `${word} ${next[0]}`;
      i += 1;
      continue;
    }
    const value = UNITS[word] ?? TENS[word];
    if (value !== undefined && !facts.numbers.has(value)) return word;
  }
  if (ONE_COUNTED.test(rest) && !facts.numbers.has(1)) return "one";
  return null;
}

// --- 5. Names -----------------------------------------------------------------------------------

const CALENDAR_NAMES = new Set([
  "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday",
  "january", "february", "april", "june", "july", "august", "september", "october", "november", "december",
  "jan", "feb", "apr", "jun", "jul", "aug", "sep", "sept", "oct", "nov", "dec",
]);
// Capitals that are not names: the pronoun, and three abbreviations.
const NOT_NAMES = new Set(["I", "OK", "AM", "PM"]);

/** The first capitalised word that is neither allowed nor an ordinary sentence start. Null when there is none. */
function inventedName(text: string, facts: FactsContent, config: CheckConfig): string | null {
  const allowed = new Set<string>([...ALLOWED_NAMES, ...facts.names]);
  for (const match of text.matchAll(/\b[A-Z][A-Za-z]*(?:[-'’][A-Za-z]+)*/g)) {
    const written = match[0];
    // "Nicolas's" is Nicolas; "You're" and "Let's" are you and let; "Pull-apart" is judged by its first part.
    const base = written.split(/['’]/)[0];
    const first = base.split("-")[0];
    if (allowed.has(base) || allowed.has(first) || NOT_NAMES.has(base)) continue;

    const lower = first.toLowerCase();
    // A weekday or a month is a claim about a day: it must be one of the facts' own labels, wherever it stands.
    if (CALENDAR_NAMES.has(lower)) return written;

    // At the start of a sentence a capital is ordinary, if the word is an ordinary word.
    const before = text.slice(0, match.index).replace(/["“”‘’'(\s]+$/u, "");
    const startsSentence = before === "" || /[.!?…:]$/u.test(before);
    if (startsSentence && (config.sentenceStarters.has(lower) || lower in UNITS || lower in TENS || lower in SMALL)) continue;
    return written;
  }
  return null;
}

// --- The check ----------------------------------------------------------------------------------

export function checkOutput<T extends ModelTask>(task: T, facts: FactsFor<T>, text: string, config: CheckConfig): Verdict {
  const limit = LENGTH_LIMITS[task];
  if (text.trim() === "") return reject("empty");
  if (text.length > limit) return reject(`longer than ${limit} characters (${text.length})`);

  const foreign = notEnglish(text);
  if (foreign) return reject(foreign);

  const blocked = blockedWord(text);
  if (blocked) return reject(`uses the blocked word "${blocked}"`);

  const content = readFacts(facts);
  const number = inventedNumber(text, content);
  if (number !== null) return reject(`the number "${number}" is not in the facts`);

  const name = inventedName(text, content, config);
  if (name !== null) return reject(`the name "${name}" is not in the facts`);

  return { ok: true };
}
