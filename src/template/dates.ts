import { MONTHS_GEN } from '../docs/words.ts';

/** Dates as they are written in Russian documents, with enough detail to write a new date the same way. */
export interface DateMention {
  start: number;
  end: number;
  text: string;
  iso: string;
  format: { kind: 'numeric'; pad: boolean } | { kind: 'long'; quotes: boolean; pad: boolean; suffix: string };
}

const MONTHS = MONTHS_GEN.join('|');
const NUMERIC = /(?<![\d.])(\d{1,2})\.(\d{1,2})\.(\d{4})(?![\d.]\d)/g;
const LONG = new RegExp(`(«)?(\\d{1,2})(»)?\\s+(${MONTHS})\\s+(\\d{4})(\\s*(?:г\\.|года|г(?![а-яё])))?`, 'gi');

const iso = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const valid = (y: number, m: number, d: number) => m >= 1 && m <= 12 && d >= 1 && d <= new Date(Date.UTC(y, m, 0)).getUTCDate();

export function findDates(text: string): DateMention[] {
  const out: DateMention[] = [];
  for (const m of text.matchAll(LONG)) {
    const d = Number(m[2]);
    const mo = MONTHS_GEN.indexOf(m[4]!.toLowerCase()) + 1;
    const y = Number(m[5]);
    if (!valid(y, mo, d)) continue;
    out.push({
      start: m.index,
      end: m.index + m[0].length,
      text: m[0],
      iso: iso(y, mo, d),
      format: { kind: 'long', quotes: !!m[1], pad: m[2]!.length === 2, suffix: m[6] ?? '' },
    });
  }
  for (const m of text.matchAll(NUMERIC)) {
    const d = Number(m[1]);
    const mo = Number(m[2]);
    const y = Number(m[3]);
    if (!valid(y, mo, d) || out.some((o) => m.index < o.end && m.index + m[0].length > o.start)) continue;
    out.push({ start: m.index, end: m.index + m[0].length, text: m[0], iso: iso(y, mo, d), format: { kind: 'numeric', pad: m[1]!.length === 2 } });
  }
  return out.sort((a, b) => a.start - b.start);
}

/** Writes `isoDate` in the same style as the mention it replaces. */
export function formatLike(mention: DateMention, isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number) as [number, number, number];
  const f = mention.format;
  if (f.kind === 'numeric') return `${f.pad ? String(d).padStart(2, '0') : d}.${String(m).padStart(2, '0')}.${y}`;
  const day = f.pad ? String(d).padStart(2, '0') : String(d);
  return `${f.quotes ? `«${day}»` : day} ${MONTHS_GEN[m - 1]} ${y}${f.suffix}`;
}

/** Parses 15.11.2026 / 2026-11-15 / «15» ноября 2026 into ISO. */
export function parseDate(s: string): string | null {
  const t = s.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return t;
  return findDates(t)[0]?.iso ?? null;
}
