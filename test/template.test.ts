import assert from 'node:assert/strict';
import { test } from 'node:test';
import JSZip from 'jszip';
import { decline, splitFio } from '../src/names.ts';
import { findDates, formatLike } from '../src/template/dates.ts';
import { paragraphText, replaceInParagraph } from '../src/template/docx-text.ts';
import { analyze, fillAll, fillOne, parseList } from '../src/template/fill.ts';
import { personOccurrences, toNominative } from '../src/template/people.ts';
import { sampleTemplate } from '../src/template/sample.ts';

const fio = (s: string) => splitFio(s)!;

test('replacement across runs keeps the other runs and their formatting', () => {
  const p = '<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Иванова</w:t></w:r><w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve"> Ивана Ивановича</w:t></w:r><w:r><w:t xml:space="preserve"> на должность &amp; оклад</w:t></w:r></w:p>';
  assert.equal(paragraphText(p), 'Иванова Ивана Ивановича на должность & оклад');
  const out = replaceInParagraph(p, [{ start: 0, end: 23, text: 'Петрову Анну Сергеевну' }]);
  assert.equal(paragraphText(out), 'Петрову Анну Сергеевну на должность & оклад');
  assert.equal((out.match(/<w:b\/>/g) ?? []).length, 2, 'run properties untouched');
  assert.match(out, /на должность &amp; оклад/);
});

test('nominative is recovered from any case', () => {
  const cases: [string, string, string][] = [
    ['Иванова Ивана Ивановича', 'Иванов Иван Иванович', 'genitive'],
    ['Петровой Анне Сергеевне', 'Петрова Анна Сергеевна', 'dative'],
    ['Сидоровым Петром Алексеевичем', 'Сидоров Петр Алексеевич', 'instrumental'],
    ['Шевчук Ольгу Николаевну', 'Шевчук Ольга Николаевна', 'accusative'],
    ['Громова Игоря Львовича', 'Громов Игорь Львович', 'genitive'],
    ['Соколовой Любови Петровны', 'Соколова Любовь Петровна', 'genitive'],
    ['Белого Андрея Викторовича', 'Белый Андрей Викторович', 'genitive'],
  ];
  for (const [found, nom, gcase] of cases) {
    const r = toNominative(fio(found));
    assert.equal(r && `${r.fio.last} ${r.fio.first} ${r.fio.middle}`, nom, found);
    assert.equal(r?.gcase, gcase, found);
  }
});

test('mentions: full names, short forms, upper case; accusative from context', () => {
  const ivanov = fio('Иванов Иван Иванович');
  const text = 'Принять на работу Иванова Ивана Ивановича. Выдать Иванову И. И. пропуск. ИВАНОВ ИВАН ИВАНОВИЧ. Подпись: И.И. Иванов. Уважаемый Иван Иванович!';
  const occ = personOccurrences(text, ivanov);
  assert.deepEqual(
    occ.map((o) => [o.text, o.gcase, o.style]),
    [
      ['Иванова Ивана Ивановича', 'accusative', 'full'],
      ['Иванову И. И.', 'dative', 'short'],
      ['ИВАНОВ ИВАН ИВАНОВИЧ', 'nominative', 'full'],
      ['И.И. Иванов', 'nominative', 'initialsFirst'],
      ['Иван Иванович', 'nominative', 'firstMiddle'],
    ],
  );
  // «у Иванова Ивана Ивановича» stays genitive
  assert.equal(personOccurrences('Заявление от Иванова Ивана Ивановича', ivanov)[0]!.gcase, 'genitive');
});

test('dates in both styles are found and rewritten the same way', () => {
  const d = findDates('Приказ от «01» октября 2026 г., с 01.10.2026, до 5.10.2026; 1 декабря 2026 года');
  assert.deepEqual(d.map((x) => [x.text, x.iso]), [
    ['«01» октября 2026 г.', '2026-10-01'],
    ['01.10.2026', '2026-10-01'],
    ['5.10.2026', '2026-10-05'],
    ['1 декабря 2026 года', '2026-12-01'],
  ]);
  assert.deepEqual(d.map((x) => formatLike(x, '2026-11-03')), ['«03» ноября 2026 г.', '03.11.2026', '3.11.2026', '3 ноября 2026 года']);
  assert.deepEqual(findDates('31.02.2026 и 12.2026'), []);
});

test('list parsing', () => {
  const { rows, errors } = parseList('Петрова Анна Сергеевна\nСидоров Пётр Алексеевич; 03.11.2026\nпросто текст\nКозлов Илья Ильич; 99.99.2026\n');
  assert.equal(rows.length, 2);
  assert.equal(rows[1]!.date, '2026-11-03');
  assert.equal(errors.length, 2);
});

async function text(bytes: Uint8Array): Promise<string> {
  const xml = await (await JSZip.loadAsync(bytes)).file('word/document.xml')!.async('string');
  return [...xml.matchAll(/<w:p[\s>][\s\S]*?<\/w:p>/g)].map((m) => paragraphText(m[0])).join('\n');
}

test('sample template is analysed: one person, all forms, dates', async () => {
  const a = await analyze(await sampleTemplate());
  assert.equal(a.people.length >= 1, true);
  const ivanov = a.people[0]!;
  assert.deepEqual(ivanov.fio, fio('Иванов Иван Иванович'));
  assert.deepEqual(ivanov.forms, ['Иванова Ивана Ивановича', 'Иванову Ивану Ивановичу', 'Иванов И.И.']);
  assert.ok(!a.people.some((p) => p.fio.last === 'Соколова'), 'short-only names are not offered as persons');
  assert.deepEqual(a.dates.map((d) => [d.iso, d.count]), [['2026-10-01', 3], ['2026-10-05', 1]]);
});

test('filling the sample for a woman: cases, gender words, chosen dates only', async () => {
  const tpl = await sampleTemplate();
  const r = await fillOne(tpl, { person: fio('Иванов Иван Иванович'), dates: ['2026-10-01'] }, { fio: fio('Петрова Анна Сергеевна'), date: '2026-11-03' });
  const t = await text(r.bytes);
  assert.match(t, /Принять на работу Петрову Анну Сергеевну на должность менеджера проектов с 03\.11\.2026/);
  assert.match(t, /Установить Петровой Анне Сергеевне должностной оклад/);
  assert.match(t, /С приказом ознакомлена:/);
  assert.match(t, /Петрова А\.С\./);
  assert.match(t, /«03» ноября 2026 г\./);
  assert.match(t, /до 05\.10\.2026/, 'unselected date untouched');
  assert.match(t, /Работник обязан пройти/, 'words about other nouns untouched');
  assert.doesNotMatch(t, /Иванов/);
  assert.match(t, /Соколова А\. В\./, 'other people untouched');
  assert.equal(r.replaced, 3 + 3 + 1); // 3 mentions, 3 dates, 1 gender word
});

test('fillAll builds a ZIP with one file per person and a report', async () => {
  const tpl = await sampleTemplate();
  const { rows } = parseList('Петрова Анна Сергеевна\nСидоров Пётр Алексеевич; 03.11.2026\nСидоров Павел Андреевич');
  const { zip, results } = await fillAll(tpl, { person: fio('Иванов Иван Иванович'), dates: ['2026-10-01'], date: '2026-11-10' }, rows, 'Приказ о приёме.docx');
  const z = await JSZip.loadAsync(zip);
  const names = Object.keys(z.files).sort();
  assert.deepEqual(names, ['Петрова А.С. — Приказ о приёме.docx', 'Сидоров П.А. (2) — Приказ о приёме.docx', 'Сидоров П.А. — Приказ о приёме.docx', 'отчёт.csv']);
  const sidorov = await text(await z.file('Сидоров П.А. — Приказ о приёме.docx')!.async('uint8array'));
  assert.match(sidorov, /Принять на работу Сидорова Петра Алексеевича/);
  assert.match(sidorov, /с 03\.11\.2026/, 'row date wins over the common one');
  assert.match(sidorov, /ознакомлен:/);
  const petrova = await text(await z.file('Петрова А.С. — Приказ о приёме.docx')!.async('uint8array'));
  assert.match(petrova, /с 10\.11\.2026/);
  assert.equal(results.length, 3);
});

test('decline sanity', () => {
  assert.equal(Object.values(decline(fio('Петрова Анна Сергеевна'), 'accusative')).join(' '), 'Петрову Анну Сергеевну');
});
