import {
  AlignmentType,
  BorderStyle,
  Document,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  VerticalAlign,
  WidthType,
  type ITableCellOptions,
  type ParagraphChild,
} from 'docx';
import { fioGenitive, genderOf, positionGenitive, splitFio } from '../names.ts';
import type { Requisites } from '../requisites/types.ts';
import { dateLong, dateShort, money, rublesInWords } from './words.ts';

export type VatRate = 0 | 5 | 7 | 22;

export interface Deal {
  number: string;
  /** ISO date, 2026-11-15. */
  date: string;
  city: string;
  service: string;
  quantity: number;
  unit: string;
  /** Price per unit, VAT included. */
  price: number;
  vatRate: VatRate;
  prepaymentPercent: number;
  termDays: number;
}

export type DocKind = 'contract' | 'act' | 'invoice';
export const DOC_TITLES: Record<DocKind, string> = { contract: 'Договор', act: 'Акт', invoice: 'Счёт' };

export function totals(d: Deal) {
  const total = Math.round(d.quantity * d.price * 100) / 100;
  const vat = d.vatRate ? Math.round(((total * d.vatRate) / (100 + d.vatRate)) * 100) / 100 : 0;
  return { total, vat };
}

const FONT = 'Times New Roman';
const SIZE = 22; // half-points: 11 pt

const run = (text: string, o: { bold?: boolean; size?: number; italics?: boolean } = {}) =>
  new TextRun({ text, font: FONT, size: o.size ?? SIZE, bold: o.bold, italics: o.italics });

function p(children: ParagraphChild[] | string, o: { align?: (typeof AlignmentType)[keyof typeof AlignmentType]; after?: number; before?: number; indent?: boolean } = {}) {
  return new Paragraph({
    children: typeof children === 'string' ? [run(children)] : children,
    alignment: o.align ?? AlignmentType.JUSTIFIED,
    spacing: { after: o.after ?? 80, before: o.before ?? 0 },
    indent: o.indent ? { firstLine: 567 } : undefined,
  });
}

const heading = (text: string) => p([run(text, { bold: true })], { align: AlignmentType.CENTER, before: 160, after: 80 });

const thin = { style: BorderStyle.SINGLE, size: 4, color: '000000' };
const borders = { top: thin, bottom: thin, left: thin, right: thin };
const none = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
const noBorders = { top: none, bottom: none, left: none, right: none };

function cell(content: string | Paragraph[], o: Omit<Partial<ITableCellOptions>, 'width'> & { bold?: boolean; align?: (typeof AlignmentType)[keyof typeof AlignmentType]; pct?: number } = {}) {
  const children = typeof content === 'string' ? content.split('\n').map((line) => p([run(line, { bold: o.bold })], { align: o.align ?? AlignmentType.LEFT, after: 0 })) : content;
  return new TableCell({
    children,
    borders: o.borders ?? borders,
    columnSpan: o.columnSpan,
    rowSpan: o.rowSpan,
    verticalAlign: o.verticalAlign ?? VerticalAlign.CENTER,
    width: o.pct ? { size: o.pct, type: WidthType.PERCENTAGE } : undefined,
    margins: { top: 40, bottom: 40, left: 80, right: 80 },
  });
}

const table = (rows: TableRow[]) => new Table({ rows, width: { size: 100, type: WidthType.PERCENTAGE } });

/** «ООО «Ромашка», ИНН 7700000000, КПП 770001001, 101000, г. Москва, …» */
function partyLine(r: Requisites): string {
  return [r.name, r.inn && `ИНН ${r.inn}`, r.kpp && `КПП ${r.kpp}`, r.address].filter(Boolean).join(', ');
}

function signer(r: Requisites): { title: string; short: string } {
  const f = r.signerName ? splitFio(r.signerName) : null;
  const short = f ? `${f.last} ${f.first[0]}. ${f.middle[0]}.` : (r.signerName ?? '');
  return { title: r.kind === 'ip' ? 'Индивидуальный предприниматель' : (r.signerPosition ?? 'Руководитель'), short };
}

/** «ООО «Ромашка», именуемое в дальнейшем «Заказчик», в лице генерального директора Иванова Ивана Ивановича, действующего на основании Устава» */
export function preamble(r: Requisites, role: string): string {
  const f = r.signerName ? splitFio(r.signerName) : null;
  const female = f ? genderOf(f) === 'female' : false;
  if (r.kind === 'ip') {
    const name = r.signerName ?? r.name?.replace(/^ИП\s+/, '') ?? '';
    return `Индивидуальный предприниматель ${name}, ${female ? 'действующая' : 'действующий'} на основании ${r.basis ?? 'записи в ЕГРИП'}${r.ogrn ? ` (ОГРНИП ${r.ogrn})` : ''}, ${female ? 'именуемая' : 'именуемый'} в дальнейшем «${role}»`;
  }
  const who = r.signerName ? `, в лице ${positionGenitive(r.signerPosition ?? 'Генеральный директор')} ${fioGenitive(r.signerName)}, ${female ? 'действующей' : 'действующего'} на основании ${r.basis ?? 'Устава'}` : '';
  return `${r.name ?? '________________'}, именуемое в дальнейшем «${role}»${who}`;
}

function requisitesBlock(r: Requisites, role: string): Paragraph[] {
  const s = signer(r);
  const lines = [
    [role, true],
    [r.name ?? '', true],
    [r.inn ? `ИНН ${r.inn}${r.kpp ? ` / КПП ${r.kpp}` : ''}` : '', false],
    [r.ogrn ? `${r.ogrn.length === 15 ? 'ОГРНИП' : 'ОГРН'} ${r.ogrn}` : '', false],
    [r.address ? `Адрес: ${r.address}` : '', false],
    [r.account ? `Р/с ${r.account}` : '', false],
    [r.bank ? `в ${r.bank}` : '', false],
    [r.bik ? `БИК ${r.bik}` : '', false],
    [r.corrAccount ? `К/с ${r.corrAccount}` : '', false],
    [r.phone ? `Тел.: ${r.phone}` : '', false],
    [r.email ? `E-mail: ${r.email}` : '', false],
  ] as const;
  return [
    ...lines.filter(([t]) => t).map(([t, b]) => p([run(t, { bold: b })], { align: AlignmentType.LEFT, after: 0 })),
    p([run(s.title)], { align: AlignmentType.LEFT, before: 200, after: 0 }),
    p([run(`_______________ / ${s.short} /`)], { align: AlignmentType.LEFT, before: 240, after: 0 }),
    p([run('М.П.', { size: 18 })], { align: AlignmentType.LEFT, after: 0 }),
  ];
}

function signaturesTable(left: Requisites, leftRole: string, right: Requisites, rightRole: string) {
  return table([
    new TableRow({
      children: [
        cell(requisitesBlock(left, leftRole), { borders: noBorders, pct: 50, verticalAlign: VerticalAlign.TOP }),
        cell(requisitesBlock(right, rightRole), { borders: noBorders, pct: 50, verticalAlign: VerticalAlign.TOP }),
      ],
    }),
  ]);
}

function vatLine(d: Deal, vat: number): string {
  return d.vatRate ? `В том числе НДС ${d.vatRate}%: ${money(vat)} руб.` : 'НДС не облагается.';
}

function servicesTable(d: Deal, priceTitle = 'Цена, руб.') {
  const { total } = totals(d);
  const head = ['№', 'Наименование работ, услуг', 'Кол-во', 'Ед.', priceTitle, 'Сумма, руб.'];
  return table([
    new TableRow({ tableHeader: true, children: head.map((h) => cell(h, { bold: true, align: AlignmentType.CENTER })) }),
    new TableRow({
      children: [
        cell('1', { align: AlignmentType.CENTER, pct: 5 }),
        cell(d.service, { pct: 47 }),
        cell(String(d.quantity), { align: AlignmentType.RIGHT, pct: 8 }),
        cell(d.unit, { align: AlignmentType.CENTER, pct: 8 }),
        cell(money(d.price), { align: AlignmentType.RIGHT, pct: 16 }),
        cell(money(total), { align: AlignmentType.RIGHT, pct: 16 }),
      ],
    }),
  ]);
}

function totalsBlock(d: Deal) {
  const { total, vat } = totals(d);
  return [
    p([run(`Итого: ${money(total)} руб.`, { bold: true })], { align: AlignmentType.RIGHT, before: 80, after: 0 }),
    p([run(d.vatRate ? `В том числе НДС (${d.vatRate}%): ${money(vat)} руб.` : 'Без налога (НДС)')], { align: AlignmentType.RIGHT, after: 0 }),
    p([run(`Всего к оплате: ${money(total)} руб.`, { bold: true })], { align: AlignmentType.RIGHT, after: 120 }),
    p([run(`Всего наименований 1, на сумму ${money(total)} руб.`)], { align: AlignmentType.LEFT, after: 0 }),
    p([run(rublesInWords(total), { bold: true })], { align: AlignmentType.LEFT, after: 160 }),
  ];
}

const doc = (children: (Paragraph | Table)[]) =>
  new Document({
    creator: 'ai-doc-generator',
    styles: { default: { document: { run: { font: FONT, size: SIZE } } } },
    sections: [{ properties: { page: { margin: { top: 1000, bottom: 1000, left: 1500, right: 850 } } }, children }],
  });

export function contract(seller: Requisites, buyer: Requisites, d: Deal): Document {
  const { total, vat } = totals(d);
  const prepay = Math.round(total * d.prepaymentPercent) / 100;
  const n = (num: string, text: string) => p([run(`${num} `, { bold: true }), run(text)], { indent: true });
  return doc([
    p([run(`ДОГОВОР ОКАЗАНИЯ УСЛУГ № ${d.number}`, { bold: true, size: 26 })], { align: AlignmentType.CENTER, after: 160 }),
    table([
      new TableRow({
        children: [
          cell(`г. ${d.city}`, { borders: noBorders, pct: 50 }),
          cell(dateLong(d.date), { borders: noBorders, pct: 50, align: AlignmentType.RIGHT }),
        ],
      }),
    ]),
    p(`${preamble(seller, 'Исполнитель')}, с одной стороны, и ${preamble(buyer, 'Заказчик')}, с другой стороны, вместе именуемые «Стороны», заключили настоящий договор о нижеследующем:`, { indent: true, before: 160 }),
    heading('1. Предмет договора'),
    n('1.1.', `Исполнитель обязуется оказать Заказчику следующие услуги: ${d.service} (далее — «Услуги»), а Заказчик обязуется принять и оплатить Услуги.`),
    n('1.2.', `Срок оказания Услуг — ${d.termDays} ${d.termDays % 10 === 1 && d.termDays % 100 !== 11 ? 'рабочий день' : 'рабочих дней'} с даты поступления предоплаты на расчётный счёт Исполнителя.`),
    heading('2. Стоимость и порядок расчётов'),
    n('2.1.', `Стоимость Услуг составляет ${money(total)} (${rublesInWords(total).toLowerCase()}). ${vatLine(d, vat)}`),
    d.prepaymentPercent > 0
      ? n('2.2.', `Заказчик вносит предоплату ${d.prepaymentPercent}% — ${money(prepay)} руб. — в течение 3 (трёх) банковских дней с даты выставления счёта. Оставшаяся сумма оплачивается в течение 5 (пяти) банковских дней после подписания акта.`)
      : n('2.2.', 'Оплата производится в течение 5 (пяти) банковских дней после подписания акта оказанных услуг.'),
    n('2.3.', 'Обязательство по оплате считается исполненным с момента зачисления денежных средств на расчётный счёт Исполнителя.'),
    heading('3. Сдача и приёмка услуг'),
    n('3.1.', 'По завершении оказания Услуг Исполнитель передаёт Заказчику акт оказанных услуг.'),
    n('3.2.', 'Заказчик в течение 5 (пяти) рабочих дней подписывает акт или направляет мотивированный отказ. Если в этот срок отказ не получен, Услуги считаются принятыми.'),
    heading('4. Ответственность сторон'),
    n('4.1.', 'За неисполнение или ненадлежащее исполнение обязательств Стороны несут ответственность в соответствии с законодательством Российской Федерации.'),
    n('4.2.', 'За просрочку оплаты Исполнитель вправе потребовать пени в размере 0,1% от неоплаченной суммы за каждый день просрочки, но не более 10% от стоимости Услуг.'),
    heading('5. Прочие условия'),
    n('5.1.', 'Договор вступает в силу с момента подписания и действует до полного исполнения Сторонами обязательств.'),
    n('5.2.', 'Споры решаются путём переговоров, а при недостижении согласия — в арбитражном суде по месту нахождения истца с соблюдением претензионного порядка (срок ответа на претензию — 10 календарных дней).'),
    n('5.3.', 'Документы, подписанные и переданные по электронной почте или через систему электронного документооборота, имеют юридическую силу до обмена оригиналами.'),
    n('5.4.', 'Договор составлен в двух экземплярах, имеющих одинаковую юридическую силу, по одному для каждой из Сторон.'),
    heading('6. Реквизиты и подписи сторон'),
    signaturesTable(seller, 'Исполнитель', buyer, 'Заказчик'),
  ]);
}

export function act(seller: Requisites, buyer: Requisites, d: Deal, contractRef: string): Document {
  const { total, vat } = totals(d);
  return doc([
    p([run(`АКТ № ${d.number} от ${dateShort(d.date)}`, { bold: true, size: 26 })], { align: AlignmentType.CENTER, after: 40 }),
    p([run('оказанных услуг')], { align: AlignmentType.CENTER, after: 200 }),
    table([
      new TableRow({ children: [cell('Исполнитель:', { borders: noBorders, pct: 18, bold: true, verticalAlign: VerticalAlign.TOP }), cell(partyLine(seller), { borders: noBorders, pct: 82 })] }),
      new TableRow({ children: [cell('Заказчик:', { borders: noBorders, pct: 18, bold: true, verticalAlign: VerticalAlign.TOP }), cell(partyLine(buyer), { borders: noBorders, pct: 82 })] }),
      new TableRow({ children: [cell('Основание:', { borders: noBorders, pct: 18, bold: true }), cell(contractRef, { borders: noBorders, pct: 82 })] }),
    ]),
    p('', { after: 120 }),
    servicesTable(d),
    ...totalsBlock(d).slice(0, 2),
    p(`Всего оказано услуг на сумму ${money(total)} руб. (${rublesInWords(total).toLowerCase()}). ${vatLine(d, vat)}`, { before: 120 }),
    p('Вышеперечисленные услуги выполнены полностью и в срок. Заказчик претензий по объёму, качеству и срокам оказания услуг не имеет.', { after: 240 }),
    signaturesTable(seller, 'Исполнитель', buyer, 'Заказчик'),
  ]);
}

export function invoice(seller: Requisites, buyer: Requisites, d: Deal, contractRef: string): Document {
  const bankRows = [
    new TableRow({
      children: [
        cell(`${seller.bank ?? ''}\n\nБанк получателя`, { columnSpan: 2, rowSpan: 2, pct: 56 }),
        cell('БИК', { pct: 10 }),
        cell(seller.bik ?? '', { pct: 34 }),
      ],
    }),
    new TableRow({ children: [cell('Сч. №'), cell(seller.corrAccount ?? '')] }),
    new TableRow({
      children: [cell(`ИНН ${seller.inn ?? ''}`, { pct: 28 }), cell(`КПП ${seller.kpp ?? ''}`, { pct: 28 }), cell('Сч. №', { rowSpan: 2, verticalAlign: VerticalAlign.TOP }), cell(seller.account ?? '', { rowSpan: 2, verticalAlign: VerticalAlign.TOP })],
    }),
    new TableRow({ children: [cell(`${seller.name ?? ''}\n\nПолучатель`, { columnSpan: 2 })] }),
  ];
  const s = signer(seller);
  return doc([
    table(bankRows),
    p([run(`Счёт на оплату № ${d.number} от ${dateLong(d.date)}`, { bold: true, size: 28 })], { align: AlignmentType.LEFT, before: 240, after: 80 }),
    new Paragraph({ border: { bottom: { style: BorderStyle.SINGLE, size: 12, color: '000000', space: 1 } }, spacing: { after: 160 } }),
    table([
      new TableRow({ children: [cell('Поставщик\n(Исполнитель):', { borders: noBorders, pct: 18, verticalAlign: VerticalAlign.TOP }), cell([p([run(partyLine(seller), { bold: true })], { align: AlignmentType.LEFT, after: 0 })], { borders: noBorders, pct: 82 })] }),
      new TableRow({ children: [cell('Покупатель\n(Заказчик):', { borders: noBorders, pct: 18, verticalAlign: VerticalAlign.TOP }), cell([p([run(partyLine(buyer), { bold: true })], { align: AlignmentType.LEFT, after: 0 })], { borders: noBorders, pct: 82 })] }),
      new TableRow({ children: [cell('Основание:', { borders: noBorders, pct: 18 }), cell(contractRef, { borders: noBorders, pct: 82 })] }),
    ]),
    p('', { after: 120 }),
    servicesTable(d),
    ...totalsBlock(d),
    p('Оплата данного счёта означает согласие с условиями оказания услуг. Счёт действителен в течение 5 банковских дней.', { after: 200 }),
    new Paragraph({ border: { bottom: { style: BorderStyle.SINGLE, size: 12, color: '000000', space: 1 } }, spacing: { after: 200 } }),
    p([run(seller.kind === 'ip' ? 'Индивидуальный предприниматель' : (s.title ?? 'Руководитель'), { bold: true }), run(`  _______________  ${s.short}`)], { align: AlignmentType.LEFT, after: 160 }),
    p([run('Бухгалтер', { bold: true }), run(`  _______________  ${s.short}`)], { align: AlignmentType.LEFT }),
  ]);
}

export async function render(kind: DocKind, seller: Requisites, buyer: Requisites, d: Deal): Promise<Buffer> {
  const contractRef = `Договор оказания услуг № ${d.number} от ${dateShort(d.date)}`;
  const document = kind === 'contract' ? contract(seller, buyer, d) : kind === 'act' ? act(seller, buyer, d, contractRef) : invoice(seller, buyer, d, contractRef);
  return Packer.toBuffer(document);
}

export function fileName(kind: DocKind, buyer: Requisites, d: Deal): string {
  const who = (buyer.name ?? 'Заказчик').replace(/[«»"\\/:*?<>|]/g, '').replace(/\s+/g, ' ').trim();
  return `${DOC_TITLES[kind]} № ${d.number} от ${dateShort(d.date)} — ${who}.docx`;
}
