import type { TranscriptWord } from "@engine/transcript";

/**
 * Number detection and classification (§10.4).
 *
 * Entirely deterministic. "90%", "$500", "24 hours" and "2027" demand different
 * treatments, and that distinction is pattern matching, not judgement — so it
 * belongs in tested code rather than a prompt. The model only says whether a
 * figure *matters*; this decides what it *is*.
 */

export type NumberType =
  | "integer"
  | "decimal"
  | "percentage"
  | "currency"
  | "duration"
  | "date"
  | "time"
  | "quantity"
  | "ranking";

export interface DetectedNumber {
  rawText: string;
  value: number;
  type: NumberType;
  currency?: string;
  unit?: string;
  startWordId: string;
  endWordId: string;
  /** Timeline seconds covering the spoken figure. */
  start: number;
  end: number;
  /** 0–1. Low means "mentioned in passing"; high means "put it on screen". */
  importance: number;
  /** Why it was rejected, when importance is 0. */
  rejectedReason?: string;
}

// ─── Word lists ──────────────────────────────────────────────────────────────

const NUMBER_WORDS: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7,
  eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13,
  fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18,
  nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60,
  seventy: 70, eighty: 80, ninety: 90, hundred: 100, thousand: 1000,
  million: 1_000_000, billion: 1_000_000_000,
  // Arabic
  صفر: 0, واحد: 1, اثنين: 2, ثلاثة: 3, أربعة: 4, خمسة: 5, ستة: 6, سبعة: 7,
  ثمانية: 8, تسعة: 9, عشرة: 10, عشرين: 20, ثلاثين: 30, أربعين: 40, خمسين: 50,
  ستين: 60, سبعين: 70, ثمانين: 80, تسعين: 90, مئة: 100, مائة: 100, ألف: 1000,
  الف: 1000, مليون: 1_000_000,
};

const ORDINAL_WORDS: Record<string, number> = {
  first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7,
  eighth: 8, ninth: 9, tenth: 10,
  الأول: 1, الأولى: 1, الثاني: 2, الثانية: 2, الثالث: 3, الثالثة: 3,
};

const MULTIPLIERS: Record<string, number> = {
  hundred: 100, thousand: 1000, million: 1_000_000, billion: 1_000_000_000,
  k: 1000, m: 1_000_000, مئة: 100, مائة: 100, ألف: 1000, الف: 1000, مليون: 1_000_000,
};

const PERCENT_WORDS = new Set(["percent", "percentage", "%", "بالمئة", "بالمائة", "٪"]);

const CURRENCY_SYMBOLS: Record<string, string> = {
  $: "USD", "£": "GBP", "€": "EUR", "¥": "JPY", "﷼": "SAR", "ج.م": "EGP",
};

const CURRENCY_WORDS: Record<string, string> = {
  dollar: "USD", dollars: "USD", pound: "GBP", pounds: "GBP", euro: "EUR",
  euros: "EUR", riyal: "SAR", riyals: "SAR", جنيه: "EGP", ريال: "SAR", دولار: "USD",
};

const DURATION_UNITS = new Set([
  "second", "seconds", "minute", "minutes", "hour", "hours", "day", "days",
  "week", "weeks", "month", "months", "year", "years",
  "ثانية", "ثواني", "دقيقة", "دقائق", "ساعة", "ساعات", "يوم", "أيام",
  "أسبوع", "شهر", "شهور", "سنة", "سنوات", "عام",
]);

/** Units that make a figure a countable quantity rather than a bare number. */
const QUANTITY_UNITS = new Set([
  "steps", "step", "ways", "way", "tips", "tip", "reasons", "reason",
  "things", "people", "customers", "clients", "times", "x",
  "خطوات", "خطوة", "طرق", "أسباب", "أشياء", "ناس", "عملاء", "مرات", "أسرة",
]);

// ─── Detection ───────────────────────────────────────────────────────────────

/**
 * Scans a word run for figures worth animating.
 *
 * `words` should be the words of one sentence, in order.
 */
export function detectNumbers(words: TranscriptWord[]): DetectedNumber[] {
  const found: DetectedNumber[] = [];
  let index = 0;

  while (index < words.length) {
    const match = matchNumberAt(words, index);
    if (!match) {
      index++;
      continue;
    }
    found.push(match.number);
    index = match.nextIndex;
  }

  return applyRepetitionPenalty(found);
}

interface Match {
  number: DetectedNumber;
  nextIndex: number;
}

function matchNumberAt(words: TranscriptWord[], start: number): Match | undefined {
  const parsed = parseNumberRun(words, start);
  if (!parsed) return undefined;

  let { value, endIndex } = parsed;
  let type: NumberType = Number.isInteger(value) ? "integer" : "decimal";
  let currency: string | undefined;
  let unit: string | undefined;

  // Currency written before the figure: "$500".
  const leading = words[start].text.trim();
  for (const [symbol, code] of Object.entries(CURRENCY_SYMBOLS)) {
    if (leading.startsWith(symbol)) {
      type = "currency";
      currency = code;
    }
  }

  // Look at the following word for a unit that reclassifies the figure.
  const next = words[endIndex + 1];
  const nextText = next?.normalizedText ?? "";

  if (PERCENT_WORDS.has(nextText) || leading.endsWith("%")) {
    type = "percentage";
    if (PERCENT_WORDS.has(nextText)) endIndex += 1;
  } else if (CURRENCY_WORDS[nextText]) {
    type = "currency";
    currency = CURRENCY_WORDS[nextText];
    endIndex += 1;
  } else if (DURATION_UNITS.has(nextText)) {
    type = "duration";
    unit = nextText;
    endIndex += 1;
  } else if (QUANTITY_UNITS.has(nextText)) {
    type = "quantity";
    unit = nextText;
    endIndex += 1;
  } else if (isLikelyYear(value, leading)) {
    type = "date";
  } else if (isLikelyClockTime(leading)) {
    type = "time";
  }

  if (parsed.ordinal) type = "ranking";

  const first = words[start];
  const last = words[endIndex];
  const rawText = words
    .slice(start, endIndex + 1)
    .map((w) => w.text.trim())
    .join(" ");

  const { importance, rejectedReason } = scoreNumber({
    value,
    type,
    rawText,
    words,
    start,
    endIndex,
  });

  return {
    number: {
      rawText,
      value,
      type,
      currency,
      unit,
      startWordId: first.id,
      endWordId: last.id,
      start: first.start,
      end: last.end,
      importance,
      rejectedReason,
    },
    nextIndex: endIndex + 1,
  };
}

/** Parses digits or a spelled-out run such as "two hundred fifty". */
function parseNumberRun(
  words: TranscriptWord[],
  start: number,
): { value: number; endIndex: number; ordinal: boolean } | undefined {
  const first = words[start];
  if (!first) return undefined;

  const cleaned = first.text.replace(/[^0-9.,%$£€¥]/g, "");
  const digits = cleaned.replace(/[,%$£€¥]/g, "");

  // Digit form.
  if (digits.length > 0 && /\d/.test(digits)) {
    const value = Number(digits);
    if (!Number.isFinite(value)) return undefined;

    // A following multiplier word: "5 million".
    const next = words[start + 1];
    const multiplier = next ? MULTIPLIERS[next.normalizedText] : undefined;
    if (multiplier) {
      return { value: value * multiplier, endIndex: start + 1, ordinal: false };
    }
    return { value, endIndex: start, ordinal: false };
  }

  // Ordinal word: "first".
  const ordinalValue = ORDINAL_WORDS[first.normalizedText];
  if (ordinalValue !== undefined) {
    return { value: ordinalValue, endIndex: start, ordinal: true };
  }

  // Spelled-out run.
  if (NUMBER_WORDS[first.normalizedText] === undefined) return undefined;

  let total = 0;
  let current = 0;
  let endIndex = start - 1;

  for (let i = start; i < words.length; i++) {
    const token = words[i].normalizedText;
    const word = NUMBER_WORDS[token];
    if (word === undefined) {
      // "and" inside "one hundred and fifty" does not end the run.
      if ((token === "and" || token === "و") && i > start && words[i + 1] !== undefined &&
          NUMBER_WORDS[words[i + 1].normalizedText] !== undefined) {
        continue;
      }
      break;
    }

    if (word === 100) {
      current = (current || 1) * 100;
    } else if (word >= 1000) {
      total += (current || 1) * word;
      current = 0;
    } else {
      current += word;
    }
    endIndex = i;
  }

  if (endIndex < start) return undefined;
  return { value: total + current, endIndex, ordinal: false };
}

function isLikelyYear(value: number, raw: string): boolean {
  return (
    Number.isInteger(value) &&
    value >= 1900 &&
    value <= 2100 &&
    /^\d{4}$/.test(raw.replace(/\D/g, ""))
  );
}

function isLikelyClockTime(raw: string): boolean {
  return /^\d{1,2}:\d{2}/.test(raw) || /\d\s*(am|pm)/i.test(raw);
}

// ─── Scoring ─────────────────────────────────────────────────────────────────

/**
 * Decides whether a figure earns screen time (§10.4 "do not animate numbers
 * that are incidental").
 */
function scoreNumber(input: {
  value: number;
  type: NumberType;
  rawText: string;
  words: TranscriptWord[];
  start: number;
  endIndex: number;
}): { importance: number; rejectedReason?: string } {
  const { value, type, rawText, words, start } = input;

  // Structural rejections.
  if (/^\+?\d[\d\s-]{7,}$/.test(rawText.replace(/\s/g, " "))) {
    return { importance: 0, rejectedReason: "looks like a phone number" };
  }
  if (/[a-z]\d|\d[a-z]/i.test(rawText.replace(/\s/g, ""))) {
    return { importance: 0, rejectedReason: "looks like a product code" };
  }
  // Raw text, not normalized: normalization strips the dot that makes
  // "example.com" recognisable as a domain.
  const context = words
    .slice(Math.max(0, start - 2), start + 3)
    .map((w) => w.text.toLowerCase())
    .join(" ");
  if (/https?:|www\.|\.com|\.net|\.org|\.io|@/.test(context)) {
    return { importance: 0, rejectedReason: "part of a URL or address" };
  }

  let score = 0.35;

  // Types that carry a claim are worth showing; bare counts usually are not.
  switch (type) {
    case "percentage":
      score += 0.4;
      break;
    case "currency":
      score += 0.35;
      break;
    case "ranking":
      score += 0.2;
      break;
    case "quantity":
      score += 0.15;
      break;
    case "duration":
      score += 0.15;
      break;
    case "date":
      score -= 0.1;
      break;
    case "time":
      score -= 0.1;
      break;
    default:
      break;
  }

  // Round, large figures read as headline statistics.
  if (value >= 1000) score += 0.15;
  if (value >= 1_000_000) score += 0.1;

  // "one" and "two" are almost always ordinary speech, not statistics.
  if (type === "integer" && value <= 3) score -= 0.3;

  return { importance: Math.max(0, Math.min(1, score)) };
}

/**
 * Penalises figures repeated within the same run — the fifth "five" in a video
 * is not worth an animation (§10.4).
 */
function applyRepetitionPenalty(numbers: DetectedNumber[]): DetectedNumber[] {
  const seen = new Map<string, number>();
  return numbers.map((number) => {
    const key = `${number.type}:${number.value}`;
    const count = seen.get(key) ?? 0;
    seen.set(key, count + 1);
    if (count === 0) return number;
    return {
      ...number,
      importance: Math.max(0, number.importance - 0.25 * count),
      rejectedReason: count >= 2 ? "repeated too often" : number.rejectedReason,
    };
  });
}

/** Formats a detected number the way it should appear on screen. */
export function formatNumber(number: Pick<DetectedNumber, "value" | "type" | "currency" | "unit">): {
  displayFormat: "integer" | "decimal" | "percentage" | "currency" | "duration" | "ordinal" | "quantity";
  prefix: string;
  suffix: string;
  decimals: number;
} {
  const decimals = Number.isInteger(number.value) ? 0 : 1;

  switch (number.type) {
    case "percentage":
      return { displayFormat: "percentage", prefix: "", suffix: "%", decimals };
    case "currency":
      return {
        displayFormat: "currency",
        prefix: currencyPrefix(number.currency),
        suffix: "",
        decimals,
      };
    case "duration":
      return { displayFormat: "duration", prefix: "", suffix: ` ${number.unit ?? ""}`.trimEnd(), decimals };
    case "quantity":
      return { displayFormat: "quantity", prefix: "", suffix: ` ${number.unit ?? ""}`.trimEnd(), decimals };
    case "ranking":
      return { displayFormat: "ordinal", prefix: "#", suffix: "", decimals: 0 };
    case "decimal":
      return { displayFormat: "decimal", prefix: "", suffix: "", decimals: Math.max(decimals, 1) };
    default:
      return { displayFormat: "integer", prefix: "", suffix: "", decimals: 0 };
  }
}

function currencyPrefix(code?: string): string {
  switch (code) {
    case "USD":
      return "$";
    case "GBP":
      return "£";
    case "EUR":
      return "€";
    case "SAR":
      return "﷼";
    case "EGP":
      return "E£";
    default:
      return "";
  }
}
