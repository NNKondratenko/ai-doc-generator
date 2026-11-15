import { CASES, decline, genderOf, joinFio, type Fio, type GCase } from '../names.ts';

/** Finds full names (any case) and short forms in text, and works out the nominative form of each person. */

const W = '[А-ЯЁ][а-яё]+(?:-[А-ЯЁ][а-яё]+)?';
/** Patronymic in any case: Иванович/-а/-у/-ем/-е, Ивановна/-ы/-е/-у/-ой, Ильинична… */
const PATRONYMIC = '[А-ЯЁ][а-яё]+(?:ич(?:а|у|ем|е)?|(?:вн|чн)(?:а|ы|е|у|ой|ою))';
export const FULL_NAME = new RegExp(`(?<![А-ЯЁа-яё])(${W})\\s+([А-ЯЁ][а-яё]+)\\s+(${PATRONYMIC})(?![А-ЯЁа-яё])`, 'g');

const ENDINGS = ['', 'а', 'я', 'й', 'ь', 'о', 'е', 'ий', 'ый', 'ой', 'ая', 'яя', 'ия', 'ов', 'ев', 'ёв', 'ин', 'ын', 'ова', 'ева', 'ина', 'ына', 'ец', 'ок', 'ек', 'ич', 'вна', 'чна'];

function candidates(word: string): string[] {
  const out = new Set<string>([word]);
  for (let cut = 1; cut <= 3 && cut < word.length - 1; cut++) {
    const base = word.slice(0, word.length - cut);
    for (const e of ENDINGS) out.add(base + e);
  }
  // Letter pairs that never occur in Russian names (Софьа, Ильу): drop them.
  return [...out].filter((c) => !/ь[аоуыэ]|[аеёиоуыэюя]ь$|йй|[бвгджзклмнпрстфхцчшщ]й$|[^аеёиоуыэюя]ь[^аеёиоуыэюяьй]{2}/.test(c) || c === word);
}

const SURNAME_RANK = [/(ов|ев|ёв|ин|ын)$/, /(ова|ева|ёва|ина|ына)$/, /(ский|цкий|ская|цкая)$/, /(ый|ий|ая|яя)$/, /ой$/];
/** Нет «Любовя»: soft-sign names first, then the usual -а/-я/-й and consonant endings. */
const FIRST_RANK = [/[^аеёиоуыэюя]ь$/, /[аеёиоуыэюя]$|[аеиоуюя]й$|[бвгджзклмнпрстфхцчшщ]$/];
const rank = (w: string, ranks: RegExp[]) => {
  const i = ranks.findIndex((r) => r.test(w));
  return i < 0 ? ranks.length : i;
};

/**
 * Picks the most plausible nominative among candidates that decline to the found form.
 * petrovich leaves unknown words as they are, so the found word itself always "matches": it goes last.
 */
function pick(cands: string[], matches: (c: string) => boolean, found: string, ranks: RegExp[] = []): string | undefined {
  return cands
    .filter(matches)
    .sort((a, b) => Number(a === found) - Number(b === found) || rank(a, ranks) - rank(b, ranks) || Math.abs(a.length - found.length) - Math.abs(b.length - found.length))[0];
}

/** Guesses the nominative ФИО of a found form, e.g. «Петровой Анне Сергеевне» → Петрова Анна Сергеевна (dative). */
export function toNominative(found: Fio): { fio: Fio; gcase: GCase } | null {
  const lasts = candidates(found.last);
  const firsts = candidates(found.first);
  const middles = candidates(found.middle).filter((m) => /(ич|вна|чна)$/.test(m));
  for (const gcase of CASES) {
    for (const middle of middles) {
      const gender = genderOf({ last: '', first: '', middle });
      if (decline({ last: 'X', first: 'X', middle }, gcase, gender).middle !== found.middle) continue;
      const first = pick(firsts, (f) => decline({ last: 'X', first: f, middle }, gcase, gender).first === found.first, found.first, FIRST_RANK);
      if (!first) continue;
      const last = pick(lasts, (l) => decline({ last: l, first, middle }, gcase, gender).last === found.last, found.last, SURNAME_RANK);
      if (last) return { fio: { last, first, middle }, gcase };
    }
  }
  return null;
}

export interface Person {
  fio: Fio;
  /** Count of full-name and short-form occurrences in the document. */
  count: number;
  /** The forms as they appear in the text, for display. */
  forms: string[];
}

export function findPeople(paragraphs: string[]): Person[] {
  const map = new Map<string, Person>();
  for (const text of paragraphs) {
    for (const m of text.matchAll(FULL_NAME)) {
      const found = { last: m[1]!, first: m[2]!, middle: m[3]! };
      const nom = toNominative(found);
      if (!nom) continue;
      const key = joinFio(nom.fio);
      const p = map.get(key) ?? { fio: nom.fio, count: 0, forms: [] };
      map.set(key, p);
    }
  }
  // Count every form (full, «Фамилия И. О.», «И. О. Фамилия», «Имя Отчество») with the same matcher the filler uses.
  for (const p of map.values()) {
    for (const text of paragraphs) {
      for (const occ of personOccurrences(text, p.fio)) {
        p.count++;
        if (!p.forms.includes(occ.text)) p.forms.push(occ.text);
      }
    }
  }
  return [...map.values()].sort((a, b) => b.count - a.count);
}

export interface Occurrence {
  start: number;
  end: number;
  text: string;
  gcase: GCase;
  style: 'full' | 'short' | 'initialsFirst' | 'firstMiddle';
  upper: boolean;
  spaced: boolean;
}

/** Verbs and prepositions after which a person is in the accusative: «принять на работу Иванова», «назначить Иванова». */
const ACCUSATIVE_BEFORE =
  /(?:принять|назначить|уволить|перевести|направить|командировать|обязать|наградить|поощрить|премировать|освободить|ознакомить|уведомить|привлечь|включить|исключить|зачислить|отчислить|допустить|отстранить|признать|благодарим|прошу\s+принять)(?:\s+на\s+работу|\s+на\s+должность)?[\s:,]*$|(?:^|\s)(?:на|за|про|через|в)\s+$/i;

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const B = (s: string) => `(?<![А-ЯЁа-яё])${s}(?![А-ЯЁа-яё])`;

/** All mentions of the person in a paragraph, longest forms first, without overlaps. */
export function personOccurrences(text: string, fio: Fio): Occurrence[] {
  const found: Occurrence[] = [];
  const taken = (s: number, e: number) => found.some((o) => s < o.end && e > o.start);
  const I = esc(fio.first[0]!);
  const O = esc(fio.middle[0]!);
  for (const gcase of CASES) {
    const d = decline(fio, gcase);
    const patterns: [Occurrence['style'], string][] = [
      ['full', `${esc(d.last)}\\s+${esc(d.first)}\\s+${esc(d.middle)}`],
      ['short', `${esc(d.last)}\\s+${I}\\.(\\s?)${O}\\.`],
      ['initialsFirst', `${I}\\.(\\s?)${O}\\.\\s?${esc(d.last)}`],
      ['firstMiddle', `${esc(d.first)}\\s+${esc(d.middle)}`],
    ];
    for (const [style, src] of patterns) {
      for (const flags of ['g', 'gi'] as const) {
        for (const m of text.matchAll(new RegExp(B(src), flags))) {
          const s = m.index;
          const e = s + m[0].length;
          if (taken(s, e)) continue;
          const upper = m[0] === m[0].toUpperCase() && m[0] !== m[0].toLowerCase() && /[А-ЯЁ]{2}/.test(m[0]);
          if (flags === 'gi' && !upper) continue; // case-insensitive pass is only for ИВАНОВ ИВАН ИВАНОВИЧ
          found.push({ start: s, end: e, text: m[0], gcase, style, upper, spaced: (m[1] ?? '') !== '' });
        }
      }
    }
  }
  // A man's genitive and accusative look the same (Иванова Ивана), a woman's don't (Петровой Анны / Петрову Анну):
  // decide from the words before the mention.
  if (genderOf(fio) !== 'female') for (const o of found) if (o.gcase === 'genitive' && ACCUSATIVE_BEFORE.test(text.slice(Math.max(0, o.start - 40), o.start))) o.gcase = 'accusative';
  return found.sort((a, b) => a.start - b.start);
}

/** The same mention for another person: same case, same style, same capitalisation. */
export function renderOccurrence(o: Occurrence, fio: Fio): string {
  const d = decline(fio, o.gcase);
  const sp = o.spaced ? ' ' : '';
  const s =
    o.style === 'full'
      ? `${d.last} ${d.first} ${d.middle}`
      : o.style === 'short'
        ? `${d.last} ${fio.first[0]}.${sp}${fio.middle[0]}.`
        : o.style === 'initialsFirst'
          ? `${fio.first[0]}.${sp}${fio.middle[0]}. ${d.last}`
          : `${d.first} ${d.middle}`;
  return o.upper ? s.toUpperCase() : s;
}

/** Words that agree with the person's gender. Replaced only when the new person's gender differs. */
const GENDER_PAIRS: [string, string][] = [
  ['Уважаемый', 'Уважаемая'],
  ['именуемый', 'именуемая'],
  ['действующий', 'действующая'],
  ['действующего', 'действующей'],
  ['проживающий', 'проживающая'],
  ['проживающего', 'проживающей'],
  ['зарегистрированный', 'зарегистрированная'],
  ['гражданин', 'гражданка'],
  ['гражданина', 'гражданки'],
  ['ознакомлен', 'ознакомлена'],
  ['уведомлен', 'уведомлена'],
  ['согласен', 'согласна'],
];

export function genderWordOccurrences(text: string, from: 'male' | 'female'): { start: number; end: number; text: string }[] {
  const out: { start: number; end: number; text: string }[] = [];
  for (const [m, f] of GENDER_PAIRS) {
    const [src, dst] = from === 'male' ? [m, f] : [f, m];
    for (const hit of text.matchAll(new RegExp(B(`(${esc(src)})`), 'gi'))) {
      const w = hit[0];
      const rep = w === w.toUpperCase() ? dst.toUpperCase() : w[0] === w[0]!.toUpperCase() ? dst[0]!.toUpperCase() + dst.slice(1) : dst.toLowerCase();
      out.push({ start: hit.index, end: hit.index + w.length, text: rep });
    }
  }
  return out;
}
