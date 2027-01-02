/**
 * 나가는 길의 표(96차, 순수 — DOM 없음): 층마다 한 칸에 방마다의 가장 먼 자리에서 나가는 길을 그린 평면과, 거리 · 지나는 문의 가장 좁은 폭 · 길의 가장 좁은 데의 표. 셈은 walkjobs.ts, 칸은 kindcell.ts, 칸을 늘어놓는 것은 joinerysheet.ts layCells.
 *
 * - 넣은 한계를 넘은 방과 길이 없는 방을 먼저 적는다. 한계를 넣었으면 넘은 방만 모은 칸을 맨 앞에 둔다
 * - 거리는 0.01 m까지 올려 적는다: 적은 값이 잰 값보다 짧지 않다. 폭은 0.5 mm 안에서 반올림한 값이다(다른 도면의 치수와 같다)
 * - 그림의 모든 층은 같은 축척이다. 길이 하나뿐인 데(98차 — walkforks.ts)는 굵은 선, 갈라진 뒤의 첫째 길은 가는 선, 다른 나가는 데로 가는 둘째 길은 가는 파선이다. 가장 먼 자리는 작은 동그라미와 거리, 나가는 데는 화살촉이다
 * - 나가는 데마다 이름을 붙인다(99차): 「나감 1 (D1 1층)」. 창호의 번호는 종류라 두 문이 다 D1일 수 있다. 그림에서는 그 자리의 곁에 테두리를 두른 「나감 1」이고, 층 평면 · 화면 · CSV · 설계 점검표에도 같은 이름이다
 * - 좋고 나쁨은 앱이 정하지 않는다: 어느 길이와 폭이 맞는지는 사용자가 넣은 값과만 견준다
 */
import type { ExpressId } from '../contracts';
import { DIM } from './chains';
import type { FireDoors } from './firedoors';
import { inBox, plaque } from './climbmarks';
import { cleared } from './clouds';
import { coordDecimals } from './dxf';
import { isFoot, lengthNumber, sayer } from './footinch';
import { fmtCount, fmtNum } from './format';
import { layCells, widthFor, wrapped, type Cell, type Room } from './joinerysheet';
import type { JoineryFloor } from './joinery';
import { kindCell, type KindCell } from './kindcell';
import type { Paced, PlanCut, PlanLine } from './plancut';
import { widthOf, type Lettering } from './roomtext';
import { uiText } from './screen';
import { boxOf, Shelf, type Box } from './shelf';
import { overOf, peopleIn, type WalkLimit, type WalkSet } from './walkbook';
import type { Apart, Funnel, Gate, GateNo, GateYes, WalkRoom, WalksFound, WalkWhy, Way } from './walkjobs';
import { gap, partedAt, type P2 } from './walkmath';

/** 비고를 꺾는 너비(글자 높이의 배) */
const REMARK = 34;
/** 가장 먼 자리의 동그라미의 반지름(글의 높이에 견줘) */
const RING = 0.35;
/** DXF에 적는 글자: 1:200에서 2 mm */
export const WALK_PEN: Lettering = { size: 2, wide: widthOf };
export const WALK_WHY: Readonly<Record<WalkWhy, string>> = {
  bare: '방의 형상이 없음',
  void: '바닥판이 없는 데(뚫린 데)',
  full: '설 자리가 없음',
  shut: '나가는 문이나 트인 데가 없음',
  cut: '목적지까지 이어지지 않음',
  math: '바닥의 도형을 셈하지 못함',
};
export const GATE_YES: Readonly<Record<GateYes, string>> = { exit: '비상구로 적힘(FireExit)', outer: '바깥 문으로 적힘(IsExternal)', shape: '형상으로 안 바깥 문', stair: '계단', picked: '직접 켬' };
export const GATE_NO: Readonly<Record<GateNo, string>> = {
  pane: '비상구로 적힌 창(FireExit). 켜야 나가는 데로 씁니다',
  denied: '비상구가 아니라고 적힘(FireExit)',
  yard: '안마당으로 난 문',
  upper: '드나드는 층이 아닌 층의 바깥 문',
  blind: '방도 밖도 아닌 데로 난 문',
  away: '드나드는 층에서 멀어지는 계단',
  dropped: '직접 끔',
  inner: '안의 문',
  roll: '말아 올리는 문(셔터)',
  low: '머리가 1.5 m보다 낮거나 바닥에서 뜬 문',
};
export const LIMIT_WORDS: Readonly<Record<WalkLimit, string>> = { long: '거리', alone: '함께 가는 거리', dead: '막다른 거리', door: '문의 폭', neck: '좁은 데' };

/** 나가는 데의 짧은 이름(그림에서). 나가는 데가 아닌 문이면 빈 글 */
export const exitName = ({ nth }: Gate): string => (nth ? uiText(`나감 ${nth}`) : '');
/** 나가는 데의 이름: 번호와, 창호나 계단의 번호와 층 */
export function gateText(g: Gate): string {
  const own = [g.mark, g.floor].filter(Boolean).join(' ');
  return g.nth ? [exitName(g), own && `(${own})`].filter(Boolean).join(' ') : own;
}
/** 갈라진 길이 다른 층에서 모이는 데 */
export const placeText = ({ gate, between }: Funnel): string => [gateText(gate), between?.join(' - ')].filter(Boolean).join(' · ');
export const funnelText = (f: Funnel): string => `${uiText(f.sole ? '밖까지 이어지는 계단은 하나뿐:' : '밖까지는 모두 한 데를 지남:')} ${placeText(f)}`;

/** 표에서 센 것 */
export interface WalkCounts {
  rooms: number;
  /** 길이 있는 방, 까닭마다 길이 없는 방, 한계를 넘은 방, 띄우는 거리를 줄인 방, 일부에 닿지 못한 방, 방이 아닌 바닥을 지나는 방 */
  found: number;
  whys: Partial<Record<WalkWhy, number>>;
  over: number;
  tight: number;
  lost: number;
  loose: number;
  /** 나가는 데가 하나뿐인 방, 계단이 밖까지 이어지지 않는 방(98차) */
  sole: number;
  stuck: number;
  /** 길이 둘로 갈라지지만 밖까지는 한 데를 지나는 방(99차) */
  met: number;
  /** 형상이 없는 벽이 막을지 모르는 길, 띄운 거리의 두 배보다 좁은 문이나 셔터를 지나는 방, 사람 수를 넣지 않은 방, 폭이 모자란 나가는 데(119차) */
  maybe: number;
  thin: number;
  rolls: number;
  uncounted: number;
  crowded: number;
  /** 목적지마다의 까닭의 수, 쓰지 않은 바깥 문의 수 */
  gates: Partial<Record<GateYes, number>>;
  unused: number;
  /** 비상구로 적혔지만 켜지 않은 창(120차) */
  panes: number;
}
interface Line {
  r: WalkRoom;
  over: WalkLimit[];
}
/** 나가는 데 하나로 나가는 사람(119차): 거기가 가장 가까운 방들과 그 사람 수, 폭과 있어야 하는 폭(m) */
export interface WalkLoad {
  gate: Gate;
  floor: JoineryFloor;
  rooms: number;
  people: number;
  need?: number;
  short: number;
}
/** 문의 가장 좁은 것 */
export const thinnest = ({ doors }: Way): Way['doors'][number] | null => doors.reduce<Way['doors'][number] | null>((m, d) => (!m || d.w < m.w ? d : m), null);
/** 계단까지 가지만 그 계단이 밖까지 이어지지 않는지 */
export const isStuck = ({ first, out }: WalkRoom): boolean => !!first && !first.gate.door && !out;
export const roomName = ({ room: { fact } }: WalkRoom): string => [fact.number, fact.name === fact.number ? '' : fact.name].filter(Boolean).join(' ');

export class WalkBoard {
  readonly counts: WalkCounts;
  private readonly k: number;
  readonly say: (m: number) => string;
  private readonly lines: Line[];
  readonly loads: WalkLoad[];
  constructor(
    private readonly found: WalksFound,
    private readonly unit: { name: string; toMetre: number },
    private readonly set: WalkSet = {},
    private readonly files: readonly string[] = [],
    /** 방화구획의 문들(110차). 구획이 없으면 없고, 짓지 못했으면 null */
    private readonly fires?: FireDoors | null,
  ) {
    const k = (this.k = unit.toMetre > 0 && Number.isFinite(unit.toMetre) ? unit.toMetre : 1);
    const say = sayer(k, Math.max(0, coordDecimals(k) - 1));
    this.say = (m) => say([m / k])[0]!;
    this.lines = found.rooms.map((r) => ({ r, over: overOf(r, set) }));
    const count = (of: (l: Line) => unknown): number => this.lines.filter(of).length;
    const whys: WalkCounts['whys'] = {};
    for (const { r } of this.lines) if (r.why) whys[r.why] = (whys[r.why] ?? 0) + 1;
    const gates: WalkCounts['gates'] = {};
    for (const g of found.gates) if (g.yes) gates[g.yes] = (gates[g.yes] ?? 0) + 1;
    this.counts = { rooms: found.rooms.length, found: count((l) => l.r.first), whys, over: count((l) => l.over.length), tight: count((l) => l.r.tight !== undefined), lost: count((l) => l.r.lost), loose: count((l) => l.r.loose), sole: count((l) => l.r.ways === 1), stuck: count((l) => isStuck(l.r)), met: count((l) => l.r.via), gates, unused: found.gates.filter((g) => g.no && /^(upper|yard|blind|denied|roll|low)$/.test(g.no)).length, panes: found.gates.filter((g) => g.no === 'pane').length,
      maybe: count((l) => l.r.maybe), thin: count((l) => this.thin(l.r).length), rolls: count((l) => l.r.first?.doors.some((d) => d.roll)), uncounted: set.people ? count((l) => this.people(l.r) === undefined) : 0, crowded: 0 };
    this.loads = set.people ? this.loaded() : [];
    this.counts.crowded = this.loads.filter((l) => l.short > 0).length;
  }
  /** 방의 사람 수. 넣지 않은 방이면 undefined */
  people({ room: { fact }, area }: WalkRoom): number | undefined {
    return peopleIn(this.set.people, fact, area ?? 0);
  }
  /** 띄운 거리의 두 배보다 좁은 문들 */
  private thin({ first }: WalkRoom): Way['doors'] {
    const { off } = this.set;
    return off ? (first?.doors ?? []).filter((d) => d.w < 2 * off - 5e-4) : [];
  }
  /** 층마다 나가는 데로 가장 가까운 방들의 사람을 모은다 */
  private loaded(): WalkLoad[] {
    return this.found.floors.flatMap((f) => [...new Set(f.gates.map((g) => g.gate))].sort((a, b) => a.nth! - b.nth!).map((gate): WalkLoad => {
      const own = f.rooms.filter((r) => r.first?.gate.id === gate.id);
      const people = own.reduce((s, r) => s + (this.people(r) ?? 0), 0);
      const need = this.set.each === undefined ? undefined : people * this.set.each;
      return { gate, floor: f.floor, rooms: own.length, people, ...(need === undefined ? {} : { need }), short: need === undefined || gate.wide === undefined ? 0 : ((d) => (d > 5e-4 ? d : 0))(need - gate.wide) };
    }));
  }
  /** 거리: 0.01 m까지 올린 것(피트 파일은 피트-인치) */
  far(m: number): string {
    return isFoot(this.k) ? this.say(m) : `${fmtNum(Math.ceil(m * 100 - 1e-6) / 100)} m`;
  }
  wide(m: number | undefined): string {
    return m === undefined ? '-' : this.say(m);
  }
  gate(g: Gate): string {
    return gateText(g);
  }
  /** 나가는 데까지 지나는 문 가운데 양쪽의 방화구획이 다른 것들(110차). 구획을 모르거나 길이 없으면 null */
  crossed({ first }: WalkRoom): Way['doors'] | null {
    return this.fires && first ? first.doors.filter((d) => this.fires!.has(d.id)) : null;
  }
  private notesOf({ r, over }: Line): string {
    const bare = (this.crossed(r) ?? []).filter((d) => this.fires!.get(d.id));
    return [
      ...(over.length ? [`${uiText('한계를 넘음:')} ${over.map((k) => uiText(LIMIT_WORDS[k])).join(', ')}`] : []),
      ...(r.why ? [uiText(WALK_WHY[r.why])] : []),
      ...(r.tight === undefined ? [] : [r.tight ? `${uiText('좁은 데가 있어 벽에서 이만큼만 띄움:')} ${this.say(r.tight)}` : uiText('좁은 데가 있어 벽에서 띄우지 않음')]),
      ...(r.ways === 1 ? [uiText('나가는 데가 하나뿐')] : []),
      ...(r.dead ? [`${uiText('막다른 거리')} ${this.far(r.dead.long)}`] : []),
      ...(r.other ? [`${uiText('둘째 길이 첫째 길과 겹쳐, 겹치지 않는 길은')} ${this.far(r.other.long)}`] : []),
      ...(r.again ? [uiText('둘째 길이 첫째 길과 겹침')] : []),
      ...(isStuck(r) ? [uiText('계단이 밖까지 이어지지 않음')] : []),
      ...(r.via ? [funnelText(r.via)] : []),
      ...(bare.length ? [`${uiText('방화구획의 문인데 등급이 없거나 낮음:')} ${bare.map((d) => d.mark).join(', ')}`] : []),
      ...this.walled(r),
      ...((l) => (l.length ? [`${uiText('띄운 거리의 두 배보다 좁은 문:')} ${l.map((d) => d.mark).join(', ')}`] : []))(this.thin(r)),
      ...((l) => (l.length ? [`${uiText('1.8 m보다 낮은 문:')} ${l.map((d) => `${d.mark} (${this.say(d.low!)})`).join(', ')}`] : []))((r.first?.doors ?? []).filter((d) => d.low !== undefined)),
      ...((l) => (l.length ? [`${uiText('말아 올리는 문(셔터)을 지남:')} ${l.map((d) => d.mark).join(', ')}`] : []))((r.first?.doors ?? []).filter((d) => d.roll)),
      ...(r.loose ? [uiText('방으로 적히지 않은 바닥을 지남')] : []),
      ...(r.lost ? [uiText(`닿지 못한 데 ${fmtNum(Number(r.lost.toFixed(1)))} m²`)] : []),
    ].join(' · ');
  }
  /** 형상이 없는 벽이 문이 아닌 데를 막고 있으면 나빠지는 것들(133차) */
  private walled(r: WalkRoom): string[] {
    const { maybe, first, alone, ways } = r;
    if (!maybe || !first) return [];
    const lead = uiText('형상이 없는 벽이 문이 아닌 데를 막고 있으면');
    if (maybe.long === undefined) return [`${lead} ${uiText('나갈 길이 없음')}`];
    const then = overOf({ ...r, first: { ...first, long: maybe.long }, ...(maybe.alone === undefined ? {} : { alone: maybe.alone }) }, this.set).filter((k) => !overOf(r, this.set).includes(k));
    const over = (k: WalkLimit): string => (then.includes(k) ? ` (${uiText('한계를 넘음')})` : '');
    return [
      `${lead} ${[
        `${uiText('거리')} ${this.far(maybe.long)}${over('long')}`,
        ...(maybe.alone !== undefined && maybe.alone > (alone ?? 0) + 5e-4 ? [`${uiText('함께 가는 거리')} ${this.far(maybe.alone)}${over('alone')}`] : []),
        ...(maybe.ways === 1 && ways === 2 ? [uiText('나가는 데가 하나뿐')] : []),
      ].join(', ')}`,
    ];
  }
  /** 방 하나를 한 줄로(이슈) */
  told(r: WalkRoom): string {
    const { first: w } = r;
    return [...(w ? [`${uiText('거리')} ${this.far(w.long)}`, `${uiText('나가는 데:')} ${gateText(w.gate)}`] : []), ...(r.alone === undefined ? [] : [`${uiText('함께 가는 거리')} ${this.far(r.alone)}`]), this.notesOf({ r, over: [] })].filter(Boolean).join(' · ');
  }
  /** 나가는 데 하나를 한 줄로(이슈) */
  load({ gate, people, need, short }: WalkLoad): string {
    return [`${uiText('사람 수')} ${fmtCount(people)}`, `${uiText('폭')} ${this.wide(gate.wide)}`, ...(need === undefined ? [] : [`${uiText('있어야 하는 폭')} ${this.say(need)}`, `${uiText('모자라는 폭')} ${this.say(short)}`])].join(' · ');
  }
  /** 넘은 것, 길이 없는 것, 나머지 먼 것부터 */
  private order(list: readonly Line[]): Line[] {
    const rank = ({ r, over }: Line): number => (over.length ? 0 : r.why ? 1 : 2);
    return [...list].sort((a, b) => rank(a) - rank(b) || (b.r.first?.long ?? 0) - (a.r.first?.long ?? 0));
  }
  /** 층의 서로 다른 두 나가는 데의 사이(98차) */
  private apart({ a, b, long, span, via }: Apart): string {
    // 비는 버려 적는다: 적은 값이 잰 값보다 좋지 않다
    return b ? `${uiText('가장 떨어진 두 나가는 데:')} ${this.gate(a)} · ${this.gate(b)} - ${this.say(long)} (${uiText(`층의 가장 긴 대각선 ${this.say(span)}의 ${fmtNum(Math.floor((long / (span || 1)) * 1000 + 1e-3) / 10)}%`)})${via ? ` · ${funnelText(via)}` : ''}` : `${uiText('나가는 데가 하나뿐:')} ${this.gate(a)}`;
  }
  /** 밖까지의 거리를 적을지: 계단으로 나가는 방이 있을 때만 */
  private get climbs(): boolean {
    return this.lines.some(({ r }) => (r.out?.stairs ?? 0) > 0);
  }
  private notes(): string[] {
    const { counts: c, found, set } = this;
    const n = fmtCount;
    const used = found.gates.filter((g) => g.yes);
    const by = (keys: readonly GateYes[]): string => keys.filter((k) => c.gates[k]).map((k) => `${uiText(GATE_YES[k])} ${n(c.gates[k]!)}`).join(' · ');
    return [
      uiText('방마다 가장 가까운 나가는 데까지 걸어서 가장 먼 자리와, 거기서 나가는 가장 짧은 길입니다. 문은 폭의 가운데를 지나고, 나가는 문의 두께 가운데나 계단의 첫 단까지 잽니다.'),
      set.off ? `${uiText('벽과 기둥에서 띄운 거리:')} ${this.say(set.off)}` : uiText('벽과 기둥에서 띄우지 않은 거리입니다. 귀를 스쳐 돕니다.'),
      uiText(set.furniture ? '가구를 피해 간 거리입니다.' : '가구는 피하지 않은 거리입니다.'),
      uiText('문의 폭은 창호표의 폭입니다. 문틀과 열린 문짝이 차지하는 만큼은 빼지 않았습니다. 좁은 데는 문을 뺀 길에서 마주 보는 두 벽의 사이이고, 5 m보다 넓으면 적지 않습니다.'),
      ...(c.found ? [uiText(`함께 가는 거리는 처음부터 길이 하나뿐인 거리입니다. 문이나, 마주 보는 두 벽의 사이가 ${this.say(found.lane)}보다 좁은 데 하나가 막히면 나갈 수 없는 데까지이고, 거기서부터는 서로 다른 두 나가는 데로 겹치지 않고 갈 수 있습니다. 그림에서 굵은 선입니다. 갈라진 뒤의 첫째 길은 가는 선, 둘째 길은 파선입니다.`)] : []),
      uiText(isFoot(this.k) ? '비는 0.1%까지 버려 적었습니다.' : '비는 0.1%까지 버리고, 거리는 0.01 m까지 올려 적었습니다.'),
      ...(this.climbs ? [uiText('밖까지의 거리는 계단을 단의 앞 끝에서 앞 끝까지 곧게 이은 길로 보고, 드나드는 층의 바깥 문까지 더한 것입니다. 나가는 데까지의 길과 다른 계단으로 갈 수 있습니다.')] : []),
      ...(used.length ? [uiText('나가는 데의 번호는 낮은 층부터 자리의 차례로 매긴 것이고, 그림에서는 테두리를 두른 글입니다. 층마다 그림 밑의 괄호는 창호표나 계단의 번호와 층입니다.')] : []),
      ...(used.length ? [`${uiText('나가는 데:')} ${by(['exit', 'outer', 'shape', 'stair', 'picked'])}`] : [uiText('나가는 데를 찾지 못했습니다.')]),
      ...((l) => (l.length ? [`${uiText('나가는 데로 켠 비상구 창:')} ${l.map((g) => `${gateText(g)} (${uiText('창턱')} ${this.say(g.sill!)})`).join(', ')}`, uiText('창턱을 넘을 수 있는지와 사람이 나갈 만큼 열리는지는 보지 않았습니다.')] : []))(used.filter((g) => g.sill !== undefined)),
      ...(c.panes ? [uiText(`비상구로 적힌 창 ${n(c.panes)}개는 나가는 데로 세지 않았습니다.`)] : []),
      ...(c.unused ? [uiText(`나가는 데로 쓰지 않은 문과 계단 ${n(c.unused)}개: 밖으로 나갈 수 있는지 파일과 형상으로 알 수 없거나, 비상구가 아니라고 적혀 있습니다.`)] : []),
      uiText('문이 잠기는지와 문 밖에 디딜 바닥이 있는지는 보지 않았습니다. 잠기는 문은 「나가는 문과 계단」에서 끄고, 문 밖의 바닥은 「떨어질 수 있는 가장자리」에서 봅니다.'),
      ...(found.low.length ? [`${uiText('머리가 1.5 m보다 낮거나 바닥에서 0.25 m 넘게 떠 있어 지나지 않은 안의 문:')} ${found.low.map((l) => [l.mark, l.floor && `(${l.floor})`].filter(Boolean).join(' ')).join(', ')}`] : []),
      ...(found.ghosts.length ? [`${uiText('형상이 없어 어디에 있는지 모르는 벽이나 기둥이 있는 층:')} ${found.ghosts.map((g) => `${g.floor} (${n(g.count)})`).join(' · ')}`] : []),
      ...(set.people ? [`${uiText('사람은 저마다 가장 가까운 나가는 데로 나가는 것으로 보고 층마다 따로 셌습니다. 다른 층에서 온 사람은 더하지 않았습니다. 넓이로 셈한 수는 방마다 올렸습니다.')}${set.each ? ` ${uiText('한 사람에 드는 폭:')} ${this.say(set.each)}` : ''}`] : []),
      ...(c.uncounted ? [uiText(`사람 수를 넣지 않은 방 ${n(c.uncounted)}개는 세지 않았습니다.`)] : []),
      ...(set.long || set.alone || set.dead || set.door || set.neck ? [`${uiText('넣은 한계:')} ${[...(set.long ? [`${uiText('거리 최대')} ${this.far(set.long)}`] : []), ...(set.alone ? [`${uiText('함께 가는 거리 최대')} ${this.far(set.alone)}`] : []), ...(set.dead ? [`${uiText('막다른 거리 최대')} ${this.far(set.dead)}`] : []), ...(set.door ? [`${uiText('문의 폭 최소')} ${this.say(set.door)}`] : []), ...(set.neck ? [`${uiText('좁은 데 최소')} ${this.say(set.neck)}`] : [])].join(' · ')}`] : []),
      ...(this.fires ? [uiText('방화구획의 문은 나가는 데까지의 길에서 지나는 문 가운데 양쪽의 방이 서로 다른 방화구획인 것의 수입니다. 구획은 방화구획도의 것이고, 계단으로 다른 층에 간 뒤의 문은 세지 않습니다.')] : this.fires === null ? [uiText('방화구획을 짓지 못해 지나는 구획의 문은 세지 않았습니다.')] : []),
      ...(this.files.length ? [`${uiText('함께 센 겹친 파일:')} ${this.files.join(' · ')}`] : []),
    ];
  }
  private heads(floor: boolean): string[] {
    return [...(floor ? [uiText('층')] : []), uiText('방'), uiText('거리'), uiText('나가는 데'), uiText('둘째 거리'), uiText('둘째 나가는 데'), uiText('함께 가는 거리'), ...(this.climbs ? [uiText('밖까지')] : []), uiText('가장 좁은 문'), uiText('가장 좁은 데'), ...(this.fires ? [uiText('방화구획의 문')] : []), uiText('비고')];
  }
  private words(l: Line, floor: boolean): string[] {
    const { r } = l;
    const door = r.first && thinnest(r.first);
    return [...(floor ? [r.floor?.name ?? ''] : []), roomName(r), r.first ? this.far(r.first.long) : '-', r.first ? exitName(r.first.gate) : '-', r.second ? this.far(r.second.long) : '-', r.second ? exitName(r.second.gate) : '-', r.alone === undefined ? '-' : this.far(r.alone), ...(this.climbs ? [r.out ? this.far(r.out.long) : '-'] : []), door ? this.say(door.w) : '-', r.first?.neck ? this.say(r.first.neck.w) : '-', ...(this.fires ? [((c) => (c ? fmtCount(c.length) : '-'))(this.crossed(r))] : []), this.notesOf(l)];
  }
  private cells(pen: Lettering, { h: high }: Room): Cell[] {
    const id = this.found.rooms[0]!.room.id;
    const t = DIM * pen.size;
    const put = (of: Pick<KindCell, 'mark' | 'count' | 'heads' | 'lines'> & { rows?: readonly string[]; art?: KindCell['art'] }): Cell => kindCell({ id, layer: 'IfcSpace', plate: (...at) => plaque(...at), art: null, rows: [], ...of }, pen);
    /** 한 칸에 드는 줄의 수 */
    const most = (used: number): number => Math.max(4, Math.floor((Math.min(high, 400 * t) - used) / t / 1.75 - 8));
    const out: Cell[] = [];
    const table = (mark: string, own: readonly Line[], floor: boolean, art: KindCell['art'] = null, rows: readonly string[] = []): void => {
      // 긴 비고는 꺾어 밑의 줄에 잇는다(99차 — 설계 점검표와 같다): 비고 하나가 표를 용지보다 넓게 하지 않는다
      const list = own.flatMap((l) => ((words) => (words.at(-1) ? wrapped(words.at(-1)!, REMARK, pen.wide) : ['']).map((note, i) => [...words.slice(0, -1).map((w) => (i ? '' : w)), note]))(this.words(l, floor)));
      for (let i = 0; i === 0 || i < list.length; ) {
        const n = most(i ? 0 : (art ? art.high + art.below + art.over : 0) + rows.length * 1.6 * t);
        const part = list.slice(i, i + n);
        out.push(put({ mark: mark + (i ? ` ${uiText('(이어서)')}` : ''), count: i ? '' : uiText(`방 ${fmtCount(own.length)}개`), heads: this.heads(floor), lines: part.map((words) => ({ words })), rows: i ? [] : rows, art: i ? null : art }));
        i += n;
      }
    };
    const over = this.order(this.lines.filter((l) => l.over.length));
    if (over.length) table(uiText('한계를 넘은 방'), over, true);
    for (const f of this.found.floors) {
      const own = new Set(f.rooms);
      const list = this.order(this.lines.filter((l) => own.has(l.r)));
      table(f.floor.name, list, false, this.art(f, pen, id), [...(f.gates.length ? [`${uiText('나가는 데:')} ${[...new Set(f.gates.map((g) => g.gate))].sort((a, b) => a.nth! - b.nth!).map(gateText).join(' · ')}`] : []), ...(f.apart ? [this.apart(f.apart)] : [])]);
    }
    if (this.loads.length) out.push(put({ mark: uiText('나가는 데와 사람 수'), count: uiText(`${fmtCount(this.loads.length)}곳`), ...this.crowds() }));
    const rest = this.lines.filter((l) => !l.r.floor);
    if (rest.length) table(uiText('층 없음'), this.order(rest), false);
    return out;
  }
  /** 나가는 데마다의 사람 수와 폭, 층마다의 합(119차) */
  crowds(): { heads: string[]; lines: { words: string[] }[] } {
    const { each } = this.set;
    const wide = (m: number | undefined): string => (m === undefined ? '-' : this.say(m));
    const more = (need: number | undefined, short: number): string[] => (each === undefined ? [] : [wide(need), short ? this.say(short) : '']);
    const lines = this.found.floors.flatMap((f) => {
      const own = this.loads.filter((l) => l.floor.key === f.floor.key);
      if (!own.length) return [];
      const stuck = f.rooms.reduce((s, r) => s + (r.first ? 0 : (this.people(r) ?? 0)), 0);
      const all = own.reduce((s, l) => s + l.people, 0) + stuck;
      const sum = own.every((l) => l.gate.wide !== undefined) ? own.reduce((s, l) => s + l.gate.wide!, 0) : undefined;
      const need = each === undefined ? undefined : all * each;
      return [
        ...own.map((l) => [f.floor.name, gateText(l.gate), wide(l.gate.wide), fmtCount(l.rooms), fmtCount(l.people), ...more(l.need, l.short)]),
        ...(stuck ? [[f.floor.name, uiText('나가는 길이 없는 방'), '-', fmtCount(f.rooms.filter((r) => !r.first && this.people(r)).length), fmtCount(stuck), ...(each === undefined ? [] : ['-', ''])]] : []),
        ...(own.length > 1 || stuck ? [[f.floor.name, uiText('층의 합'), wide(sum), fmtCount(f.rooms.length), fmtCount(all), ...more(need, need === undefined || sum === undefined ? 0 : ((d) => (d > 5e-4 ? d : 0))(need - sum))]] : []),
      ];
    });
    return { heads: [uiText('층'), uiText('나가는 데'), uiText('폭'), uiText('방의 수'), uiText('사람 수'), ...(each === undefined ? [] : [uiText('있어야 하는 폭'), uiText('모자라는 폭')])], lines: lines.map((words) => ({ words })) };
  }
  /** 층 하나의 평면과 길들 */
  private art({ solid, rooms, gates }: WalksFound['floors'][number], pen: Lettering, id: ExpressId): KindCell['art'] {
    const t = DIM * pen.size;
    const ways = rooms.flatMap((r) => (r.first ? [r] : []));
    /** 갈라진 뒤의 둘째 길 */
    const others = new Map(ways.flatMap((r) => ((w) => (w ? [[r, partedAt(w.points, r.alone ?? 0)[1]] as const] : []))(r.other ?? r.second)));
    const all = [...solid.flat(), ...ways.flatMap((r) => [...r.first!.points.flat(), ...(others.get(r) ?? []).flat()]), ...gates.flatMap((g) => g.at)];
    if (!all.length) return null;
    const [x0, y0, x1, y1] = boxOf(all);
    return {
      wide: x1 - x0,
      high: y1 - y0,
      below: 3.4 * t,
      over: 3.4 * t,
      draw: (sheet: PlanCut, x: number, base: number, room: number): void => {
        const [dx, dy] = [x + (room - (x1 - x0)) / 2 - x0, base - y0];
        const go = (p: readonly number[]): number[] => p.map((v, i) => v + (i % 2 ? dy : dx));
        const walls = { id, layer: 'IfcWall', lines: solid.map((l): PlanLine => ({ points: go(l), closed: true })), texts: [] };
        sheet.signs!.push(walls);
        const from = sheet.signs!.length;
        /** 글이 나가지 않을 데: 그림 칸 */
        const area: Box = [x, base - 3.2 * t, x + room, base + (y1 - y0) + 3.2 * t];
        const said = new Shelf<Box>();
        const rings = new Shelf<Box>();
        const hard = new Shelf<Box>();
        for (const l of walls.lines) l.points.forEach((_, i, p) => i % 2 || ((s) => hard.add(boxOf(s), s))([p[i]!, p[i + 1]!, p[(i + 2) % p.length]!, p[(i + 3) % p.length]!] as Box));
        for (const r of ways) for (const points of [r.first!.points, others.get(r) ?? []]) points.forEach((p, i, l) => i && ((s) => said.add(boxOf(s), s))([l[i - 1]![0] + dx, l[i - 1]![1] + dy, p[0] + dx, p[1] + dy] as Box));
        // 가장 먼 자리의 동그라미들도 글이 비킬 것이다
        for (const r of ways) ((x, y, a) => (rings.add([x - a, y - a, x + a, y + a], [x - a, y - a, x + a, y + a]), said.add([x - a, y - a, x + a, y + a], [x - a, y - a, x + a, y + a]), said.add([x - a, y - a, x + a, y + a], [x - a, y + a, x + a, y - a])))(r.first!.points[0]![0] + dx, r.first!.points[0]![1] + dy, RING * t);
        // 맞는 자리가 없던 글은 먼저 놓아 다시 해 본다. 가장 적게 남은 것을 쓴다
        let best: { art: WayArt[]; bad: number } | null = null;
        for (let turn = 0, order = ways; turn < 4 && best?.bad !== 0; turn++) {
          const set: WayRoom = { said, rings, words: new Shelf<Box>(), leads: new Shelf<Box>(), hard, area };
          // 나가는 데의 이름을 먼저: 화살촉의 곁이어야 어느 문인지 안다
          const tags = gates.map((g) => gateArt([g.at[0] + dx, g.at[1] + dy], exitName(g.gate), t, pen, set, g.gate.id, outward(g.at, ways)));
          const art = order.map((r) => wayArt(r.first!, (p) => [p[0] + dx, p[1] + dy], `${r.room.fact.number || r.room.fact.name} ${this.far(r.first!.long)}`.trim(), t, pen, set, r.room.id, r.alone === undefined ? undefined : { alone: r.alone, other: others.get(r) }));
          const off = new Set(order.filter((_, i) => !art[i]!.fits));
          if (!best || off.size < best.bad) best = { art: [...tags, ...art], bad: off.size };
          order = [...order.filter((r) => off.has(r)), ...order.filter((r) => !off.has(r))];
        }
        for (const { signs } of best?.art ?? []) sheet.signs!.push(...signs);
        // 비킬 데가 없어 벽에 걸친 글은 벽의 선을 비운다
        const over = sheet.signs!.slice(from).flatMap((s) => s.texts.map((w): Box => [w.x - w.width! / 2, w.y - 0.6 * t, w.x + w.width! / 2, w.y + 0.6 * t]));
        walls.lines = cleared(walls.lines, over.filter((b) => hard.some(b, (p) => inBox(p, b))), 1);
      },
    };
  }
  width(pen: Lettering): number {
    return widthFor(this.cells(pen, { w: Infinity, h: Infinity }), pen);
  }
  *lay(pen: Lettering, room: Room): Paced<PlanCut[] | null> {
    yield;
    return layCells(this.cells(pen, room), { id: this.found.rooms[0]!.room.id, layer: 'IfcSpace', notes: this.notes() }, this.k, pen, room);
  }
  /** CSV: 방마다 한 줄 */
  csv(): (string | number | null)[][] {
    const u = uiText;
    const unit = isFoot(this.k) ? 'ft' : this.unit.name;
    const len = (v: number | undefined): number | null => (v === undefined ? null : lengthNumber(v / this.k, this.k, Math.max(0, coordDecimals(this.k) - 1)));
    const head = [u('건물'), u('층'), u('번호'), u('방 이름'), `${u('거리')} (${unit})`, u('나가는 데'), u('나가는 데를 안 법'), `${u('둘째 거리')} (${unit})`, u('둘째 나가는 데'), `${u('함께 가는 거리')} (${unit})`, u('갈라져 나가는 길의 수'), `${u('겹치지 않는 둘째 길')} (${unit})`, `${u('막다른 거리')} (${unit})`, `${u('밖까지')} (${unit})`, `${u('그 가운데 계단')} (${unit})`, u('지나는 계단'), u('밖까지 늘 지나는 데'), u('지나는 방'), `${u('가장 좁은 문')} (${unit})`, u('가장 좁은 문의 번호'), `${u('가장 좁은 데')} (${unit})`, u('지나는 문'), u('지나는 방화구획의 문의 수'), u('지나는 방화구획의 문'), u('비고'), ...(this.set.people ? [u('사람 수')] : [])];
    const names = new Map(this.found.rooms.map((r) => [r.room.id, roomName(r)]));
    return [
      head,
      ...this.order(this.lines).map((l): (string | number | null)[] => {
        const { r } = l;
        const { floor, room: { fact } } = r;
        const door = r.first && thinnest(r.first);
        const plain = floor ? (floor.house && floor.name.startsWith(`${floor.house} · `) ? floor.name.slice(floor.house.length + 3) : floor.name) : '';
        return [floor?.house ?? '', plain, fact.number, fact.name, len(r.first?.long), r.first ? this.gate(r.first.gate) : '', r.first ? u(GATE_YES[r.first.gate.yes!]) : '', len(r.second?.long), r.second ? this.gate(r.second.gate) : '', len(r.alone), r.ways ?? null, len((r.other ?? (r.again ? undefined : r.second))?.long), len(r.dead?.long), len(r.out?.long), len(r.out?.stairs), r.out?.marks.join(' → ') ?? '', r.via ? placeText(r.via) : '', (r.through ?? []).map((x) => names.get(x) ?? '').join(' → '), len(door?.w), door?.mark ?? '', len(r.first?.neck?.w), r.first?.doors.map((d) => d.mark).join(' → ') ?? '', this.crossed(r)?.length ?? null, (this.crossed(r) ?? []).map((d) => d.mark).join(' → '), this.notesOf(l), ...(this.set.people ? [this.people(r) ?? null] : [])];
      }),
    ];
  }
}

/** 글이 비킬 것들: 길의 토막들과 동그라미들(네모의 두 귀를 이은 것), 이미 놓은 글의 네모들과 지시선들, 벽의 토막들, 글이 나가지 않을 데. rings는 방마다의 동그라미를 두른 네모다 */
export interface WayRoom {
  said: Shelf<Box>;
  rings?: Shelf<Box>;
  words: Shelf<Box>;
  leads: Shelf<Box>;
  hard: Shelf<Box>;
  area: Box;
}
/** 길 하나의 그림과, 글이 아무것에도 걸치지 않는 자리에 놓였는지 */
export interface WayArt {
  signs: NonNullable<PlanCut['signs']>;
  fits: boolean;
}
/** 글의 네모에서 가장 가까운 점까지 이만큼(글의 높이에 견줘) 떨어졌으면 지시선으로 잇는다 */
const LEAD = 2;
/** 옆의 글과 띄우는 틈 */
const GAP = 0.6;
/** 파선의 긋는 길이와 비우는 길이 */
const [ON, OFF] = [1.4, 0.9];
/** 꺾은선을 파선으로. 귀에서도 이어 센다 */
function dashes(points: readonly P2[], on: number, off: number): PlanLine[] {
  const out: PlanLine[] = [];
  let [ink, left] = [true, on];
  points.forEach((b, i) => {
    if (!i) return;
    const a = points[i - 1]!;
    const l = gap(a, b);
    for (let s = 0; s < l - 1e-9; ) {
      const e = Math.min(l, s + left);
      if (ink) out.push({ closed: false, points: [s, e].flatMap((v) => [a[0] + ((b[0] - a[0]) * v) / l, a[1] + ((b[1] - a[1]) * v) / l]) });
      left -= e - s;
      if (left <= 1e-9) [ink, left] = [!ink, ink ? off : on];
      s = e;
    }
  });
  return out;
}
/** 꺾은선의 끝에 둘 화살촉 */
function tipOf(points: readonly P2[], s: number): PlanLine {
  const [a, b] = [points.at(-2) ?? points[0]!, points.at(-1)!];
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const [ux, uy] = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
  return { closed: true, points: [b[0], b[1], b[0] - ux * s - uy * s * 0.35, b[1] - uy * s + ux * s * 0.35, b[0] - ux * s + uy * s * 0.35, b[1] - uy * s - ux * s * 0.35] };
}
/** 길 하나의 그림: 꺾은선과 화살촉, 가장 먼 자리의 동그라미와 글. 글이 멀면 동그라미에서 가는 지시선을 잇는다(97차). at은 자리를 그림으로, t는 글의 높이(m). split이면 길이 하나뿐인 데(alone — m)까지만 굵게 긋고, 나머지는 가늘게, 갈라진 뒤의 둘째 길(other)은 가는 파선으로 긋는다(98차) */
export function wayArt(way: Way, at: (p: P2) => P2, text: string, t: number, pen: Lettering, set: WayRoom, id: ExpressId, split?: { alone: number; other?: readonly P2[] | undefined }): WayArt {
  const points = way.points.map(at);
  const [x, y] = points[0]!;
  const r = RING * t;
  const ring: PlanLine = { closed: true, points: Array.from({ length: 12 }, (_, i) => [x + r * Math.cos((i * Math.PI) / 6), y + r * Math.sin((i * Math.PI) / 6)]).flat() };
  const tip = tipOf(points, 0.9 * t);
  const [head, rest] = split ? partedAt(points, split.alone) : [points, []];
  const other = split?.other?.map(at) ?? [];
  const wide = pen.wide(text) * t;
  // 길이 나가는 쪽의 반대쪽부터, 비어 있는 데에. 곁이 다 막혔으면 건물 밖까지 물러난다: 글에 방의 번호가 있고 지시선이 자리를 잇는다
  const next = points[1] ?? points[0]!;
  const { box, line, fits } = seatFor([x, y], Math.atan2(y - next[1], x - next[0]), wide, 1.2 * t, t, r, set);
  const signs: WayArt['signs'] = [
    { id, layer: 'A-EGRS', bold: true, lines: [...(head.length > 1 ? [{ points: head.flat(), closed: false }] : []), ring, tip], texts: [{ text, x: (box[0] + box[2]) / 2, y: (box[1] + box[3]) / 2, height: t, width: wide }] },
    ...(line ? [{ id, layer: 'A-EGRS', lines: [{ points: [...line], closed: false }], texts: [] }] : []),
    ...(rest.length > 1 || other.length > 1 ? [{ id, layer: 'A-EGRS', lines: [...(rest.length > 1 ? [{ points: rest.flat(), closed: false }] : []), ...(other.length > 1 ? [...dashes(other, ON * t, OFF * t), tipOf(other, 0.7 * t)] : [])], texts: [] }] : []),
  ];
  return { signs, fits };
}
/** 나가는 데로 드는 길이 가던 쪽(라디안). 거기 닿는 길이 없으면 위 */
export const outward = (at: P2, rooms: readonly WalkRoom[]): number => rooms.flatMap(({ first, second }) => [first, second]).flatMap((w) => ((p, q) => (w && p && q && gap(p, at) < 0.3 ? [Math.atan2(p[1] - q[1], p[0] - q[0])] : []))(w?.points.at(-1), w?.points.at(-2)))[0] ?? Math.PI / 2;
/** 나가는 데의 이름(99차): 테두리를 두른 글을 그 자리의 곁에. 멀면 지시선을 잇는다 */
export function gateArt(at: P2, text: string, t: number, pen: Lettering, set: WayRoom, id: ExpressId, from = Math.PI / 2): WayArt {
  const wide = pen.wide(text) * t;
  const { box, line, fits } = seatFor(at, from, wide + 0.8 * t, 1.7 * t, t, 0, set);
  const [x0, y0, x1, y1] = box;
  return { signs: [{ id, layer: 'A-EGRS', lines: [{ points: [x0, y0, x1, y0, x1, y1, x0, y1], closed: true }, ...(line ? [{ points: [...line], closed: false }] : [])], texts: [{ text, x: (x0 + x1) / 2, y: (y0 + y1) / 2, height: t, width: wide }] }], fits };
}
/** 자리 (x, y)의 글을 놓을 네모(wide × high)와 지시선: from(라디안) 쪽부터, 아무것에도 걸치지 않는 가까운 데. r은 자리를 두른 동그라미의 반지름 */
function seatFor([x, y]: P2, from: number, wide: number, high: number, t: number, r: number, { said, rings, words, leads, hard, area }: WayRoom): { box: Box; line: Box | null; fits: boolean } {
  const seats = [0.6, 1.4, 2.4, 3.6, 5, 6.5, 8, 10].flatMap((far) => [0, 1, -1, 2, -2, 3, -3, 4, ...(far > LEAD ? [0.5, -0.5, 1.5, -1.5, 2.5, -2.5, 3.5, -3.5] : [])].map((n): Box => {
    const [c, d] = [Math.cos(from + (n * Math.PI) / 4), Math.sin(from + (n * Math.PI) / 4)];
    const [cx, cy] = [x + c * (wide / 2 + far * t) , y + d * (high / 2 + far * t)];
    return [cx - wide / 2, cy - high / 2, cx + wide / 2, cy + high / 2];
  }));
  /** 동그라미에서 글의 네모까지의 지시선. 가까우면 없다 */
  const lead = (o: Box): Box | null => {
    const [px, py] = [Math.min(o[2], Math.max(o[0], x)), Math.min(o[3], Math.max(o[1], y))];
    const far = Math.hypot(px - x, py - y);
    return far <= LEAD * t ? null : [x + ((px - x) / far) * r, y + ((py - y) / far) * r, px, py];
  };
  const kept = seats.filter((o) => o[0] >= area[0] && o[1] >= area[1] && o[2] <= area[2] && o[3] <= area[3]);
  const open = (o: Box): boolean => !said.some(o, (p) => inBox(p, o)) && !leads.some(o, (p) => inBox(p, o)) && !words.some(o, (w) => w[0] < o[2] && w[2] > o[0] && w[1] < o[3] && w[3] > o[1]);
  const loose = (o: Box): boolean => !words.some([o[0] - GAP * t, o[1], o[2] + GAP * t, o[3]], (w) => w[0] < o[2] + GAP * t && w[2] > o[0] - GAP * t && w[1] < o[3] && w[3] > o[1]);
  const plain = (o: Box): boolean => ((s) => !s || !words.some(boxOf(s), (w) => inBox(s, w)))(lead(o));
  /** 글의 네모에서 점까지 */
  const away = (o: Box, cx: number, cy: number): number => Math.hypot(Math.max(o[0] - cx, 0, cx - o[2]), Math.max(o[1] - cy, 0, cy - o[3]));
  // 다른 방의 자리에 더 가까운 글은 그 방의 것으로 읽힌다. 지시선이 있으면 그것이 다른 자리를 지나지 않아야 한다(98차)
  const sure = (o: Box): boolean => {
    const s = lead(o);
    const own = away(o, x, y);
    const near: Box = s ? boxOf(s) : [o[0] - own, o[1] - own, o[2] + own, o[3] + own];
    return !rings?.some(near, (b) => ((cx, cy) => Math.hypot(cx - x, cy - y) > 1e-6 && (s ? inBox(s, b) : away(o, cx, cy) < own))((b[0] + b[2]) / 2, (b[1] + b[3]) / 2));
  };
  const free = (o: Box): boolean => open(o) && !hard.some(o, (p) => inBox(p, o));
  const best = kept.find((o) => free(o) && loose(o) && plain(o) && sure(o));
  const box = best ?? kept.find((o) => free(o) && sure(o)) ?? kept.find((o) => free(o) && loose(o)) ?? kept.find(free) ?? kept.find((o) => open(o) && loose(o)) ?? kept.find(open) ?? kept[0] ?? seats[0]!;
  words.add(box, box);
  const line = lead(box);
  if (line) leads.add(boxOf(line), line);
  return { box, line, fits: !!best };
}
