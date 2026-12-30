// A small reader for the parts of an .xlsx file this app needs: cell text, numbers,
// formulas and links. It runs unchanged in Node (the importer) and in the browser.
import { strFromU8, unzipSync } from 'fflate';

export interface Cell {
  at: string;
  row: number;
  /** 0 for column A. */
  col: number;
  text: string;
  /** Set when the cell holds a number rather than text. */
  num: number | null;
  formula: string | null;
  link: string | null;
}

export interface Sheet {
  name: string;
  /** Non-empty rows, top to bottom. */
  rows: Cell[][];
}

export class WorkbookError extends Error {}

const MAX_FILE = 5 * 1024 * 1024;
const MAX_PART = 20 * 1024 * 1024;

const unescapeXml = (s: string): string =>
  s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (whole, name: string) => {
    if (name[0] === '#') {
      const code = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    }
    return ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" } as Record<string, string>)[name.toLowerCase()] ?? whole;
  });

function attr(tag: string, name: string): string | null {
  const m = new RegExp(`(?:^|\\s)${name}\\s*=\\s*("([^"]*)"|'([^']*)')`).exec(tag);
  return m ? unescapeXml(m[2] ?? m[3] ?? '') : null;
}

/** Text of every <t>, leaving out the phonetic guides some Asian-language files carry. */
function richText(xml: string): string {
  let out = '';
  for (const m of xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)) out += unescapeXml(m[1] ?? '');
  return out;
}

export function columnIndex(ref: string): number {
  let n = 0;
  for (const ch of ref) {
    const c = ch.charCodeAt(0) - 64;
    if (c < 1 || c > 26) break;
    n = n * 26 + c;
  }
  return n - 1;
}

/** The address in =HYPERLINK("address", "label"). Google Sheets may separate with a semicolon. */
export function linkFromFormula(formula: string): string | null {
  const m = /^=?\s*HYPERLINK\(\s*"((?:[^"]|"")*)"/i.exec(formula);
  return m ? (m[1] ?? '').replace(/""/g, '"') : null;
}

function readSheet(xml: string, shared: string[], rels: Map<string, string>): Cell[][] {
  const links = new Map<string, string>();
  for (const m of xml.matchAll(/<hyperlink\s([^>]*?)\/?>/g)) {
    const ref = attr(m[1] ?? '', 'ref');
    const target = rels.get(attr(m[1] ?? '', 'r:id') ?? '');
    if (ref && target) links.set(ref.split(':')[0] ?? ref, target);
  }
  const rows: Cell[][] = [];
  for (const r of xml.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const cells: Cell[] = [];
    for (const c of (r[2] ?? '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const at = attr(c[1] ?? '', 'r');
      const body = c[2];
      if (!at || !body) continue;
      const type = attr(c[1] ?? '', 't') ?? 'n';
      const raw = unescapeXml(/<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/.exec(body)?.[1] ?? '');
      const f = /<f(?:\s[^>]*)?>([\s\S]*?)<\/f>/.exec(body)?.[1];
      const formula = f ? unescapeXml(f) : null;
      let text = raw;
      let num: number | null = null;
      if (type === 's') text = shared[Number(raw)] ?? '';
      else if (type === 'inlineStr') text = richText(body);
      else if (type === 'n' && raw !== '' && Number.isFinite(Number(raw))) num = Number(raw);
      text = text.replace(/\u00a0/g, ' ').trim();
      const link = (formula && linkFromFormula(formula)) || links.get(at) || null;
      if (text === '' && !link) continue;
      cells.push({ at, row: Number(/\d+/.exec(at)?.[0] ?? 0), col: columnIndex(at), text, num, formula, link });
    }
    if (cells.length) rows.push(cells);
  }
  return rows;
}

export function readWorkbook(bytes: Uint8Array): Sheet[] {
  if (bytes.length > MAX_FILE) throw new WorkbookError('This file is larger than 5 MB, which is too big for a plan workbook.');
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
    throw new WorkbookError('This is not an .xlsx workbook. In Google Sheets choose File, Download, Microsoft Excel (.xlsx).');
  }
  let parts: Record<string, Uint8Array>;
  try {
    parts = unzipSync(bytes, { filter: (f) => /\.(xml|rels)$/.test(f.name) && f.originalSize < MAX_PART });
  } catch {
    throw new WorkbookError('This workbook is damaged and could not be opened. Download it again and retry.');
  }
  const part = (name: string): string | null => (parts[name] ? strFromU8(parts[name]) : null);
  const relsOf = (path: string): Map<string, string> => {
    const map = new Map<string, string>();
    for (const m of (part(path) ?? '').matchAll(/<Relationship\s([^>]*?)\/?>/g)) {
      const id = attr(m[1] ?? '', 'Id');
      const target = attr(m[1] ?? '', 'Target');
      if (id && target) map.set(id, target);
    }
    return map;
  };
  const book = part('xl/workbook.xml');
  if (!book) throw new WorkbookError('This file has no workbook inside. Choose the .xlsx file of the plan.');
  const shared = [...(part('xl/sharedStrings.xml') ?? '').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => richText(m[1] ?? ''));
  const bookRels = relsOf('xl/_rels/workbook.xml.rels');
  const sheets: Sheet[] = [];
  for (const m of book.matchAll(/<sheet\s([^>]*?)\/?>/g)) {
    const name = attr(m[1] ?? '', 'name');
    const target = bookRels.get(attr(m[1] ?? '', 'r:id') ?? '');
    if (!name || !target) continue;
    const path = target.startsWith('/') ? target.slice(1) : `xl/${target}`;
    const xml = part(path);
    if (xml === null) continue;
    const rels = relsOf(path.replace(/([^/]+)$/, '_rels/$1.rels'));
    sheets.push({ name, rows: readSheet(xml, shared, rels) });
  }
  return sheets;
}
