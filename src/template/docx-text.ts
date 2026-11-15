import JSZip from 'jszip';

/**
 * Text-level editing of .docx without losing formatting.
 * Word splits a paragraph into runs (<w:r>) whenever formatting, spell-check state or revision changes, so
 * «Иванову Ивану Ивановичу» may live in three <w:t> nodes. We read a paragraph as one string, find matches
 * there, and write the replacement into the run where the match starts, trimming the covered text from the
 * following runs. Their formatting stays as it was.
 */

export const TEXT_PARTS = /^word\/(document|header\d*|footer\d*|footnotes|endnotes)\.xml$/;

const unescape = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export interface Replacement {
  start: number;
  end: number;
  text: string;
}

const T_NODE = /<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:t(?:\s[^>]*)?\/>/g;
const PARAGRAPH = /<w:p[\s>][\s\S]*?<\/w:p>/g;

export function paragraphText(pXml: string): string {
  return [...pXml.matchAll(T_NODE)].map((m) => unescape(m[1] ?? '')).join('');
}

/** Applies non-overlapping replacements (offsets in paragraphText) to one paragraph's XML. */
export function replaceInParagraph(pXml: string, reps: Replacement[]): string {
  if (!reps.length) return pXml;
  const nodes = [...pXml.matchAll(T_NODE)].map((m) => ({ index: m.index, length: m[0].length, text: unescape(m[1] ?? '') }));
  const sorted = [...reps].sort((a, b) => b.start - a.start);
  for (const r of sorted) {
    let offset = 0;
    let i = -1;
    let j = -1;
    let oi = 0;
    let oj = 0;
    for (let k = 0; k < nodes.length; k++) {
      const len = nodes[k]!.text.length;
      if (i < 0 && r.start < offset + len) {
        i = k;
        oi = r.start - offset;
      }
      if (j < 0 && r.end <= offset + len && (r.end > offset || r.end === r.start)) {
        j = k;
        oj = r.end - offset;
      }
      offset += len;
      if (i >= 0 && j >= 0) break;
    }
    if (i < 0 || j < 0) continue;
    const ni = nodes[i]!;
    if (i === j) {
      ni.text = ni.text.slice(0, oi) + r.text + ni.text.slice(oj);
    } else {
      ni.text = ni.text.slice(0, oi) + r.text;
      for (let k = i + 1; k < j; k++) nodes[k]!.text = '';
      nodes[j]!.text = nodes[j]!.text.slice(oj);
    }
  }
  let out = '';
  let last = 0;
  for (const n of nodes) {
    out += pXml.slice(last, n.index) + `<w:t xml:space="preserve">${escape(n.text)}</w:t>`;
    last = n.index + n.length;
  }
  return out + pXml.slice(last);
}

export interface DocxText {
  zip: JSZip;
  /** Every text part with its paragraphs' plain text. */
  parts: { name: string; xml: string; paragraphs: string[] }[];
}

export async function loadDocx(bytes: Uint8Array): Promise<DocxText> {
  const zip = await JSZip.loadAsync(bytes);
  if (!zip.file('word/document.xml')) throw new Error('Это не документ Word (.docx)');
  const parts = [];
  for (const name of Object.keys(zip.files).filter((n) => TEXT_PARTS.test(n)).sort()) {
    const xml = await zip.file(name)!.async('string');
    parts.push({ name, xml, paragraphs: [...xml.matchAll(PARAGRAPH)].map((m) => paragraphText(m[0])) });
  }
  return { zip, parts };
}

/** Rewrites every paragraph through `edit` (plain text → replacements) and returns a new .docx. */
export async function rewriteDocx(doc: DocxText, edit: (text: string) => Replacement[]): Promise<{ bytes: Uint8Array; count: number }> {
  const zip = await JSZip.loadAsync(await doc.zip.generateAsync({ type: 'uint8array' }));
  let count = 0;
  for (const part of doc.parts) {
    const xml = part.xml.replace(PARAGRAPH, (p) => {
      const reps = edit(paragraphText(p));
      count += reps.length;
      return replaceInParagraph(p, reps);
    });
    zip.file(part.name, xml);
  }
  const bytes = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  return { bytes, count };
}
