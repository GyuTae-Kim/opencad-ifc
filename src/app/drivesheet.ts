/**
 * 차가 들어가 도는 길의 표와 그림(135차, 순수 — DOM 없음): 길마다의 결과, 걸리거나 가까운 데마다의 값, 넣은 차의 크기, 길마다의 평면과 길을 따라 편 단면. 셈하는 것은 drivejobs.ts, 넣은 값은 drivebook.ts, 칸은 kindcell.ts와 thermsheet.ts tableCells
 *
 * - 길의 번호는 적은 차례로 C1, 걸리거나 가까운 데의 번호는 길의 차례로 P1이다. 거리는 모자라는 쪽으로 적는다(들어간 깊이는 올리고 남는 거리는 내린다)
 * - 평면: 쓸고 간 자리는 칠하고, 앞바퀴 축의 가운데가 가는 선은 굵게, 뒷바퀴 축의 가운데가 가는 선은 파선, 처음과 끝과 걸리는 데의 차는 네모. 둘레의 것은 차의 높이 안에서 자른 둘레다
 * - 단면: 가로는 앞바퀴 축이 길을 따라간 거리, 세로는 높이다. 바닥과, 차의 폭 안에서 그 위에 있는 가장 낮은 것과, 차의 지붕
 */
import type { LineSet3d } from 'opencad-viewer3d';
import type { ExpressId, ModelIndexData } from '../contracts';
import { bodyAt } from './areajobs';
import { regionSegs } from './areagauge';
import { DIM } from './chains';
import { plaque } from './climbmarks';
import { DRIVE_MUST, type DriveLack, type DriveNumber, type DriveOdd } from './drivebook';
import type { DrivePart, DriveSpot, P3 } from './drivegauge';
import { type DriveRow, type DrivesFound, type DriveState, type DriveWhy, worstOf } from './drivejobs';
import { cornersOf, type P2, type Pose } from './drivepath';
import { coordDecimals } from './dxf';
import { isFoot, sayer, type Say } from './footinch';
import { fmtCount, fmtNum } from './format';
import { layCells, type Room, widthFor, type Cell } from './joinerysheet';
import { kindCell, type KindCell } from './kindcell';
import { loopsIn, type Segs } from './planarea';
import { fileOf, type Paced, type PlanCut } from './plancut';
import { clipped, PlanTags } from './plantags';
import { type PourUnit, pourUnit } from './pourbook';
import type { Lettering } from './roomtext';
import { uiText } from './screen';
import { type Box, boxOf } from './shelf';
import { tableCells, type Table } from './thermsheet';

const LAYER = 'IfcSlab';
type Sign = NonNullable<PlanCut['signs']>[number];
type Lines = Sign['lines'];
export const STATE_WORDS: Readonly<Record<DriveState, string>> = { hit: '무엇에 닿음', mirror: '거울이 닿을 수 있음', turn: '그만큼 꺾지 못함', tight: '넣은 틈이 모자람', unknown: '모름', ok: '지나감' };
export const DRIVE_WHY: Readonly<Record<DriveWhy, string>> = {
  storey: '적은 층을 찾지 못함', few: '서로 다른 점이 둘이 안 됨', back: '되돌아가는 점이 있음(뒤로 가는 길은 셈하지 않음)', start: '첫 점 밑에 바닥이 없음', floor: '바닥이 그려지지 않은 데를 지남', door: '문을 지나는데 문에서 뺄 값이 비었음',
  blind: '이 층에 형상이 없는 벽이나 기둥이 있음', rough: '곁에 형상을 끝까지 만들지 못한 것이 있음', low: '밟거나 넘어야 하는 낮은 것이 있음(넘을 수 있는지는 보지 않음)', belly: '바닥의 기울기가 바뀌는데 차의 바닥의 높이가 비어 배가 닿는지 모름', stuck: '앞바퀴를 직각 가까이 꺾어야 해 거기서 그침',
};
export const DRIVE_WORDS: Readonly<Record<DriveNumber, string>> = {
  long: '차의 길이', wide: '차의 폭(거울을 뺀 것)', mirror: '거울까지의 폭', high: '차의 높이', base: '축간 거리', front: '앞바퀴 축에서 앞 끝까지', steer: '앞바퀴가 꺾이는 각(두 바퀴의 가운데)', round: '가장 작은 회전 반지름(바깥 앞바퀴)', track: '좌우 바퀴 사이',
  belly: '차의 바닥의 높이', arc: '꺾는 데를 도는 반지름', side: '옆으로 둘 틈', over: '위로 둘 틈', jamb: '문의 한쪽에서 뺄 폭', lintel: '문의 높이에서 뺄 값',
};
export const LACK_WORDS: Readonly<Record<DriveLack, string>> = { ...DRIVE_WORDS, turn: '앞바퀴가 꺾이는 각이나 가장 작은 회전 반지름', routes: '지나갈 점들' };
export const ODD_WORDS: Readonly<Record<DriveOdd, string>> = {
  mirror: '거울까지의 폭이 차의 폭보다 좁습니다.', front: '축간 거리와 앞으로 나온 길이를 더한 것이 차의 길이보다 깁니다.', track: '좌우 바퀴 사이가 차의 폭보다 넓습니다.', round: '회전 반지름이 축간 거리보다 짧아 그런 차는 없습니다.', belly: '차의 바닥의 높이가 차의 높이보다 높습니다.',
};
const KINDS: Readonly<Record<DriveSpot['kind'] | 'turn' | 'step', string>> = { side: '차의 옆', head: '차의 지붕', belly: '차의 밑', low: '낮은 것', turn: '꺾는 각', step: '바닥의 턱' };
const PARTS: Readonly<Record<DrivePart, string>> = { fl: '앞 왼쪽 귀', fr: '앞 오른쪽 귀', bl: '뒤 왼쪽 귀', br: '뒤 오른쪽 귀', left: '왼쪽 옆', right: '오른쪽 옆', front: '차의 앞', back: '차의 뒤' };

/** 번호를 매긴 데 하나 */
export interface DriveMark {
  no: string;
  row: number;
  kind: keyof typeof KINDS;
  /** 남는 거리(음수면 들어감)나 낮은 것의 높이(m), 꺾는 각(rad) */
  has: number;
  need?: number;
  body?: number;
  id?: ExpressId;
  part?: DrivePart;
  s: number;
  at: P3;
  bad: boolean;
}
export interface DriveLineOut extends DriveRow {
  no: string;
  marks: DriveMark[];
}
/** 선을 끊어 그은 것 */
function dashes(p: readonly number[], on: number): Lines {
  const out: Lines = [];
  let left = on;
  let pen = true;
  for (let i = 0; i + 3 < p.length; i += 2) {
    const [ax, ay, bx, by] = [p[i]!, p[i + 1]!, p[i + 2]!, p[i + 3]!];
    const l = Math.hypot(bx - ax, by - ay);
    for (let s = 0; s < l - 1e-12; ) {
      const to = Math.min(l, s + left);
      if (pen) out.push({ points: [ax + ((bx - ax) * s) / l, ay + ((by - ay) * s) / l, ax + ((bx - ax) * to) / l, ay + ((by - ay) * to) / l], closed: false });
      left -= to - s;
      s = to;
      if (left <= 1e-12) [pen, left] = [!pen, on];
    }
  }
  return out;
}
const deg = (v: number): string => `${fmtNum(Number(((Math.abs(v) * 180) / Math.PI).toFixed(1)))}°`;

export class DriveBoard {
  readonly lines: DriveLineOut[];
  readonly counts: Record<DriveState, number>;
  /** 좌표와 길이는 m(피트), 틈은 모형의 작은 단위 */
  readonly unit: PourUnit;
  readonly say: Say;
  private readonly k: number;
  private readonly small: { name: string; m: number };
  constructor(readonly found: DrivesFound, length: ModelIndexData['lengthUnit']) {
    this.k = length.toMetre > 0 && Number.isFinite(length.toMetre) ? length.toMetre : 1;
    this.unit = pourUnit(this.k);
    this.small = this.unit.m === 1 ? { name: 'mm', m: 1e-3 } : { name: 'in', m: 0.0254 };
    const words = sayer(this.small.m, this.small.m === 1e-3 ? 0 : 2);
    this.say = (row, total) => words(row.map((v) => v / this.small.m), total === undefined ? total : total / this.small.m);
    let nth = 0;
    const { set, car } = found;
    this.lines = (found.rows ?? []).map((r, i): DriveLineOut => {
      const put = (m: Omit<DriveMark, 'no' | 'row'>): DriveMark => ({ ...m, no: `P${++nth}`, row: i });
      const list = r.swept ? [...r.swept.spots] : [];
      // 모자란 데가 없으면 가장 가까운 것과 가장 낮은 것을 하나씩 적는다
      for (const [kind, one] of [['side', r.swept?.near], ['head', r.swept?.low]] as const) if (one && !list.some((s) => s.kind === kind)) list.push(one);
      const seat = (s: number): P3 => ((p) => [...p.front, r.swept?.seat(s).front ?? 0])(r.drive!.pose(s));
      return { ...r, no: `C${i + 1}`, marks: [
        ...list.map((s) => put({ kind: s.kind, has: s.gap, id: s.id, s: s.s, at: s.at, bad: s.kind === 'low' || s.gap < 0, ...(s.kind === 'side' ? { need: set.side! } : s.kind === 'head' ? { need: set.over! } : {}), ...(s.body === undefined ? {} : { body: s.body }), ...(s.part ? { part: s.part } : {}) })),
        ...r.far.map((f) => put({ kind: 'turn', has: f.steer, need: car!.most, s: f.at, at: seat(f.at), bad: true })),
        ...(r.swept?.steps ?? []).map((s) => put({ kind: 'step', has: s.by, s: s.s, at: s.at, bad: true })),
      ] };
    });
    const count = (state: DriveState): number => this.lines.filter((l) => l.state === state).length;
    this.counts = { hit: count('hit'), mirror: count('mirror'), turn: count('turn'), tight: count('tight'), unknown: count('unknown'), ok: count('ok') };
  }
  /** 틈: 남는 것은 내리고 들어간 것은 올린다 */
  gap(v: number): string {
    return this.say([(Math.floor(v / this.small.m / this.fine + 1e-3) * this.fine) * this.small.m])[0]!.replace(/^[-\u2212]/, '');
  }
  private get fine(): number {
    return this.small.m === 1e-3 ? 1 : 0.01;
  }
  /** 단위를 붙인 틈(피트-인치의 글에는 단위가 들어 있다) */
  long(v: number): string {
    return isFoot(this.small.m) || this.small.m !== 1e-3 ? `${this.gap(v)} ${this.small.name}` : `${this.gap(v)} ${this.small.name}`;
  }
  /** 자리와 길이(m나 피트) */
  far(v: number): string {
    return fmtNum(Number((v / this.unit.m).toFixed(2)));
  }
  name(id: ExpressId | undefined): string {
    if (id === undefined) return '';
    const { around, wheel } = this.found.site;
    const door = wheel.doors.find((d) => d.id === id);
    return (door ? [uiText('문'), door.mark, door.name].filter(Boolean).join(' ') : around.whom(id).name || around.whom(id).cls) || `#${id}`;
  }
  /** 「120 mm 들어감」 「85 mm 남음」 */
  left(m: DriveMark): string {
    if (m.kind === 'turn') return `${deg(m.has)} / ${deg(m.need!)}`;
    if (m.kind === 'low' || m.kind === 'step') return `${uiText('높이')} ${this.long(Math.abs(m.has))}`;
    return `${this.long(m.has)} ${uiText(m.has < 0 ? '들어감' : '남음')}`;
  }
  /** 데 하나를 글로 */
  told(m: DriveMark): string {
    return [uiText(KINDS[m.kind]), this.name(m.id), m.part ? uiText(PARTS[m.part]) : '', this.left(m), ...(m.kind === 'side' && m.body !== undefined && m.body !== m.has ? [`${uiText('거울을 뺀 몸까지')} ${this.left({ ...m, has: m.body })}`] : []), `${uiText('첫 점에서')} ${this.far(m.s)} ${this.unit.long}`].filter(Boolean).join(' · ');
  }
  why(l: DriveLineOut): string {
    const u = uiText;
    return [
      ...l.why.map((w) => (w === 'back' ? `${u(DRIVE_WHY.back)}: ${u(`${fmtCount(l.point!)}째 점`)}` : w === 'floor' ? `${u(DRIVE_WHY.floor)}: ${this.far(l.swept!.lost)} ${this.unit.long}` : w === 'door' ? `${u(DRIVE_WHY.door)}: ${[...new Set(l.swept!.gates)].map((id) => this.name(id)).join(', ')}` : u(DRIVE_WHY[w]))),
      ...(l.short.length ? [`${u('두 점 사이가 짧아 더 작게 돈 데:')} ${l.short.map((b) => `${u(`${fmtCount(b.point + 1)}째 점`)} ${this.far(b.has)} / ${this.far(b.want)} ${this.unit.long}`).join(', ')}`] : []),
      ...(l.askew !== undefined && Math.abs(l.askew) > 0.0087 ? [`${u('끝에서 차가 길의 쪽에서 비껴 섬:')} ${deg(l.askew)}`] : []),
    ].join(' · ');
  }
  line(l: DriveLineOut): string {
    const first = l.marks[0];
    return [...(l.drive ? [`${uiText('길의 길이')} ${this.far(l.drive.long)} ${this.unit.long}`] : []), ...(first ? [`${first.no} ${this.told(first)}`] : l.drive ? [uiText('가까이에 걸리는 것이 없음')] : []), this.why(l)].filter(Boolean).join(' · ');
  }

  notes(): string[] {
    const u = uiText;
    const { site, set, skipped } = this.found;
    return [
      u('앞바퀴 축의 가운데가 넣은 점들을 잇는 길을 그대로 따라가고 뒷바퀴는 끌려오는 것으로 보았습니다. 처음에는 길을 따라 곧게 서 있고, 앞으로만 갑니다. 실제 운전이 그 길대로인지는 말하지 않습니다.'),
      u('옆의 거리는 온 길이를 거울까지의 폭으로 보아 잰 것입니다. 거울이 어디에 달렸는지 모르기 때문이고, 넣은 틈보다 가까우면 거울을 뺀 몸까지의 거리도 적었습니다. 남는 거리는 내리고 들어간 깊이는 올려 적었습니다. 1.5 m보다 멀리 있는 것은 적지 않았습니다.'),
      u('바닥판과 경사로와 기초와 땅의 윗면은 밟는 면으로 보고, 그 밖에 그려진 것은 숨긴 것까지 모두 걸리는 것으로 보았습니다. 문은 연 것으로 보고 개구부의 양옆과 위에 넣은 값만큼을 남겼습니다.'),
      ...(set.belly === undefined ? [u('차의 바닥의 높이를 넣지 않아 경사로의 꺾이는 데에서 배가 닿는지 보지 않았고, 바닥에서 2 cm보다 높이 솟은 것은 모두 걸리는 것으로 보았습니다.')] : [u('배는 차의 밑을 온 길이에서 넣은 바닥의 높이로 평평하게 보았습니다. 그보다 낮은 것은 밟거나 넘는 것으로 적었습니다.')]),
      ...(set.jamb === undefined || set.lintel === undefined ? [u('문에서 뺄 값이 비어, 문을 지나는 길은 괜찮다고 하지 않았습니다.')] : []),
      ...(skipped ? [`${u('없는 것으로 본 것:')} ${set.skip} (${fmtCount(skipped)})`] : []),
      u('뒤로 대는 것, 주차 칸마다 한 번에 서는지, 법에 맞는지, 바닥이 견디는지는 보지 않았습니다. 핸들을 돌리는 데 드는 거리와 바퀴의 미끄러짐도 보지 않았습니다.'),
      ...(site.mute.length ? [`${u('해석 기능이 멈춰 넣지 못한 겹친 파일:')} ${site.mute.join(' · ')}`] : []),
    ];
  }
  /** 두 판을 견줄 때: 길마다의 결과와 가장 급한 데 */
  totals(): { key: string; name: string; text: string }[] {
    return this.lines.map((l) => ({ key: l.line.name, name: l.line.name, text: [uiText(STATE_WORDS[l.state]), ...l.marks.filter((m) => m.bad || (m.need !== undefined && m.has < m.need - 1e-3)).map((m) => `${uiText(KINDS[m.kind])} ${this.name(m.id)} ${this.left(m)}`.replace(/ {2,}/g, ' '))].join(' · ') }));
  }
  /** 넣은 차의 값들. 칸의 셈(136차)도 이 표를 쓴다 */
  given(): Table {
    const u = uiText;
    const { set } = this.found;
    return {
      mark: u('넣은 값'), count: '', heads: [u('무엇'), u('넣은 값')],
      rows: ([...DRIVE_MUST, 'steer', 'round', 'track', 'belly', 'arc', 'jamb', 'lintel'] as const).flatMap((k) => (set[k] === undefined ? (k === 'belly' || k === 'jamb' || k === 'lintel' ? [[u(DRIVE_WORDS[k]), u('비워 둠')]] : []) : [[u(DRIVE_WORDS[k]), k === 'steer' ? `${fmtNum(set[k]!)}°` : `${this.say([set[k]!])[0]!} ${this.small.name}`]])),
    };
  }
  tables(): Table[] {
    const u = uiText;
    const long = ` (${this.unit.long})`;
    const marks = this.lines.flatMap((l) => l.marks.map((m) => ({ l, m })));
    const { shift } = this.found.site;
    return [
      {
        mark: u('길마다의 결과'), count: u(`모두 ${fmtCount(this.lines.length)}개`),
        heads: [u('번호'), u('길'), u('지나는 층'), u('결과'), u('길의 길이') + long, u('가장 크게 꺾는 각'), u('옆으로 가장 가까운 것'), u('위로 가장 낮은 것'), u('비고')],
        rows: this.lines.map((l) => {
          const of = (kind: DriveMark['kind']): string => ((m) => (m ? `${m.no} ${this.name(m.id)} ${this.left(m)}` : l.swept ? u('가까이에 없음') : ''))(l.marks.find((m) => m.kind === kind));
          return [l.no, l.line.name, l.floors.map((f) => f.name).join(', ') || (l.floor?.name ?? l.line.floor), u(STATE_WORDS[l.state]), l.drive ? this.far(l.drive.long) : '', l.widest ? deg(l.widest.steer) : '', of('side'), of('head'), this.why(l)];
        }),
      },
      ...(marks.length ? [{
        mark: u('걸리거나 가까운 데'), count: u(`모두 ${fmtCount(marks.length)}개`),
        heads: [u('번호'), u('길'), u('무엇'), u('부재'), u('차의 어디'), u('남거나 들어감'), u('둘 틈'), u('첫 점에서') + long, `X${long}`, `Y${long}`],
        rows: marks.map(({ l, m }) => [m.no, l.no, u(KINDS[m.kind]), this.name(m.id), m.part ? u(PARTS[m.part]) : '', [this.left(m), ...(m.kind === 'side' && m.body !== undefined && m.body !== m.has ? [`${u('거울을 뺀 몸까지')} ${this.left({ ...m, has: m.body })}`] : [])].join(' · '), m.need === undefined || m.kind === 'turn' ? '' : `${this.say([m.need])[0]!} ${this.small.name}`, this.far(m.s), this.far(m.at[0] + shift[0]), this.far(m.at[1] + shift[1])]),
      }] : []),
      this.given(),
    ];
  }
  private get id(): ExpressId {
    return this.lines.flatMap((l) => l.marks.flatMap((m) => m.id ?? []))[0] ?? this.found.site.around.things[0]?.id ?? 0;
  }
  private cells(pen: Lettering, room: Room): Cell[] {
    const { id } = this;
    const [first, ...rest] = this.tables().map((x) => tableCells([x], { id, layer: LAYER }, pen, room));
    const cell = (l: DriveLineOut, what: string, art: KindCell['art']): Cell => kindCell({ id, layer: LAYER, plate: (...at) => plaque(...at), heads: [], lines: [], rows: [], mark: `${l.no} ${l.line.name}`, count: uiText(what), art }, pen);
    const arts = this.lines.flatMap((l) => (l.swept && l.drive ? [cell(l, '쓸고 가는 자리', this.plan(l, pen)), cell(l, '길을 따라 편 단면', this.section(l, pen))] : []));
    return [...first!, ...arts, ...rest.flat()];
  }
  /** 네모로 그릴 차: 처음과 끝, 걸리거나 가까운 데 */
  private cars(l: DriveLineOut): Pose[] {
    const all = [0, l.drive!.long, ...l.marks.filter((m) => m.kind !== 'step').slice(0, 6).map((m) => m.s)].sort((a, b) => a - b);
    return all.filter((s, i) => !i || s - all[i - 1]! > 0.3).map((s) => l.drive!.pose(s));
  }
  corners(p: Pose): [P2, P2, P2, P2] {
    const { long, base, front, mirror } = this.found.car!;
    return cornersOf(p, long - base - front, base + front, mirror / 2);
  }
  /** 길의 둘레에 선 것들: 차의 높이 안에서 자른 둘레 */
  near(l: DriveLineOut, [x0, y0, x1, y1]: Box): { segs: Segs; id: ExpressId }[] {
    const { around } = this.found.site;
    const { high } = this.found.car!;
    const line = l.swept!.line;
    const zs = line.map((p) => p.z);
    const [low, top] = [zs.reduce((m, z) => Math.min(m, z), Infinity), zs.reduce((m, z) => Math.max(m, z), -Infinity)];
    const out: { segs: Segs; id: ExpressId }[] = [];
    for (const t of around.at([x0, y0, low, x1, y1, top + high])) {
      if (t.role === 'floor') continue;
      // 가장 가까운 자리의 바닥에서
      const [cx, cy] = [(t.box[0]! + t.box[3]!) / 2, (t.box[1]! + t.box[4]!) / 2];
      let [best, z] = [Infinity, low];
      for (const p of line) ((q) => ((d) => d < best && ([best, z] = [d, p.z]))(Math.hypot(q.front[0] - cx, q.front[1] - cy)))(l.drive!.pose(p.s));
      if (t.box[5]! < z + 0.02 || t.box[2]! > z + high) continue;
      const at = Math.min(t.box[5]! - 1e-3, Math.max(t.box[2]! + 1e-3, z + Math.min(1, high / 2)));
      const segs: Segs = [];
      for (const r of bodyAt(t.el, at).regions) regionSegs(r, segs);
      if (segs.length) out.push({ segs, id: t.id });
    }
    return out;
  }
  private plan(l: DriveLineOut, pen: Lettering): KindCell['art'] {
    const t = DIM * pen.size;
    const { drive, swept } = l as DriveLineOut & Required<Pick<DriveLineOut, 'drive' | 'swept'>>;
    const own = boxOf([...swept.area, ...l.marks.flatMap((m) => [m.at[0], m.at[1]])]);
    const pad = Math.max(4 * t, 1);
    const [x0, y0, x1, y1] = [own[0] - pad, own[1] - pad, own[2] + pad, own[3] + pad];
    const around = this.near(l, [x0, y0, x1, y1]);
    const legend = [['쓸고 가는 자리(거울까지)', 'fill'], ['앞바퀴 축의 가운데가 가는 길', 'bold'], ['뒷바퀴 축의 가운데가 가는 길', 'dash'], ['처음과 끝과 걸리거나 가까운 데의 차', 'thin']] as const;
    const said = legend.map(([text, kind]) => [uiText(text), kind] as const);
    const { id } = this;
    return {
      wide: Math.max(x1 - x0, (3.6 + said.reduce((m, [s]) => Math.max(m, pen.wide(s)), 0)) * t), high: y1 - y0, below: (1.7 * said.length + 0.4) * t, over: 0,
      draw: (sheet, x, base, room): void => {
        const [dx, dy] = [x + (room - (x1 - x0)) / 2 - x0, base - y0];
        const frame: Box = [x0 + dx, y0 + dy, x1 + dx, y1 + dy];
        const go = ([p, q]: readonly number[]): [number, number] => [p! + dx, q! + dy];
        const thin: Sign = { id, layer: LAYER, lines: [], texts: [] };
        const bold: Sign = { id, layer: LAYER, lines: [], texts: [], bold: true };
        const mat = said[0]![0];
        const fill = (loops: number[][]): void => void (sheet.fills ??= []).push({ id, layer: LAYER, regions: [loops], mat, look: { tone: 0.9, color: 150, strokes: [] } });
        const loops = loopsIn(swept.area).map((p) => p.map((v, i) => v + (i % 2 ? dy : dx)));
        if (loops.length) fill(loops);
        for (const p of loops) thin.lines.push({ points: p, closed: true });
        for (const o of around) sheet.signs!.push({ id: o.id, layer: 'IfcWall', lines: loopsIn(o.segs).flatMap((p) => clipped(p, dx, dy, frame)), texts: [] });
        const path = (of: (p: Pose) => P2): number[] => Array.from({ length: Math.max(2, Math.ceil(drive.long / 0.1) + 1) }, (_, i, ) => go(of(drive.pose(i * 0.1)))).flat();
        const front = path((p) => p.front);
        bold.lines.push({ points: front, closed: false });
        thin.lines.push(...dashes(path((p) => p.rear), 0.6 * t));
        // 가는 쪽의 화살촉
        const end = drive.pose(drive.long);
        const [ex, ey] = go(end.front);
        const way = end.turn + end.steer;
        const head = (a: number): number[] => [ex - Math.cos(way + a) * 1.6 * t, ey - Math.sin(way + a) * 1.6 * t];
        bold.lines.push({ points: [...head(0.45), ex, ey, ...head(-0.45)], closed: false });
        for (const p of this.cars(l)) thin.lines.push({ points: this.corners(p).flatMap(go), closed: true });
        const tags = new PlanTags(thin, frame, pen, t);
        const near = (at: readonly [number, number]): [number, number][] => [1.8, 3, 4.4, 6, 8].flatMap((r) => Array.from({ length: 12 }, (_, k): [number, number] => [at[0] + Math.cos((k * Math.PI) / 6 + 0.4) * r * t, at[1] + Math.sin((k * Math.PI) / 6 + 0.4) * r * t]));
        for (const m of l.marks) {
          const at = go(m.at);
          const k = 0.5 * t;
          (m.bad ? bold : thin).lines.push({ points: [at[0] - k, at[1] - k, at[0] + k, at[1] + k], closed: false }, { points: [at[0] - k, at[1] + k, at[0] + k, at[1] - k], closed: false });
          tags.block([at[0] - k, at[1] - k, at[0] + k, at[1] + k]);
        }
        for (const m of l.marks) ((at) => tags.put(m.no, at, near(at), true))(go(m.at));
        ((at) => tags.put(l.no, at, near(at), true))(go(drive.pose(0).front));
        said.forEach(([text, kind], i) => {
          const y = base - (1.1 + 1.7 * i) * t;
          const line = [x, y, x + 2.4 * t, y];
          const box = [x, y - 0.6 * t, x + 2.4 * t, y - 0.6 * t, x + 2.4 * t, y + 0.6 * t, x, y + 0.6 * t];
          if (kind === 'fill') fill([box]);
          if (kind === 'fill' || kind === 'thin') thin.lines.push({ points: box, closed: true });
          else if (kind === 'bold') bold.lines.push({ points: line, closed: false });
          else thin.lines.push(...dashes(line, 0.6 * t));
          thin.texts.push({ text, x: x + 3.2 * t + (pen.wide(text) * t) / 2, y, height: t, width: pen.wide(text) * t, left: true });
        });
        sheet.signs!.push(thin, bold);
      },
    };
  }
  /** 길을 따라 편 단면 */
  private section(l: DriveLineOut, pen: Lettering): KindCell['art'] {
    const t = DIM * pen.size;
    const { drive, swept } = l as DriveLineOut & Required<Pick<DriveLineOut, 'drive' | 'swept'>>;
    const { high, base, front, long } = this.found.car!;
    const { line } = swept;
    const [low, top] = [line.reduce((m, p) => Math.min(m, p.z), Infinity), line.reduce((m, p) => Math.max(m, p.z), -Infinity)];
    const ceiling = Math.min(top + high + 1.5, line.reduce((m, p) => (Number.isNaN(p.sky) ? m : Math.max(m, p.sky)), top + high) + 0.3);
    const back = long - front;
    const [z0, z1] = [low - 0.4, ceiling + 1.6 * t];
    const legend = [['바닥', 'bold'], ['차의 폭 안에서 위에 있는 가장 낮은 것', 'bold'], ['차의 지붕이 지나는 높이', 'dash']] as const;
    const said = [...legend.map(([text, kind]) => [uiText(text), kind] as const)];
    const { id } = this;
    return {
      wide: Math.max(drive.long + back + front + 2 * t, (3.6 + said.reduce((m, [s]) => Math.max(m, pen.wide(s)), 0)) * t), high: z1 - z0, below: (1.7 * said.length + 0.4) * t, over: 0,
      draw: (sheet, x, bottom): void => {
        const go = (s: number, z: number): [number, number] => [x + back + s, bottom + z - z0];
        const thin: Sign = { id, layer: LAYER, lines: [], texts: [] };
        const bold: Sign = { id, layer: LAYER, lines: [{ points: line.flatMap((p) => go(p.s, p.z)), closed: false }], texts: [], bold: true };
        // 위의 것은 없는 데에서 끊는다
        let run: number[] = [];
        const flush = (): void => {
          if (run.length > 2) bold.lines.push({ points: run, closed: false });
          run = [];
        };
        line.forEach((p, i) => {
          if (Number.isNaN(p.sky) || p.sky > ceiling) return flush();
          const half = drive.long / line.length / 2;
          const was = line[i - 1];
          if (run.length && was && Math.abs(was.sky - p.sky) > 0.05) run.push(...go(p.s - half, was.sky), ...go(p.s - half, p.sky));
          else if (!run.length) run.push(...go(p.s - half, p.sky));
          run.push(...go(p.s + half, p.sky));
        });
        flush();
        thin.lines.push(...dashes(line.flatMap((p) => go(p.s, p.z + high)), 0.6 * t));
        // 차의 옆모습: 처음과, 위나 배가 걸리거나 가장 가까운 데
        const at = [0, ...l.marks.filter((m) => m.kind === 'head' || m.kind === 'belly').slice(0, 3).map((m) => m.s)];
        for (const s of at.filter((v, i) => !i || v > 0.5)) {
          const z = swept.seat(s);
          const lean = (z.front - z.rear) / base;
          const on = (u: number, h: number): [number, number] => go(s + u, z.front + lean * u + h);
          const lift = Math.min(0.2, this.found.set.belly ?? 0.2);
          thin.lines.push({ points: [...on(0 - back, lift), ...on(front, lift), ...on(front, high * 0.55), ...on(front - 0.25 * long, high * 0.62), ...on(front - 0.35 * long, high), ...on(0 - back + 0.1 * long, high), ...on(0 - back, high * 0.62)], closed: true });
          for (const u of [0, 0 - base]) thin.lines.push({ points: Array.from({ length: 16 }, (_, i) => on(u + 0.3 * Math.cos((i * Math.PI) / 8), 0.3 + 0.3 * Math.sin((i * Math.PI) / 8))).flat(), closed: true });
        }
        const tags = new PlanTags(thin, [x, bottom, x + back + drive.long + front + 2 * t, bottom + z1 - z0], pen, t);
        for (const m of l.marks) if (m.kind !== 'side') {
          // 걸린 데는 앞바퀴 축보다 앞이나 뒤에 있다
          const { front: f, turn } = drive.pose(m.s);
          const ahead = (m.at[0] - f[0]) * Math.cos(turn) + (m.at[1] - f[1]) * Math.sin(turn);
          const p = go(m.s + ahead, m.at[2]);
          bold.lines.push({ points: [p[0] - 0.5 * t, p[1] - 0.5 * t, p[0] + 0.5 * t, p[1] + 0.5 * t], closed: false }, { points: [p[0] - 0.5 * t, p[1] + 0.5 * t, p[0] + 0.5 * t, p[1] - 0.5 * t], closed: false });
          tags.put(m.no, p, [1.6, 2.8, -1.6, -2.8, 4].flatMap((r): [number, number][] => [[p[0], p[1] + r * t], [p[0] + 2 * t, p[1] + r * t], [p[0] - 2 * t, p[1] + r * t]]), true);
        }
        said.forEach(([text, kind], i) => {
          const y = bottom - (1.1 + 1.7 * i) * t;
          const own = [x, y, x + 2.4 * t, y];
          if (kind === 'bold') bold.lines.push({ points: own, closed: false });
          else thin.lines.push(...dashes(own, 0.6 * t));
          thin.texts.push({ text, x: x + 3.2 * t + (pen.wide(text) * t) / 2, y, height: t, width: pen.wide(text) * t, left: true });
        });
        sheet.signs!.push(thin, bold);
      },
    };
  }
  width(pen: Lettering): number {
    return widthFor(this.cells(pen, { w: Infinity, h: Infinity }), pen);
  }
  *lay(pen: Lettering, room: Room): Paced<PlanCut[] | null> {
    yield;
    return layCells(this.cells(pen, room), { id: this.id, layer: LAYER, notes: this.notes() }, this.k, pen, room);
  }
  /** CSV: 길마다 한 줄, 걸리거나 가까운 데마다 한 줄, 넣은 값마다 한 줄 */
  csv(): (string | number | null)[][] {
    const u = uiText;
    const { shift } = this.found.site;
    const { unit, small } = this;
    const digits = Math.max(3, coordDecimals(unit.m));
    const len = (v: number | undefined): number | null => (v === undefined ? null : Number((v / unit.m).toFixed(digits)));
    const near = (v: number | undefined): number | null => (v === undefined ? null : Number((v / small.m).toFixed(small.m === 1e-3 ? 1 : 2)));
    const turn = (v: number | undefined): number | null => (v === undefined ? null : Number(((Math.abs(v) * 180) / Math.PI).toFixed(2)));
    const [m, s] = [` (${unit.long})`, ` (${small.name})`];
    const heads = [u('구분'), u('번호'), u('길'), u('층'), u('결과'), u('무엇'), u('부재'), u('차의 어디'), u('남는 거리(음수면 들어감)') + s, u('거울을 뺀 몸까지') + s, u('둘 틈') + s, u('낮은 것의 높이') + s, `${u('꺾는 각')} (°)`, `${u('꺾을 수 있는 각')} (°)`, u('첫 점에서') + m, `X${m}`, `Y${m}`, `Z${m}`, u('비고')];
    const wide = (row: (string | number | null)[]): (string | number | null)[] => [...row, ...Array<null>(heads.length - row.length).fill(null)];
    return [
      heads,
      ...this.lines.flatMap((l) => [
        [u('길'), l.no, l.line.name, l.floors.map((f) => f.name).join(', ') || (l.floor?.name ?? l.line.floor), u(STATE_WORDS[l.state]), '', '', '', null, null, null, null, turn(l.widest?.steer), turn(this.found.car?.most), len(l.drive?.long), null, null, null, this.why(l)],
        ...l.marks.map((x) => {
          const [gap, tall] = [x.kind === 'side' || x.kind === 'head' || x.kind === 'belly', x.kind === 'low' || x.kind === 'step'];
          return [u(x.bad ? '걸리는 데' : '가까운 데'), x.no, l.line.name, '', '', u(KINDS[x.kind]), this.name(x.id), x.part ? u(PARTS[x.part]) : '', gap ? near(x.has) : null, near(x.body), gap ? near(x.need) : null, tall ? near(x.has) : null, x.kind === 'turn' ? turn(x.has) : null, x.kind === 'turn' ? turn(x.need) : null, len(x.s), ...x.at.map((v, k) => len(v + shift[k]!)), ''];
        }),
      ]),
      ...this.given().rows.map(([k, v]) => wide([u('넣은 값'), '', '', '', '', k!, v!])),
    ];
  }
  /** 쓸고 간 자리의 가와 길과 걸리는 데를 바닥 위의 선으로 */
  wires(l: DriveLineOut): Pick<LineSet3d, 'origin' | 'positions'> | null {
    const { drive, swept } = l;
    if (!drive || !swept) return null;
    const all: P3[] = [];
    const put = (pts: readonly P3[]): void => pts.forEach((p, i) => i && all.push(pts[i - 1]!, p));
    const { base, high } = this.found.car!;
    const count = Math.max(1, Math.ceil(drive.long / 0.25));
    const poses = Array.from({ length: count + 1 }, (_, i) => drive.pose((drive.long * i) / count));
    const seated = (p: Pose, h: number): P3[] => {
      const z = swept.seat(p.s);
      const lean = (z.front - z.rear) / base;
      return this.corners(p).map(([x, y]): P3 => [x, y, z.rear + lean * ((x - p.rear[0]) * Math.cos(p.turn) + (y - p.rear[1]) * Math.sin(p.turn)) + h]);
    };
    const sides = poses.map((p) => seated(p, 0.05));
    for (let k = 0; k < 4; k++) put(sides.map((c) => c[k]!));
    put(poses.map((p): P3 => [...p.front, swept.seat(p.s).front + 0.06]));
    put(poses.map((p): P3 => [...p.rear, swept.seat(p.s).rear + 0.06]));
    for (const p of this.cars(l)) {
      const [low, top] = [seated(p, 0.05), seated(p, high)];
      for (const c of [low, top]) put([...c, c[0]!]);
      low.forEach((c, i) => put([c, top[i]!]));
    }
    for (const { at } of l.marks) for (const [x, y] of [[0.2, 0.2], [0.2, -0.2]] as const) put([[at[0] - x, at[1] - y, at[2] + 0.02], [at[0] + x, at[1] + y, at[2] + 0.02]]);
    const [origin] = all;
    return origin ? { origin, positions: Float32Array.from(all.flatMap((p) => p.map((v, k) => v - origin[k]!))) } : null;
  }
  /** 이슈에 붙일 부재: 처음 연 파일의 것 */
  owner = (l: DriveLineOut): ExpressId => l.marks.flatMap((m) => m.id ?? []).find((id) => !fileOf(id)) ?? 0;
  /** 줄의 상자(장면 m): 걸리는 데, 없으면 길의 처음 */
  bounds(l: DriveLineOut): number[] {
    const worst = worstOf(l);
    const pts: P3[] = l.marks.filter((m) => m.bad).map((m) => m.at);
    if (!pts.length) pts.push(worst?.at ?? [l.line.points[0]![0] - this.found.site.shift[0], l.line.points[0]![1] - this.found.site.shift[1], l.floor?.z ?? 0]);
    return [0, 1, 2, 3, 4, 5].map((k) => pts.reduce((m, p) => (k < 3 ? Math.min(m, p[k]!) : Math.max(m, p[k - 3]!)), k < 3 ? Infinity : -Infinity));
  }
}
