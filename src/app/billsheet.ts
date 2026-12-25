/**
 * 물량 내역서(93차, 순수 — DOM 없음): 재료마다 부피 · 넓이 · 길이 · 무게 · 개수를 한 줄씩, 어느 표의 어느 번호에서 온 것인지와 함께 적는다. 모으는 것은 billjobs.ts, 더하는 것은 bill.ts, 단가는 billprices.ts, 쪽에 놓는 법은 방 마감표(roomsheet.ts)와 같다.
 *
 * - 설비 물량표(94차 — servicesheet.ts)도 같은 표다: 낱말과 머리의 글만 다르다(ListBoard)
 * - 축척이 없는 표다: 글자 2.5 mm, 넓으면 글 칸을 좁혀 꺾고, 그래도 넘치면 1.6 mm까지 줄인다. 줄이 넘치면 다음 장에 머리줄을 다시 적는다
 * - 단가를 하나라도 넣었을 때만 할증 · 단가 · 금액의 칸이 있다. 넣지 않은 재료에는 「값 없음」을 적고 합에 넣지 않는다
 * - 끝에 서로 겹쳐 한쪽에서 뺀 부피를 번호의 짝마다 적는다. 표들의 부피를 그대로 더한 것에서 그만큼과 공기층을 빼면 이 표의 부피다
 */
import type { BillFound } from './billjobs';
import { billRows, costOf, money, unitsOf, type BillLine, type BillRow, type Group, type Measure, type Price, type Units } from './bill';
import { DIM } from './chains';
import { sayer } from './footinch';
import { coordDecimals } from './dxf';
import { fmtCount, fmtNum } from './format';
import { inUnits, wrapped, type Room } from './joinerysheet';
import type { Paced, PlanCut } from './plancut';
import type { Lettering } from './roomtext';
import { uiText } from './screen';

const KEYS = ['name', 'kind', 'total', 'from', 'waste', 'with', 'price', 'amount', 'note'] as const;
type Key = (typeof KEYS)[number];
/** 칸의 이름과, CSV에만 있는 것의 이름 */
export type TitleKey = Key | 'mark' | 'each';
const COSTS: ReadonlySet<Key> = new Set(['waste', 'with', 'price', 'amount']);
/** 꺾는 글 칸의 너비(글자 높이 1에 — 넓은 것부터) */
const WIDTHS: Partial<Record<Key, readonly [number, number]>> = { name: [24, 8], from: [40, 14], note: [26, 10] };
/** 재는 것의 이름(사전 열쇠) */
export const MEASURE_NAMES: Readonly<Record<Measure, string>> = { volume: '부피', area: '넓이', length: '길이', weight: '무게', count: '개수' };
/** 줄의 갈래: 묶음의 이름, 재료의 줄, 층의 줄, 겹친 데, 합 */
interface Row {
  kind: 'head' | 'line' | 'floor' | 'lap' | 'total';
  cells: Partial<Record<Key, string>>;
  /** 어디서 온 것인지: 나누지 않을 토막들 */
  from?: string[];
  /** 층의 줄이 쪽의 처음에 오면 함께 적을 재는 것의 이름 */
  of?: string;
  row?: BillRow;
}
/** 표에서 센 것 */
export interface BillCounts {
  stuffs: number;
  joinery: number;
  /** 단가를 넣은 줄과 넣지 않은 재료의 수, 금액의 합 */
  priced: number;
  bare: number;
  sum: number;
  /** 재지 못한 것이 있는 재료의 수 */
  missed: number;
}

/** 줄로 적을 것과 단위 */
export type ListFound = Pick<BillFound, 'parts' | 'density' | 'floors' | 'given' | 'area' | 'volume'>;
/** 품목마다 양을 줄로 적은 표. 만드는 동안 부르는 것(headOf · nameOf · noteOf · markOf)은 found와 units만 본다 */
export abstract class ListBoard<F extends ListFound = ListFound> {
  readonly rows: readonly BillRow[];
  readonly counts: BillCounts;
  readonly units: Units;
  /** 표의 오른쪽에 비워 둘 너비(글자 높이의 배 — 달라진 줄의 번호를 놓는다) */
  aside = 0;
  private readonly lines: Row[] = [];
  private readonly keys: readonly Key[];
  protected readonly say: (m: number) => string;
  private readonly k: number;
  constructor(
    protected readonly found: F,
    unit: { name: string; toMetre: number },
    prices: ReadonlyMap<string, Price> = new Map(),
    private readonly floors = false,
    protected readonly files: readonly string[] = [],
  ) {
    const k = (this.k = unit.toMetre > 0 && Number.isFinite(unit.toMetre) ? unit.toMetre : 1);
    const say = sayer(k, Math.max(0, coordDecimals(k) - 1));
    this.say = (m) => say([m / k])[0]!;
    this.units = unitsOf(found, k);
    this.rows = billRows(found, this.units, prices);
    const cost = costOf(this.rows);
    this.counts = { stuffs: this.rows.filter((r) => r.group !== 'joinery').length, joinery: this.rows.filter((r) => r.group === 'joinery').length, ...cost, missed: this.rows.filter((r) => r.miss.length).length };
    let group = '';
    for (const row of this.rows) {
      if (row.group !== group) this.lines.push({ kind: 'head', cells: { name: this.headOf(row.group) } });
      group = row.group;
      this.put(row);
    }
    if (found.given.length) {
      this.lines.push({ kind: 'head', cells: { name: uiText('서로 겹쳐 한쪽에서 뺀 부피') } });
      const { symbol, toSI } = this.units.volume;
      for (const g of this.given()) this.lines.push({ kind: 'lap', cells: { name: g.from, kind: `${uiText('부피')} (${symbol})`, total: `-${fmtNum(Number((g.volume / toSI).toPrecision(5)))}` }, from: [uiText(`${g.to}에 있는 자리`)] });
    }
    if (cost.priced) this.lines.push({ kind: 'total', cells: { name: uiText('금액 합계'), amount: money(cost.sum), ...(cost.bare ? { note: uiText(`값 없음 ${fmtCount(cost.bare)}가지는 넣지 않음`) } : {}) } });
    this.keys = KEYS.filter((key) => (cost.priced || !COSTS.has(key)) && (key !== 'note' || this.lines.some((l) => l.cells.note)));
  }
  /** 묶음의 이름(표와 CSV에서)과, 어디서 온 것인지의 이름 */
  protected abstract headOf(group: Group): string;
  protected abstract wordOf(group: Group): string;
  protected markOf(mark: string): string {
    return mark;
  }
  /** 온 데 하나와 그 값 */
  protected pairOf(mark: string, value: number): string {
    return `${this.markOf(mark)} ${fmtNum(value)}`;
  }
  /** 표의 머리에 적을 글들 */
  protected abstract notes(): string[];
  /** CSV의 끝에 붙일 칸들: 머리와 줄마다의 것 */
  protected readonly extra?: { heads: readonly string[]; of(row: BillRow): (string | number | null)[] };
  /** 겹친 데를 뺀 쪽의 번호의 차례로 */
  private given(): BillFound['given'] {
    const order = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
    return [...this.found.given].sort((a, b) => order.compare(a.from, b.from) || order.compare(a.to, b.to));
  }
  /** 재료의 이름. 문과 창은 갈래와 타입과 크기 */
  nameOf({ stuff, word, size }: BillRow): string {
    if (!size) return word ? uiText(stuff) : stuff;
    const own = [stuff, `${this.say(size.w)} × ${this.say(size.h)}`].filter(Boolean).join(' ');
    return size.door ? uiText(`문: ${own}`) : uiText(`창: ${own}`);
  }
  /** 재는 것의 이름 */
  protected calledOf(measure: Measure): string {
    return uiText(MEASURE_NAMES[measure]);
  }
  kindOf(measure: Measure): string {
    const { symbol } = this.units[measure];
    return `${this.calledOf(measure)}${symbol && ` (${symbol})`}`;
  }
  /** 재지 못한 것과 비고 */
  protected noteOf(row: BillRow): string {
    return row.miss.map(({ measure, marks }) => uiText(`${this.calledOf(measure)}: 재지 못한 것 ${fmtCount(marks.reduce((s, [, n]) => s + n, 0))}개(${marks.map(([m, n]) => (n > 1 ? `${this.markOf(m)} ×${n}` : this.markOf(m))).join(' · ')})`)).join(' · ');
  }
  private put(row: BillRow): void {
    const note = this.noteOf(row);
    const blank = this.counts.priced > 0 && !row.lines.some((l) => l.cost);
    const cost = ({ cost: c }: BillLine): Row['cells'] => (c ? { waste: `${fmtNum(c.waste)}%`, with: fmtNum(c.with), price: money(c.price), amount: money(c.amount) } : {});
    if (!row.lines.length) this.lines.push({ kind: 'line', row, cells: { name: this.nameOf(row), note } });
    row.lines.forEach((l, i) => {
      this.lines.push({ kind: 'line', row, cells: { name: i ? '' : this.nameOf(row), kind: this.kindOf(l.measure), total: String(l.total), ...cost(l), ...(blank && !i ? { amount: uiText('값 없음') } : {}), ...(i ? {} : { note }) }, from: l.from.map((f) => this.pairOf(f.mark, f.value)) });
      if (!this.floors || !this.found.floors.length) return;
      for (const [key, v] of l.floors) this.lines.push({ kind: 'floor', row, of: this.kindOf(l.measure), cells: { name: this.floorName(key), total: String(v) }, from: l.from.flatMap((f) => ((q) => (q === undefined ? [] : [this.pairOf(f.mark, q)]))(f.floors.get(key))) });
    });
  }
  private floorName(key: string): string {
    return this.found.floors.find((f) => f.key === key)?.name ?? uiText('층 없음');
  }
  protected title(key: TitleKey): string {
    return uiText({ name: '재료', kind: '재는 것', total: '양', from: '어디서 온 것', waste: '할증', with: '할증한 양', price: '단가', amount: '금액', note: '비고', mark: '번호', each: '번호마다' }[key]);
  }
  /** 칸 하나의 글을 너비 안에 꺾은 줄들. 온 데는 번호와 값을 갈라놓지 않는다 */
  private fold(row: Row, key: Key, most: number, wide: (s: string) => number): string[] {
    if (key !== 'from') return row.cells[key] ? wrapped(`${row.kind === 'floor' && key === 'name' ? '· ' : ''}${row.cells[key]!}`, most, wide) : [];
    const out: string[] = [];
    const list = row.from ?? [];
    list.forEach((s, i) => {
      const text = i + 1 < list.length ? `${s} +` : s;
      const joined = out.length ? `${out[out.length - 1]!} ${text}` : text;
      if (out.length && wide(joined) <= most) out[out.length - 1] = joined;
      else for (const part of wrapped(text, most, wide)) out.push(part);
    });
    return out;
  }
  /** DXF 한 장의 너비(m) */
  width(pen: Lettering): number {
    return this.columns(pen, 1).reduce((n, w) => n + w, 0);
  }
  /** 칸의 너비들(m). loose는 글 칸을 넓게 두는 만큼(0 ~ 1) */
  private columns(pen: Lettering, loose: number): number[] {
    const t = DIM * pen.size;
    const body = this.lines.filter((r) => r.kind !== 'head');
    return this.keys.map((key) => {
      const most = ((w) => (w ? w[1] + (w[0] - w[1]) * loose : 12))(WIDTHS[key]);
      const rows = body.filter((r) => !(r.kind === 'total' && key === 'name'));
      return [...wrapped(this.title(key), most, pen.wide), ...rows.flatMap((r) => this.fold(r, key, most, pen.wide))].reduce((m, s) => Math.max(m, pen.wide(s)), 0) * t + 1.2 * t;
    });
  }

  /** 자리 room에 놓은 쪽들(파일의 길이 단위, 왼쪽 위가 원점). 칸이나 줄 하나가 들어가지 않으면 null */
  *lay(pen: Lettering, room: Room): Paced<PlanCut[] | null> {
    let at = pen;
    let cols = this.columns(pen, 1);
    const wide = (): number => cols.reduce((n, w) => n + w, 0);
    const most = (): number => room.w - this.aside * DIM * at.size;
    for (const [size, loose] of [[1, 1], [1, 0.6], [1, 0.3], [1, 0], [0.8, 0.6], [0.8, 0], [0.64, 0.6], [0.64, 0]] as const) {
      if (size < (pen.least ?? 1)) return null;
      at = { ...pen, size: pen.size * size };
      cols = this.columns(at, loose);
      if (wide() <= most() + 1e-9) break;
    }
    if (wide() > most() + 1e-9) return null;
    const t = DIM * at.size;
    const step = 1.6 * t;
    const full = wide();
    const id = this.found.parts[0]!.id;
    const pages: PlanCut[] = [];
    type Sign = NonNullable<PlanCut['signs']>[number];
    let sign: Sign;
    let y = 0;
    /** 마지막에 놓은 줄의 위 */
    let last = 0;
    const page = (): void => {
      sign = { id, layer: 'IfcMaterial', lines: [], texts: [] };
      pages.push({ z: 0, axis: 1, at: 0, elements: [], bounds: null, signs: [sign], cells: [] });
      y = 0;
    };
    const text = (s: string, x: number, mid: number): void => void sign.texts.push({ text: s, x: x + (at.wide(s) * t) / 2, y: mid, height: t, width: at.wide(s) * t, left: true });
    const line = (...points: number[]): void => void sign.lines.push({ points, closed: false });
    const edges = cols.reduce((l, w) => [...l, l[l.length - 1]! + w], [0]);
    /** 줄 하나. title이면 칸의 이름들 */
    const put = (row: Row | 'title', named = ''): boolean => {
      const head = row !== 'title' && row.kind === 'head';
      const list = head ? [[row.cells.name!]] : this.keys.map((key, i) => ((w) => (row === 'title' ? wrapped(this.title(key), w, at.wide) : key === 'name' && named ? wrapped(named, w, at.wide) : key === 'kind' && named && row.of ? wrapped(row.of, w, at.wide) : this.fold(row, key, row.kind === 'total' && key === 'name' ? 40 : w, at.wide)))((cols[i]! - 1.2 * t) / t + 1e-9));
      const high = list.reduce((m, c) => Math.max(m, c.length), 1) * step + 0.4 * t;
      if (-y + high > room.h) return false;
      const from = y - 0.2 * t - step / 2;
      last = y;
      list.forEach((c, i) => c.forEach((s, j) => {
        const key = this.keys[i]!;
        const free = cols[i]! - at.wide(s) * t;
        // 글 칸은 왼쪽에, 수는 오른쪽에 맞춘다
        text(s, edges[i]! + (head || (row !== 'title' && (WIDTHS[key] || key === 'kind')) ? 0.6 * t : row === 'title' ? free / 2 : free - 0.6 * t), from - j * step);
      }));
      const to = y - high;
      const total = row !== 'title' && row.kind === 'total';
      const stops = head ? [0, full] : total ? [0, ...edges.slice(this.keys.indexOf('amount'))] : edges;
      for (const x of new Set(stops)) line(x, y, x, to);
      line(0, to, full, to);
      y = to;
      return true;
    };
    const top = (): boolean => (line(0, y, full, y), put('title'));
    page();
    const notes = this.notes().flatMap((r) => wrapped(r, Math.max(full, Math.min(room.w, 60 * t)) / t, at.wide));
    notes.forEach((s, i) => text(s, 0, -(0.5 + 1.6 * i) * t));
    y = -(notes.length * 1.6 + 0.6) * t;
    if (!top()) return null;
    let group: Row | null = null;
    for (const [i, row] of this.lines.entries()) {
      if (i % 64 === 63) yield;
      if (row.kind === 'head') group = row;
      // 묶음의 이름만 쪽의 끝에 남지 않게 다음 줄까지 본다
      if ((row.kind === 'head' && -y + 5 * step > room.h) || !put(row)) {
        page();
        const more = row.kind !== 'head' && row.kind !== 'total' && group;
        // 재료의 가운데에서 쪽이 바뀌면 이름을 다시 적는다
        const named = !row.row ? '' : row.kind === 'floor' ? `${this.nameOf(row.row)} · ${row.cells.name!}` : row.kind === 'line' && !row.cells.name ? this.nameOf(row.row) : '';
        if (!top() || (more && !put({ kind: 'head', cells: { name: `${group!.cells.name!} ${uiText('(이어서)')}` } })) || !put(row, named)) return null;
      }
      if (!row.row) continue;
      const cells = pages.at(-1)!.cells!;
      const same = cells.at(-1);
      if (same?.key === row.row.key) same.box[1] = y;
      else cells.push({ key: row.row.key, box: [0, y, full, last] });
    }
    return pages.map((p) => inUnits(p, this.k));
  }

  /** CSV의 줄들: 재료마다의 합, 그 층마다와 번호마다의 양, 겹쳐서 뺀 것, 금액의 합 */
  csv(): (string | number | null)[][] {
    const u = uiText;
    const out: (string | number | null)[][] = [[u('구분'), this.title('name'), u('재는 것'), u('단위'), u('양'), this.title('mark'), u('층'), this.title('from'), `${u('할증')} (%)`, u('할증한 양'), u('단가'), u('금액'), u('비고'), ...(this.extra?.heads.map(u) ?? [])]];
    const priced = this.counts.priced > 0;
    for (const row of this.rows) {
      const name = this.nameOf(row);
      const note = this.noteOf(row);
      const more = this.extra?.of(row) ?? [];
      if (!row.lines.length) out.push([this.wordOf(row.group), name, '', '', null, '', '', '', null, null, null, priced ? u('값 없음') : null, note, ...more]);
      row.lines.forEach((l, i) => {
        const [kind, unit] = [this.calledOf(l.measure), l.measure === 'count' ? u('개') : this.units[l.measure].symbol];
        const { cost } = l;
        out.push([this.wordOf(row.group), name, kind, unit, l.total, '', '', l.from.map((f) => this.pairOf(f.mark, f.value)).join(' + '), cost?.waste ?? null, cost?.with ?? null, cost?.price ?? null, cost?.amount ?? (priced && !i && !row.lines.some((x) => x.cost) ? u('값 없음') : null), i ? '' : note, ...more]);
        for (const [key, v] of l.floors) out.push([u('층마다'), name, kind, unit, v, '', this.floorName(key), '', null, null, null, null, '', ...more]);
        for (const f of l.from) for (const [key, v] of f.floors) out.push([this.title('each'), name, kind, unit, v, this.markOf(f.mark), this.floorName(key), '', null, null, null, null, '', ...more]);
      });
    }
    const { symbol, toSI } = this.units.volume;
    for (const g of this.given()) out.push([u('겹쳐서 뺀 것'), '', u('부피'), symbol, -Number((g.volume / toSI).toPrecision(5)), g.from, '', u(`${g.to}에 있는 자리`), null, null, null, null, '']);
    if (priced) out.push([u('금액 합계'), '', '', '', null, '', '', '', null, null, null, this.counts.sum, this.counts.bare ? u(`값 없음 ${fmtCount(this.counts.bare)}가지는 넣지 않음`) : '']);
    return out;
  }
}

/** 물량 내역서 */
export class BillBoard extends ListBoard<BillFound> {
  protected headOf(group: Group): string {
    return uiText({ stuff: '요소의 재료', finish: '방에 적힌 마감', joinery: '문과 창' }[group as 'stuff']);
  }
  protected wordOf(group: Group): string {
    return uiText({ stuff: '재료', finish: '방에 적힌 마감', joinery: '문과 창' }[group as 'stuff']);
  }
  protected notes(): string[] {
    const { found, units, counts: c } = this;
    const { symbol, toSI } = units.volume;
    const v = (x: number): string => `${fmtNum(Number((x / toSI).toPrecision(5)))} ${symbol}`;
    const lap = found.given.reduce((s, g) => s + g.volume, 0);
    return [
      uiText('양은 벽 종류표, 바닥·지붕·천장 종류표, 기둥·보 일람표, 창호표, 방 마감표가 형상에서 잰 값을 재료마다 모은 것이고, 번호도 그 표들의 것입니다. 그 표들에 없는 것(기초, 계단, 난간, 형재)은 따로 재어 계단의 번호나 IFC 클래스의 이름으로 적었습니다.'),
      uiText('켜가 있는 벽과 바닥은 부피를 켜의 두께의 비로 나누고, 넓이는 켜마다 개구부를 뺀 넓이를 더했습니다. 같은 재료의 켜가 둘이면 넓이가 두 번 들어갑니다.'),
      uiText('서로 파고든 자리는 한 번만 셌습니다. 앞선 것이 그 자리를 갖습니다: 형강·형재·판재·난간, 기초, 바닥판, 기둥, 보, 벽, 계단, 그 밖, 마감.'),
      ...(found.whole > 0 ? [uiText(`표들의 부피를 더한 것 ${v(found.whole)}에서 겹친 데 ${v(lap)}와 공기층 ${v(found.air)}를 뺀 것이 이 표의 부피입니다.`)] : []),
      ...(this.rows.some((r) => r.group === 'finish') ? [uiText('방에 적힌 마감: 파일의 방마다 글로 적힌 마감에 그 방의 넓이나 걸레받이 길이를 붙인 것입니다.')] : []),
      ...(this.rows.some((r) => r.lines.some((l) => l.measure === 'weight')) ? [uiText('무게: 파일의 재질에 밀도가 적힌 것만 부피에 곱했습니다.')] : []),
      uiText('거푸집, 철근, 이음, 못처럼 형상에 없는 것은 세지 않았습니다. 양에는 할증이 들어 있지 않습니다.'),
      ...(found.bars ? [uiText('모형에 그린 철근과 볼트의 부피는 콘크리트에서 빼지 않았습니다.')] : []),
      ...(c.priced ? [uiText('금액: 할증한 양에 단가를 곱한 것입니다. 단가와 할증률은 사용자가 넣은 것입니다.')] : []),
      ...(this.files.length ? [`${uiText('함께 센 겹친 파일:')} ${this.files.join(' · ')}`] : []),
    ];
  }
}
