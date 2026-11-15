import petrovich from 'petrovich';

/** Russian grammatical cases, in the usual order. */
export const CASES = ['nominative', 'genitive', 'dative', 'accusative', 'instrumental', 'prepositional'] as const;
export type GCase = (typeof CASES)[number];
export type Gender = 'male' | 'female' | 'androgynous';

export interface Fio {
  last: string;
  first: string;
  middle: string;
}

export function splitFio(full: string): Fio | null {
  const p = full.trim().split(/\s+/);
  if (p.length !== 3) return null;
  return { last: p[0]!, first: p[1]!, middle: p[2]! };
}

export const joinFio = (f: Fio) => `${f.last} ${f.first} ${f.middle}`;

export function genderOf(f: Fio): Gender {
  return petrovich.detect_gender(f.middle);
}

/** Declines a nominative ФИО into the given case: Иванов Иван Иванович → Иванова Ивана Ивановича. */
export function decline(f: Fio, gcase: GCase, gender: Gender = genderOf(f)): Fio {
  if (gcase === 'nominative') return { ...f };
  const r = petrovich({ gender, first: f.first, middle: f.middle, last: f.last }, gcase);
  return { last: r.last ?? f.last, first: r.first ?? f.first, middle: r.middle ?? f.middle };
}

/** «Иванов И. И.» / «Иванов И.И.» in the given case (only the surname changes). */
export function shortForm(f: Fio, gcase: GCase, spaced = true): string {
  const d = decline(f, gcase);
  return `${d.last} ${f.first[0]}.${spaced ? ' ' : ''}${f.middle[0]}.`;
}

/** The genitive ФИО for «в лице …». */
export const fioGenitive = (full: string) => {
  const f = splitFio(full);
  return f ? joinFio(decline(f, 'genitive')) : full;
};

/** «Генеральный директор» → «генерального директора» (adjectives and the head noun; the tail stays as is). */
export function positionGenitive(position: string): string {
  const words = position.trim().split(/\s+/);
  const out: string[] = [];
  let i = 0;
  for (; i < words.length; i++) {
    const w = words[i]!.toLowerCase();
    if (/(ый|ой)$/.test(w)) out.push(w.replace(/(ый|ой)$/, 'ого'));
    else if (/[гкх]ий$/.test(w)) out.push(w.replace(/ий$/, 'ого'));
    else if (/ий$/.test(w)) out.push(w.replace(/ий$/, 'его'));
    else {
      // the head noun
      if (/ь$/.test(w)) out.push(w.replace(/ь$/, 'я'));
      else if (/а$/.test(w)) out.push(w.replace(/а$/, 'ы'));
      else out.push(`${w}а`);
      i++;
      break;
    }
  }
  return [...out, ...words.slice(i)].join(' ');
}
