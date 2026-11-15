import { readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import JSZip from 'jszip';
import { loadCompany } from '../company.ts';
import { fileName, render, type Deal, type DocKind } from '../docs/generate.ts';
import { joinFio, splitFio } from '../names.ts';
import { extractRequisites } from '../requisites/ai.ts';
import { lookupByInn } from '../requisites/dadata.ts';
import { EMPTY, type Requisites } from '../requisites/types.ts';
import { check } from '../requisites/validate.ts';
import { analyze, fillAll, parseList } from '../template/fill.ts';
import { sampleTemplate } from '../template/sample.ts';

const PORT = Number(process.env.PORT ?? 8090);
const page = readFileSync(new URL('./page.html', import.meta.url), 'utf8');
const sampleCard = readFileSync(new URL('../../test/fixtures/card.txt', import.meta.url), 'utf8');

const json = (res: ServerResponse, status: number, body: unknown) =>
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' }).end(JSON.stringify(body));

async function body(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > 25 * 1024 * 1024) throw new Error('Файл больше 25 МБ');
    chunks.push(c as Buffer);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') as Record<string, unknown>;
}

function sanitize(r: Partial<Requisites>): Requisites {
  const out = { ...EMPTY } as Record<string, unknown>;
  for (const k of Object.keys(EMPTY)) {
    const v = (r as Record<string, unknown>)[k];
    out[k] = typeof v === 'string' && v.trim() ? v.trim() : k === 'kind' && (v === 'legal' || v === 'ip') ? v : null;
  }
  return out as unknown as Requisites;
}

function toDeal(raw: Record<string, unknown>): Deal {
  const n = (v: unknown, d: number) => (Number.isFinite(Number(v)) && String(v).trim() !== '' ? Number(v) : d);
  const vat = n(raw.vatRate, 0);
  const deal: Deal = {
    number: String(raw.number ?? '1').trim() || '1',
    date: /^\d{4}-\d{2}-\d{2}$/.test(String(raw.date)) ? String(raw.date) : new Date().toISOString().slice(0, 10),
    city: String(raw.city ?? 'Москва').trim(),
    service: String(raw.service ?? '').trim() || 'Услуги',
    quantity: n(raw.quantity, 1),
    unit: String(raw.unit ?? 'усл.').trim() || 'усл.',
    price: n(raw.price, 0),
    vatRate: ([0, 5, 7, 22].includes(vat) ? vat : 0) as Deal['vatRate'],
    prepaymentPercent: Math.min(100, Math.max(0, n(raw.prepaymentPercent, 50))),
    termDays: Math.max(1, n(raw.termDays, 10)),
  };
  if (deal.price <= 0) throw new Error('Укажите цену больше нуля');
  return deal;
}

async function route(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const company = loadCompany();

  if (req.method === 'GET' && url.pathname === '/') return void res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(page);
  if (req.method === 'GET' && url.pathname === '/api/config') {
    return json(res, 200, {
      seller: company.seller,
      sellerIssues: check(company.seller),
      defaults: company.defaults,
      ai: !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN),
      dadata: !!process.env.DADATA_API_KEY,
      sampleCard,
    });
  }
  if (req.method === 'GET' && url.pathname === '/api/sample-template') {
    const bytes = await sampleTemplate();
    return json(res, 200, { name: 'Приказ о приёме.docx', file: Buffer.from(bytes).toString('base64') });
  }
  if (req.method !== 'POST') return void res.writeHead(404).end();
  const b = await body(req);

  if (url.pathname === '/api/requisites') {
    const text = String(b.text ?? '').slice(0, 20_000);
    if (!text.trim()) return json(res, 400, { error: 'Вставьте текст с реквизитами' });
    let result = await extractRequisites(text);
    // Only an ИНН (or nearly nothing) pasted: fill the public part from DaData.
    const r = result.requisites;
    if (r.inn && (!r.name || !r.address)) {
      const found = await lookupByInn(r.inn).catch(() => null);
      if (found) result = { ...result, requisites: { ...r, ...Object.fromEntries(Object.entries(found).filter(([k, v]) => v && !(r as unknown as Record<string, unknown>)[k])) }, note: [result.note, 'Название, адрес и руководитель — из ЕГРЮЛ (DaData)'].filter(Boolean).join('. ') };
    }
    return json(res, 200, { ...result, issues: check(result.requisites) });
  }
  if (url.pathname === '/api/check') return json(res, 200, { issues: check(sanitize(b.requisites as Partial<Requisites>)) });

  if (url.pathname === '/api/documents') {
    const buyer = sanitize(b.buyer as Partial<Requisites>);
    const deal = toDeal((b.deal ?? {}) as Record<string, unknown>);
    const kinds = ((b.kinds as string[]) ?? []).filter((k): k is DocKind => ['contract', 'act', 'invoice'].includes(k));
    if (!kinds.length) return json(res, 400, { error: 'Выберите хотя бы один документ' });
    const zip = new JSZip();
    for (const k of kinds) zip.file(fileName(k, buyer, deal), await render(k, company.seller, buyer, deal));
    const bytes = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
    return json(res, 200, { name: `Документы № ${deal.number}.zip`, file: Buffer.from(bytes).toString('base64') });
  }

  if (url.pathname === '/api/template/analyze') {
    const bytes = Buffer.from(String(b.file ?? ''), 'base64');
    return json(res, 200, await analyze(bytes));
  }
  if (url.pathname === '/api/template/fill') {
    const bytes = Buffer.from(String(b.file ?? ''), 'base64');
    const person = splitFio(String(b.person ?? ''));
    if (!person) return json(res, 400, { error: 'Выберите, чьё ФИО заменять в шаблоне' });
    const { rows, errors } = parseList(String(b.list ?? ''));
    if (!rows.length) return json(res, 400, { error: errors[0] ?? 'Список ФИО пуст' });
    const date = typeof b.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b.date) ? b.date : undefined;
    const { zip, results } = await fillAll(bytes, { person, dates: (b.dates as string[]) ?? [], date }, rows, String(b.name ?? 'Документ'));
    return json(res, 200, { name: `${String(b.name ?? 'Документы').replace(/\.docx$/i, '')} — ${rows.length} шт.zip`, file: Buffer.from(zip).toString('base64'), results, errors, person: joinFio(person) });
  }
  res.writeHead(404).end();
}

createServer((req, res) => {
  route(req, res).catch((err: Error) => {
    console.error(err);
    json(res, 500, { error: err.message });
  });
}).listen(PORT, '127.0.0.1', () => console.log(`Open http://localhost:${PORT}`));
