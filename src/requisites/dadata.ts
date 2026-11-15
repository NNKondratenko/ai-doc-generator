import type { Requisites } from './types.ts';

/**
 * Optional: fills name, КПП, ОГРН, address and the director from the ИНН via DaData «Найти компанию по ИНН».
 * Needs DADATA_API_KEY (free tier). Bank details are not public, so they still come from the pasted text.
 */
interface PartySuggestion {
  value: string;
  data: {
    type?: 'LEGAL' | 'INDIVIDUAL';
    inn?: string;
    kpp?: string | null;
    ogrn?: string | null;
    address?: { value?: string; unrestricted_value?: string } | null;
    management?: { name?: string; post?: string } | null;
    name?: { short_with_opf?: string; full_with_opf?: string } | null;
    fio?: { surname?: string; name?: string; patronymic?: string } | null;
  };
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();

export function fromParty(s: PartySuggestion): Partial<Requisites> {
  const d = s.data;
  const ip = d.type === 'INDIVIDUAL';
  const fio = d.fio ? [d.fio.surname, d.fio.name, d.fio.patronymic].filter(Boolean).join(' ') : null;
  const short = d.name?.short_with_opf ?? s.value;
  return {
    kind: ip ? 'ip' : 'legal',
    name: ip && fio ? `ИП ${fio}` : short.replace(/"([^"]+)"/, '«$1»'),
    inn: d.inn ?? null,
    kpp: d.kpp ?? null,
    ogrn: d.ogrn ?? null,
    address: d.address?.unrestricted_value ?? d.address?.value ?? null,
    signerPosition: ip ? null : d.management?.post ? cap(d.management.post) : null,
    signerName: ip ? fio : (d.management?.name ?? null),
  };
}

export async function lookupByInn(inn: string, apiKey = process.env.DADATA_API_KEY): Promise<Partial<Requisites> | null> {
  if (!apiKey) return null;
  const res = await fetch('https://suggestions.dadata.ru/suggestions/api/4_1/rs/findById/party', {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json', authorization: `Token ${apiKey}` },
    body: JSON.stringify({ query: inn, count: 1 }),
  });
  if (!res.ok) throw new Error(`DaData: HTTP ${res.status}`);
  const j = (await res.json()) as { suggestions?: PartySuggestion[] };
  const s = j.suggestions?.[0];
  return s ? fromParty(s) : null;
}
