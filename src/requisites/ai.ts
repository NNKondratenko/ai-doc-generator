import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';
import { parseRequisites } from './parse.ts';
import type { Requisites } from './types.ts';
import { isValidAccount, isValidCorrAccount, isValidInn, isValidOgrn } from './validate.ts';

const field = z.string().nullable();
const Extracted = z.object({
  kind: z.enum(['legal', 'ip']).nullable(),
  name: field.describe('Краткое название с формой: ООО «Ромашка», АО «Альфа», ИП Иванов Иван Иванович'),
  inn: field,
  kpp: field,
  ogrn: field.describe('ОГРН или ОГРНИП, только цифры'),
  address: field.describe('Юридический адрес'),
  bank: field.describe('Название банка'),
  bik: field,
  account: field.describe('Расчётный счёт, 20 цифр'),
  corrAccount: field.describe('Корреспондентский счёт, 20 цифр'),
  signerPosition: field.describe('Должность подписанта в именительном падеже: «Генеральный директор». null для ИП'),
  signerName: field.describe('ФИО подписанта полностью, именительный падеж: «Иванов Иван Иванович»'),
  basis: field.describe('Основание полномочий в родительном падеже: «Устава», «доверенности № 5 от 01.02.2026»'),
  phone: field,
  email: field,
});

const SYSTEM = `Ты извлекаешь реквизиты российской организации или ИП из текста, который пользователь скопировал из карточки компании, письма или счёта.
Правила:
- Бери только то, что есть в тексте. Если поля нет — null. Ничего не придумывай и не достраивай номера.
- Цифровые поля — только цифры, без пробелов.
- Название — краткое, с организационно-правовой формой и кавычками-ёлочками.
- ФИО подписанта и должность приведи к именительному падежу. Если в тексте только инициалы — оставь как есть.
- Если в тексте реквизиты двух сторон (например, поставщика и покупателя), извлеки реквизиты той стороны, которую пользователь назвал в запросе; если не назвал — первой по тексту.`;

export interface ExtractResult {
  requisites: Requisites;
  source: 'ai' | 'rules';
  note?: string;
}

/** Digits from the model are trusted only if they pass a checksum; otherwise the rule-based value (if any) wins. */
export function mergeDigits(ai: Requisites, rules: Requisites, text = ''): Requisites {
  const out = { ...ai };
  // A number the model returns must be present in the source text: no invented ИНН or accounts.
  const source = text.replace(/[\s-]/g, '');
  for (const k of ['inn', 'kpp', 'ogrn', 'bik', 'account', 'corrAccount'] as const) {
    const v = out[k]?.replace(/\s/g, '') ?? null;
    out[k] = v && (!text || source.includes(v)) ? v : null;
  }
  for (const k of Object.keys(out) as (keyof Requisites)[]) {
    if (out[k] == null && rules[k] != null) (out as Record<string, unknown>)[k] = rules[k];
  }
  const bik = out.bik ?? '';
  if (out.inn && !isValidInn(out.inn) && rules.inn) out.inn = rules.inn;
  if (out.ogrn && !isValidOgrn(out.ogrn) && rules.ogrn) out.ogrn = rules.ogrn;
  if (out.account && !isValidAccount(out.account, bik) && rules.account) out.account = rules.account;
  if (out.corrAccount && !isValidCorrAccount(out.corrAccount, bik) && rules.corrAccount) out.corrAccount = rules.corrAccount;
  return out;
}

/**
 * Rules first (instant, offline), then Claude for what rules can't do: free-form text, cases, positions.
 * Without ANTHROPIC_API_KEY (or on any API error) the rule-based result is returned as is.
 */
export async function extractRequisites(text: string, client: Anthropic | null = defaultClient()): Promise<ExtractResult> {
  const rules = parseRequisites(text);
  if (!client) return { requisites: rules, source: 'rules', note: 'ИИ не подключён (нет ANTHROPIC_API_KEY): разобрано по правилам' };
  try {
    const response = await client.beta.messages.parse({
      model: 'claude-opus-5-5',
      max_tokens: 4000,
      // Extraction is simple: low effort keeps it fast and cheap.
      output_config: { effort: 'low', format: betaZodOutputFormat(Extracted) },
      // If a safety classifier declines, the API retries on a fallback model instead of failing.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: SYSTEM,
      messages: [{ role: 'user', content: `Текст с реквизитами:\n\n${text}` }],
    });
    if (response.stop_reason === 'refusal' || !response.parsed_output) {
      return { requisites: rules, source: 'rules', note: 'ИИ не вернул результат: разобрано по правилам' };
    }
    return { requisites: mergeDigits(response.parsed_output, rules, text), source: 'ai' };
  } catch (err) {
    const msg = err instanceof Anthropic.APIError ? `${err.status ?? ''} ${err.message}` : (err as Error).message;
    return { requisites: rules, source: 'rules', note: `ИИ недоступен (${msg.slice(0, 120)}): разобрано по правилам` };
  }
}

function defaultClient(): Anthropic | null {
  return process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN ? new Anthropic() : null;
}
