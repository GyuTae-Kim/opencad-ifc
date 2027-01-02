/**
 * 설계 점검표의 표(97차, 순수 — DOM 없음): 넣은 한계를 넘은 것 · 견줄 수 없는 것 · 층마다 방 하나에 한 줄 · 계단. 재는 것은 checkjobs.ts, 한계는 checkbook.ts, 칸은 kindcell.ts, 칸을 늘어놓는 것은 joinerysheet.ts layCells.
 *
 * - 한계를 댄 값에는 여유를 괄호로 붙인다(모자라면 -). 한계를 넘었으면 「!」, 견줄 수 없으면 「?」다
 * - 비는 0.1%까지 버려 적고 거리는 0.01 m까지 올려 적는다: 적은 값이 잰 값보다 좋지 않다. 치수는 다른 표와 같다
 * - 층의 표에는 아는 값이 하나라도 있거나 한계를 넣은 갈래만 적는다
 * - 좋고 나쁨은 앱이 정하지 않는다: 사용자가 넣은 값과만 견준다
 */
import { CHECKS, isLate, judge, KINDS, limitOf, marginOf, mostOf, onWhat, type CheckKind, type CheckOn, type CheckSet, type Range, type Verdict } from './checkbook';
import type { ChecksFound, CheckRow, CheckWhy, Measure } from './checkjobs';
import { DIM } from './chains';
import { plaque } from './climbmarks';
import { coordDecimals } from './dxf';
import { isFoot, lengthNumber, sayer } from './footinch';
import { fmtCount, fmtNum } from './format';
import { layCells, widthFor, wrapped, type Cell, type Room } from './joinerysheet';
import { kindCell } from './kindcell';
import type { Paced, PlanCut } from './plancut';
import { widthOf, type Lettering } from './roomtext';
import { uiText } from './screen';
import { funnelText, gateText, WALK_WHY } from './walksheet';

/** DXF에 적는 글자(나가는 길의 표와 같다) */
export const CHECK_PEN: Lettering = { size: 2, wide: widthOf };
/** 비고를 꺾는 너비(글자 높이의 배수) */
const REMARK = 24;
export const CHECK_WHY: Readonly<Record<Exclude<CheckWhy, 'unwalked'>, string>> = {
  bare: '방의 형상이 없음',
  side: '밖으로 났는지 알 수 없는 창',
  pane: '유리의 비율이 적히지 않은 창',
  sash: '여는 법을 알 수 없는 창',
  half: '두 방에 걸쳐 열리는 짝이 어느 방 쪽인지 모르는 창',
  wall: '유리벽',
  leaf: '밖으로 난 문',
  top: '방의 형상과 윗바닥의 높이가 다름',
  math: '도형을 셈하지 못함',
  broad: '5 m보다 넓거나 마주 보는 벽이 없음',
  doorless: '나설 때 지나는 문이 없음',
  doors: '문이 여럿이고 나가는 길이 없음',
  steps: '계단에서 단을 읽지 못함',
  sole: '나가는 데가 하나뿐',
  ghost: '형상이 없는 벽이 문이 아닌 데를 막고 있을 수 있어, 막혔을 때의 값까지 적음',
  walled: '형상이 없는 벽이 문이 아닌 데를 막고 있으면 나갈 길이 없음',
  stuck: '계단이 밖까지 이어지지 않음',
};
export const VERDICTS: Readonly<Record<Verdict, string>> = { over: '넘음', unsure: '견줄 수 없음', fine: '맞음' };

/** 줄이 방의 것인지, 계단이나 층의 것인지 */
export const rowOn = (row: CheckRow): CheckOn => (row.stair ? 'stair' : row.room ? 'room' : 'floor');
/** 한계를 댄 것 하나 */
export interface CheckLine {
  row: CheckRow;
  kind: CheckKind;
  m: Measure;
  limit: number;
  verdict: Verdict;
}
export interface CheckCounts {
  rooms: number;
  stairs: number;
  /** 견준 것과, 그 가운데 넘은 것과 견줄 수 없는 것, 넘은 것이 있는 방과 계단 */
  compared: number;
  over: number;
  unsure: number;
  bad: number;
  /** 옆방과 트인 방, 위에 아무것도 없어 방의 형상으로 잰 방 */
  open: number;
  bared: number;
}

export class CheckBoard {
  readonly counts: CheckCounts;
  readonly lines: CheckLine[];
  private readonly k: number;
  private readonly say: (m: number) => string;
  private readonly by = new Map<CheckRow, Map<CheckKind, CheckLine>>();
  /** 방과 계단과 층의 표에 적을 갈래들(한 번만 고른다) */
  private readonly shown: Partial<Record<CheckOn, readonly CheckKind[]>> = {};
  constructor(
    private readonly found: ChecksFound,
    private readonly unit: { name: string; toMetre: number },
    private readonly set: CheckSet = { rules: [] },
    private readonly files: readonly string[] = [],
  ) {
    const k = (this.k = unit.toMetre > 0 && Number.isFinite(unit.toMetre) ? unit.toMetre : 1);
    const say = sayer(k, Math.max(0, coordDecimals(k) - 1));
    this.say = (m) => say([m / k])[0]!;
    const rank = { over: 0, unsure: 1, fine: 2 } as const;
    this.lines = [...found.rooms, ...found.floors, ...found.stairs].flatMap((row) =>
      KINDS.flatMap((kind): CheckLine[] => {
        const m = row.values[kind];
        const limit = m && limitOf(set.rules, kind, row.stair ? `${row.title} ${row.floor?.name ?? ''}` : row.title);
        // 방에 보가 없거나 문이 없는 것은 견줄 것이 없는 것이다
        if (limit === undefined || m!.why.includes('doorless')) return [];
        return [{ row, kind, m: m!, limit, verdict: m!.v ? judge(kind, m!.v, limit) : 'unsure' }];
      }),
    ).sort((a, b) => rank[a.verdict] - rank[b.verdict]);
    for (const l of this.lines) (this.by.get(l.row) ?? this.by.set(l.row, new Map()).get(l.row)!).set(l.kind, l);
    const count = (v: Verdict): number => this.lines.filter((l) => l.verdict === v).length;
    this.counts = { rooms: found.rooms.length, stairs: found.stairs.length, compared: this.lines.length, over: count('over'), unsure: count('unsure'), bad: new Set(this.lines.flatMap((l) => (l.verdict === 'over' ? [l.row] : []))).size, open: found.rooms.filter((r) => r.open).length, bared: found.rooms.filter((r) => r.bared).length };
  }
  /** 값 하나의 글 */
  one(kind: CheckKind, v: number, signed = false): string {
    const sign = signed && v > 0 ? '+' : '';
    const { form } = CHECKS[kind];
    if (form === 'count') return `${v < 0 ? '-' : sign}${fmtCount(Math.abs(v))}`;
    if (form === 'ratio') return `${sign}${fmtNum(Math.floor(v * 1000 + 1e-3) / 10)}%`;
    if (form === 'far' && !isFoot(this.k)) return `${sign}${fmtNum((signed ? Math.floor(v * 100 + 1e-6) : Math.ceil(v * 100 - 1e-6)) / 100)} m`;
    return v < 0 ? `-${this.say(-v)}` : `${sign}${this.say(v)}`;
  }
  range(kind: CheckKind, [lo, hi]: Range): string {
    const [a, b] = [this.one(kind, lo), this.one(kind, hi)];
    return a === b ? a : `${a} ~ ${b}`;
  }
  limit(kind: CheckKind, v: number): string {
    return uiText(mostOf(kind) ? `${this.plain(kind, v)} 이하` : `${this.plain(kind, v)} 이상`);
  }
  /** 사용자가 넣은 수 그대로 */
  private plain(kind: CheckKind, v: number): string {
    if (CHECKS[kind].form === 'count') return fmtNum(v);
    return CHECKS[kind].form === 'ratio' ? `${fmtNum(Number((v * 100).toFixed(4)))}%` : CHECKS[kind].form === 'far' && !isFoot(this.k) ? `${fmtNum(Number(v.toFixed(4)))} m` : this.say(v);
  }
  why(row: CheckRow, kind: CheckKind): string[] {
    const m = row.values[kind];
    return [...(m?.why ?? []).map((w) => uiText(w === 'unwalked' ? (row.walk?.why ? WALK_WHY[row.walk.why] : WALK_WHY.cut) : CHECK_WHY[w])), ...(m?.via ? [funnelText(m.via)] : [])];
  }
  /** 문이나 계단이나 나가는 데의 이름 */
  markOf({ mark, gates }: Pick<Measure, 'mark' | 'gates'>): string {
    return gates?.map(gateText).join(' · ') ?? mark ?? '';
  }
  margin({ kind, m, limit }: CheckLine): string {
    return m.v ? this.one(kind, marginOf(kind, m.v, limit), true) : '-';
  }
  /** 표의 한 칸: 값과 여유 */
  cell(row: CheckRow, kind: CheckKind): string {
    const m = row.values[kind];
    if (!m?.v) return '-';
    const l = this.by.get(row)?.get(kind);
    const text = this.range(kind, m.v);
    return l ? `${text} (${this.margin(l)})${l.verdict === 'over' ? ' !' : l.verdict === 'unsure' ? ' ?' : ''}` : text;
  }
  /** 층의 표에 적을 갈래들 */
  kindsOf(on: CheckOn): readonly CheckKind[] {
    const rows = this.rowsOf(on);
    return this.shown[on] ??= KINDS.filter((k) => onWhat(k) === on && (this.lines.some((l) => l.kind === k) || (!isLate(k) && rows.some((r) => ((v) => !!v && (v[0] > 0 || v[1] === v[0]) && v[1] > 0)(r.values[k]?.v)))));
  }
  private rowsOf(on: CheckOn): readonly CheckRow[] {
    return on === 'room' ? this.found.rooms : on === 'stair' ? this.found.stairs : this.found.floors;
  }
  private remarks(row: CheckRow): string {
    const kinds = this.kindsOf(rowOn(row));
    return [
      ...new Set(kinds.flatMap((k) => (row.values[k]?.why.includes('doorless') ? [] : this.why(row, k)))),
      ...(row.inner ? [uiText(`다른 방으로 난 창 ${fmtNum(Number(row.inner.toFixed(2)))} m²`)] : []),
      ...(row.open ? [uiText('옆방과 트임')] : []),
      ...(row.bared ? [uiText('위에 반자도 바닥판도 없어 방의 형상으로 잼')] : []),
    ].join(' · ');
  }
  private notes(): string[] {
    const { set, found } = this;
    const rooms = found.rooms.length > 0;
    return [
      ...(rooms ? [
        uiText('창 넓이의 비는 밖으로 난 창의 넓이를 그 방의 바닥 넓이로 나눈 것입니다. 창틀까지 넣은 창 전체의 넓이이고, 처마나 옆 건물이나 가구에 가린 것은 보지 않습니다.'),
        uiText('유리 넓이와 열리는 넓이는 파일에 적힌 유리의 비율과 여는 법으로 셈합니다. 적혀 있지 않은 창은 0에서 창 전체까지로 봅니다.'),
        uiText('반자 높이는 바닥에서 반자까지이고, 반자가 없으면 윗바닥이나 지붕의 아랫면까지입니다. 평균은 부피를 넓이로 나눈 것입니다. 반자보다 내려온 보의 밑은 따로 적습니다.'),
        uiText('방의 폭은 지나가며 만나는 가장 좁은 데입니다. 방의 문은 나가는 길에서 그 방을 나설 때 지나는 문이고, 폭은 창호표의 폭입니다. 문틀과 문짝이 차지하는 만큼은 빼지 않았습니다.'),
        uiText('「~」로 이은 두 값은 파일만으로 알 수 없어 가장 작을 때와 클 때를 적은 것입니다. 한계가 그 사이에 있으면 견줄 수 없습니다.'),
        // 적은 값이 잰 값보다 좋아 보이지 않게: 받은 사람이 다시 셈해 어긋난다고 하지 않게 말해 둔다
        uiText(isFoot(this.k) ? '비는 0.1%까지 버려 적었습니다.' : '비는 0.1%까지 버리고, 거리는 0.01 m까지 올려 적었습니다.'),
      ] : []),
      ...(set.rules.some((r) => r.kind === 'ways' || r.kind === 'alone' || r.kind === 'dead') ? [uiText(`함께 가는 거리는 가장 먼 자리에서 처음부터 길이 하나뿐인 거리이고, 막다른 거리는 복도의 귀에서 잰 그런 거리 가운데 가장 긴 것입니다. 마주 보는 두 벽의 사이가 ${this.say(found.lane)}보다 좁은 데를 한 길로 봅니다.`)] : []),
      ...(set.rules.some((r) => r.kind === 'out') ? [uiText('밖까지의 거리는 계단을 단의 앞 끝에서 앞 끝까지 곧게 이은 길로 보고, 드나드는 층의 바깥 문까지 더한 것입니다. 나가는 데까지의 길과 다른 계단으로 갈 수 있습니다.')] : []),
      ...(set.rules.length ? [`${uiText('넣은 한계:')} ${set.rules.map((r) => `${r.names ? `${r.names} - ` : ''}${uiText(CHECKS[r.kind].name)} ${this.limit(r.kind, r.limit)}`).join(' · ')}`, uiText('괄호는 한계까지의 여유입니다. 「!」는 한계를 넘은 것, 「?」는 견줄 수 없는 것입니다.')] : [uiText('한계를 넣지 않아 잰 값만 적었습니다.')]),
      ...(set.through ? [`${uiText('밖으로 본 방:')} ${set.through}`] : []),
      ...(this.files.length ? [`${uiText('함께 센 겹친 파일:')} ${this.files.join(' · ')}`] : []),
    ];
  }
  private cells(pen: Lettering, { w: wide, h: high }: Room): Cell[] {
    const id = (this.found.rooms[0] ?? this.found.stairs[0])!.id;
    const t = DIM * pen.size;
    const most = Math.max(4, Math.floor(Math.min(high, 400 * t) / t / 1.75 - 8));
    const out: Cell[] = [];
    const cell = (mark: string, count: string, heads: readonly string[], rows: readonly string[][]): Cell => kindCell({ id, layer: 'IfcSpace', plate: (...at) => plaque(...at), art: null, rows: [], mark, count, heads, lines: rows.map((words) => ({ words })) }, pen);
    /** 이어지는 칸의 이름 */
    const more = (mark: string): string => ((tail) => (mark.endsWith(tail) ? mark : mark + tail))(` ${uiText('(이어서)')}`);
    const table = (mark: string, count: string, heads: readonly string[], list: readonly string[][]): void => {
      // 긴 비고는 꺾어 밑의 줄에 잇는다
      const rows = list.flatMap((words) => (words.at(-1) ? wrapped(words.at(-1)!, REMARK, pen.wide) : ['']).map((note, i) => [...words.slice(0, -1).map((w) => (i ? '' : w)), note]));
      for (let i = 0; i < rows.length; i += most) out.push(cell(i ? more(mark) : mark, i ? '' : count, heads, rows.slice(i, i + most)));
    };
    /** 앞의 두 칸과 갈래들과 비고. 용지보다 넓으면 갈래를 나눠 두 표로, 비고는 끝의 표에 */
    const split = (mark: string, count: string, first: readonly string[], kinds: readonly CheckKind[], rows: readonly CheckRow[], lead: (r: CheckRow) => string[], note: boolean): void => {
      const heads = [...first, ...kinds.map((k) => uiText(CHECKS[k].name)), ...(note ? [uiText('비고')] : [])];
      const list = rows.map((r) => [...lead(r), ...kinds.map((k) => this.cell(r, k)), ...(note ? [this.remarks(r)] : [])]);
      if (kinds.length > 1 && cell(mark, count, heads, list.map((l) => (note ? [...l.slice(0, -1), wrapped(l.at(-1)!, REMARK, pen.wide).reduce((m, s) => (pen.wide(s) > pen.wide(m) ? s : m), '')] : l))).w > wide) {
        const half = Math.ceil(kinds.length / 2);
        split(mark, count, first, kinds.slice(0, half), rows, lead, false);
        return split(more(mark), '', first, kinds.slice(half), rows, lead, note);
      }
      table(mark, count, heads, list);
    };
    const line = (l: CheckLine): string[] => [l.row.floor?.name ?? '', l.row.title, uiText(CHECKS[l.kind].name), l.m.v ? this.range(l.kind, l.m.v) : '-', this.limit(l.kind, l.limit), this.margin(l), [l.row.stair ? '' : this.markOf(l.m), ...this.why(l.row, l.kind)].filter(Boolean).join(' · ')];
    const heads = [uiText('층'), uiText('방과 계단'), uiText('점검'), uiText('잰 값'), uiText('한계'), uiText('여유'), uiText('비고')];
    for (const [verdict, name] of [['over', '한계를 넘은 것'], ['unsure', '견줄 수 없는 것']] as const) {
      const list = this.lines.filter((l) => l.verdict === verdict);
      table(uiText(name), uiText(`모두 ${fmtCount(list.length)}개`), heads, list.map(line));
    }
    const kinds = this.kindsOf('room');
    const floors = new Map<string, { name: string; rows: CheckRow[] }>();
    for (const r of this.found.rooms) ((key) => (floors.get(key) ?? floors.set(key, { name: r.floor?.name ?? uiText('층 없음'), rows: [] }).get(key)!).rows.push(r))(r.floor?.key ?? '');
    for (const { name, rows } of floors.values()) split(name, uiText(`방 ${fmtCount(rows.length)}개`), [uiText('방'), uiText('바닥 넓이')], kinds, rows, (r) => [r.title, r.area === undefined ? '-' : `${fmtNum(Number(r.area.toFixed(2)))} m²`], true);
    const gates = this.kindsOf('floor');
    if (gates.length) split(uiText('층마다의 나가는 데'), uiText(`모두 ${fmtCount(this.found.floors.length)}개`), [uiText('층'), uiText('가장 떨어진 두 나가는 데')], gates, this.found.floors, (r) => [r.title, r.values.apart ? this.markOf(r.values.apart) : ''], true);
    const steps = this.kindsOf('stair');
    if (steps.length) split(uiText('계단과 경사로'), uiText(`모두 ${fmtCount(this.found.stairs.length)}개`), [uiText('계단'), uiText('층')], steps, this.found.stairs, (r) => [r.title, r.floor?.name ?? ''], true);
    return out;
  }
  width(pen: Lettering): number {
    return widthFor(this.cells(pen, { w: Infinity, h: Infinity }), pen);
  }
  *lay(pen: Lettering, room: Room): Paced<PlanCut[] | null> {
    yield;
    return layCells(this.cells(pen, room), { id: (this.found.rooms[0] ?? this.found.stairs[0])!.id, layer: 'IfcSpace', notes: this.notes() }, this.k, pen, room);
  }
  /** CSV: 방과 계단의 점검마다 한 줄. 넘은 것이 먼저다 */
  csv(): (string | number | null)[][] {
    const u = uiText;
    const foot = isFoot(this.k);
    const digits = Math.max(0, coordDecimals(this.k) - 1);
    const units = { ratio: '%', size: foot ? 'ft' : this.unit.name, far: foot ? 'ft' : 'm', count: '' } as const;
    const num = (kind: CheckKind, v: number): number => ((form) => (form === 'ratio' ? Number((v * 100).toFixed(2)) : form === 'count' ? v : form === 'far' && !foot ? Number(v.toFixed(3)) : lengthNumber(v / this.k, this.k, digits)))(CHECKS[kind].form);
    const all = [...this.lines, ...[...this.found.rooms, ...this.found.floors, ...this.found.stairs].flatMap((row) => KINDS.flatMap((kind) => ((m) => (m && !this.by.get(row)?.has(kind) ? [{ row, kind, m }] : []))(row.values[kind])))] as (Pick<CheckLine, 'row' | 'kind' | 'm'> & Partial<CheckLine>)[];
    return [
      [u('건물'), u('층'), u('번호'), u('방 이름'), u('바닥 넓이'), u('점검'), u('잰 값'), u('잰 값(가장 클 때)'), u('단위'), u('한계'), u('여유'), u('결과'), u('문이나 계단'), u('비고')],
      ...all.map(({ row, kind, m, limit, verdict }): (string | number | null)[] => {
        const { floor, room, stair } = row;
        const plain = floor ? (floor.house && floor.name.startsWith(`${floor.house} · `) ? floor.name.slice(floor.house.length + 3) : floor.name) : '';
        return [floor?.house ?? '', plain, room ? room.fact.number : (stair?.mark ?? ''), room ? room.fact.name : (stair?.name ?? ''), row.area === undefined ? null : Number(row.area.toFixed(3)), u(CHECKS[kind].name), m.v ? num(kind, m.v[0]) : null, m.v ? num(kind, m.v[1]) : null, units[CHECKS[kind].form], limit === undefined ? null : num(kind, limit), limit === undefined || !m.v ? null : num(kind, marginOf(kind, m.v, limit)), verdict ? u(VERDICTS[verdict]) : '', this.markOf(m), this.why(row, kind).join(' · ')];
      }),
    ];
  }
}
