/**
 * Regenerates docs/screenshots/*.png (Windows: needs Microsoft Word and Google Chrome).
 *  - documents: docs/samples/*.docx → PDF through Word (COM) → first page rendered with pdf.js in headless Chrome;
 *  - the web UI: both tabs after a scripted run.
 *
 *   npm run samples && node scripts/screenshots.ts
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const CHROME = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const OUT = 'docs/screenshots';
const PORT = 8097;
const CDP = 9334;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
mkdirSync(OUT, { recursive: true });

// 1. Word → PDF
const pdfDir = mkdtempSync(join(tmpdir(), 'docgen-pdf-'));
const samples = readdirSync('docs/samples').filter((f) => f.endsWith('.docx'));
const ps = `
$ErrorActionPreference = 'Stop'
$w = New-Object -ComObject Word.Application
$w.Visible = $false
try {
${samples.map((f, i) => `  $d = $w.Documents.Open('${resolve('docs/samples', f).replace(/'/g, "''")}', $false, $true); $d.ExportAsFixedFormat('${join(pdfDir, `${i}.pdf`).replace(/'/g, "''")}', 17); $d.Close($false)`).join('\n')}
} finally { $w.Quit() }
`;
const r = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', ps], { encoding: 'utf8' });
if (r.status !== 0) throw new Error(`Word export failed: ${r.stderr}`);

interface Cdp {
  send(method: string, params?: Record<string, unknown>): Promise<{ result?: Record<string, unknown> }>;
  ev<T = unknown>(expr: string): Promise<T>;
}

async function chrome(): Promise<{ cdp: Cdp; proc: ChildProcess; profile: string; ws: WebSocket }> {
  const profile = mkdtempSync(join(tmpdir(), 'docgen-chrome-'));
  const proc = spawn(CHROME, ['--headless=new', '--hide-scrollbars', '--no-first-run', '--disable-extensions', `--remote-debugging-port=${CDP}`, `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
  let list: { type: string; webSocketDebuggerUrl: string }[] = [];
  for (let i = 0; i < 80 && !list.length; i++) {
    try {
      list = (await (await fetch(`http://127.0.0.1:${CDP}/json`)).json()) as typeof list;
    } catch {
      await sleep(250);
    }
  }
  const ws = new WebSocket(list.find((t) => t.type === 'page')!.webSocketDebuggerUrl);
  await new Promise((res) => ws.addEventListener('open', res));
  let id = 0;
  const waits = new Map<number, (m: { result?: Record<string, unknown> }) => void>();
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(String(e.data)) as { id?: number; result?: Record<string, unknown> };
    if (m.id && waits.has(m.id)) {
      waits.get(m.id)!(m);
      waits.delete(m.id);
    }
  });
  const send: Cdp['send'] = (method, params = {}) =>
    new Promise((res) => {
      const i = ++id;
      waits.set(i, res);
      ws.send(JSON.stringify({ id: i, method, params }));
    });
  const ev: Cdp['ev'] = async (expression) => {
    const x = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    return (x.result?.result as { value: never } | undefined)?.value as never;
  };
  await send('Page.enable');
  return { cdp: { send, ev }, proc, profile, ws };
}

async function shot(cdp: Cdp, file: string, selector?: string) {
  let clip: Record<string, number> | undefined;
  if (selector) {
    const b = await cdp.ev<{ x: number; y: number; width: number; height: number }>(
      `(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: r.x, y: r.y + scrollY, width: r.width, height: r.height }; })()`,
    );
    clip = { ...b, scale: 1 };
  }
  const x = await cdp.send('Page.captureScreenshot', { format: 'png', ...(clip ? { clip, captureBeyondViewport: true } : {}) });
  writeFileSync(join(OUT, file), Buffer.from(String(x.result?.data), 'base64'));
  console.log(`  ${OUT}/${file}`);
}

const PDFJS = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174';
const pdfPage = (b64: string) => `<!doctype html><html><body style="margin:0;background:#fff">
<canvas id="c" style="display:block"></canvas>
<script src="${PDFJS}/pdf.min.js"></script>
<script>
pdfjsLib.GlobalWorkerOptions.workerSrc = '${PDFJS}/pdf.worker.min.js';
const data = Uint8Array.from(atob('${b64}'), (c) => c.charCodeAt(0));
window.done = pdfjsLib.getDocument({ data }).promise.then(async (pdf) => {
  const page = await pdf.getPage(1);
  const vp = page.getViewport({ scale: 1.6 });
  const c = document.getElementById('c'); c.width = vp.width; c.height = vp.height;
  await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
  return [vp.width, vp.height];
});
</script></body></html>`;

const server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'src/web/server.ts'], { env: { ...process.env, PORT: String(PORT), ANTHROPIC_API_KEY: '' }, stdio: 'inherit' });
const { cdp, proc, profile, ws } = await chrome();
try {
  // 2. Document pages
  const names: Record<string, string> = { Договор: '10-contract.png', Счёт: '11-invoice.png', Акт: '12-act.png', Шаблон: '13-template-before.png', Петрова: '14-template-after.png' };
  for (const [i, f] of samples.entries()) {
    const key = Object.keys(names).find((k) => f.startsWith(k));
    if (!key) continue;
    const html = join(pdfDir, `${i}.html`);
    writeFileSync(html, pdfPage(readFileSync(join(pdfDir, `${i}.pdf`)).toString('base64')));
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 960, height: 1300, deviceScaleFactor: 1.5, mobile: false });
    await cdp.send('Page.navigate', { url: `file:///${html.replace(/\\/g, '/')}` });
    await sleep(800);
    const size = await cdp.ev<[number, number]>('window.done');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: Math.ceil(size[0]), height: Math.ceil(size[1]), deviceScaleFactor: 1.5, mobile: false });
    await shot(cdp, names[key]!, '#c');
  }

  // 3. Web UI
  for (let i = 0; i < 40; i++) {
    if (await fetch(`http://127.0.0.1:${PORT}/api/config`).then((x) => x.ok, () => false)) break;
    await sleep(250);
  }
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 2, mobile: false });
  await cdp.send('Page.navigate', { url: `http://127.0.0.1:${PORT}/` });
  await sleep(1200);
  await cdp.ev(`(async () => { document.getElementById('dDate').value = '2026-11-15'; document.getElementById('sampleCardBtn').click(); document.getElementById('parseBtn').click(); await new Promise((r) => setTimeout(r, 1200)); document.getElementById('dService').value = 'Разработка и запуск чат-бота поддержки клиентов'; return true; })()`);
  await shot(cdp, '01-requisites.png');
  await cdp.ev(`(async () => { document.querySelector('[data-tab=tpl]').click(); document.getElementById('sampleTplBtn').click(); await new Promise((r) => setTimeout(r, 1200)); document.getElementById('newDate').value = '2026-11-10'; HTMLAnchorElement.prototype.click = function () {}; document.getElementById('fillBtn').click(); await new Promise((r) => setTimeout(r, 2500)); return true; })()`);
  await shot(cdp, '02-template.png');
} finally {
  ws.close();
  proc.kill();
  server.kill();
  await sleep(500);
  rmSync(profile, { recursive: true, force: true });
  rmSync(pdfDir, { recursive: true, force: true });
}
