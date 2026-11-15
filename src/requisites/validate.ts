import type { Issue, Requisites } from './types.ts';

const digits = (s: string) => [...s].map(Number);

/** ИНН organisation (10 digits) or person / ИП (12 digits), with check digits. */
export function isValidInn(inn: string): boolean {
  if (!/^\d{10}$|^\d{12}$/.test(inn) || /^0+$/.test(inn)) return false;
  const d = digits(inn);
  const check = (weights: number[]) => (weights.reduce((s, w, i) => s + w * d[i]!, 0) % 11) % 10;
  if (d.length === 10) return check([2, 4, 10, 3, 5, 9, 4, 6, 8]) === d[9];
  return check([7, 2, 4, 10, 3, 5, 9, 4, 6, 8]) === d[10] && check([3, 7, 2, 4, 10, 3, 5, 9, 4, 6, 8]) === d[11];
}

/** ОГРН (13) or ОГРНИП (15): the last digit is the remainder of the rest by 11 (13 for ОГРНИП), mod 10. */
export function isValidOgrn(ogrn: string): boolean {
  if (!/^\d{13}$|^\d{15}$/.test(ogrn)) return false;
  const body = BigInt(ogrn.slice(0, -1));
  const mod = ogrn.length === 13 ? 11n : 13n;
  return Number((body % mod) % 10n) === Number(ogrn.at(-1));
}

export const isValidKpp = (kpp: string) => /^\d{4}[\dA-Z]{2}\d{3}$/.test(kpp);
export const isValidBik = (bik: string) => /^04\d{7}$/.test(bik);

function accountKey(prefix: string, account: string): boolean {
  const weights = [7, 1, 3];
  const all = digits(prefix + account);
  return all.reduce((s, d, i) => s + ((d * weights[i % 3]!) % 10), 0) % 10 === 0;
}

/** Расчётный счёт: 20 digits, control key computed with the last 3 digits of the БИК. */
export function isValidAccount(account: string, bik: string): boolean {
  return /^\d{20}$/.test(account) && /^\d{9}$/.test(bik) && accountKey(bik.slice(-3), account);
}

/** Корр. счёт: control key computed with "0" + digits 5–6 of the БИК. */
export function isValidCorrAccount(corr: string, bik: string): boolean {
  return /^301\d{17}$/.test(corr) && /^\d{9}$/.test(bik) && accountKey('0' + bik.slice(4, 6), corr);
}

/** Problems a person should look at before the documents go out. */
export function check(r: Requisites): Issue[] {
  const issues: Issue[] = [];
  if (!r.name) issues.push({ field: 'name', message: 'Не найдено название организации' });
  if (!r.inn) issues.push({ field: 'inn', message: 'Не найден ИНН' });
  else if (!isValidInn(r.inn)) issues.push({ field: 'inn', message: 'ИНН не проходит проверку контрольной суммы' });
  if (r.inn && r.kind === 'legal' && r.inn.length !== 10) issues.push({ field: 'inn', message: 'У организации ИНН из 10 цифр' });
  if (r.inn && r.kind === 'ip' && r.inn.length !== 12) issues.push({ field: 'inn', message: 'У ИП ИНН из 12 цифр' });
  if (r.kind === 'legal' && !r.kpp) issues.push({ field: 'kpp', message: 'Не найден КПП' });
  if (r.kpp && !isValidKpp(r.kpp)) issues.push({ field: 'kpp', message: 'КПП — 9 символов' });
  if (r.ogrn && !isValidOgrn(r.ogrn)) issues.push({ field: 'ogrn', message: 'ОГРН не проходит проверку контрольной суммы' });
  if (!r.bik) issues.push({ field: 'bik', message: 'Не найден БИК' });
  else if (!isValidBik(r.bik)) issues.push({ field: 'bik', message: 'БИК российского банка — 9 цифр, начинается с 04' });
  if (!r.account) issues.push({ field: 'account', message: 'Не найден расчётный счёт' });
  else if (r.bik && !isValidAccount(r.account, r.bik)) issues.push({ field: 'account', message: 'Расчётный счёт не сходится с БИК (контрольный ключ)' });
  if (r.corrAccount && r.bik && !isValidCorrAccount(r.corrAccount, r.bik)) issues.push({ field: 'corrAccount', message: 'Корр. счёт не сходится с БИК' });
  if (!r.signerName) issues.push({ field: 'signerName', message: 'Не найден подписант (ФИО руководителя)' });
  return issues;
}

/** Appends a valid check digit, for building test data. */
export function withInnCheck(first9: string): string {
  for (let c = 0; c < 10; c++) if (isValidInn(first9 + c)) return first9 + c;
  throw new Error('unreachable');
}

/** Finds the 20-digit account with a valid key for the given 19-digit prefix (the key is digit 9). */
export function fixAccountKey(account: string, bik: string, corr = false): string {
  for (let k = 0; k < 10; k++) {
    const a = account.slice(0, 8) + k + account.slice(9);
    if (corr ? isValidCorrAccount(a, bik) : isValidAccount(a, bik)) return a;
  }
  throw new Error('no key');
}
