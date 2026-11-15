import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type Anthropic from '@anthropic-ai/sdk';
import { extractRequisites, mergeDigits } from '../src/requisites/ai.ts';
import { fromParty } from '../src/requisites/dadata.ts';
import { normalizeName, parseRequisites } from '../src/requisites/parse.ts';
import { EMPTY } from '../src/requisites/types.ts';
import { check, isValidAccount, isValidCorrAccount, isValidInn, isValidOgrn } from '../src/requisites/validate.ts';

const card = readFileSync(new URL('./fixtures/card.txt', import.meta.url), 'utf8');

test('checksums: ИНН, ОГРН, счета', () => {
  assert.ok(isValidInn('7814005674'));
  assert.ok(!isValidInn('7814005675'));
  assert.ok(isValidInn('500100732259')); // 12-digit, classic valid example
  assert.ok(!isValidInn('500100732258'));
  assert.ok(isValidOgrn('1217800456785'));
  assert.ok(!isValidOgrn('1217800456786'));
  assert.ok(isValidAccount('40702810000000098765', '044030902'));
  assert.ok(!isValidAccount('40702810000000098766', '044030902'));
  assert.ok(isValidCorrAccount('30101810400000000902', '044030902'));
  assert.ok(!isValidCorrAccount('30101810400000000902', '044525901'));
});

test('rules parse a typical company card', () => {
  const r = parseRequisites(card);
  assert.equal(r.kind, 'legal');
  assert.equal(r.name, 'ООО «Северный Ветер»');
  assert.equal(r.inn, '7814005674');
  assert.equal(r.kpp, '781401001');
  assert.equal(r.ogrn, '1217800456785');
  assert.equal(r.bik, '044030902');
  assert.equal(r.account, '40702810000000098765');
  assert.equal(r.corrAccount, '30101810400000000902');
  assert.match(r.address ?? '', /^197342, г\. Санкт-Петербург/);
  assert.match(r.bank ?? '', /Демо Банк Северо-Запад/);
  assert.equal(r.signerPosition, 'Генеральный директор');
  assert.equal(r.signerName, 'Громов Игорь Львович');
  assert.equal(r.basis, 'Устава');
  assert.equal(r.email, 'office@severny-veter.example');
  assert.deepEqual(check(r), []);
});

test('rules: unlabelled numbers are taken only when checksums pass; ИП detected', () => {
  const r = parseRequisites('ИП Петрова Анна Сергеевна\n500100732259\n044030902 40702810000000098765');
  assert.equal(r.kind, 'ip');
  assert.equal(r.name, 'ИП Петрова Анна Сергеевна');
  assert.equal(r.signerName, 'Петрова Анна Сергеевна');
  assert.equal(r.inn, '500100732259');
  assert.equal(r.bik, '044030902');
  assert.equal(r.account, '40702810000000098765');
  const bad = parseRequisites('1234567890 40702810000000098766');
  assert.equal(bad.inn, null);
});

test('name normalization', () => {
  assert.equal(normalizeName('ООО "Ромашка"'), 'ООО «Ромашка»');
  assert.equal(normalizeName('Общество с ограниченной ответственностью «Альфа»'), 'ООО «Альфа»');
  assert.equal(normalizeName('Акционерное общество "Бета"'), 'АО «Бета»');
});

test('check() explains what is wrong', () => {
  const issues = check({ ...parseRequisites(card), account: '40702810000000098766', inn: '7814005675' }).map((i) => i.field);
  assert.deepEqual(issues, ['inn', 'account']);
});

test('model digits that fail checksums are replaced by rule-based ones', () => {
  const rules = parseRequisites(card);
  const ai = { ...rules, inn: '7814005679', name: 'ООО «Северный Ветер»', signerName: 'Громов Игорь Львович' };
  assert.equal(mergeDigits(ai, rules).inn, '7814005674');
  assert.equal(mergeDigits({ ...EMPTY, name: 'X' }, rules).bik, '044030902', 'gaps filled from rules');
});

function fakeClient(impl: () => Promise<unknown>): Anthropic {
  return { beta: { messages: { parse: impl } } } as unknown as Anthropic;
}

test('extractRequisites uses the model output and keeps it honest', async () => {
  let request: Record<string, unknown> = {};
  const client = fakeClient(async function (this: unknown, ...args: unknown[]) {
    request = args[0] as Record<string, unknown>;
    return { stop_reason: 'end_turn', parsed_output: { ...parseRequisites(card), signerName: 'Громов Игорь Львович', basis: 'доверенности № 7 от 01.09.2026', inn: '0000000000' } };
  } as () => Promise<unknown>);
  const r = await extractRequisites('Громов И. Л., по доверенности № 7…\n' + card, client);
  assert.equal(r.source, 'ai');
  assert.equal(r.requisites.basis, 'доверенности № 7 от 01.09.2026');
  assert.equal(r.requisites.inn, '7814005674');
  assert.equal(request.model, 'claude-opus-5-5');
  assert.deepEqual((request.output_config as { effort: string }).effort, 'low');
  assert.equal(request.fallbacks, 'default');
});

test('extractRequisites falls back to rules without a key, on refusal and on API errors', async () => {
  assert.equal((await extractRequisites(card, null)).source, 'rules');
  const refused = await extractRequisites(card, fakeClient(async () => ({ stop_reason: 'refusal', parsed_output: null })));
  assert.equal(refused.source, 'rules');
  const failed = await extractRequisites(card, fakeClient(async () => Promise.reject(new Error('network down'))));
  assert.equal(failed.source, 'rules');
  assert.match(failed.note ?? '', /network down/);
  assert.equal(failed.requisites.inn, '7814005674');
});

test('DaData party mapping', () => {
  const r = fromParty({
    value: 'ООО "СЕВЕРНЫЙ ВЕТЕР"',
    data: { type: 'LEGAL', inn: '7814005674', kpp: '781401001', ogrn: '1217800456785', address: { unrestricted_value: '197342, г Санкт-Петербург' }, management: { name: 'Громов Игорь Львович', post: 'ГЕНЕРАЛЬНЫЙ ДИРЕКТОР' }, name: { short_with_opf: 'ООО "СЕВЕРНЫЙ ВЕТЕР"' } },
  });
  assert.equal(r.name, 'ООО «СЕВЕРНЫЙ ВЕТЕР»');
  assert.equal(r.signerPosition, 'Генеральный директор');
  const ip = fromParty({ value: 'ИП Петрова Анна Сергеевна', data: { type: 'INDIVIDUAL', inn: '500100732259', fio: { surname: 'Петрова', name: 'Анна', patronymic: 'Сергеевна' } } });
  assert.equal(ip.name, 'ИП Петрова Анна Сергеевна');
  assert.equal(ip.signerName, 'Петрова Анна Сергеевна');
});
