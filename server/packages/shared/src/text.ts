/**
 * Text folding for matching.
 *
 * Used wherever a model's spelling of a word has to be reconciled against the
 * transcript's, and wherever a keyword is matched against an asset tag.
 *
 * Arabic needs more than lowercasing. Clitics attach directly to the word —
 * `وبيخدعوك` is `و` ("and") + `بيخدعوك` — and the same letter has several
 * orthographic forms (`أ إ آ` for alef, `ة`/`ه`, `ى`/`ي`). A model asked for a
 * keyword routinely returns the bare stem or a normalised spelling, so exact
 * comparison discards words that are genuinely present.
 */

/** Arabic diacritics (harakat, shadda, sukun) and the tatweel elongation mark. */
const ARABIC_DIACRITICS = /[ً-ْٰـ]/g;

/**
 * Proclitics that attach to the front of an Arabic word, longest first so that
 * `وال` is stripped before `و`.
 */
const ARABIC_PREFIXES = ["وال", "بال", "كال", "فال", "لل", "ال", "بي", "و", "ف", "ب", "ك", "ل"];

const PUNCTUATION = /[.,!?;:"'`«»…—–()[\]{}؛؟،۔]/g;

/** Lowercased, punctuation-free, diacritic-free form. */
export function foldText(text: string): string {
  return text
    .toLowerCase()
    .replace(PUNCTUATION, "")
    .replace(ARABIC_DIACRITICS, "")
    // Unify the orthographic variants that carry no distinction here.
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .trim();
}

/**
 * `foldText` plus leading Arabic clitics removed.
 *
 * Clitics stack — `وبيخدعوك` is `و` ("and") + `بي` (imperfect-verb prefix) +
 * `خدعوك` — so stripping runs for up to two rounds. Each round only strips
 * when a usable stem remains, so `بال` off a four-letter word does not leave
 * noise that then matches everything.
 */
export function stemText(text: string): string {
  let stem = foldText(text);
  for (let round = 0; round < 2; round++) {
    const prefix = ARABIC_PREFIXES.find(
      (p) => stem.startsWith(p) && stem.length - p.length >= 3,
    );
    if (!prefix) break;
    stem = stem.slice(prefix.length);
  }
  return stem;
}

export type MatchTier = "exact" | "stem" | "loose" | "none";

/**
 * How closely two words match, from strongest to weakest.
 *
 *  - `exact` — identical once folded (case, punctuation, diacritics only).
 *  - `stem`  — identical once a clitic is also removed. This is still the same
 *    word, not a fuzzy guess — `والتبرع` and `تبرع` are "donation" with and
 *    without "and" attached — so callers should weight it close to `exact`,
 *    not as a weak partial match.
 *  - `loose` — one is a long-enough substring of the other. Genuinely weaker:
 *    this is what catches plurals and inflections, but also false positives,
 *    so it is gated on length.
 *
 * Exposed as a tier rather than a boolean because treating a stem match the
 * same as a substring containment match under-scored genuine matches enough
 * to fall below a selection threshold — e.g. "الأمان" against the tag "أمان".
 */
export function matchTier(a: string, b: string, minContainmentLength = 4): MatchTier {
  const fa = foldText(a);
  const fb = foldText(b);
  if (!fa || !fb) return "none";
  if (fa === fb) return "exact";

  const sa = stemText(a);
  const sb = stemText(b);
  if (sa === sb || sa === fb || sb === fa) return "stem";

  const shorter = sa.length <= sb.length ? sa : sb;
  const longer = sa.length <= sb.length ? sb : sa;
  if (shorter.length >= minContainmentLength && longer.includes(shorter)) return "loose";

  return "none";
}

/** Whether two words should be treated as the same, at any tier. */
export function looseEquals(a: string, b: string, minContainmentLength = 4): boolean {
  return matchTier(a, b, minContainmentLength) !== "none";
}
