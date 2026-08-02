/**
 * Pure index-ladder logic: which page of the book a customer's name belongs on,
 * and how names sort inside that page. No database, no framework.
 */

/** The 34 sections the physical ledger book uses, in book order. */
export const TELUGU_SECTIONS = [
  'అ', 'ఆ', 'ఇ', 'ఈ', 'ఉ', 'ఊ', 'ఎ', 'ఏ', 'ఐ', 'ఒ', 'ఓ', 'ఔ',
  'క', 'ఖ', 'గ', 'ఘ', 'చ', 'జ', 'ట', 'డ', 'త', 'ద', 'న', 'ప',
  'బ', 'మ', 'య', 'ర', 'ల', 'వ', 'శ', 'ష', 'స', 'హ',
] as const satisfies readonly string[];

export const ENGLISH_SECTIONS = [
  ...Array.from({ length: 26 }, (_, i) => String.fromCharCode(65 + i)),
  '#',
];

export const CATCH_ALL = '#';

/**
 * Telugu letters with no section of their own, mapped to the section they file
 * under. Aspirates fold onto their unaspirated pair, retroflexes onto the dental
 * the book already has. These are the debatable ones — change them here only.
 */
const FOLD: Record<string, string> = {
  'ఋ': 'ర', 'ౠ': 'ర', 'ఌ': 'ల', 'ఔ': 'ఔ',
  'ఙ': 'గ', 'ఛ': 'చ', 'ఝ': 'జ', 'ఞ': 'జ',
  'ఠ': 'ట', 'ఢ': 'డ', 'ణ': 'న',
  'థ': 'త', 'ధ': 'ద', 'ఫ': 'ప', 'భ': 'బ',
  'ళ': 'ల', 'ఴ': 'ల', 'ఱ': 'ర',
};

const TELUGU_SET = new Set<string>(TELUGU_SECTIONS);

/**
 * First character that is a letter, skipping only leading whitespace and
 * punctuation. A name that leads with something else non-letter (e.g. a
 * digit, as in "9 Star Farms") has no leading letter at all, so scanning
 * stops there instead of hunting further into the string for one.
 */
function firstLetter(name: string): string | null {
  const trimmed = name.trim();
  for (const ch of trimmed) {
    if (/\p{L}/u.test(ch)) return ch;
    if (/[\p{Zs}\p{P}]/u.test(ch)) continue;
    return null;
  }
  return null;
}

/**
 * The Telugu index section for a name. Vowel signs (matras) and conjunct marks
 * follow the base letter in Unicode, so the first letter is already the base:
 * కృష్ణ starts with క. Letters with no section fold via FOLD.
 */
export function teluguSection(name: string): string {
  const ch = firstLetter(name);
  if (!ch) return CATCH_ALL;
  if (TELUGU_SET.has(ch)) return ch;
  if (FOLD[ch]) return FOLD[ch];
  return CATCH_ALL;
}

/** The English index section: first letter A-Z, else the catch-all. */
export function englishSection(name: string): string {
  const ch = firstLetter(name);
  if (!ch) return CATCH_ALL;
  const upper = ch.toUpperCase();
  return /^[A-Z]$/.test(upper) ? upper : CATCH_ALL;
}

const COLLATORS = {
  te: new Intl.Collator('te', { sensitivity: 'base' }),
  en: new Intl.Collator('en', { sensitivity: 'base' }),
};

/** Sort comparator for names inside a section. */
export function compareNames(a: string, b: string, script: 'te' | 'en'): number {
  return COLLATORS[script].compare(a.trim(), b.trim());
}

/**
 * Best-effort English -> Telugu spelling, shown to the user as an editable
 * suggestion when creating a customer. It is never authoritative; the user's
 * typed Telugu name always wins.
 */
const ONSETS: [string, string][] = [
  ['kh', 'ఖ'], ['gh', 'ఘ'], ['ch', 'చ'], ['jh', 'ఝ'], ['th', 'త'],
  ['dh', 'ద'], ['ph', 'ఫ'], ['bh', 'భ'], ['sh', 'శ'], ['k', 'క'],
  ['g', 'గ'], ['c', 'క'], ['j', 'జ'], ['t', 'ట'], ['d', 'డ'],
  ['n', 'న'], ['p', 'ప'], ['b', 'బ'], ['m', 'మ'], ['y', 'య'],
  ['r', 'ర'], ['l', 'ల'], ['v', 'వ'], ['w', 'వ'], ['s', 'స'],
  ['h', 'హ'],
];

const MATRAS: Record<string, string> = {
  a: '', aa: 'ా', i: 'ి', ii: 'ీ', u: 'ు', uu: 'ూ',
  e: 'ె', ee: 'ే', ai: 'ై', o: 'ొ', oo: 'ో', au: 'ౌ',
};

const VOWELS: Record<string, string> = {
  a: 'అ', aa: 'ఆ', i: 'ఇ', ii: 'ఈ', u: 'ఉ', uu: 'ఊ',
  e: 'ఎ', ee: 'ఏ', ai: 'ఐ', o: 'ఒ', oo: 'ఓ', au: 'ఔ',
};

const HALANT = '్';

export function suggestTeluguName(english: string): string {
  return english
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map(transliterateWord)
    .join(' ');
}

function transliterateWord(word: string): string {
  const w = word.toLowerCase();
  let out = '';
  let i = 0;
  while (i < w.length) {
    const onset = ONSETS.find(([roman]) => w.startsWith(roman, i));
    if (onset) {
      i += onset[0].length;
      const vowel = readVowel(w, i);
      i += vowel.length;
      // No vowel after a consonant means a dead consonant: add the halant.
      out += onset[1] + (vowel ? MATRAS[vowel] : HALANT);
      continue;
    }
    const vowel = readVowel(w, i);
    if (vowel) {
      out += VOWELS[vowel];
      i += vowel.length;
      continue;
    }
    i += 1; // unmappable character — skip it
  }
  return out;
}

/** Longest vowel cluster at position i, e.g. "aa" before "a". */
function readVowel(w: string, i: number): string {
  for (const v of ['aa', 'ii', 'uu', 'ee', 'oo', 'ai', 'au', 'a', 'i', 'u', 'e', 'o']) {
    if (w.startsWith(v, i)) return v;
  }
  return '';
}
