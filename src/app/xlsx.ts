/**
 * 엑셀 파일(.xlsx) 쓰기와 읽기(105차, 순수 — DOM 없음). 속성 표(celltable.ts)가 쓴다. ECMA-376의 SpreadsheetML 가운데 표 하나를 주고받는 데 드는 만큼만이다
 *
 * - 쓰기: 글은 「텍스트」 서식(numFmtId 49 = `@`)의 칸에 글로 적는다. 그래야 엑셀에서 고칠 때에도 앞의 0과 긴 번호가 남고, 「1-2」가 날짜로, 「1E5」가 수로, 「=」로 시작하는 글이 수식으로 바뀌지 않는다.
 *   XML에 적을 수 없는 글자는 `_xHHHH_`로, 그 꼴과 똑같은 글은 앞의 밑줄을 `_x005F_`로 적는다(ST_Xstring — Microsoft의 문서 [MS-OI29500] 「Part 1 Section 22.9.2.19, ST_Xstring」의 검색 요지. 원문은 읽지 않았다)
 * - 읽기: 엑셀과 다른 표 프로그램이 다시 적은 꼴을 받는다. 함께 쓰는 글(sharedStrings — 글자마다의 서식으로 나뉜 것은 잇고 읽는 법(rPh)은 뺀다), 칸에 적은 글, 수식이면 셈해 둔 값, 날짜 서식의 수(1900 · 1904 셈), 비운 칸을 적지 않은 줄,
 *   이름 공간을 앞에 붙인 요소(`<x:row>`)까지다. 암호를 건 파일과 옛 .xls는 ZIP이 아니라 읽지 않는다
 * - 큰 표를 DOM으로 만들지 않고 글을 앞에서부터 훑는다. 줄마다 쉴 자리를 낸다(yield). 일의 양: 글의 길이
 */
import { buildZip } from '../convert/zip';
import { zipEntries, zipEntryData } from '../kernel/archive';

/** 읽은 칸 하나: 글 · 수 · 참거짓 · 날짜(ISO 글) · 오류. 비었으면 null */
export type Raw = { t: 's' | 'd' | 'e'; v: string } | { t: 'n'; v: number } | { t: 'b'; v: boolean } | null;
export interface SheetIn {
  name: string;
  hidden: boolean;
  rows: Raw[][];
}
/** 칸의 모양: 글(텍스트 서식) · 수 · 머리줄 · 보기만 하는 글과 수(회색 바탕) */
export const LOOK = { any: 0, text: 1, head: 2, readText: 3, readAny: 4 } as const;
export type Look = (typeof LOOK)[keyof typeof LOOK];
export interface SheetOut {
  name: string;
  hidden?: boolean;
  /** 열마다의 너비(글자)와, 맨 위 줄과 왼쪽의 몇 열을 붙잡아 둘지 */
  widths?: readonly number[];
  freeze?: number;
  /** 줄들: 칸은 값과 모양 */
  rows: Iterable<readonly (readonly [value: string | number | null, look: Look])[]>;
  /** 줄과 열의 수(걸러 보기의 범위) */
  size?: readonly [rows: number, cols: number];
  /** 열마다 고를 값: 짧으면 글로, 길면 다른 시트의 범위 */
  picks?: readonly { col: number; from: string }[];
}
/** 한 칸에 들어가는 가장 긴 글(Microsoft 「Excel specifications and limits」 — 검색 요지)과, 한 시트의 줄과 열의 수 */
export const CELL_MOST = 32_767;
export const ROWS_MOST = 1_048_576;
export const COLS_MOST = 16_384;

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PACK = 'http://schemas.openxmlformats.org/package/2006';
const PART = 'application/vnd.openxmlformats-officedocument.spreadsheetml';

const attr = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** 칸의 글을 XML로 */
export const cellText = (s: string): string =>
  s
    .replace(/_(?=x[0-9a-fA-F]{4}_)/g, '_x005F_')
    .replace(/[\u0000-\u0008\u000b-\u001f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, (c) => `_x${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}_`)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
const plainText = (s: string): string => s.replace(/_x([0-9a-fA-F]{4})_/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)));

/** 0부터 센 열의 이름(A · B · … · AA) */
export function colName(i: number): string {
  let s = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

/** 시트들을 .xlsx로. 줄을 적는 사이사이에 rest를 기다린다 */
export async function writeXlsx(sheets: readonly SheetOut[], rest: () => Promise<void>): Promise<Blob> {
  const enc = new TextEncoder();
  const files: { name: string; data: Uint8Array }[] = [];
  const put = (name: string, text: string): void => void files.push({ name, data: enc.encode(XML + text) });
  put('[Content_Types].xml', `<Types xmlns="${PACK}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${PART}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${PART}.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${PART}.worksheet+xml"/>`).join('')}</Types>`);
  put('_rels/.rels', `<Relationships xmlns="${PACK}/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`);
  put('xl/_rels/workbook.xml.rels', `<Relationships xmlns="${PACK}/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="${REL}/styles" Target="styles.xml"/></Relationships>`);
  const filters = sheets.flatMap((s, i) => (s.size && s.freeze !== undefined ? [`<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">'${attr(s.name.replace(/'/g, "''"))}'!$A$1:$${colName(s.size[1] - 1)}$${s.size[0]}</definedName>`] : []));
  put('xl/workbook.xml', `<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets>${sheets.map((s, i) => `<sheet name="${attr(s.name)}" sheetId="${i + 1}"${s.hidden ? ' state="veryHidden"' : ''} r:id="rId${i + 1}"/>`).join('')}</sheets>${filters.length ? `<definedNames>${filters.join('')}</definedNames>` : ''}</workbook>`);
  const xf = (num: number, font: number, fill: number, more = ''): string => `<xf numFmtId="${num}" fontId="${font}" fillId="${fill}" borderId="0" xfId="0"${num ? ' applyNumberFormat="1"' : ''}${font ? ' applyFont="1"' : ''}${fill ? ' applyFill="1"' : ''}${more}`;
  const wrap = ' applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>';
  put('xl/styles.xml', `<styleSheet xmlns="${MAIN}"><fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><sz val="11"/><color rgb="FF7F7F7F"/><name val="Calibri"/></font></fonts><fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFDDE6F0"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF2F2F2"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="5">${xf(0, 0, 0)}/>${xf(49, 0, 0)}/>${xf(49, 1, 2, wrap)}${xf(49, 2, 3)}/>${xf(0, 2, 3)}/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`);
  for (const [i, s] of sheets.entries()) {
    const parts: Uint8Array[] = [];
    let text = `${XML}<worksheet xmlns="${MAIN}">${s.freeze === undefined ? '' : `<sheetViews><sheetView workbookViewId="0"${i ? '' : ' tabSelected="1"'}><pane ${s.freeze ? `xSplit="${s.freeze}" ` : ''}ySplit="1" topLeftCell="${colName(s.freeze)}2" activePane="${s.freeze ? 'bottomRight' : 'bottomLeft'}" state="frozen"/></sheetView></sheetViews>`}${s.widths?.length ? `<cols>${s.widths.map((w, k) => `<col min="${k + 1}" max="${k + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` : ''}<sheetData>`;
    let r = 0;
    for (const row of s.rows) {
      r++;
      text += `<row r="${r}">`;
      row.forEach(([value, look], c) => {
        const at = `<c r="${colName(c)}${r}"${look ? ` s="${look}"` : ''}`;
        // 빈 칸에도 서식을 적어, 거기에 처음 넣는 글도 글로 남고 고칠 수 없는 칸은 회색으로 보이게 한다
        if (value === null || value === '') text += look === LOOK.any ? '' : `${at}/>`;
        else if (typeof value === 'number') text += `${at}><v>${value}</v></c>`;
        else text += `${at} t="inlineStr"><is><t xml:space="preserve">${cellText(value)}</t></is></c>`;
      });
      text += '</row>';
      if (text.length > 1 << 19) {
        parts.push(enc.encode(text));
        text = '';
        await rest();
      }
    }
    text += '</sheetData>';
    if (s.size && s.freeze !== undefined) text += `<autoFilter ref="A1:${colName(s.size[1] - 1)}${s.size[0]}"/>`;
    // 목록 밖의 값도 넣을 수 있게 알리기만 한다. 넣을 때 앱이 다시 본다
    if (s.picks?.length && s.size && s.size[0] > 1) text += `<dataValidations count="${s.picks.length}">${s.picks.map(({ col, from }) => `<dataValidation type="list" errorStyle="warning" allowBlank="1" showErrorMessage="1" sqref="${colName(col)}2:${colName(col)}${s.size![0]}"><formula1>${attr(from)}</formula1></dataValidation>`).join('')}</dataValidations>`;
    parts.push(enc.encode(`${text}</worksheet>`));
    const data = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    parts.reduce((at, p) => (data.set(p, at), at + p.length), 0);
    files.push({ name: `xl/worksheets/sheet${i + 1}.xml`, data });
  }
  const zip = await buildZip(files);
  return new Blob([zip], { type: `${PART}.sheet` });
}

/** 태그 하나: 이름(앞에 붙은 이름 공간은 뗀다) · 속성의 글 · 여닫음 · 바로 앞의 글 */
interface Tag {
  name: string;
  attrs: string;
  end: boolean;
  empty: boolean;
  before: string;
}
/** careful: 속성의 글에 「>」가 그대로 들 수 있는 것(서식의 글) */
function* tagsIn(xml: string, careful = false): Generator<Tag> {
  for (let at = 0; ; ) {
    const from = xml.indexOf('<', at);
    if (from < 0) return;
    const before = xml.slice(at, from);
    if (xml.startsWith('<!--', from)) {
      at = xml.indexOf('-->', from) + 3;
      if (at < 3) return;
      continue;
    }
    if (xml.startsWith('<![CDATA[', from)) {
      const to = xml.indexOf(']]>', from);
      if (to < 0) return;
      yield { name: '#', attrs: '', end: false, empty: true, before: before + xml.slice(from + 9, to).replace(/&/g, '&amp;') };
      at = to + 3;
      continue;
    }
    let to = xml.indexOf('>', from);
    while (careful && to >= 0 && xml.slice(from, to).split('"').length % 2 === 0) to = xml.indexOf('>', to + 1);
    if (to < 0) return;
    at = to + 1;
    const c = xml.charCodeAt(from + 1);
    if (c === 0x3f || c === 0x21) continue;
    const end = c === 0x2f;
    const empty = xml.charCodeAt(to - 1) === 0x2f;
    const body = xml.slice(from + (end ? 2 : 1), empty ? to - 1 : to);
    const gap = body.search(/[\s]/);
    const full = gap < 0 ? body : body.slice(0, gap);
    yield { name: full.slice(full.indexOf(':') + 1), attrs: gap < 0 ? '' : body.slice(gap), end, empty, before };
  }
}
const ENTITY: Readonly<Record<string, string>> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const unescape = (s: string): string => (s.includes('&') ? s.replace(/&(?:#x([0-9a-fA-F]+)|#(\d+)|(\w+));/g, (all, hex?: string, dec?: string, name?: string) => (name ? (ENTITY[name] ?? all) : String.fromCodePoint(Math.min(0x10ffff, parseInt(hex ?? dec!, hex ? 16 : 10))))) : s);
/** 속성의 이름마다의 식: 칸마다 셋씩 찾는다 */
const finders = new Map<string, RegExp>();
function attrOf(attrs: string, name: string): string | undefined {
  let find = finders.get(name);
  if (!find) finders.set(name, (find = new RegExp(`(?:^|\\s)(?:[\\w.-]+:)?${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`)));
  const m = find.exec(attrs);
  return m ? unescape(m[1] ?? m[2]!) : undefined;
}

/** 서식의 글이 날짜나 시각인지: 따옴표 · 대괄호(색 · 언어) · 빼기로 적은 글자를 뺀 데에 y · m · d · h · s가 있다 */
const dated = (code: string): boolean => /[ymdhs]/i.test(code.replace(/"[^"]*"|\\.|_.|\[(?!h+\]|m+\]|s+\])[^\]]*\]/gi, '').replace(/General/gi, ''));
/** 정해진 번호의 날짜 서식(14 ~ 22 · 45 ~ 47과, 동아시아의 27 ~ 36 · 50 ~ 58) */
const DATES = (n: number): boolean => (n >= 14 && n <= 22) || (n >= 27 && n <= 36) || (n >= 45 && n <= 47) || (n >= 50 && n <= 58);
/** 엑셀의 날짜 수 → ISO 글. 1900년 셈에는 없는 날(1900-02-29)이 하나 들어 있다 */
export function dateText(serial: number, by1904: boolean): string {
  const days = by1904 ? serial + 1462 : serial < 60 ? serial + 1 : serial;
  const ms = Math.round((days - 25569) * 86400) * 1000;
  const iso = new Date(ms);
  if (!Number.isFinite(ms) || Number.isNaN(iso.getTime())) return String(serial);
  const [day, time] = iso.toISOString().split('T') as [string, string];
  return Math.abs(serial) < 1 ? time.slice(0, 8) : serial % 1 ? `${day}T${time.slice(0, 8)}` : day;
}

/** .xlsx의 시트들을 읽는다. 엑셀 파일이 아니면 null */
export async function readXlsx(bytes: Uint8Array, rest: () => Promise<void>): Promise<SheetIn[] | null> {
  let entries: ReturnType<typeof zipEntries>;
  try {
    entries = zipEntries(bytes);
  } catch {
    return null;
  }
  const by = new Map(entries.map((e) => [e.name.replace(/^\//, '').toLowerCase(), e]));
  const file = async (name: string): Promise<string | null> => {
    const e = by.get(name.toLowerCase());
    return e ? new TextDecoder().decode(await zipEntryData(bytes, e)) : null;
  };
  /** 관계들: 갈래(주소의 마지막 낱말)와 가리키는 파일. 이름이 정해져 있지 않으므로 여기서 찾는다 */
  const relsOf = async (path: string): Promise<{ id: string; kind: string; path: string }[]> => {
    const [dir, base] = [path.slice(0, path.lastIndexOf('/') + 1), path.slice(path.lastIndexOf('/') + 1)];
    return [...tagsIn((await file(`${dir}_rels/${base}.rels`)) ?? '')].flatMap((t) => {
      const target = attrOf(t.attrs, 'Target');
      return t.name === 'Relationship' && target ? [{ id: attrOf(t.attrs, 'Id') ?? '', kind: (attrOf(t.attrs, 'Type') ?? '').split('/').pop()!, path: target.startsWith('/') ? target.slice(1) : dir + target.replace(/^\.\//, '') }] : [];
    });
  };
  const main = (await relsOf('')).find((r) => r.kind === 'officeDocument')?.path ?? 'xl/workbook.xml';
  const book = await file(main);
  if (book === null) return null;
  const rels = await relsOf(main);
  const sheets: { name: string; hidden: boolean; path: string }[] = [];
  let by1904 = false;
  for (const t of tagsIn(book, true)) {
    if (t.name === 'workbookPr') by1904 = /^(1|true)$/i.test(attrOf(t.attrs, 'date1904') ?? '');
    if (t.name !== 'sheet' || t.end) continue;
    const own = attrOf(t.attrs, 'id') ?? '';
    sheets.push({ name: attrOf(t.attrs, 'name') ?? '', hidden: /hidden/i.test(attrOf(t.attrs, 'state') ?? ''), path: rels.find((r) => r.id === own)?.path ?? '' });
  }
  // 함께 쓰는 글
  const shared: string[] = [];
  {
    let [text, on, skip] = ['', false, 0];
    let n = 0;
    for (const t of tagsIn((await file(rels.find((r) => r.kind === 'sharedStrings')?.path ?? '')) ?? '')) {
      if (++n % 20_000 === 0) await rest();
      // 밑줄로 적은 글자(_xHHHH_)는 <t> 하나 안에서만 뜻이 있다: 서식으로 나뉜 두 토막을 이은 뒤에 보면 없던 것이 생긴다
      if (on && !skip) text += plainText(unescape(t.before));
      if (t.name === 'rPh') skip += t.empty ? 0 : t.end ? -1 : 1;
      else if (t.name === 't') on = !t.end && !t.empty;
      else if (t.name === 'si') t.end || t.empty ? (shared.push(text), (text = '')) : (text = '');
    }
  }
  // 서식마다 날짜인지
  const codes = new Map<number, string>();
  const isDate: boolean[] = [];
  let inXfs = false;
  for (const t of tagsIn((await file(rels.find((r) => r.kind === 'styles')?.path ?? '')) ?? '', true)) {
    if (t.name === 'numFmt' && !t.end) codes.set(Number(attrOf(t.attrs, 'numFmtId')), attrOf(t.attrs, 'formatCode') ?? '');
    else if (t.name === 'cellXfs') inXfs = !t.end;
    else if (inXfs && t.name === 'xf' && !t.end) ((id) => isDate.push(codes.has(id) ? dated(codes.get(id)!) : DATES(id)))(Number(attrOf(t.attrs, 'numFmtId') ?? 0));
  }
  const out: SheetIn[] = [];
  for (const { name, hidden, path } of sheets) {
    const xml = await file(path);
    if (xml === null) continue;
    const rows: Raw[][] = [];
    let row: Raw[] | null = null;
    let [at, type, style] = [0, '', 0];
    let [value, text]: [string | null, string | null] = [null, null];
    let [inV, inT, skip, n] = [false, false, 0, 0];
    const done = (): void => {
      while (row!.length < at) row!.push(null);
      row![at] = rawOf(type, value, text, shared, isDate[style] ?? false, by1904);
      at++;
    };
    for (const t of tagsIn(xml)) {
      if (++n % 20_000 === 0) await rest();
      if (inV) value = (value ?? '') + t.before;
      if (inT && !skip) text = (text ?? '') + plainText(unescape(t.before));
      switch (t.name) {
        case 'row': {
          if (t.end) row = null;
          else {
            const r = Number(attrOf(t.attrs, 'r') ?? rows.length + 1);
            // 비운 줄을 적지 않은 파일: 사이의 줄은 비었다
            while (rows.length < r - 1 && rows.length < ROWS_MOST) rows.push([]);
            rows.push((row = []));
            at = 0;
            if (t.empty) row = null;
          }
          break;
        }
        case 'c':
          if (!row) break;
          if (t.end) done();
          else {
            const ref = /^([A-Za-z]+)\d*$/.exec(attrOf(t.attrs, 'r') ?? '');
            if (ref) at = [...ref[1]!.toUpperCase()].reduce((m, ch) => m * 26 + ch.charCodeAt(0) - 64, 0) - 1;
            [type, style, value, text] = [attrOf(t.attrs, 't') ?? 'n', Number(attrOf(t.attrs, 's') ?? 0), null, null];
            if (t.empty) done();
          }
          break;
        case 'v':
          inV = !t.end && !t.empty;
          break;
        case 't':
          inT = !t.end && !t.empty;
          if (inT || t.empty) text ??= '';
          break;
        case 'rPh':
          skip += t.empty ? 0 : t.end ? -1 : 1;
          break;
        case 'sheetData':
          if (t.end) row = null;
          break;
      }
    }
    while (rows.length && rows.at(-1)!.every((c) => c === null)) rows.pop();
    out.push({ name, hidden, rows });
  }
  return out;
}

function rawOf(type: string, value: string | null, text: string | null, shared: readonly string[], date: boolean, by1904: boolean): Raw {
  const s = (v: string): Raw => (v === '' ? null : { t: 's', v });
  if (type === 'inlineStr') return s(text ?? '');
  if (value === null) return text === null ? null : s(text);
  if (type === 's') return s(shared[Number(value)] ?? '');
  if (type === 'str') return s(plainText(unescape(value)));
  if (type === 'e') return { t: 'e', v: unescape(value) };
  if (type === 'b') return { t: 'b', v: /^\s*(1|true)\s*$/i.test(value) };
  if (type === 'd') return { t: 'd', v: value.trim().replace(/T00:00:00(\.0+)?Z?$/, '') };
  const n = Number(value);
  if (!value.trim() || !Number.isFinite(n)) return s(unescape(value));
  return date ? { t: 'd', v: dateText(n, by1904) } : { t: 'n', v: n };
}
