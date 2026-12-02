import { AlignmentType, Document, Packer, Paragraph, TextRun } from 'docx';

/**
 * A realistic template for the demo and the tests: an HR order where the employee is mentioned in several
 * cases and short forms, the surname is bold (a separate run), dates come in two styles, and some words
 * agree with the employee's gender.
 */
export async function sampleTemplate(): Promise<Uint8Array> {
  const t = (text: string, o: { bold?: boolean; italics?: boolean } = {}) => new TextRun({ text, font: 'Times New Roman', size: 24, ...o });
  const p = (runs: TextRun[], align: (typeof AlignmentType)[keyof typeof AlignmentType] = AlignmentType.JUSTIFIED, after = 160) =>
    new Paragraph({ children: runs, alignment: align, spacing: { after } });
  const doc = new Document({
    sections: [
      {
        children: [
          p([t('ООО «Студия Пиксель»', { bold: true })], AlignmentType.CENTER, 80),
          p([t('ПРИКАЗ № 15-к', { bold: true })], AlignmentType.CENTER, 80),
          p([t('г. Москва'), t('\t\t\t\t\t\t\t'), t('«01» октября 2026 г.')], AlignmentType.LEFT, 240),
          p([t('О приёме на работу', { bold: true })], AlignmentType.LEFT, 240),
          p([t('ПРИКАЗЫВАЮ:')]),
          p([
            t('1. Принять на работу '),
            t('Иванова', { bold: true }),
            t(' Ивана Ивановича', { bold: true }),
            t(' на должность менеджера проектов с 01.10.2026 с испытательным сроком три месяца.'),
          ]),
          p([t('2. Установить '), t('Иванову Ивану Ивановичу'), t(' должностной оклад в размере 120 000 рублей в месяц.')]),
          p([t('3. Работник обязан пройти вводный инструктаж до 05.10.2026.')]),
          p([t('4. Контроль за исполнением приказа возложить на руководителя отдела кадров.')], AlignmentType.JUSTIFIED, 360),
          p([t('Генеральный директор'), t('\t\t\t\t'), t('_____________ / Соколова А. В. /')], AlignmentType.LEFT, 360),
          p([t('С приказом ознакомлен:')], AlignmentType.LEFT, 80),
          p([t('_____________ / '), t('Иванов И.И.', { italics: true }), t(' /    «01» октября 2026 г.')], AlignmentType.LEFT),
        ],
      },
    ],
  });
  return new Uint8Array(await Packer.toBuffer(doc));
}
