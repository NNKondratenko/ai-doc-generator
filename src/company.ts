import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import type { VatRate } from './docs/generate.ts';
import { EMPTY, type Requisites } from './requisites/types.ts';

export interface Company {
  seller: Requisites;
  defaults: { city: string; vatRate: VatRate; prepaymentPercent: number; termDays: number };
}

export function loadCompany(path = process.env.COMPANY_CONFIG ?? 'config/company.yaml'): Company {
  const raw = (parse(readFileSync(path, 'utf8')) ?? {}) as Record<string, unknown>;
  const seller = { ...EMPTY } as Record<string, unknown>;
  for (const k of Object.keys(EMPTY)) if (raw[k] != null) seller[k] = String(raw[k]);
  const d = (raw.defaults ?? {}) as Record<string, unknown>;
  const vat = Number(d.vatRate ?? 0);
  return {
    seller: seller as unknown as Requisites,
    defaults: {
      city: String(d.city ?? 'Москва'),
      vatRate: ([0, 5, 7, 22].includes(vat) ? vat : 0) as VatRate,
      prepaymentPercent: Number(d.prepaymentPercent ?? 50),
      termDays: Number(d.termDays ?? 10),
    },
  };
}
