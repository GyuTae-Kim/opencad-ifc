/**
 * 바퀴로 갈 수 있는 길의 표와 그림(116차, 순수 — DOM 없음): 방마다의 결과와 막는 것, 막는 것마다의 모자란 값, 층마다의 평면. 모으는 것은 wheeljobs.ts, 셈은 wheelgauge.ts, 넣은 값은 wheelbook.ts, 칸은 kindcell.ts와 thermsheet.ts tableCells.
 *
 * - 막는 것의 번호는 낮은 층부터, 층 안에서는 위에서 아래로 B1. 방의 표에서도 그 번호로 부른다
 * - 평면: 바퀴가 닿는 바닥을 칠하고, 벽과 막는 것의 둘레, 막는 데의 굵은 선과 번호, 방의 번호와 결과
 * - 긴 몸이 돌지 못하는 모퉁이(117차)는 거기에 걸린 몸의 축을 굵게 긋고, 지금의 값은 적어도 지나는 몸의 길이다. 열어 둔 문짝이 길을 막는 문은 표에 따로 적는다: 막는 것의 번호에는 넣지 않는다
 * - 길이는 파일의 길이 단위로 적고, 물매는 백분율이다. 넣은 값과 견줄 뿐이고 어느 규정에 맞는지는 말하지 않는다
 */
import type { ExpressId, ModelIndexData } from '../contracts';
import { patchesOf } from './areagauge';
import { DIM } from './chains';
import { plaque } from './climbmarks';
import { coordDecimals } from './dxf';
import { isFoot, sayer, type Say } from './footinch';
import { fmtCount, fmtNum } from './format';
import type { JoineryFloor } from './joinery';
import { layCells, widthFor, type Cell, type Room } from './joinerysheet';
import { kindCell, type KindCell } from './kindcell';
import { loopsIn } from './planarea';
import type { Paced, PlanCut, PlanLine } from './plancut';
import type { Lettering } from './roomtext';
import { uiText } from './screen';
import { boxOf, type Box } from './shelf';
import { tableCells, type Table } from './thermsheet';
import type { BarKind, WheelBar, WheelFloor, WheelSeen, WheelState, WheelWhy } from './wheelgauge';
import type { WheelRoomIn, WheelsFound } from './wheeljobs';

const LAYER = 'IfcSpace';
export const BAR_WORDS: Readonly<Record<BarKind, string>> = { door: '문의 폭', low: '문의 높이', sill: '문의 밑틀', spin: '회전문', step: '바닥의 턱', neck: '좁은 자리', slope: '경사로의 물매', ramp: '경사로의 폭', beside: '문 옆의 자리', corner: '도는 자리의 몸 길이' };
export const STATE_WORDS: Readonly<Record<WheelState, string>> = { yes: '갈 수 있음', door: '문까지만', no: '갈 수 없음', unknown: '모름' };
export const WHY_WORDS: Readonly<Record<WheelWhy, string>> = { floor: '바닥이 그려지지 않음', blind: '이 층에 형상이 없는 벽이나 기둥이 있음', swing: '문이 어느 쪽으로 열리는지 적히지 않음', math: '도형을 셈하지 못함', apart: '이어진 데가 없음(경사로도 고른 엘리베이터도 문도 없음)', start: '들어가는 문의 밖에 몸을 놓을 자리가 없음', fit: '방에 몸을 놓을 자리가 없음', cabin: '고른 엘리베이터의 칸에 몸이 다 들지 않음' };
const ORDER: readonly WheelState[] = ['no', 'door', 'unknown', 'yes'];

export interface BarLine {
  no: string;
  bar: WheelBar;
  floor: JoineryFloor | null;
  /** 이것만 고치면 되는 방들 */
  only: WheelRoomIn[];
}
export interface RoomLine {
  room: WheelRoomIn;
  seen: WheelSeen;
}
interface Plan {
  floor: JoineryFloor | null;
  sheets: WheelFloor[];
  bars: BarLine[];
  rooms: RoomLine[];
}
export const middleOf = ({ line: [a, b] }: WheelBar): [number, number, number] => [0, 1, 2].map((k) => (a[k]! + b[k]!) / 2) as [number, number, number];

export class WheelBoard {
  readonly bars: BarLine[];
  readonly rooms: RoomLine[];
  readonly counts: Record<WheelState, number> & { rooms: number; bars: number; only: number };
  readonly say: Say;
  private readonly plans: Plan[];
  private readonly unit: { name: string; toMetre: number };
  constructor(readonly found: WheelsFound, unit: ModelIndexData['lengthUnit']) {
    const k = unit.toMetre > 0 && Number.isFinite(unit.toMetre) ? unit.toMetre : 1;
    this.unit = { name: unit.name, toMetre: k };
    const words = sayer(k, Math.max(0, coordDecimals(k) - 1));
    this.say = (row, total) => words(row.map((v) => v / k), total === undefined ? total : total / k);
    const { solved, site } = found;
    const seen = solved?.rooms ?? [];
    this.rooms = seen.map((s) => ({ room: site.rooms[s.room]!, seen: s })).sort((a, b) => (a.room.floor?.z ?? Infinity) - (b.room.floor?.z ?? Infinity) || ORDER.indexOf(a.seen.state) - ORDER.indexOf(b.seen.state) || this.name(a.room).localeCompare(this.name(b.room), undefined, { numeric: true }));
    this.bars = (solved?.bars ?? []).map((bar, i) => ({ no: `B${i + 1}`, bar, floor: this.floorAt(middleOf(bar)[2]), only: seen.flatMap((s) => (s.bars.length === 1 && s.bars[0] === i && !s.later ? [site.rooms[s.room]!] : [])) }));
    const count = (state: WheelState): number => seen.filter((s) => s.state === state).length;
    this.counts = { yes: count('yes'), door: count('door'), no: count('no'), unknown: count('unknown'), rooms: seen.length, bars: this.bars.length, only: this.bars.filter((b) => b.only.length).length };
    const by = new Map<string, Plan>();
    const at = (floor: JoineryFloor | null): Plan => by.get(floor?.key ?? '') ?? by.set(floor?.key ?? '', { floor, sheets: [], bars: [], rooms: [] }).get(floor?.key ?? '')!;
    for (const r of this.rooms) at(r.room.floor).rooms.push(r);
    for (const f of solved?.floors ?? []) at(this.floorAt(f.z)).sheets.push(f);
    for (const b of this.bars) at(b.floor).bars.push(b);
    this.plans = [...by.values()].filter((p) => p.rooms.length || p.bars.length).sort((a, b) => (a.floor?.z ?? Infinity) - (b.floor?.z ?? Infinity));
  }
  /** 높이가 든 층: 그 밑의 가장 가까운 층 */
  private floorAt(z: number): JoineryFloor | null {
    const own = this.found.site.floors.filter((f) => f.z <= z + 0.5);
    return own.reduce<JoineryFloor | null>((m, f) => (!m || f.z > m.z ? f : m), null) ?? this.found.site.floors.reduce<JoineryFloor | null>((m, f) => (!m || f.z < m.z ? f : m), null);
  }
  one(v: number): string {
    return this.say([v])[0]!;
  }
  /** 단위를 붙인 길이(피트-인치의 글에는 단위가 들어 있다) */
  long(v: number): string {
    return isFoot(this.unit.toMetre) ? this.one(v) : `${this.one(v)} ${this.unit.name}`;
  }
  name({ number, name }: WheelRoomIn): string {
    return [number, name === number ? '' : name].filter(Boolean).join(' ');
  }
  kind({ kind }: WheelBar): string {
    return uiText(BAR_WORDS[kind]);
  }
  /** 값 하나: 물매는 백분율, 나머지는 길이 */
  private size({ kind }: WheelBar, v: number, unit = false): string {
    return kind === 'spin' ? '' : kind === 'slope' ? `${fmtNum(Number((v * 100).toFixed(2)))}%` : unit ? this.long(v) : this.one(v);
  }
  /** 모자라거나 넘는 만큼 */
  private lack(b: WheelBar): number {
    return Math.abs(b.need - b.has);
  }
  by({ id }: WheelBar): string {
    return id === undefined ? '' : this.found.site.whom(id).name;
  }
  /** 「지금 690 mm · 넣은 값 700 mm · 모자람 10 mm」 */
  told(b: WheelBar): string {
    if (b.kind === 'spin') return uiText('바퀴로 지나지 못함');
    if (b.kind === 'corner') return [b.has ? `${uiText('여기를 지나는 몸의 길이는 적어도')} ${this.long(b.has)}` : uiText('폭만큼의 네모도 지나지 못함'), `${uiText('넣은 값')} ${this.long(b.need)}`].join(' · ');
    const over = b.kind === 'slope' || b.kind === 'step' || b.kind === 'sill';
    return [`${uiText('지금')} ${this.size(b, b.has, true)}`, `${uiText('넣은 값')} ${this.size(b, b.need, true)}`, `${uiText(over ? '넘침' : '모자라는 값')} ${this.size(b, this.lack(b), true)}`].join(' · ');
  }
  /** 방의 비고 */
  why({ state, why, bars, other, lost, later }: WheelSeen): string {
    return [
      ...(why ? [uiText(WHY_WORDS[why])] : []),
      ...(state === 'door' ? [uiText(bars.length ? '들어선 데에는 돌 자리가 없음' : '안에서 돌 자리가 없음')] : []),
      ...(later ? [uiText('고친 뒤에 몸의 길이로 다시 봐야 함')] : bars.length === 1 ? [uiText('이것만 고치면 됨')] : bars.length ? [uiText('모두 고쳐야 함')] : []),
      ...(other ? [uiText(`다른 데 하나를 고쳐도 됨: ${fmtCount(other)}곳`)] : []),
      ...(lost ? [`${uiText('닿지 못하는 바닥')} ${fmtNum(Number(lost.toFixed(1)))} m²`] : []),
    ].join(' · ');
  }
  /** 「B2 문의 폭 (모자람 10 mm)」을 이은 것 */
  fixes({ bars }: WheelSeen): string {
    return bars.map((i) => ((l) => [l.no, this.kind(l.bar), l.bar.kind === 'spin' ? '' : `(${this.size(l.bar, l.bar.has, true)} → ${this.size(l.bar, l.bar.need, true)})`].filter(Boolean).join(' '))(this.bars[i]!)).join(' + ');
  }

  notes(): string[] {
    const u = uiText;
    const { set, site, picks, solved } = this.found;
    const n = fmtCount;
    const names = (ids: ReadonlySet<ExpressId>, of: (id: ExpressId) => string): string => [...ids].map(of).filter(Boolean).join(' · ');
    const list = (ids: readonly ExpressId[]): string => names(new Set(ids), (id) => this.door(id));
    return [
      `${u('지나는 것의 폭')} ${this.long(set.wide ?? 0)} · ${u('돌 때 드는 지름')} ${this.long(set.turn ?? 0)} · ${u('넘을 수 있는 턱')} ${this.long(set.step ?? 0)} · ${u('가장 가파른 물매')} ${fmtNum(Number(((set.slope ?? 0) * 100).toFixed(2)))}%${set.ramp === undefined ? '' : ` · ${u('경사로의 폭')} ${this.long(set.ramp)}`} · ${u('문의 폭에서 뺀 값')} ${this.long(set.less ?? 0)} · ${u('사용자가 넣은 값이고, 앱은 어느 규정에 맞는지를 말하지 않습니다.')}`,
      `${u('들어가는 문:')} ${names(picks.doors, (id) => this.door(id))}${picks.lifts.size ? ` · ${u('타는 엘리베이터:')} ${names(picks.lifts, (id) => site.whom(id).name || '-')}` : ''}`,
      u('위에서 본 원이 막는 것과 바닥의 끝에서 반지름만큼 떨어져 갈 수 있는지를 봅니다. 칠한 데가 닿는 바닥입니다.'),
      ...(set.long === undefined
        ? [u('몸의 길이를 넣지 않아, 긴 것이 모퉁이를 도는지는 보지 않았습니다.')]
        : [`${u('몸의 길이')} ${this.long(set.long)} · ${u('길이로 막힌 방은 칠하지 않았습니다.')} ${u('앞뒤와 옆으로 가고 제자리에서 도는 것을 여러 번 섞어 지날 수 있으면 지나는 것으로 보았습니다. 돌 때 드는 지름은 적어도 몸의 대각선입니다.')}`, set.flat ? u('여닫이는 벽에 붙을 때까지 열리는 것으로 보았습니다.') : u('여닫이는 직각까지만 열리고, 지나는 몸은 선 문짝에 닿지 않아야 하는 것으로 보았습니다.')]),
      ...(set.side !== undefined && set.front !== undefined ? [`${u('여닫이를 당기는 쪽의 손잡이 옆에 비어야 하는 폭과 깊이')} ${this.long(set.side)} × ${this.long(set.front)}`] : [u('문을 여는 데 드는 옆자리는 보지 않았습니다.')]),
      ...(solved?.leaves.length ? [u('열어 두면 길을 막는 문은 문짝을 직각으로 열어 둔 동안의 것이고, 방의 결과에는 넣지 않았습니다.')] : []),
      set.pair ? u('두 짝 문은 두 짝을 다 연 폭으로 보았습니다.') : u('두 짝 문은 넓은 한 짝만 연 폭으로 보았습니다.'),
      set.swing ? u('문짝이 도는 자리는 돌 자리에서 뺐습니다.') : u('문짝이 도는 자리는 보지 않았습니다.'),
      set.furniture ? u('가구도 막는 것으로 보았습니다.') : u('가구는 막는 것으로 보지 않았습니다.'),
      ...(set.base ? [u('바닥판이 없는 방은 방의 밑면을 바닥으로 보았습니다. 거기의 턱은 모릅니다.')] : []),
      ...(solved?.level.length ? [`${u('밖의 땅이 그려지지 않아 안과 같은 높이로 본 문:')} ${list(solved.level)}`] : []),
      ...(solved?.shut.length ? [`${u('밖에서 앞에 서지 못하는 들어가는 문:')} ${list(solved.shut)}`] : []),
      ...(solved?.small.length ? [`${u('칸이 작거나 서는 층이 하나뿐인 엘리베이터:')} ${names(new Set(solved.small), (id) => site.whom(id).name || '-')}`] : []),
      ...(site.lifts.length > picks.lifts.size ? [u(`고르지 않은 엘리베이터 ${n(site.lifts.length - picks.lifts.size)}대는 타지 않는 것으로 보았습니다.`)] : []),
      ...(site.vague ? [u(`여는 방식이 적히지 않은 문 ${n(site.vague)}개`)] : []),
      ...(site.lost ? [u(`자리를 재지 못해 막힌 것으로 본 문 ${n(site.lost)}개`)] : []),
      ...(site.shapeless ? [u(`형상이 없어 넣지 못한 방 ${n(site.shapeless)}개`)] : []),
      ...(site.blind.length ? [`${u('형상이 없는 벽이나 기둥이 있어 갈 수 있다고 하지 않은 층:')} ${site.blind.map((b) => `${b.floor?.name ?? '-'} (${n(b.count)})`).join(' · ')}`] : []),
      ...(site.mute.length ? [`${u('해석 기능이 멈춰 넣지 못한 겹친 파일:')} ${site.mute.join(' · ')}`] : []),
    ];
  }
  door(id: ExpressId): string {
    const d = this.found.site.doors.find((x) => x.id === id);
    return d ? [d.mark, d.name].filter(Boolean).join(' ') || `#${id}` : `#${id}`;
  }
  /** 두 판을 견줄 때: 방마다의 결과와 막는 것 */
  totals(): { key: string; name: string; text: string }[] {
    const used = new Map<string, number>();
    return this.rooms.map(({ room, seen }) => {
      const name = [room.floor?.name ?? '', this.name(room)].filter(Boolean).join(' · ');
      const nth = (used.get(name) ?? 0) + 1;
      used.set(name, nth);
      return { key: `${name} ${nth}`, name, text: [uiText(STATE_WORDS[seen.state]), ...seen.bars.map((i) => ((b) => `${this.kind(b)} ${this.size(b, b.has, true)}`.trim())(this.bars[i]!.bar))].join(', ') };
    });
  }

  tables(): Table[] {
    const u = uiText;
    const m = ` (${isFoot(this.unit.toMetre) ? 'ft-in' : this.unit.name})`;
    return [
      {
        mark: u('방마다의 결과'), count: u(`모두 ${fmtCount(this.rooms.length)}개`),
        heads: [u('방'), u('층'), u('결과'), u('돌 수 있는 지름') + m, u('막는 것'), u('비고')],
        rows: this.rooms.map(({ room, seen }) => [this.name(room), room.floor?.name ?? '', u(STATE_WORDS[seen.state]), seen.turn === undefined ? '' : this.one(seen.turn), seen.bars.map((i) => this.bars[i]!.no).join(' + '), this.why(seen)]),
      },
      ...(this.bars.length ? [{
        mark: u('막는 것'), count: u(`모두 ${fmtCount(this.bars.length)}개`),
        heads: [u('번호'), u('층'), u('무엇'), u('지금 값'), u('넣은 값'), u('차이'), u('부재'), u('이것만 고치면 되는 방')],
        rows: this.bars.map(({ no, bar: b, floor, only }) => [no, floor?.name ?? '', this.kind(b), this.size(b, b.has, true), this.size(b, b.need, true), b.kind === 'spin' ? '' : this.size(b, this.lack(b), true), this.by(b), only.map((r) => this.name(r)).join(', ')]),
      }] : []),
      ...(this.leaves.length ? [{
        mark: u('열어 두면 길을 막는 문'), count: u(`모두 ${fmtCount(this.leaves.length)}개`),
        heads: [u('문'), u('층'), u('남는 폭'), u('그동안 갈 수 없는 방')],
        rows: this.leaves.map(({ id, floor, gap, rooms }) => [this.door(id), floor?.name ?? '', gap === undefined ? '-' : this.long(gap), rooms.map((r) => this.name(r)).join(', ')]),
      }] : []),
    ];
  }

  /** 직각으로 열어 두면 길을 막는 문들 */
  get leaves(): { id: ExpressId; floor: JoineryFloor | null; gap?: number; rooms: WheelRoomIn[] }[] {
    return (this.found.solved?.leaves ?? []).map((l) => ({ id: l.id, floor: this.floorAt(l.line[0][2]), ...(l.gap === undefined ? {} : { gap: l.gap }), rooms: l.rooms.map((i) => this.found.site.rooms[i]!) }));
  }
  private get id(): ExpressId {
    return this.rooms[0]!.room.id;
  }
  private cells(pen: Lettering, room: Room): Cell[] {
    const { id } = this;
    const [first, ...rest] = this.tables().map((x) => tableCells([x], { id, layer: LAYER }, pen, room));
    const plans = this.plans.map((p) => kindCell({ id, layer: LAYER, plate: (...at) => plaque(...at), heads: [], lines: [], rows: [], mark: p.floor?.name ?? '-', count: uiText(`막는 것 ${fmtCount(p.bars.length)}곳`), art: this.art(p, pen) }, pen));
    return [...first!, ...rest.flat(), ...plans];
  }
  /** 한 층의 평면 */
  private art(p: Plan, pen: Lettering): KindCell['art'] {
    const t = DIM * pen.size;
    const { world, rooms: named } = this.found.site;
    const at = new Map(named.map((r, i) => [r.id, world.rooms[i]!]));
    const areas = p.rooms.map((r) => ({ ...r, segs: at.get(r.room.id)!.segs }));
    const [x0, y0, x1, y1] = [...areas.map((r) => r.segs), ...p.sheets.map((s) => s.reach), ...p.bars.map(({ bar: { line: [a, b] } }) => [a[0], a[1], b[0], b[1]])].filter((s) => s.length).map((s) => boxOf(s)).reduce<Box>((m, b) => [Math.min(m[0], b[0]), Math.min(m[1], b[1]), Math.max(m[2], b[2]), Math.max(m[3], b[3])], [Infinity, Infinity, -Infinity, -Infinity]);
    const pad = 4 * t;
    const legend = [uiText('바퀴가 닿는 바닥'), uiText('막는 데와 번호')] as const;
    return {
      wide: Math.max((8 + pen.wide(legend[0]) + pen.wide(legend[1])) * t, x1 - x0 + 2 * pad), high: y1 - y0 + 2 * pad, below: 2.2 * t, over: 0,
      draw: (sheet, x, base, room): void => {
        const [dx, dy] = [x + (room - (x1 - x0)) / 2 - x0, base + pad - y0];
        const go = (q: readonly number[]): number[] => q.map((v, i) => v + (i % 2 ? dy : dx));
        const rings = (s: readonly number[]): PlanLine[] => loopsIn(s).map((l) => ({ points: go(l), closed: true }));
        const { id } = this;
        const mat = legend[0];
        type Sign = NonNullable<PlanCut['signs']>[number];
        for (const s of p.sheets) if (s.reach.length) (sheet.fills ??= []).push({ id, layer: LAYER, regions: patchesOf(loopsIn(s.reach)).map((q) => q.loops.map(go)), mat });
        const wall: Sign = { id, layer: 'IfcWall', lines: p.sheets.flatMap((s) => rings(s.solid)), texts: [] };
        const bold: Sign = { id, layer: LAYER, lines: [], texts: [], bold: true };
        const sign: Sign = { id, layer: LAYER, lines: [], texts: [] };
        (sheet.beyond ??= []).push({ id, layer: LAYER, lines: areas.flatMap((r) => rings(r.segs)) });
        const taken: Box[] = [];
        const free = ([u, v]: readonly [number, number], w: number, h: number): boolean => !taken.some((k) => k[0] < u + w / 2 && k[2] > u - w / 2 && k[1] < v + h / 2 && k[3] > v - h / 2);
        const put = (text: string, [u, v]: readonly [number, number], s: Sign): void => {
          const w = pen.wide(text) * t;
          taken.push([u - w / 2 - 0.2 * t, v - 0.7 * t, u + w / 2 + 0.2 * t, v + 0.7 * t]);
          s.texts.push({ text, x: u + dx, y: v + dy, height: t, width: w });
        };
        for (const { bar: { line: [a, b] } } of p.bars) bold.lines.push({ points: go([a[0], a[1], b[0], b[1]]), closed: false });
        for (const { no, bar } of p.bars) {
          const [ox, oy] = middleOf(bar);
          const w = pen.wide(no) * t;
          let spot: [number, number] = [ox, oy];
          let done = false;
          for (let r = 1.8; r < 12 && !done; r += 1.4) for (let a = 0; a < 12 && !done; a++) ((q: [number, number]) => free(q, w + 1.2 * t, 1.7 * t) && ((spot = q), (done = true)))([ox + Math.cos((a * Math.PI) / 6 + 0.5) * r * t, oy + Math.sin((a * Math.PI) / 6 + 0.5) * r * t]);
          put(no, spot, sign);
          sign.lines.push(plaque(spot[0] + dx, spot[1] + dy, w, t));
          const far = Math.hypot(ox - spot[0], oy - spot[1]);
          const edge = Math.min((w / 2 + 0.6 * t) / (Math.abs(ox - spot[0]) || 1e-9), (0.85 * t) / (Math.abs(oy - spot[1]) || 1e-9));
          if (far > 0 && edge < 1) sign.lines.push({ points: go([spot[0] + (ox - spot[0]) * edge, spot[1] + (oy - spot[1]) * edge, ox, oy]), closed: false });
        }
        for (const { room: r, seen, segs } of areas) {
          const [a, b, c, d] = boxOf(segs);
          const [cx, cy] = [(a + c) / 2, (b + d) / 2];
          const words = [this.name(r), uiText(STATE_WORDS[seen.state])];
          const w = Math.max(...(words.map((s) => pen.wide(s)) as [number, number])) * t;
          // 가운데에 번호가 있으면 위아래로, 거기도 차 있으면 방의 안에서 옆으로(좁고 긴 복도)
          const spot = [0, 1.1, -1.1, 2.2, -2.2, 3.3, -3.3].flatMap((x) => [0, 1.8, -1.8, 3.6, -3.6].map((s): [number, number] => [cx + x * w, cy + s * t])).find((q) => (q[0] === cx || (q[0] - w / 2 > a && q[0] + w / 2 < c)) && free(q, w, 3 * t)) ?? [cx, cy];
          put(words[0]!, [spot[0], spot[1] + 0.8 * t], sign);
          put(words[1]!, [spot[0], spot[1] - 0.8 * t], sign);
        }
        const y = base - 1.1 * t;
        const say = (text: string, left: number): void => void sign.texts.push({ text, x: left + (pen.wide(text) * t) / 2, y, height: t, width: pen.wide(text) * t, left: true });
        (sheet.fills ??= []).push({ id, layer: LAYER, regions: [[[x, y - 0.6 * t, x + 1.6 * t, y - 0.6 * t, x + 1.6 * t, y + 0.6 * t, x, y + 0.6 * t]]], mat });
        say(legend[0], x + 2.2 * t);
        const next = x + (3.6 + pen.wide(legend[0])) * t;
        bold.lines.push({ points: [next, y, next + 1.8 * t, y], closed: false });
        say(legend[1], next + 2.4 * t);
        sheet.signs!.push(wall, bold, sign);
      },
    };
  }
  width(pen: Lettering): number {
    return widthFor(this.cells(pen, { w: Infinity, h: Infinity }), pen);
  }
  *lay(pen: Lettering, room: Room): Paced<PlanCut[] | null> {
    yield;
    return layCells(this.cells(pen, room), { id: this.id, layer: LAYER, notes: this.notes() }, this.unit.toMetre, pen, room);
  }
  /** CSV: 방마다 한 줄, 막는 것마다 한 줄 */
  csv(): (string | number | null)[][] {
    const u = uiText;
    const { toMetre: k } = this.unit;
    const unit = ` (${isFoot(k) ? 'ft' : this.unit.name})`;
    const len = (v: number | undefined): number | null => (v === undefined ? null : Number((v / k).toFixed(Math.max(0, coordDecimals(k)))));
    const house = (f: JoineryFloor | null): [string, string] => [f?.house ?? '', !f ? '' : f.house && f.name.startsWith(`${f.house} · `) ? f.name.slice(f.house.length + 3) : f.name];
    const value = (b: WheelBar, v: number): (number | null)[] => (b.kind === 'spin' ? [null, null] : b.kind === 'slope' ? [null, Number((v * 100).toFixed(3))] : [len(v), null]);
    return [
      [u('구분'), u('건물'), u('층'), u('번호'), u('방'), u('결과'), u('막는 것'), u('돌 수 있는 지름') + unit, u('무엇'), u('부재'), u('지금 값') + unit, `${u('지금 값')} (%)`, u('넣은 값') + unit, `${u('넣은 값')} (%)`, u('차이') + unit, `${u('차이')} (%)`, `X${unit}`, `Y${unit}`, `Z${unit}`, u('비고')],
      ...this.rooms.map(({ room, seen }) => [u('방'), ...house(room.floor), null, this.name(room), u(STATE_WORDS[seen.state]), this.fixes(seen), len(seen.turn), '', '', null, null, null, null, null, null, null, null, null, this.why(seen)]),
      ...this.bars.map(({ no, bar: b, floor, only }) => ((at) => [u('막는 것'), ...house(floor), no, only.map((r) => this.name(r)).join(', '), '', '', null, this.kind(b), this.by(b), ...value(b, b.has), ...value(b, b.need), ...value(b, this.lack(b)), len(at[0] + this.shift[0]), len(at[1] + this.shift[1]), len(at[2] + this.shift[2]), only.length ? u('이것만 고치면 됨') : ''])(middleOf(b))),
      ...this.leaves.map(({ id, floor, gap, rooms }) => [u('열어 두면 길을 막는 문'), ...house(floor), null, rooms.map((r) => this.name(r)).join(', '), '', '', null, u('남는 폭'), this.door(id), len(gap), null, null, null, null, null, null, null, null, '']),
    ];
  }
  /** 장면 좌표에 더하면 파일의 좌표(m)가 되는 것 */
  shift: readonly [number, number, number] = [0, 0, 0];
}
