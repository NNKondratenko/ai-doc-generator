import { isValidAccount, isValidBik, isValidCorrAccount, isValidInn, isValidOgrn } from './validate.ts';
import { EMPTY, type Requisites } from './types.ts';

/**
 * Rule-based extraction of company details from pasted text (a card from a website, an email signature,
 * a block copied from an invoice). Works offline; the AI step fills what rules can't (names, positions, cases).
 */

const FORMS = 'ООО|АО|ПАО|ЗАО|НАО|ОАО|АНО|НКО|ГУП|МУП|ФГУП|ТОО';
const FULL_FORMS: Record<string, string> = {
  'общество с ограниченной ответственностью': 'ООО',
  'публичное акционерное общество': 'ПАО',
  'непубличное акционерное общество': 'НАО',
  'закрытое акционерное общество': 'ЗАО',
  'акционерное общество': 'АО',
};
const POSITIONS = ['Генеральный директор', 'Исполнительный директор', 'Управляющий', 'Директор', 'Президент', 'Председатель правления'];
const FIO = '[А-ЯЁ][а-яё]+(?:-[А-ЯЁ][а-яё]+)?\\s+[А-ЯЁ][а-яё]+\\s+[А-ЯЁ][а-яё]+';

const first = (text: string, re: RegExp) => re.exec(text)?.[1]?.trim() ?? null;
const clean = (s: string | null) => (s ? s.replace(/\s+/g, ' ').replace(/[;,.]+$/, '').trim() || null : null);

/** Puts Russian quotes around the name: ООО "Ромашка" → ООО «Ромашка». */
export function normalizeName(name: string): string {
  let n = name.replace(/\s+/g, ' ').trim();
  for (const [full, short] of Object.entries(FULL_FORMS)) {
    const re = new RegExp(`^${full}\\s*`, 'i');
    if (re.test(n)) n = `${short} ${n.replace(re, '')}`;
  }
  const m = new RegExp(`^(${FORMS})\\s*["“«']?(.+?)["”»']?$`).exec(n);
  return m ? `${m[1]} «${m[2]!.replace(/^["“«']|["”»']$/g, '')}»` : n;
}

export function parseRequisites(text: string): Requisites {
  const t = text.replace(/ /g, ' ');
  const r: Requisites = { ...EMPTY };

  // Labelled numbers first; "ИНН/КПП 7701234567/770101001" is common on invoices.
  const innKpp = /ИНН\s*\/\s*КПП[:\s№]*(\d{10}|\d{12})\s*\/\s*(\d{9})/i.exec(t);
  r.inn = innKpp?.[1] ?? first(t, /ИНН[:\s№]*(\d{12}|\d{10})(?!\d)/i);
  r.kpp = innKpp?.[2] ?? first(t, /КПП[:\s№]*(\d{4}[\dA-Z]{2}\d{3})(?!\d)/i);
  r.ogrn = first(t, /ОГРН(?:ИП)?[:\s№]*(\d{15}|\d{13})(?!\d)/i);
  r.bik = first(t, /БИК[:\s№]*(\d{9})(?!\d)/i);
  r.account = first(t, /(?:р\s*\/\s*с(?:ч(?:[её]т)?)?|расч[её]тный\s+сч[её]т|сч[её]т\s+получателя)[:\s.№]*(\d{20})(?!\d)/i);
  r.corrAccount = first(t, /(?:к\s*\/\s*с(?:ч(?:[её]т)?)?|корр?\.?\s*(?:респондентский)?\s*сч[её]т)[:\s.№]*(\d{20})(?!\d)/i);

  // Unlabelled numbers: accept only what passes a checksum.
  const nums = [...t.matchAll(/(?<!\d)(\d{9}|\d{10}|\d{12}|\d{13}|\d{15}|\d{20})(?!\d)/g)].map((m) => m[1]!);
  r.inn ??= nums.find((n) => (n.length === 10 || n.length === 12) && isValidInn(n)) ?? null;
  r.ogrn ??= nums.find((n) => (n.length === 13 || n.length === 15) && isValidOgrn(n)) ?? null;
  r.bik ??= nums.find((n) => n.length === 9 && isValidBik(n)) ?? null;
  if (r.bik) {
    r.account ??= nums.find((n) => n.length === 20 && isValidAccount(n, r.bik!)) ?? null;
    r.corrAccount ??= nums.find((n) => n.length === 20 && isValidCorrAccount(n, r.bik!)) ?? null;
  }

  // Name: ООО «…», АО "…", full legal form, or ИП Фамилия Имя Отчество.
  const fullForm = Object.keys(FULL_FORMS).join('|');
  // Skip the bank's own name («Банк: ПАО «…»», «в АО «…»»).
  const notBank = (name: string, at: number) => {
    const lineStart = t.lastIndexOf('\n', at) + 1;
    return !/банк/i.test(name) && !/^\s*банк|\sв\s*$/i.test(t.slice(lineStart, at + 1));
  };
  const labelled = first(t, /(?:полное\s+|сокращ[её]нное\s+)?наименование(?:\s+организации)?\s*[:\-–]\s*([^\n]+)/i);
  const orgMatches = [
    ...t.matchAll(new RegExp(`((?:${fullForm})\\s*[«"“][^»"”\\n]+[»"”])`, 'gi')),
    ...t.matchAll(new RegExp(`(?:^|[\\s:])((?:${FORMS})\\s*[«"“][^»"”\\n]+[»"”])`, 'g')),
  ].filter((m) => notBank(m[1]!, m.index));
  const org = labelled && !/банк/i.test(labelled) ? labelled : orgMatches[0]?.[1];
  const ip = new RegExp(`(?:^|[\\s:])(?:ИП|Индивидуальный предприниматель)\\s+(${FIO})`).exec(t)?.[1];
  if (org) {
    r.kind = 'legal';
    r.name = normalizeName(org);
  } else if (ip) {
    r.kind = 'ip';
    r.name = `ИП ${ip.replace(/\s+/g, ' ')}`;
    r.signerName = ip.replace(/\s+/g, ' ');
  }
  r.kind ??= r.inn?.length === 12 || r.ogrn?.length === 15 ? 'ip' : r.inn || r.kpp ? 'legal' : null;

  r.address = clean(first(t, /(?:юридический\s+адрес|юр\.?\s*адрес|адрес(?:\s+регистрации)?)\s*[:\-–]\s*([^\n]+)/i));
  r.bank = clean(first(t, /(?:банк(?:\s+получателя)?|в\s+банке)\s*[:\-–]\s*([^\n]+?)(?:,?\s*БИК.*)?$/im)) ?? clean(first(t, /(?:^|\s)в\s+((?:ПАО|АО|ООО)\s+[^\n,]*?(?:БАНК|Банк|банк)[^\n,]*)/m));

  for (const pos of POSITIONS) {
    const m = new RegExp(`${pos}\\s*[:\\-–]?\\s*(${FIO})`, 'i').exec(t);
    if (m) {
      r.signerPosition = pos;
      r.signerName = m[1]!.replace(/\s+/g, ' ');
      break;
    }
  }
  if (r.signerName) r.basis = r.kind === 'ip' ? null : 'Устава';

  r.phone = clean(first(t, /(?:тел(?:ефон)?\.?|phone)\s*[:\-–]?\s*(\+?[\d\s()\-]{10,20}\d)/i));
  r.email = first(t, /([\w.+-]+@[\w-]+\.[\w.-]+)/);
  return r;
}
