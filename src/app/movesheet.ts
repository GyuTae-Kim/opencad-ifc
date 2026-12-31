/**
 * 설비를 꺼내 갈 길의 표와 그림(123차, 순수 — DOM 없음): 설비마다의 결과와 떼면 나가는 것, 빠듯한 데마다의 값, 층마다의 평면. 모으고 셈하는 것은 movejobs.ts, 길은 movepath.ts, 넣은 값은 movebook.ts, 칸은 kindcell.ts와 thermsheet.ts tableCells.
 *
 * - 설비의 번호는 낮은 층부터 이름의 차례로 M1, 빠듯한 데와 막는 데의 번호는 설비의 차례로 P1이다. 문의 폭과 높이는 0.3 m까지 남는 것과, 그런 문이 없으면 가장 덜 남는 문 하나를 적는다
 * - 평면: 옮기는 높이까지에서 막는 것의 둘레, 설비가 놓인 네모와 번호, 길(몸의 가운데가 지나는 선)과 도는 자리에 놓인 몸의 네모, 빠듯한 데의 번호. 네모는 옮길 크기에 여유를 더한 것이다
 * - 남는 만큼은 지금 값에서 드는 값(옮길 크기에 여유를 더한 것)을 뺀 것이다. 모자라면 모자란 만큼이다
 */
import type { LineSet3d } from 'opencad-viewer3d';
import type { ExpressId, ModelIndexData } from '../contracts';
import { DIM } from './chains';
import { plaque } from './climbmarks';
import { coordDecimals } from './dxf';
import { isFoot, sayer, type Say } from './footinch';
import { fmtCount, fmtNum } from './format';
import type { JoineryFloor } from './joinery';
import { layCells, widthFor, type Cell, type Room } from './joinerysheet';
import { kindCell, type KindCell } from './kindcell';
import type { MoveSet } from './movebook';
import { ringAt, type MoveItem, type MoveRow, type MovesFound, type MoveSize, type MoveSpot, type MoveState, type MoveWhy } from './movejobs';
import { loopsIn } from './planarea';
import { fileOf, type Paced, type PlanCut, type PlanLine } from './plancut';
import type { Lettering } from './roomtext';
import { uiText } from './screen';
import { boxOf, type Box } from './shelf';
import { tableCells, type Table } from './thermsheet';
import type { P2, P3 } from './wheelgauge';
import { BAR_WORDS } from './wheelsheet';

const LAYER = 'IfcDistributionElement';
export const STATE_WORDS: Readonly<Record<MoveState, string>> = { out: '나감', tight: '여유가 모자람', no: '못 나감', unknown: '모름' };
export const WHY_WORDS: Readonly<Record<MoveWhy, string>> = {
  floor: '설비 밑에 바닥이 그려지지 않음', void: '바닥이 그려지지 않은 방을 지나야 나감', blind: '이 층에 형상이 없는 벽이나 기둥이 있음', swing: '문이 어느 쪽으로 열리는지 적히지 않음', math: '도형을 셈하지 못함',
  apart: '이어진 데가 없음(높이가 모자라거나 문도 경사로도 없음)', fit: '제자리의 둘레에서 여유를 두고 빠져나오지 못함', start: '나갈 문의 밖에 다 나와 설 자리가 없음',
};
const SPOT_WORDS: Readonly<Record<MoveSpot['kind'], string>> = { door: '문의 폭', head: '문의 높이', over: '머리 위의 것', cabin: '엘리베이터의 칸', tight: '사방의 여유' };
/** 이만큼까지 남는 문을 빠듯한 데로 적는다(m) */
const NEAR = 0.3;

/** 번호를 매긴 빠듯한 데나 막는 데 */
export interface MoveMark {
  no: string;
  row: number;
  kind: string;
  line: [P3, P3];
  has: number;
  need: number;
  /** 값이 작을수록 좋은 것(턱 · 물매)과, 물매 */
  less?: true;
  slope?: true;
  /** 값을 견주지 않는 것(회전문) */
  mute?: true;
  id?: ExpressId;
  floor: JoineryFloor | null;
  bad: boolean;
}
export interface MoveLine extends MoveRow {
  no: string;
  of: MoveItem;
  marks: MoveMark[];
}
interface Plan {
  floor: JoineryFloor | null;
  lines: MoveLine[];
}
/** 길의 길이는 10 mm까지: 길이 하나뿐인 것이 아니다 */
const round = (v: number): number => Math.round(v * 100) / 100;
const middle = ([a, b]: readonly [P3, P3]): P3 => [0, 1, 2].map((k) => (a[k]! + b[k]!) / 2) as P3;
export { middle as middleOf };

export class MoveBoard {
  readonly lines: MoveLine[];
  readonly counts: Record<MoveState, number> & { items: number };
  readonly say: Say;
  /** 장면 좌표에 더하면 파일의 좌표(m)가 되는 것 */
  shift: readonly [number, number, number] = [0, 0, 0];
  private readonly plans: Plan[];
  private readonly unit: { name: string; toMetre: number };
  constructor(readonly found: MovesFound, unit: ModelIndexData['lengthUnit']) {
    const k = unit.toMetre > 0 && Number.isFinite(unit.toMetre) ? unit.toMetre : 1;
    this.unit = { name: unit.name, toMetre: k };
    const words = sayer(k, Math.max(0, coordDecimals(k) - 1));
    this.say = (row, total) => words(row.map((v) => v / k), total === undefined ? total : total / k);
    let nth = 0;
    this.lines = (found.rows ?? []).map((r, i): MoveLine => {
      const put = (m: Omit<MoveMark, 'no' | 'row' | 'floor'>): MoveMark => ({ ...m, no: `P${++nth}`, row: i, floor: this.floorAt(middle(m.line)[2]) });
      const doors = r.spots.filter((s) => s.kind === 'door' || s.kind === 'head');
      const left = (s: MoveSpot): number => s.has - s.need;
      const near = doors.filter((s) => left(s) < NEAR);
      const [least] = near.length ? [] : [...doors].filter((s) => s.kind === 'door').sort((a, b) => left(a) - left(b));
      const own = [...near, ...(least ? [least] : []), ...r.spots.filter((s) => s.kind === 'over' || s.kind === 'cabin' || (s.kind === 'tight' && !doors.some((d) => d.kind === 'door' && d.id === s.id && s.bar?.kind === 'door')))].sort((a, b) => left(a) - left(b));
      return { ...r, no: `M${i + 1}`, of: found.items[r.item]!, marks: [
        ...r.bars.map((b) => put({ kind: BAR_WORDS[b.kind], line: b.line, has: b.has, need: b.need, bad: true, ...(b.kind === 'slope' || b.kind === 'step' || b.kind === 'sill' ? { less: true as const } : {}), ...(b.kind === 'slope' ? { slope: true as const } : {}), ...(b.kind === 'spin' ? { mute: true as const } : {}), ...(b.id === undefined ? {} : { id: b.id }) })),
        ...own.map((s) => put({ kind: SPOT_WORDS[s.kind], line: s.line, has: s.has, need: s.need, bad: s.has < s.need - 1e-3, ...(s.id === undefined ? {} : { id: s.id }) })),
      ] };
    });
    const count = (state: MoveState): number => this.lines.filter((l) => l.state === state).length;
    this.counts = { out: count('out'), tight: count('tight'), no: count('no'), unknown: count('unknown'), items: this.lines.length };
    const by = new Map<string, Plan>();
    for (const l of this.lines) for (const f of new Set([l.of.floor, ...(l.route?.poses ?? []).map((p) => this.floorAt(p.at[2]))])) {
      const own = by.get(f?.key ?? '') ?? by.set(f?.key ?? '', { floor: f, lines: [] }).get(f?.key ?? '')!;
      if (!own.lines.includes(l)) own.lines.push(l);
    }
    this.plans = [...by.values()].sort((a, b) => (a.floor?.z ?? Infinity) - (b.floor?.z ?? Infinity));
  }
  /** 높이가 든 층: 그 밑의 가장 가까운 층 */
  private floorAt(z: number): JoineryFloor | null {
    const { floors } = this.found.site.wheel;
    return floors.filter((f) => f.z <= z + 0.5).reduce<JoineryFloor | null>((m, f) => (!m || f.z > m.z ? f : m), null) ?? floors.reduce<JoineryFloor | null>((m, f) => (!m || f.z < m.z ? f : m), null);
  }
  one(v: number): string {
    return this.say([v])[0]!;
  }
  /** 단위를 붙인 길이(피트-인치의 글에는 단위가 들어 있다) */
  long(v: number): string {
    return isFoot(this.unit.toMetre) ? this.one(v) : `${this.one(v)} ${this.unit.name}`;
  }
  size({ long, wide, high }: MoveSize): string {
    return [long, wide, high].map((v) => this.one(v)).join(' × ');
  }
  name(id: ExpressId): string {
    const { wheel, holes } = this.found.site;
    const [door, room, hole] = [wheel.doors.find((d) => d.id === id), wheel.rooms.find((r) => r.id === id), holes.find((x) => x.id === id)];
    return (hole ? [uiText('개구부'), hole.name].filter(Boolean).join(' ') : door ? [door.mark, door.name].filter(Boolean).join(' ') : room ? [room.number, room.name === room.number ? '' : room.name].filter(Boolean).join(' ') : wheel.whom(id).name || wheel.whom(id).cls) || `#${id}`;
  }
  private value({ slope }: MoveMark, v: number): string {
    return slope ? `${fmtNum(Number((v * 100).toFixed(2)))}%` : this.long(v);
  }
  /** 남거나 모자란 만큼: 넘으면 안 되는 것(턱)은 넘친 만큼 */
  private left(m: MoveMark): number {
    return m.less ? m.need - m.has : m.has - m.need;
  }
  /** 「문의 폭 890 mm · 드는 값 900 mm · 모자람 10 mm」 */
  told(m: MoveMark): string {
    if (m.mute) return [uiText(m.kind), uiText('지나지 못함')].join(' · ');
    const d = this.left(m);
    return [`${uiText(m.kind)} ${this.value(m, m.has)}`, `${uiText(m.less ? '넣은 값' : '드는 값')} ${this.value(m, m.need)}`, `${uiText(m.less ? '넘침' : d < -5e-4 ? '모자람' : '남음')} ${this.value(m, Math.abs(d))}`].join(' · ');
  }
  /** 설비 하나의 비고 */
  why(l: MoveLine): string {
    const u = uiText;
    const { of } = l;
    const names = (ids: readonly ExpressId[]): string => ids.map((id) => this.name(id)).join(', ');
    return [
      ...(l.why ? [u(WHY_WORDS[l.why])] : []),
      ...(l.held.length ? [`${u('제자리에서 걸리는 것:')} ${names(l.held)}`] : []),
      ...(l.shut?.length ? [`${u('밖이 어느 쪽인지 모르거나 나와 설 자리가 없어 쓰지 못한 문:')} ${names(l.shut)}`] : []),
      ...(l.laid ? [u('눕히거나 세워서 옮기는 것으로 봄')] : []),
      ...(l.high === undefined ? [] : [`${u('바닥에서 이 높이까지로 낮추면 나감:')} ${this.long(l.high)}${l.under === undefined ? '' : ` (${this.name(l.under)})`}`]),
      ...(l.route || l.state === 'no' || l.state === 'unknown' ? [] : [u('나가지만 길을 그리지 못함')]),
      ...(of.pad ? [`${u('받침 위에 서 있어 내려야 함:')} ${this.long(of.pad)}`] : of.base !== null && of.lo - of.base > 0.05 ? [`${u('바닥에서 떠 있어 내려야 함:')} ${this.long(of.lo - of.base)}`] : []),
      ...(of.tied ? [u(`붙은 관과 보온 ${fmtCount(of.tied)}개는 설비 둘레에서만 뗀 것으로 봄`)] : []),
    ].join(' · ');
  }
  /** 떼면 나가는 것 */
  free({ free, state }: MoveRow): string {
    if (!free) return '';
    const u = uiText;
    const names = (ids: readonly ExpressId[], by: string): string => ids.map((id) => this.name(id)).join(by);
    return [
      ...(free.one.length ? [`${u('하나만 떼면 됨:')} ${names(free.one, ' / ')}`] : []),
      ...(free.all.length ? [`${u('함께 떼야 함:')} ${names(free.all, ' + ')}`] : []),
      ...(free.never && state !== 'tight' ? [u('떼어도 되는 것을 다 떼도 못 나감')] : []),
      ...(free.tight || (free.never && state === 'tight') ? [u('떼어도 넣은 여유는 두지 못함')] : []),
    ].join(' · ');
  }
  /** 사방으로 되는 가장 큰 여유 */
  gap({ gap, most }: MoveRow): string {
    return gap === undefined ? '' : `${this.long(gap)}${most ? ` ${uiText('넘게')}` : ''}`;
  }
  /** 설비 하나를 한 줄로 */
  line(l: MoveLine): string {
    const [first] = l.marks;
    return [
      ...(l.route ? [`${uiText('나가는 데')} ${this.name(l.route.exit)}`, `${uiText('길의 길이')} ${this.long(round(l.long!))}`, `${uiText('사방의 여유')} ${this.gap(l)}`] : []),
      ...(l.state === 'no' ? l.marks.map((m) => [m.no, this.told(m), m.id === undefined ? '' : this.name(m.id)].filter(Boolean).join(' ')) : first ? [[first.no, this.told(first), first.id === undefined ? '' : this.name(first.id)].filter(Boolean).join(' ')] : []),
      this.free(l), this.why(l),
    ].filter(Boolean).join(' · ');
  }

  notes(): string[] {
    const u = uiText;
    const { set, picks, rooms, site: { wheel }, mutes, runs, bare, level, mute } = { ...this.found, mute: this.found.site.mute };
    const n = fmtCount;
    const list = (ids: Iterable<ExpressId>): string => [...ids].map((id) => this.name(id)).join(' · ');
    const v = (k: keyof MoveSet & ('gap' | 'lift' | 'step' | 'less' | 'drop')): string => this.long(set[k] ?? 0);
    return [
      `${u('사방의 여유')} ${v('gap')} · ${u('끄는 높이')} ${v('lift')} · ${u('넘을 수 있는 턱')} ${v('step')} · ${u('가장 가파른 물매')} ${fmtNum(Number(((set.slope ?? 0) * 100).toFixed(2)))}% · ${u('문의 폭에서 뺀 값')} ${v('less')} · ${u('문의 높이에서 뺀 값')} ${v('drop')} · ${u('사용자가 넣은 값입니다.')}`,
      `${u('나갈 데:')} ${list([...picks.doors, ...rooms.map((r) => r.id)])}${picks.lifts.size ? ` · ${u('타는 엘리베이터:')} ${list(picks.lifts)}` : ''}`,
      u('옮길 크기를 적지 않은 것은 그려진 것을 위에서 두른 가장 작은 네모와 높이입니다. 드는 값은 옮길 크기에 여유를 양옆과 앞뒤와 위에 더한 것이고, 높이에는 끄는 높이도 더했습니다.'),
      u('놓인 자리에서 앞뒤와 옆으로 가고 제자리에서 도는 것을 여러 번 섞어 문을 다 빠져나갈 수 있으면 나가는 것으로 보았습니다. 길은 온 길의 가장 짧은 것은 아닐 수 있습니다.'),
      u('바닥이 무게를 견디는지, 들어 올려 넘기는 것, 기울여 도는 것, 경사로가 꺾이는 데에서 밑이 닿는 것은 보지 않았습니다. 계단으로는 가지 않는 것으로 보았습니다.'),
      set.off || set.leaf ? `${u('떼어도 되는 것:')} ${[set.off ?? '', set.leaf ? u('문짝과 문틀') : ''].filter(Boolean).join(' · ')}` : u('떼어도 되는 것을 적지 않아, 무엇을 떼면 나가는지는 보지 않았습니다.'),
      u('여닫이는 직각까지만 열리고, 지나는 몸은 선 문짝에 닿지 않아야 하는 것으로 보았습니다.'),
      set.pair ? u('두 짝 문은 두 짝을 다 연 폭으로 보았습니다.') : u('두 짝 문은 넓은 한 짝만 연 폭으로 보았습니다.'),
      set.furniture ? u('가구도 막는 것으로 보았습니다.') : u('가구는 막는 것으로 보지 않았습니다.'),
      ...(level.length ? [`${u('밖의 땅이 그려지지 않아 안과 같은 높이로 본 문:')} ${list(level)}`] : []),
      ...(mutes.length ? [`${u('칸의 안 치수(폭 · 깊이 · 높이)가 다 적히지 않아 쓰지 않은 엘리베이터:')} ${list(mutes)}`] : []),
      ...(wheel.lifts.length > picks.lifts.size ? [u(`고르지 않은 엘리베이터 ${n(wheel.lifts.length - picks.lifts.size)}대는 타지 않는 것으로 보았습니다.`)] : []),
      ...(bare.length ? [`${u('형상이 없어 보지 못한 설비:')} ${bare.map((b) => b.name).join(' · ')}`] : []),
      ...(runs ? [u(`이름은 맞지만 관이나 벽이나 바닥이라 넣지 않은 요소 ${n(runs)}개`)] : []),
      ...(wheel.vague ? [u(`여는 방식이 적히지 않은 문 ${n(wheel.vague)}개`)] : []),
      ...(wheel.lost ? [u(`자리를 재지 못해 막힌 것으로 본 문 ${n(wheel.lost)}개`)] : []),
      ...(mute.length ? [`${u('해석 기능이 멈춰 넣지 못한 겹친 파일:')} ${mute.join(' · ')}`] : []),
    ];
  }
  /** 두 판을 견줄 때: 설비마다의 결과와 막는 것 */
  totals(): { key: string; name: string; text: string }[] {
    const used = new Map<string, number>();
    return this.lines.map((l) => {
      const name = [l.of.floor?.name ?? '', l.of.name].filter(Boolean).join(' · ');
      const nth = (used.get(name) ?? 0) + 1;
      used.set(name, nth);
      return { key: `${name} ${nth}`, name, text: [uiText(STATE_WORDS[l.state]), ...(l.gap === undefined ? [] : [`${uiText('사방의 여유')} ${this.gap(l)}`]), ...l.bars.map((b, i) => (b.kind === 'spin' ? uiText(BAR_WORDS.spin) : `${uiText(BAR_WORDS[b.kind])} ${this.value(l.marks[i]!, b.has)}`))].join(', ') };
    });
  }

  tables(): Table[] {
    const u = uiText;
    const m = ` (${isFoot(this.unit.toMetre) ? 'ft-in' : this.unit.name})`;
    const marks = this.lines.flatMap((l) => l.marks.map((x) => ({ l, x })));
    return [
      {
        mark: u('설비마다의 결과'), count: u(`모두 ${fmtCount(this.lines.length)}개`),
        heads: [u('번호'), u('꺼낼 설비'), u('층'), u('옮길 크기(길이 × 폭 × 높이)') + m, u('결과'), u('나가는 데'), u('길의 길이') + m, u('되는 가장 큰 여유') + m, u('빠듯한 데'), u('떼면 나가는 것'), u('비고')],
        rows: this.lines.map((l) => [l.no, l.of.name, l.of.floor?.name ?? '', this.size(l.size), u(STATE_WORDS[l.state]), l.route ? this.name(l.route.exit) : '', l.long === undefined ? '' : this.one(round(l.long)), l.gap === undefined ? '' : `${this.one(l.gap)}${l.most ? ` ${u('넘게')}` : ''}`, l.marks.map((x) => x.no).join(' · '), this.free(l), this.why(l)]),
      },
      ...(marks.length ? [{
        mark: u('빠듯한 데와 막는 데'), count: u(`모두 ${fmtCount(marks.length)}개`),
        heads: [u('번호'), u('꺼낼 설비'), u('층'), u('무엇'), u('지금 값'), u('드는 값'), u('남거나 모자람'), u('부재')],
        rows: marks.map(({ l, x }) => [x.no, l.no, x.floor?.name ?? '', u(x.kind), x.mute ? '' : this.value(x, x.has), x.mute ? '' : this.value(x, x.need), x.mute ? u('지나지 못함') : `${u(x.less ? '넘침' : this.left(x) < -5e-4 ? '모자람' : '남음')} ${this.value(x, Math.abs(this.left(x)))}`, x.id === undefined ? '' : this.name(x.id)]),
      }] : []),
    ];
  }

  private get id(): ExpressId {
    return this.lines[0]!.of.id;
  }
  private cells(pen: Lettering, room: Room): Cell[] {
    const { id } = this;
    const [first, ...rest] = this.tables().map((x) => tableCells([x], { id, layer: LAYER }, pen, room));
    const plans = this.plans.map((p) => kindCell({ id, layer: LAYER, plate: (...at) => plaque(...at), heads: [], lines: [], rows: [], mark: p.floor?.name ?? '-', count: uiText(`설비 ${fmtCount(p.lines.length)}개`), art: this.art(p, pen) }, pen));
    return [...first!, ...rest.flat(), ...plans];
  }
  /** 도는 자리에 놓인 몸의 네모들: 15°마다 하나와 처음과 끝 */
  bodies(l: MoveLine): { ring: P2[]; z: number }[] {
    const by = l.state === 'tight' ? 0 : (this.found.set.gap ?? 0);
    const [p, q] = [l.size.long / 2 + by, l.size.wide / 2 + by];
    const out: { ring: P2[]; z: number }[] = [];
    const put = (at: P3, turn: number): void => void out.push({ ring: ringAt([at[0], at[1]], turn, p, q), z: at[2] });
    const poses = l.route?.poses ?? [];
    poses.forEach((b, i) => {
      const a = poses[i - 1];
      if (!a || Math.abs(b.turn - a.turn) < 0.03) return;
      const n = Math.max(1, Math.round(Math.abs(b.turn - a.turn) / (Math.PI / 12)));
      for (let k = i > 1 && Math.abs(a.turn - poses[i - 2]!.turn) >= 0.03 ? 1 : 0; k <= n; k++) put([0, 1, 2].map((j) => a.at[j]! + ((b.at[j]! - a.at[j]!) * k) / n) as P3, a.turn + ((b.turn - a.turn) * k) / n);
    });
    const last = poses.at(-1);
    if (last) put(last.at, last.turn);
    return out;
  }
  /** 한 층의 평면 */
  private art(p: Plan, pen: Lettering): KindCell['art'] {
    const t = DIM * pen.size;
    const { wheel } = this.found.site;
    const key = p.floor?.key ?? '';
    const here = (z: number): boolean => (this.floorAt(z)?.key ?? '') === key;
    const rooms = wheel.rooms.flatMap((r, i) => ((r.floor?.key ?? '') === key ? [wheel.world.rooms[i]!.segs] : []));
    const base = p.lines.flatMap((l) => (l.floors ?? []).filter((f) => here(f.z)).map((f) => ({ f, size: f.solid.length }))).sort((a, b) => b.size - a.size);
    // 같은 높이의 바닥은 하나만: 설비마다 셈한 것이 겹친다
    const floors = base.filter(({ f }, i) => base.findIndex((o) => Math.abs(o.f.z - f.z) < 0.01) === i).map(({ f }) => f);
    const routes = p.lines.map((l) => ({ l, pts: (l.route?.poses ?? []).filter((x) => here(x.at[2])).map((x) => x.at), bodies: this.bodies(l).filter((b) => here(b.z)) }));
    const marks = p.lines.flatMap((l) => l.marks.filter((m) => (m.floor?.key ?? '') === key));
    const stands = p.lines.filter((l) => (l.of.floor?.key ?? '') === key);
    const boxes = [...rooms, ...routes.flatMap(({ pts, bodies }) => [pts.flatMap((a) => [a[0], a[1]]), ...bodies.map((b) => b.ring.flat())]), ...stands.map(({ of }) => ringAt(of.at, of.turn, of.drawn.long / 2, of.drawn.wide / 2).flat()), ...marks.map(({ line: [a, b] }) => [a[0], a[1], b[0], b[1]])].filter((s) => s.length).map((s) => boxOf(s));
    const [x0, y0, x1, y1] = boxes.reduce<Box>((m, b) => [Math.min(m[0], b[0]), Math.min(m[1], b[1]), Math.max(m[2], b[2]), Math.max(m[3], b[3])], [Infinity, Infinity, -Infinity, -Infinity]);
    const pad = 5 * t;
    const legend = [uiText('놓인 설비'), uiText('나가는 길'), uiText('도는 자리의 몸'), uiText('빠듯한 데와 막는 데의 번호')] as const;
    return {
      wide: Math.max((16 + legend.reduce((n, s) => n + pen.wide(s), 0)) * t, x1 - x0 + 2 * pad), high: y1 - y0 + 2 * pad, below: 2.2 * t, over: 0,
      draw: (sheet, x, bottom, room): void => {
        const [dx, dy] = [x + (room - (x1 - x0)) / 2 - x0, bottom + pad - y0];
        const go = (q: readonly number[]): number[] => q.map((v, i) => v + (i % 2 ? dy : dx));
        const { id } = this;
        type Sign = NonNullable<PlanCut['signs']>[number];
        const inside = (l: readonly number[]): boolean => ((b) => b[0] < x1 + pad && b[2] > x0 - pad && b[1] < y1 + pad && b[3] > y0 - pad)(boxOf(l));
        const wall: Sign = { id, layer: 'IfcWall', lines: floors.flatMap((f) => loopsIn(f.solid).filter(inside).map((l): PlanLine => ({ points: go(l), closed: true }))), texts: [] };
        const bold: Sign = { id, layer: LAYER, lines: [], texts: [], bold: true };
        const sign: Sign = { id, layer: LAYER, lines: [], texts: [] };
        const mat = legend[0];
        (sheet.beyond ??= []).push({ id, layer: LAYER, lines: rooms.flatMap((s) => loopsIn(s).map((l): PlanLine => ({ points: go(l), closed: true }))) });
        for (const { l, pts, bodies } of routes) {
          if (pts.length > 1) bold.lines.push({ points: go(pts.flatMap((a) => [a[0], a[1]])), closed: false });
          for (const b of bodies) sign.lines.push({ points: go(b.ring.flat()), closed: true });
          // 나가는 쪽의 화살촉
          const [a, b] = [pts.at(-2), pts.at(-1)];
          if (a && b && l.route && here(l.route.poses.at(-1)!.at[2])) {
            const far = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
            const [ux, uy] = [(b[0] - a[0]) / far, (b[1] - a[1]) / far];
            bold.lines.push({ points: go([b[0] - (ux * 1.6 - uy * 0.7) * t, b[1] - (uy * 1.6 + ux * 0.7) * t, b[0], b[1], b[0] - (ux * 1.6 + uy * 0.7) * t, b[1] - (uy * 1.6 - ux * 0.7) * t]), closed: false });
          }
        }
        const taken: Box[] = [];
        const free = ([u, v]: Readonly<P2>, w: number, h: number): boolean => !taken.some((k) => k[0] < u + w / 2 && k[2] > u - w / 2 && k[1] < v + h / 2 && k[3] > v - h / 2);
        const put = (text: string, [u, v]: Readonly<P2>): void => {
          const w = pen.wide(text) * t;
          taken.push([u - w / 2 - 0.6 * t, v - 0.9 * t, u + w / 2 + 0.6 * t, v + 0.9 * t]);
          sign.texts.push({ text, x: u + dx, y: v + dy, height: t, width: w });
        };
        for (const { of, no } of stands) {
          const ring = ringAt(of.at, of.turn, of.drawn.long / 2, of.drawn.wide / 2);
          (sheet.fills ??= []).push({ id, layer: LAYER, regions: [[go(ring.flat())]], mat });
          sign.lines.push({ points: go(ring.flat()), closed: true });
          put(no, of.at);
        }
        for (const { line: [a, b], bad } of marks) if (bad && Math.hypot(a[0] - b[0], a[1] - b[1]) > 1e-3) bold.lines.push({ points: go([a[0], a[1], b[0], b[1]]), closed: false });
        for (const { no, line } of marks) {
          const [ox, oy] = middle(line);
          const w = pen.wide(no) * t;
          let spot: P2 = [ox, oy];
          let done = false;
          for (let r = 1.8; r < 14 && !done; r += 1.4) for (let a = 0; a < 12 && !done; a++) ((q: P2) => free(q, w + 1.2 * t, 1.8 * t) && ((spot = q), (done = true)))([ox + Math.cos((a * Math.PI) / 6 + 0.5) * r * t, oy + Math.sin((a * Math.PI) / 6 + 0.5) * r * t]);
          put(no, spot);
          sign.lines.push(plaque(spot[0] + dx, spot[1] + dy, w, t));
          const far = Math.hypot(ox - spot[0], oy - spot[1]);
          const edge = Math.min((w / 2 + 0.6 * t) / (Math.abs(ox - spot[0]) || 1e-9), (0.85 * t) / (Math.abs(oy - spot[1]) || 1e-9));
          if (far > 0 && edge < 1) sign.lines.push({ points: go([spot[0] + (ox - spot[0]) * edge, spot[1] + (oy - spot[1]) * edge, ox, oy]), closed: false });
        }
        // 범례
        const y = bottom - 1.1 * t;
        let left = x;
        const say = (text: string): void => {
          sign.texts.push({ text, x: left + 2.4 * t + (pen.wide(text) * t) / 2, y, height: t, width: pen.wide(text) * t, left: true });
          left += (4 + pen.wide(text)) * t;
        };
        const square = (h: number): number[] => [left, y - h * t, left + 1.8 * t, y - h * t, left + 1.8 * t, y + h * t, left, y + h * t];
        (sheet.fills ??= []).push({ id, layer: LAYER, regions: [[square(0.6)]], mat });
        say(legend[0]);
        bold.lines.push({ points: [left, y, left + 1.8 * t, y], closed: false });
        say(legend[1]);
        sign.lines.push({ points: square(0.5), closed: true });
        say(legend[2]);
        sign.lines.push(plaque(left + 0.9 * t, y, 0.8 * t, t));
        say(legend[3]);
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
  /** CSV: 설비마다 한 줄, 빠듯한 데마다 한 줄 */
  csv(): (string | number | null)[][] {
    const u = uiText;
    const { toMetre: k } = this.unit;
    const unit = ` (${isFoot(k) ? 'ft' : this.unit.name})`;
    const len = (v: number | undefined): number | null => (v === undefined ? null : Number((v / k).toFixed(Math.max(0, coordDecimals(k)))));
    const house = (f: JoineryFloor | null): [string, string] => [f?.house ?? '', !f ? '' : f.house && f.name.startsWith(`${f.house} · `) ? f.name.slice(f.house.length + 3) : f.name];
    const at = ([x, y, z]: P3): (number | null)[] => [len(x + this.shift[0]), len(y + this.shift[1]), len(z + this.shift[2])];
    const value = (x: MoveMark, v: number): (number | null)[] => (x.mute ? [null, null] : x.slope ? [null, Number((v * 100).toFixed(3))] : [len(v), null]);
    return [
      [u('구분'), u('건물'), u('층'), u('번호'), u('꺼낼 설비'), u('클래스'), u('결과'), u('옮길 길이') + unit, u('옮길 폭') + unit, u('옮길 높이') + unit, u('나가는 데'), u('길의 길이') + unit, u('되는 가장 큰 여유') + unit, u('무엇'), u('부재'), u('지금 값') + unit, `${u('지금 값')} (%)`, u('드는 값') + unit, `${u('드는 값')} (%)`, u('남거나 모자람') + unit, `${u('남거나 모자람')} (%)`, `X${unit}`, `Y${unit}`, `Z${unit}`, u('떼면 나가는 것'), u('비고')],
      ...this.lines.flatMap((l) => [
        [u('꺼낼 설비'), ...house(l.of.floor), l.no, l.of.name, l.of.cls, u(STATE_WORDS[l.state]), len(l.size.long), len(l.size.wide), len(l.size.high), l.route ? this.name(l.route.exit) : '', len(l.long === undefined ? undefined : round(l.long)), len(l.gap), '', '', null, null, null, null, null, null, ...at([...l.of.at, l.of.base ?? l.of.lo]), this.free(l), [l.most ? u('여유는 이보다 큼') : '', this.why(l)].filter(Boolean).join(' · ')],
        ...l.marks.map((x) => [u(x.bad ? '막는 데' : '빠듯한 데'), ...house(x.floor), x.no, l.no, '', '', null, null, null, '', null, null, u(x.kind), x.id === undefined ? '' : this.name(x.id), ...value(x, x.has), ...value(x, x.need), ...value(x, this.left(x)), ...at(middle(x.line)), '', '']),
      ]),
    ];
  }
  /** 길과 도는 자리의 몸과 빠듯한 데를 바닥 위의 선으로 */
  wires(l: MoveLine): Pick<LineSet3d, 'origin' | 'positions'> | null {
    const all: P3[] = [];
    const put = (pts: readonly P3[]): void => pts.forEach((p, i) => i && all.push(pts[i - 1]!, p));
    const { of } = l;
    const z0 = (of.base ?? of.lo) + 0.06;
    put(((r) => [...r, r[0]!])(ringAt(of.at, of.turn, l.of.drawn.long / 2, l.of.drawn.wide / 2).map(([x, y]): P3 => [x, y, z0])));
    const poses = l.route?.poses ?? [];
    // 층을 건너는 데(엘리베이터)는 잇지 않는다
    poses.forEach((p, i) => i && Math.abs(p.at[2] - poses[i - 1]!.at[2]) < 1.5 && put([poses[i - 1]!, p].map(({ at }): P3 => [at[0], at[1], at[2] + 0.08])));
    for (const { ring, z } of this.bodies(l)) put([...ring, ring[0]!].map(([x, y]): P3 => [x, y, z + 0.06]));
    for (const { line } of l.marks) ((m) => (put([[m[0] - 0.2, m[1] - 0.2, m[2] + 0.1], [m[0] + 0.2, m[1] + 0.2, m[2] + 0.1]]), put([[m[0] - 0.2, m[1] + 0.2, m[2] + 0.1], [m[0] + 0.2, m[1] - 0.2, m[2] + 0.1]])))(middle(line));
    const [origin] = all;
    return origin ? { origin, positions: Float32Array.from(all.flatMap((p) => p.map((v, k) => v - origin[k]!))) } : null;
  }
  /** 이슈에 붙일 부재: 처음 연 파일의 것 */
  owner = (l: MoveLine): ExpressId => [l.of.id, ...l.marks.flatMap((m) => m.id ?? [])].find((id) => !fileOf(id)) ?? 0;
  /** 줄의 상자(장면 m): 막는 데와 놓인 설비 */
  bounds(l: MoveLine): number[] {
    const pts: P3[] = [...ringAt(l.of.at, l.of.turn, l.of.drawn.long / 2, l.of.drawn.wide / 2).flatMap(([x, y]): P3[] => [[x, y, l.of.lo], [x, y, l.of.lo + l.of.drawn.high]]), ...l.marks.filter((m) => m.bad).flatMap((m) => m.line)];
    return [0, 1, 2, 3, 4, 5].map((k) => pts.reduce((m, p) => (k < 3 ? Math.min(m, p[k]!) : Math.max(m, p[k - 3]!)), k < 3 ? Infinity : -Infinity));
  }
}
