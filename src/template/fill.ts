import JSZip from 'jszip';
import { genderOf, joinFio, splitFio, type Fio } from '../names.ts';
import { findDates, formatLike, parseDate, type DateMention } from './dates.ts';
import { loadDocx, rewriteDocx, type Replacement } from './docx-text.ts';
import { findPeople, genderWordOccurrences, personOccurrences, renderOccurrence, type Person } from './people.ts';

export interface Analysis {
  people: Person[];
  /** Distinct dates found, with how they are written. */
  dates: { iso: string; examples: string[]; count: number }[];
  paragraphs: number;
}

export async function analyze(bytes: Uint8Array): Promise<Analysis> {
  const doc = await loadDocx(bytes);
  const paragraphs = doc.parts.flatMap((p) => p.paragraphs);
  const dates = new Map<string, { iso: string; examples: string[]; count: number }>();
  for (const text of paragraphs) {
    for (const d of findDates(text)) {
      const e = dates.get(d.iso) ?? { iso: d.iso, examples: [], count: 0 };
      e.count++;
      if (!e.examples.includes(d.text)) e.examples.push(d.text);
      dates.set(d.iso, e);
    }
  }
  return { people: findPeople(paragraphs), dates: [...dates.values()], paragraphs: paragraphs.length };
}

export interface Row {
  fio: Fio;
  /** ISO; falls back to the common date of the batch. */
  date?: string;
}

/** «Петров Пётр Петрович; 01.12.2026» per line. Returns rows and the lines that could not be read. */
export function parseList(text: string): { rows: Row[]; errors: string[] } {
  const rows: Row[] = [];
  const errors: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const [namePart, datePart] = line.split(/[;\t|]/).map((s) => s.trim()) as [string, string | undefined];
    const fio = splitFio(namePart.replace(/,$/, ''));
    if (!fio || !/^[А-ЯЁ]/.test(fio.last)) {
      errors.push(`${line} — нужно «Фамилия Имя Отчество»`);
      continue;
    }
    const date = datePart ? parseDate(datePart) : null;
    if (datePart && !date) {
      errors.push(`${line} — не понял дату`);
      continue;
    }
    rows.push({ fio, date: date ?? undefined });
  }
  return { rows, errors };
}

export interface FillPlan {
  /** Who is mentioned in the template (nominative). */
  person: Fio;
  /** Which template dates to change (ISO). Others stay untouched. */
  dates: string[];
  /** Common new date for rows without their own. */
  date?: string;
  /** Also switch gender-agreeing words (именуемый → именуемая) when genders differ. Default true. */
  genderWords?: boolean;
}

export interface FillResult {
  name: string;
  bytes: Uint8Array;
  replaced: number;
}

export async function fillOne(template: Uint8Array, plan: FillPlan, row: Row): Promise<FillResult> {
  const doc = await loadDocx(template);
  const newDate = row.date ?? plan.date;
  const fromGender = genderOf(plan.person);
  const toGender = genderOf(row.fio);
  const switchGender = plan.genderWords !== false && fromGender !== toGender && fromGender !== 'androgynous' && toGender !== 'androgynous';

  const { bytes, count } = await rewriteDocx(doc, (text) => {
    const reps: Replacement[] = personOccurrences(text, plan.person).map((o) => ({ start: o.start, end: o.end, text: renderOccurrence(o, row.fio) }));
    const free = (s: number, e: number) => !reps.some((r) => s < r.end && e > r.start);
    if (newDate) {
      for (const d of findDates(text) as DateMention[]) {
        if (plan.dates.includes(d.iso) && free(d.start, d.end)) reps.push({ start: d.start, end: d.end, text: formatLike(d, newDate) });
      }
    }
    if (switchGender) {
      for (const w of genderWordOccurrences(text, fromGender as 'male' | 'female')) if (free(w.start, w.end)) reps.push(w);
    }
    return reps;
  });
  const f = row.fio;
  return { name: `${f.last} ${f.first[0]}.${f.middle[0]}.`, bytes, replaced: count };
}

/** Fills the template for every row and packs the results (plus a short report) into one ZIP. */
export async function fillAll(template: Uint8Array, plan: FillPlan, rows: Row[], templateName = 'Документ'): Promise<{ zip: Uint8Array; results: { fio: string; file: string; replaced: number }[] }> {
  const zip = new JSZip();
  const results: { fio: string; file: string; replaced: number }[] = [];
  const used = new Set<string>();
  const base = templateName.replace(/\.docx$/i, '');
  for (const row of rows) {
    const r = await fillOne(template, plan, row);
    let file = `${r.name} — ${base}.docx`;
    for (let i = 2; used.has(file); i++) file = `${r.name} (${i}) — ${base}.docx`;
    used.add(file);
    zip.file(file, r.bytes);
    results.push({ fio: joinFio(row.fio), file, replaced: r.replaced });
  }
  const report = ['ФИО;Файл;Замен', ...results.map((r) => `${r.fio};${r.file};${r.replaced}`)].join('\r\n');
  zip.file('отчёт.csv', '﻿' + report);
  return { zip: await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }), results };
}
