/** Company or sole-trader details, as they appear in contracts and invoices. Every field is optional until checked. */
export interface Requisites {
  /** legal = organisation (ООО, АО…), ip = индивидуальный предприниматель. */
  kind: 'legal' | 'ip' | null;
  /** Short name with legal form: ООО «Ромашка», ИП Иванов Иван Иванович. */
  name: string | null;
  inn: string | null;
  kpp: string | null;
  /** ОГРН (13 digits) or ОГРНИП (15 digits). */
  ogrn: string | null;
  address: string | null;
  bank: string | null;
  bik: string | null;
  /** Расчётный счёт. */
  account: string | null;
  /** Корреспондентский счёт банка. */
  corrAccount: string | null;
  /** Signer's position in the nominative case: «Генеральный директор». Empty for ИП. */
  signerPosition: string | null;
  /** Signer's full name in the nominative case: «Иванов Иван Иванович». */
  signerName: string | null;
  /** What the signer acts on: «Устава», «доверенности № 5 от 01.02.2026». Genitive, as used after «на основании». */
  basis: string | null;
  phone: string | null;
  email: string | null;
}

export const EMPTY: Requisites = {
  kind: null,
  name: null,
  inn: null,
  kpp: null,
  ogrn: null,
  address: null,
  bank: null,
  bik: null,
  account: null,
  corrAccount: null,
  signerPosition: null,
  signerName: null,
  basis: null,
  phone: null,
  email: null,
};

export interface Issue {
  field: keyof Requisites;
  message: string;
}
