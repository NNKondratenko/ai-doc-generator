import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import JSZip from 'jszip';
import { loadCompany } from '../src/company.ts';
import { fileName, preamble, render, totals, type Deal } from '../src/docs/generate.ts';
import { dateLong, money, numberInWords, rublesInWords } from '../src/docs/words.ts';
import { positionGenitive } from '../src/names.ts';
import { parseRequisites } from '../src/requisites/parse.ts';
import { check } from '../src/requisites/validate.ts';

const buyer = parseRequisites(readFileSync(new URL('./fixtures/card.txt', import.meta.url), 'utf8'));
const { seller } = loadCompany('config/company.yaml');
const deal: Deal = { number: '47', date: '2026-11-15', city: 'Москва', service: 'Разработка чат-бота', quantity: 1, unit: 'усл.', price: 85000, vatRate: 22, prepaymentPercent: 50, termDays: 10 };

test('numbers and money in words', () => {
  assert.equal(numberInWords(0), 'ноль');
  assert.equal(numberInWords(21), 'двадцать один');
  assert.equal(numberInWords(2002, true), 'две тысячи две');
  assert.equal(numberInWords(1_001_011), 'один миллион одна тысяча одиннадцать');
  assert.equal(rublesInWords(85000), 'Восемьдесят пять тысяч рублей 00 копеек');
  assert.equal(rublesInWords(1001.5), 'Одна тысяча один рубль 50 копеек');
  assert.equal(rublesInWords(42.01), 'Сорок два рубля 01 копейка');
  assert.equal(money(1234567.5), '1 234 567,50');
  assert.equal(dateLong('2026-11-05'), '«05» ноября 2026 г.');
});

test('VAT is extracted from the price', () => {
  assert.deepEqual(totals(deal), { total: 85000, vat: 15327.87 });
  assert.deepEqual(totals({ ...deal, vatRate: 0 }), { total: 85000, vat: 0 });
});

test('preamble declines position and name and agrees with gender', () => {
  assert.equal(positionGenitive('Генеральный директор'), 'генерального директора');
  assert.equal(positionGenitive('Управляющий'), 'управляющего');
  assert.equal(positionGenitive('Председатель правления'), 'председателя правления');
  assert.equal(preamble(buyer, 'Заказчик'), 'ООО «Северный Ветер», именуемое в дальнейшем «Заказчик», в лице генерального директора Громова Игоря Львовича, действующего на основании Устава');
  assert.match(preamble(seller, 'Исполнитель'), /в лице генерального директора Соколовой Анны Викторовны, действующей на основании Устава/);
  const ip = parseRequisites('ИП Петрова Анна Сергеевна ИНН 500100732259 ОГРНИП 304500116000157');
  assert.match(preamble(ip, 'Исполнитель'), /^Индивидуальный предприниматель Петрова Анна Сергеевна, действующая на основании записи в ЕГРИП.*именуемая в дальнейшем «Исполнитель»$/);
});

async function docText(buf: Buffer): Promise<string> {
  const xml = await (await JSZip.loadAsync(buf)).file('word/document.xml')!.async('string');
  return [...xml.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map((m) => m[1]).join('');
}

test('the demo seller config is valid', () => {
  assert.deepEqual(check(seller), []);
});

test('contract, act and invoice contain the parties, amounts and words', async () => {
  const contract = await docText(await render('contract', seller, buyer, deal));
  assert.match(contract, /ДОГОВОР ОКАЗАНИЯ УСЛУГ № 47/);
  assert.match(contract, /«15» ноября 2026 г\./);
  assert.match(contract, /Громова Игоря Львовича/);
  assert.match(contract, /85&#160;000,00|85 000,00/);
  assert.match(contract, /восемьдесят пять тысяч рублей 00 копеек/);
  assert.match(contract, /В том числе НДС 22%: 15 327,87 руб\./);
  assert.match(contract, /предоплату 50% — 42 500,00 руб\./);
  assert.match(contract, /Громов И\. Л\./);

  const act = await docText(await render('act', seller, buyer, deal));
  assert.match(act, /АКТ № 47 от 15\.11\.2026/);
  assert.match(act, /Основание:Договор оказания услуг № 47 от 15\.11\.2026/);
  assert.match(act, /претензий по объёму, качеству и срокам/);

  const inv = await docText(await render('invoice', seller, buyer, deal));
  assert.match(inv, /Счёт на оплату № 47/);
  assert.match(inv, /044525901/);
  assert.match(inv, /40702810700000012345/);
  assert.match(inv, /Восемьдесят пять тысяч рублей 00 копеек/);
});

test('file names are safe', () => {
  assert.equal(fileName('invoice', buyer, deal), 'Счёт № 47 от 15.11.2026 — ООО Северный Ветер.docx');
});
