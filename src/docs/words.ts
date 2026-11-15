/** Amounts and dates written out in Russian, as accountants expect them on invoices and acts. */

const ONES_M = ['', 'один', 'два', 'три', 'четыре', 'пять', 'шесть', 'семь', 'восемь', 'девять'];
const ONES_F = ['', 'одна', 'две', 'три', 'четыре', 'пять', 'шесть', 'семь', 'восемь', 'девять'];
const TEENS = ['десять', 'одиннадцать', 'двенадцать', 'тринадцать', 'четырнадцать', 'пятнадцать', 'шестнадцать', 'семнадцать', 'восемнадцать', 'девятнадцать'];
const TENS = ['', '', 'двадцать', 'тридцать', 'сорок', 'пятьдесят', 'шестьдесят', 'семьдесят', 'восемьдесят', 'девяносто'];
const HUNDREDS = ['', 'сто', 'двести', 'триста', 'четыреста', 'пятьсот', 'шестьсот', 'семьсот', 'восемьсот', 'девятьсот'];

/** Picks the noun form for a number: 1 рубль, 2 рубля, 5 рублей. */
export function plural(n: number, forms: [string, string, string]): string {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return forms[0];
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return forms[1];
  return forms[2];
}

function triad(n: number, feminine: boolean): string[] {
  const out: string[] = [];
  const h = Math.floor(n / 100);
  const rest = n % 100;
  if (h) out.push(HUNDREDS[h]!);
  if (rest >= 10 && rest < 20) out.push(TEENS[rest - 10]!);
  else {
    if (rest >= 20) out.push(TENS[Math.floor(rest / 10)]!);
    const one = rest % 10;
    if (one) out.push((feminine ? ONES_F : ONES_M)[one]!);
  }
  return out;
}

const SCALES: { forms: [string, string, string]; feminine: boolean }[] = [
  { forms: ['', '', ''], feminine: false },
  { forms: ['тысяча', 'тысячи', 'тысяч'], feminine: true },
  { forms: ['миллион', 'миллиона', 'миллионов'], feminine: false },
  { forms: ['миллиард', 'миллиарда', 'миллиардов'], feminine: false },
];

/** Integer in words, masculine by default (for рубль). 0 → «ноль». */
export function numberInWords(n: number, feminine = false): string {
  if (!Number.isInteger(n) || n < 0 || n >= 1e12) throw new Error(`out of range: ${n}`);
  if (n === 0) return 'ноль';
  const parts: string[] = [];
  let scale = 0;
  let rest = n;
  while (rest > 0) {
    const t = rest % 1000;
    if (t) {
      const s = SCALES[scale]!;
      const words = triad(t, scale === 0 ? feminine : s.feminine);
      if (scale > 0) words.push(plural(t, s.forms));
      parts.unshift(words.join(' '));
    }
    rest = Math.floor(rest / 1000);
    scale++;
  }
  return parts.join(' ');
}

/** «Сорок две тысячи пятьсот рублей 00 копеек». */
export function rublesInWords(amount: number): string {
  const kop = Math.round(amount * 100);
  const rub = Math.floor(kop / 100);
  const k = kop % 100;
  const words = numberInWords(rub);
  return `${words.charAt(0).toUpperCase()}${words.slice(1)} ${plural(rub, ['рубль', 'рубля', 'рублей'])} ${String(k).padStart(2, '0')} ${plural(k, ['копейка', 'копейки', 'копеек'])}`;
}

/** 42500 → «42 500,00». */
export function money(amount: number): string {
  const [int, frac] = amount.toFixed(2).split('.') as [string, string];
  return `${int.replace(/\B(?=(\d{3})+(?!\d))/g, ' ')},${frac}`;
}

export const MONTHS_GEN = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];

/** ISO date → «15» ноября 2026 г. */
export function dateLong(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
  return `«${String(d).padStart(2, '0')}» ${MONTHS_GEN[m - 1]} ${y} г.`;
}

/** ISO date → 15.11.2026. */
export function dateShort(iso: string): string {
  const [y, m, d] = iso.split('-');
  return `${d}.${m}.${y}`;
}
