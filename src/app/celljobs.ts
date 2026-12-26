/**
 * 속성 표(105차)를 만들고 받은 표를 견주는 일(DOM 없음). 셈은 celltable.ts, 파일의 꼴은 xlsx.ts, 창은 celldlg.ts. 요소 몇백 줄마다 워커에 묻고 쉬어, 요소가 많아도 화면이 이어서 돈다
 */
import type { CellColumn, CellRow, CellSaid, ExpressId } from '../contracts';
import type { ModelClient } from './client';
import { baseHead, baseHeadOf, cellOut, changesOf, type Choice, type Compared, compareRow, csvOf, csvRaw, type Edited, GUID_HEAD, headOf, matchRows, nameOfPath, type BadRow, placeColumns, type Placed, readHead, saidIn, type Sheet, sheetOf, STEP_HEAD, whyNot, type Why } from './celltable';
import { csvBlob } from './csv';
import { cellsOf, commaIn, textOf } from './pricelist';
import { screenLanguage, uiText } from './screen';
import type { TreeModel } from './tree';
import { COLS_MOST, LOOK, type Look, type Raw, readXlsx, ROWS_MOST, type SheetOut, writeXlsx } from './xlsx';

export interface CellHost {
  client: Pick<ModelClient, 'query'>;
  tree: Pick<TreeModel, 't' | 'nodeOf'>;
}
export interface CellWatch {
  tell?: (fraction: number) => void;
  stopped?: () => boolean;
}
/** 한 번에 묻는 요소의 수 */
const CHUNK = 400;
/** 내보낼 때의 값을 담는 시트의 이름. 화면 언어와 상관없다 */
const BASE = '_ifc';
const rest = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

export const columnsOf = (host: CellHost, ids: readonly ExpressId[], said?: CellSaid[]): Promise<CellColumn[]> => host.client.query<CellColumn[]>({ q: 'cellColumns', ids: Uint32Array.from(ids), ...(said ? { said } : {}) });

type Line = (readonly [string | number | null, Look])[];
/** 요소들의 표를 파일로. 그만두었으면 null */
export async function tableOut(host: CellHost, ids: readonly ExpressId[], columns: readonly CellColumn[], form: 'xlsx' | 'csv', { tell, stopped }: CellWatch = {}): Promise<{ blob: Blob; long: number } | { why: string } | null> {
  if (form === 'xlsx' && (ids.length + 1 > ROWS_MOST || columns.length + 2 > COLS_MOST)) return { why: '엑셀의 한 시트에 들어가지 않습니다. 요소나 속성을 덜 고르거나 CSV로 저장해 주세요.' };
  const guids = await host.client.query<string[]>({ q: 'guids', ids: Uint32Array.from(ids) });
  // 이름이 똑같은 열이 둘이면(점이 든 세트 이름) 뒤의 것은 보기만 한다
  const names = new Set<string>();
  const heads = columns.map((c) => ((name) => (names.has(name.toLowerCase()) ? `${name} (2)` : (names.add(name.toLowerCase()), headOf(c))))(nameOfPath(c.path)));
  const lines: Line[] = [[[GUID_HEAD, LOOK.head], [STEP_HEAD, LOOK.head], ...heads.map((t) => [t, LOOK.head] as const)]];
  let long = 0;
  for (let i = 0; i < ids.length; i += CHUNK) {
    if (stopped?.()) return null;
    const rows = await host.client.query<CellRow[]>({ q: 'cells', ids: Uint32Array.from(ids.slice(i, i + CHUNK)), columns: [...columns] });
    rows.forEach(({ id, cells }, k) => {
      lines.push([[guids[i + k]!, LOOK.readText], [`#${id}`, LOOK.readText], ...cells.map((cell, n) => ((o) => (o.long && long++, [o.v, o.look] as const))(cellOut(columns[n]!, cell)))]);
    });
    tell?.(Math.min(1, (i + CHUNK) / ids.length));
    await rest();
  }
  if (stopped?.()) return null;
  if (form === 'csv') return { blob: csvBlob(csvOf(lines.map((l) => l.map(([v]) => v)), (1.5).toLocaleString(screenLanguage()).includes(',') ? ';' : ',')), long };
  const size = [lines.length, columns.length + 2] as const;
  const { help, picks } = helpSheet(columns);
  const sheets: SheetOut[] = [
    { name: uiText('속성'), rows: lines, size, freeze: 2, widths: [26, 9, ...columns.map((c, i) => Math.min(44, Math.max(12, heads[i]!.length / 2 + 4, 'attr' in c.path && c.path.attr === 'Name' ? 26 : 0)))], picks },
    help,
    { name: BASE, hidden: true, rows: lines.map((l, i) => l.map(([v], k) => [i || k < 2 ? v : baseHeadOf(columns[k - 2]!), LOOK.any] as const)) },
  ];
  const blob = await writeXlsx(sheets, rest);
  return stopped?.() ? null : { blob, long };
}

/** 읽는 법과, 고를 값의 목록들을 적은 시트. 칸마다 고를 값이 뜨게 할 자리도 준다 */
function helpSheet(columns: readonly CellColumn[]): { help: SheetOut; picks: { col: number; from: string }[] } {
  const name = uiText('읽는 법');
  const words = [
    '흰 칸을 고쳐 저장한 뒤, OpenCAD IFC의 「속성 표 내고 넣기」에서 이 파일을 고르면 달라진 칸만 되돌려 넣습니다.',
    'GlobalId로 요소를 찾습니다. 줄을 정렬하거나 지우고 열을 옮기거나 지워도 됩니다. 지운 줄의 요소는 그대로입니다.',
    '회색 칸은 보기만 하는 값입니다. 고쳐도 넣지 않습니다.',
    '목록과 여러 값은 「; 」로 나누고, 범위는 「하한 ~ 상한」으로 적습니다.',
    '빈 칸을 그대로 둘지 값을 지울지는 넣을 때 고릅니다.',
  ].map(uiText);
  const lists: { head: string; of: string[] }[] = [];
  const picks: { col: number; from: string }[] = [];
  columns.forEach((c, i) => {
    const own = c.kind === 'bool' ? ['TRUE', 'FALSE'] : c.kind === 'logic' ? ['TRUE', 'FALSE', 'UNKNOWN'] : c.kind === 'enum' ? [...new Set((c.lists ?? []).flatMap((l) => l.of.map((x) => x.label)))] : [];
    if (!own.length) return;
    const inline = own.join(',');
    if (inline.length <= 255 && !own.some((x) => /[",]/.test(x) || x !== x.trim())) return void picks.push({ col: i + 2, from: `"${inline}"` });
    lists.push({ head: headOf(c), of: own });
    const at = String.fromCharCode(66 + ((lists.length - 1) % 24));
    // 스물넷이 넘는 목록은 열을 이어 가지 않고 고르기 없이 둔다: 넣을 때 앱이 본다
    if (lists.length <= 24) picks.push({ col: i + 2, from: `'${name.replace(/'/g, "''")}'!$${at}$2:$${at}$${own.length + 1}` });
  });
  const shown = lists.slice(0, 24);
  const rows = Array.from({ length: shown.reduce((m, l) => Math.max(m, l.of.length + 1), words.length) }, (_, r): Line => [[words[r] ?? null, LOOK.any], ...shown.map((l) => [r ? (l.of[r - 1] ?? null) : l.head, r ? LOOK.any : LOOK.head] as const)]);
  return { help: { name, rows, widths: [100, ...shown.map(() => 24)] }, picks };
}

// ── 받기 ──

export interface Review extends Compared {
  place: Placed;
  /** 견준 요소의 수와, 넣지 못한 줄들 */
  rows: number;
  bad: BadRow[];
  /** 형식마다, 그 값을 물려받는 표의 줄의 수(열과 형식마다) */
  inherit: Map<string, number>;
  /** 내보낼 때의 값이 함께 든 표인지 */
  traced: boolean;
}
/** 파일의 바이트를 표로. 읽지 못하면 그 까닭 */
export async function sheetIn(bytes: ArrayBuffer): Promise<Sheet | { why: string }> {
  const b = new Uint8Array(bytes);
  if (b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0) return { why: '옛 엑셀 파일(.xls)이거나 암호를 건 파일입니다. 엑셀에서 암호 없이 .xlsx로 다시 저장해 주세요.' };
  const none = { why: 'GlobalId 열이 없습니다. 이 앱에서 저장한 속성 표를 고쳐 넣어 주세요.' };
  if (b[0] === 0x50 && b[1] === 0x4b) {
    const book = await readXlsx(b, rest);
    if (!book) return { why: '엑셀 파일을 읽지 못했습니다.' };
    const main = book.filter((s) => s.name !== BASE).sort((x, y) => Number(x.hidden) - Number(y.hidden)).map((s) => sheetOf(s.rows)).find(Boolean);
    if (!main) return none;
    const base = ((s) => s && sheetOf(s.rows))(book.find((s) => s.name === BASE));
    return { ...main, ...(base ? { base } : {}) };
  }
  const text = textOf(bytes, screenLanguage()).replace(/^\u{feff}/u, '');
  // 나누는 글자는 GlobalId가 든 줄에서 본다: 위에 제목 줄을 더했을 수 있다
  const comma = commaIn(text.split(/\r\n|\r|\n/, 30).find((l) => l.toLowerCase().includes(GUID_HEAD.toLowerCase())) ?? '');
  const main = sheetOf(cellsOf(text, comma).map((r) => r.map(csvRaw)));
  return main ? { ...main, csv: { comma: comma === ';' } } : none;
}

/** 받은 표를 지금 파일과 견준다. 그만두었으면 null */
export async function review(host: CellHost, sheet: Sheet, { tell, stopped }: CellWatch = {}): Promise<Review | null> {
  const all = Uint32Array.from(new Set(host.tree.t.ids)).filter((id) => id > 0);
  const guids = await host.client.query<string[]>({ q: 'guids', ids: all });
  const byGuid = new Map<string, ExpressId[]>();
  guids.forEach((g, i) => g && (byGuid.get(g)?.push(all[i]!) ?? byGuid.set(g, [all[i]!])));
  const at = (word: string): number => sheet.head.findIndex((x) => x.toLowerCase() === word.toLowerCase());
  const { found, bad } = matchRows(sheet, { guid: at(GUID_HEAD), step: at(STEP_HEAD) }, byGuid);
  if (stopped?.()) return null;
  const place = placeColumns(sheet.head, await columnsOf(host, found.map((f) => f.id), saidIn(sheet)), sheet.base?.head, (k) => sheet.rows.some((r) => r[k] && String(r[k].v).trim() !== ''));
  if (stopped?.()) return null;
  // 내보낼 때의 줄: 요소마다, 표의 열의 차례로 맞춘다
  const before = new Map<string, Raw[]>();
  const { base } = sheet;
  const keyOf = (r: readonly Raw[], [guid, step]: readonly [number, number]): string => `${r[guid]?.v ?? ''} ${step < 0 ? '' : (r[step]?.v ?? '')}`;
  const lead = base && ([GUID_HEAD, STEP_HEAD].map((w) => base.head.findIndex((x) => x.toLowerCase() === w.toLowerCase())) as [number, number]);
  const own = [place.guid, place.step] as const;
  const from = base ? sheet.head.map((text) => ((name) => base.head.findIndex((x) => baseHead(x).name.toLowerCase() === name))(readHead(text).name.toLowerCase())) : [];
  if (base) for (const r of base.rows) before.set(keyOf(r, own[1] < 0 ? [lead![0], -1] : lead!), r);
  const out: Review = { edits: [], newer: 0, seen: 0, place, rows: found.length, bad, inherit: new Map(), traced: !!base };
  /** 형식에서 물려받은 칸을 형식마다 센다 */
  const count = ({ cells }: CellRow): void =>
    cells.forEach((cell, col) => {
      if (!cell?.from) return;
      const key = `${col} ${cell.from}`;
      out.inherit.set(key, (out.inherit.get(key) ?? 0) + 1);
    });
  // 넣지 못한 줄의 요소도 센다: 그 줄이 다른 값을 바랄 수 있는데 형식을 고치면 넣지 않는다고 말한 요소까지 바뀐다
  const lost = [...new Set(bad.flatMap((b) => b.ids ?? []))];
  for (let i = 0; i < lost.length; i += CHUNK) {
    (await host.client.query<CellRow[]>({ q: 'cells', ids: Uint32Array.from(lost.slice(i, i + CHUNK)), columns: place.columns })).forEach(count);
    if (stopped?.()) return null;
  }
  for (let i = 0; i < found.length; i += CHUNK) {
    const part = found.slice(i, i + CHUNK);
    const rows = await host.client.query<CellRow[]>({ q: 'cells', ids: Uint32Array.from(part, (f) => f.id), columns: place.columns });
    if (stopped?.()) return null;
    part.forEach((f, k) => {
      const { cells } = rows[k]!;
      count(rows[k]!);
      const was = before.get(keyOf(sheet.rows[f.row]!, own));
      compareRow(sheet, place, f, cells, was ? from.map((n) => (n < 0 ? null : (was[n] ?? null))) : null, out);
    });
    tell?.(Math.min(1, (i + CHUNK) / found.length));
    await rest();
  }
  return out;
}
/** 고른 것에 따라 넣을 칸과 넣지 않는 칸 */
export function sorted({ edits, place }: Pick<Review, 'edits' | 'place'>, how: Choice): { on: Edited[]; off: { e: Edited; why: Why }[] } {
  const [on, off]: [Edited[], { e: Edited; why: Why }[]] = [[], []];
  for (const e of edits) ((why) => (why ? off.push({ e, why }) : on.push(e)))(whyNot(e, place.columns[e.col]!, how));
  return { on, off };
}
export const commandOf = (r: Pick<Review, 'place' | 'inherit'>, on: readonly Edited[], how: Choice): ReturnType<typeof changesOf> => changesOf(on, r.place.columns, how, r.inherit);
