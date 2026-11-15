/**
 * Writes example outputs to docs/samples/: contract, invoice and act for the sample company card,
 * the sample HR-order template and the same order filled for one person. Offline (rules only).
 *
 *   npm run samples
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { loadCompany } from '../src/company.ts';
import { fileName, render, type Deal, type DocKind } from '../src/docs/generate.ts';
import { splitFio } from '../src/names.ts';
import { parseRequisites } from '../src/requisites/parse.ts';
import { fillOne } from '../src/template/fill.ts';
import { sampleTemplate } from '../src/template/sample.ts';

const OUT = 'docs/samples';
mkdirSync(OUT, { recursive: true });

const { seller } = loadCompany();
const buyer = parseRequisites(readFileSync('test/fixtures/card.txt', 'utf8'));
const deal: Deal = {
  number: '47',
  date: '2026-11-15',
  city: 'Москва',
  service: 'Разработка и запуск чат-бота поддержки клиентов (Telegram, MAX)',
  quantity: 1,
  unit: 'усл.',
  price: 85000,
  vatRate: 0,
  prepaymentPercent: 50,
  termDays: 10,
};

for (const kind of ['contract', 'invoice', 'act'] as DocKind[]) {
  const file = `${OUT}/${fileName(kind, buyer, deal)}`;
  writeFileSync(file, await render(kind, seller, buyer, deal));
  console.log(file);
}

const tpl = await sampleTemplate();
writeFileSync(`${OUT}/Шаблон — Приказ о приёме.docx`, tpl);
const filled = await fillOne(tpl, { person: splitFio('Иванов Иван Иванович')!, dates: ['2026-10-01'] }, { fio: splitFio('Петрова Анна Сергеевна')!, date: '2026-11-03' });
writeFileSync(`${OUT}/Петрова А.С. — Приказ о приёме.docx`, filled.bytes);
console.log(`${OUT}/Петрова А.С. — Приказ о приёме.docx (${filled.replaced} замен)`);
