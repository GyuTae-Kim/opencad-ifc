/**
 * 주차 칸마다 댈 수 있는지의 표와 그림(136차, 순수 — DOM 없음): 층마다의 수, 칸마다의 결과, 넣은 값, 층마다의 평면. 셈하는 것은 bayjobs.ts, 수와 단위를 적는 법은 차의 길(drivesheet.ts)의 것을 그대로 쓴다
 *
 * - 평면: 칸을 결과의 빛깔과 빗금으로 칠하고 번호와 번수를 적는다. 빗금의 쪽과 사이가 달라 흑백으로 뽑아도 갈린다
 * - 찾지 못한 칸은 댈 수 없다고 적지 않는다: 어디까지 찾았는지를 비고에 적는다
 */
import type { LineSet3d } from 'opencad-viewer3d';
import type { ExpressId, ModelIndexData } from '../contracts';
import type { BayLack, BayNumber } from './baybook';
import { MOVES } from './baybook';
import type { BayState } from './bayfind';
import { type Bay, type BayBlur, type BaysFound, stateOf } from './bayjobs';
import { Trip } from './baypath';
import { DIM } from './chains';
import { plaque } from './climbmarks';
import type { P3 } from './drivegauge';
import { cornersOf, type P2, type Pose } from './drivepath';
import { DRIVE_WORDS, DriveBoard, LACK_WORDS } from './drivesheet';
import { coordDecimals } from './dxf';
import { type FloorPlan, planned } from './floorplan';
import { fmtCount, fmtNum } from './format';
import type { JoineryFloor } from './joinery';
import { type Cell, layCells, type Room, widthFor } from './joinerysheet';
import { kindCell, type KindCell } from './kindcell';
import { loopsIn } from './planarea';
import type { Paced, PlanCut } from './plancut';
import { clipped, PlanTags } from './plantags';
import { strokesIn } from './progsheet';
import type { Lettering } from './roomtext';
import { uiText } from './screen';
import { type Box, boxOf } from './shelf';
import { type Table, tableCells } from './thermsheet';

const LAYER = 'IfcSpace';
type Sign = NonNullable<PlanCut['signs']>[number];
export const BAY_STATES: readonly BayState[] = ['ok', 'tight', 'door', 'none', 'small', 'unknown'];
export const BAY_WORDS: Readonly<Record<BayState, string>> = { ok: '댈 수 있음', tight: '대지만 넣은 틈이 모자람', door: '대지만 문을 열 폭이 없음', none: '길을 찾지 못함', small: '칸이 차보다 작음', unknown: '모름' };
export const BAY_LACKS: Readonly<Record<BayLack, string>> = { ...LACK_WORDS, door: '문을 열 폭', wind: '핸들을 끝까지 돌리는 동안 가는 거리' };
export const BAY_NUMBERS: Readonly<Record<BayNumber, string>> = { door: BAY_LACKS.door, wind: BAY_LACKS.wind };
const WHY: Readonly<Record<BayBlur, string>> = {
  shape: '네모난 칸이 아니라 셈하지 않음', along: '앞뒤가 모두 다른 칸이라 셈하지 않음(평행 주차와 앞뒤로 댄 칸)', lane: '곁의 칸과 어긋나 놓여 차로의 방향을 모름', storey: '층을 찾지 못함', floor: '칸에 바닥이 그려져 있지 않음', bare: '바닥이 그려지지 않은 데를 지나야 함',
  trap: '막다른 쪽에서 들어와야 댈 수 있어, 거기까지 들어올 수 있는지 모름', step: '바닥의 높이가 갑자기 바뀌는 데를 지나야 함', gate: '문을 지나는데 문에서 뺄 값이 비어 있음', belly: '바닥의 기울기가 바뀌는데 차의 바닥의 높이가 비어 있음', blind: '이 층에 형상이 없는 벽이나 기둥이 있어 어디를 막는지 모름', rough: '곁에 형상을 끝까지 만들지 못한 것이 있음',
};
/** 결과마다의 무늬: 종이에서의 짙기, DXF의 색, 빗금의 쪽과 사이(글자 높이의 배수). 쪽이 0이면 두 쪽 다 */
const LOOKS: Readonly<Record<BayState, { tone: number; color: number; slope?: 1 | -1 | 0; gap?: number }>> = { ok: { tone: 0.96, color: 112 }, tight: { tone: 0.94, color: 40, slope: 1, gap: 1.4 }, door: { tone: 0.9, color: 30, slope: -1, gap: 0.9 }, none: { tone: 0.84, color: 10, slope: 0, gap: 0.8 }, small: { tone: 0.5, color: 10 }, unknown: { tone: 0.88, color: 8, slope: 1, gap: 0.5 } };

export class BayBoard {
  readonly counts: Record<BayState, number>;
  readonly bays: readonly Bay[];
  /** 단위와 이름을 적는 법 */
  readonly say: DriveBoard;
  private readonly plans = new Map<string, FloorPlan>();
  constructor(readonly found: BaysFound, private readonly length: ModelIndexData['lengthUnit']) {
    this.say = new DriveBoard({ site: found.site.drive, set: found.drive, missing: [], odd: null, car: found.car, radius: 0, rows: [], skipped: found.skipped }, length);
    this.bays = found.bays;
    const count = (s: BayState): number => this.bays.filter((b) => stateOf(b) === s).length;
    this.counts = { ok: count('ok'), tight: count('tight'), door: count('door'), none: count('none'), small: count('small'), unknown: count('unknown') };
  }
  /** 층마다의 칸들 */
  floors(): { floor: JoineryFloor | null; bays: Bay[] }[] {
    const by = new Map<string, { floor: JoineryFloor | null; bays: Bay[] }>();
    for (const b of this.bays) ((k) => (by.get(k) ?? by.set(k, { floor: b.floor, bays: [] }).get(k)!).bays.push(b))(b.floor?.key ?? '');
    return [...by.values()].sort((a, b) => (b.floor?.z ?? -Infinity) - (a.floor?.z ?? -Infinity));
  }
  /** 결과의 글: 「2번에 댐」 */
  state(b: Bay): string {
    const s = stateOf(b);
    const n = b.found?.count;
    return s === 'ok' && n ? uiText(`${fmtCount(n)}번에 댐`) : s !== 'unknown' && n ? `${uiText(BAY_WORDS[s])} · ${uiText(`${fmtCount(n)}번 움직임`)}` : uiText(BAY_WORDS[s]);
  }
  name(id: ExpressId): string {
    const mate = id < 0 ? this.found.stood[-1 - id] : undefined;
    return mate ? `${uiText('다른 칸에 선 차')} ${mate.name}` : this.say.name(id);
  }
  /** 가장 가까운 것: 「기둥 B3 120 mm」 */
  near(b: Bay): string {
    const s = b.found?.near;
    return !b.found?.moves ? '' : s ? `${this.name(s.id)} ${this.say.long(s.gap)}` : uiText('1.5 m 안에 없음');
  }
  doors(b: Bay): string {
    const d = b.found?.doors;
    const one = (v: number): string => (v > 1.499 ? uiText('넉넉함') : this.say.long(v));
    return d ? `${uiText('왼쪽')} ${one(d[0])} · ${uiText('오른쪽')} ${one(d[1])}` : '';
  }
  from(b: Bay): string {
    return b.found?.from ? uiText(b.found.from === 'left' ? '칸을 보고 왼쪽에서' : '칸을 보고 오른쪽에서') : '';
  }
  /** 대는 차례: 「1. 앞으로 가며 · 핸들을 오른쪽으로 1.2 m」 */
  steps(b: Bay): string[] {
    return (b.found?.moves ?? []).slice(1).map((m, i) => {
      const bits: { turn: number; long: number }[] = [];
      for (const t of m.bits) ((turn) => (bits.at(-1)?.turn === turn ? (bits.at(-1)!.long += t.long) : t.long > 5e-3 && bits.push({ turn, long: t.long })))(Math.sign(Math.abs(t.a) + Math.abs(t.b) < 1e-9 ? 0 : t.a + t.b));
      return `${i + 1}. ${[uiText(m.way > 0 ? '앞으로 가며' : '뒤로 가며'), ...bits.map((x) => `${uiText(x.turn > 0 ? '핸들을 왼쪽으로' : x.turn < 0 ? '핸들을 오른쪽으로' : '곧게')} ${this.say.far(x.long)} ${this.say.unit.long}`)].join(' · ')}`;
    });
  }
  why(b: Bay): string {
    const s = stateOf(b);
    const { set } = this.found;
    return [
      ...b.why.map((w) => uiText(WHY[w])),
      ...(s === 'none' ? [uiText(set.nose ? `앞으로 대는 길을 ${fmtCount(set.moves ?? MOVES)}번까지 찾아봄. 댈 수 없다는 뜻은 아님` : `뒤로 대는 길을 ${fmtCount(set.moves ?? MOVES)}번까지 찾아봄. 댈 수 없다는 뜻은 아님`)] : []),
      ...(s === 'small' && b.place ? [`${uiText('주차 칸')} ${this.say.far(b.place.wide)} × ${this.say.far(b.place.long)} ${this.say.unit.long}`] : []),
      ...(b.found?.straddles && b.found.moves ? [uiText('차의 밑으로 낮은 것이 지나감(바퀴는 넘지 않음)')] : []),
      ...(b.found?.low && b.found.low.gap < (this.found.drive.over ?? 0) - 1e-3 ? [`${uiText('지붕 위로 남는 높이')} ${this.say.long(b.found.low.gap)}`] : []),
    ].join(' · ');
  }
  /** 결과와 가장 가까운 것 말고 할 말들 */
  private rest(b: Bay): string {
    return [this.from(b), ...this.steps(b), this.doors(b) && `${uiText('문을 열 폭')} ${this.doors(b)}`, this.why(b)].filter(Boolean).join(' · ');
  }
  line(b: Bay): string {
    return [this.near(b) && `${uiText('가장 가까운 것')} ${this.near(b)}`, this.rest(b)].filter(Boolean).join(' · ');
  }

  notes(): string[] {
    const u = uiText;
    const { set, drive, large, shapeless, skipped, site } = this.found;
    return [
      u(set.nose ? `차로에 나란히 곧게 선 자리에서 시작해 앞으로 대는 길을 ${fmtCount(set.moves ?? MOVES)}번까지 찾았습니다.` : `차로에 나란히 곧게 선 자리에서 시작해 뒤로 대는 길을 ${fmtCount(set.moves ?? MOVES)}번까지 찾았습니다.`),
      u('방향을 바꾸지 않고 이어 가는 것이 한 번이고, 그 자리까지 곧게 들어오는 것은 세지 않습니다.'),
      u('찾는 길은 곧은 데와 이 차가 돌 수 있는 원호로만 이은 것입니다. 한 번에 대는 길은 원호를 둘까지, 나눠 대는 길은 움직임마다 하나씩 썼고, 곧게 가는 거리는 10 cm마다, 방향을 바꾸는 자리는 3°마다 보았습니다. 찾지 못했다는 것은 댈 수 없다는 뜻이 아닙니다.'),
      ...((set.moves ?? MOVES) > 2 ? [u('세 번에 나눠 대는 길은 둘째로 방향을 바꾸는 자리를 고르게 골라 보았습니다.')] : []),
      u('막다른 쪽에서 나오며 대는 길은 쓰지 않았습니다. 막다른지는 칸에서 차 길이의 세 배쯤까지만 보았고, 걸리는 것 없이 바닥만 끝난 데는 트인 것으로 보았습니다.'),
      u(set.wind ? '핸들은 넣은 거리를 가는 동안 고르게 돌리고, 서서 돌리지 않는 것으로 보았습니다.' : '핸들은 서서 돌리는 것으로 보았습니다.'),
      u(set.empty ? '다른 칸은 비어 있는 것으로 보았습니다.' : '다른 칸에는 같은 크기의 차가 폭의 가운데에, 칸의 앞줄에 맞춰 서 있는 것으로 보았습니다. 들어오는 쪽을 모르는 칸은 칸의 길이를 다 차지한 것으로 보았습니다.'),
      u('차는 거울을 뺀 몸이 칸 안에 들고 칸과 나란히 서는 것으로 보았습니다. 폭의 가운데가 아니어도 됩니다. 선 차의 뒤에 있는 것까지의 거리에는 둘 틈을 쓰지 않았습니다.'),
      u('문을 열 폭은 앞뒤 바퀴 축 사이에서 차의 몸과 가장 가까운 것 사이입니다. 한쪽이라도 넣은 폭이 남으면 문을 열 수 있는 것으로 보았습니다.'),
      u('차로는 칸의 앞줄과 나란한 것으로 보고, 칸들이 비스듬히 어긋나 이어지면 그 줄의 방향으로 보았습니다.'),
      ...(drive.belly === undefined ? [u('차의 바닥의 높이를 넣지 않아 바닥에서 2 cm보다 높이 솟은 것(바퀴막이)은 모두 걸리는 것으로 보았습니다.')] : []),
      ...(large ? [u(`차 두 대가 들어가는 방 ${fmtCount(large)}개는 칸 하나가 아니라 셈하지 않았습니다. 칸을 나눠 그리거나 줄로 넣어 주세요.`)] : []),
      ...(shapeless ? [u(`형상이 없는 칸 ${fmtCount(shapeless)}개는 셈하지 않았습니다.`)] : []),
      ...(skipped ? [`${u('없는 것으로 본 것:')} ${drive.skip} (${fmtCount(skipped)})`] : []),
      u('법의 칸 크기와 대수, 일방통행, 차로까지 오는 길, 평행 주차, 실제 운전 솜씨는 보지 않았습니다.'),
      ...(site.drive.mute.length ? [`${u('해석 기능이 멈춰 넣지 못한 겹친 파일:')} ${site.drive.mute.join(' · ')}`] : []),
    ];
  }
  /** 두 판을 견줄 때: 칸마다의 결과와 가장 가까운 것 */
  totals(): { key: string; name: string; text: string }[] {
    const seen = new Map<string, number>();
    return this.bays.map((b) => {
      const own = `${b.floor?.name ?? ''} ${b.name}`;
      const n = seen.get(own) ?? 0;
      seen.set(own, n + 1);
      return { key: n ? `${own} ${n}` : own, name: b.name, text: [this.state(b), this.near(b)].filter(Boolean).join(' · ') };
    });
  }
  private given(): Table {
    const u = uiText;
    const { set } = this.found;
    const own = this.say.given();
    const small = this.say.unit.m === 1 ? { name: 'mm', m: 1e-3 } : { name: 'in', m: 0.0254 };
    return {
      ...own,
      rows: [
        ...own.rows.filter(([k]) => k !== u(DRIVE_WORDS.arc)),
        ...(['door', 'wind'] as const).flatMap((k) => (set[k] === undefined ? [] : [[u(BAY_LACKS[k]), `${fmtNum(Number((set[k]! / small.m).toFixed(small.m === 1e-3 ? 0 : 2)))} ${small.name}`]])),
        [u('대는 법'), u(set.nose ? '앞으로 대기' : '뒤로 대기')], [u('몇 번까지'), fmtCount(set.moves ?? MOVES)], [u('다른 칸'), u(set.empty ? '비어 있음' : '같은 차가 서 있음')],
      ],
    };
  }
  tables(): Table[] {
    const u = uiText;
    const floors = this.floors();
    const states = BAY_STATES.filter((s) => this.counts[s]);
    return [
      {
        mark: u('층마다의 칸'), count: u(`칸 ${fmtCount(this.bays.length)}개`), heads: [u('층'), u('주차 칸'), ...states.map((s) => u(BAY_WORDS[s]))],
        rows: [...floors, ...(floors.length > 1 ? [{ floor: null, bays: [...this.bays], all: true }] : [])].map((f) => ['all' in f ? u('모두') : (f.floor?.name ?? u('층 없음')), fmtCount(f.bays.length), ...states.map((s) => fmtCount(f.bays.filter((b) => stateOf(b) === s).length))]),
      },
      {
        // 꺾어 적는 칸은 끝의 하나뿐이라 들어오는 쪽과 대는 차례와 문을 열 폭을 비고에 넣는다: 좁은 용지에도 든다
        mark: u('칸마다의 결과'), count: '', heads: [u('주차 칸'), u('층'), u('결과'), u('가장 가까운 것'), u('비고')],
        rows: floors.flatMap((f) => f.bays).map((b) => [b.name, b.floor?.name ?? '', this.state(b), this.near(b), this.rest(b)]),
      },
      this.given(),
    ];
  }
  private get id(): ExpressId {
    return this.bays.find((b) => b.id !== undefined)?.id ?? this.found.site.drive.around.things[0]?.id ?? 0;
  }
  private cells(pen: Lettering, room: Room): Cell[] {
    const { id } = this;
    const [sum, ...rest] = this.tables().map((x) => tableCells([x], { id, layer: LAYER }, pen, room));
    const plans = this.floors().filter((f) => f.bays.some((b) => b.ring.length)).map((f) => kindCell({ id, layer: LAYER, plate: (...at) => plaque(...at), heads: [], lines: [], rows: [], mark: f.floor?.name ?? uiText('층 없음'), count: uiText(`칸 ${fmtCount(f.bays.length)}개`), art: this.plan(f, pen) }, pen));
    return [...sum!, ...plans, ...rest.flat()];
  }
  /** 층 하나의 평면 */
  private plan({ floor, bays }: { floor: JoineryFloor | null; bays: readonly Bay[] }, pen: Lettering): KindCell['art'] {
    const t = DIM * pen.size;
    const { id } = this;
    const own = boxOf(bays.flatMap((b) => b.ring.flat()));
    const pad = Math.max(4 * t, 4);
    const [x0, y0, x1, y1] = [own[0] - pad, own[1] - pad, own[2] + pad, own[3] + pad];
    const states = BAY_STATES.filter((s) => bays.some((b) => stateOf(b) === s));
    const counted = bays.some((b) => b.found?.moves && stateOf(b) !== 'unknown');
    const said = [...states.map((s) => uiText(BAY_WORDS[s])), ...(counted ? [uiText('괄호 안은 움직이는 번수')] : [])];
    return {
      wide: Math.max(x1 - x0, (3.6 + said.reduce((m, s) => Math.max(m, pen.wide(s)), 0)) * t), high: y1 - y0, below: (1.7 * said.length + 0.4) * t, over: 0,
      draw: (sheet, x, base, room): void => {
        const [dx, dy] = [x + (room - (x1 - x0)) / 2 - x0, base - y0];
        const frame: Box = [x0 + dx, y0 + dy, x1 + dx, y1 + dy];
        const thin: Sign = { id, layer: LAYER, lines: [], texts: [] };
        const paint = (ring: number[], s: BayState): void => {
          const { tone, color, slope, gap } = LOOKS[s];
          const strokes = slope === undefined ? [] : slope ? strokesIn([ring], slope, gap! * t) : [...strokesIn([ring], 1, gap! * t), ...strokesIn([ring], -1, gap! * t)];
          (sheet.fills ??= []).push({ id, layer: LAYER, regions: [[ring]], mat: uiText(BAY_WORDS[s]), look: { tone, color, strokes } });
          thin.lines.push({ points: ring, closed: true });
        };
        const walls = this.plans.get(floor?.key ?? '');
        if (walls) sheet.signs!.push({ id, layer: 'IfcWall', lines: loopsIn(walls.walls).flatMap((p) => clipped(p, dx, dy, frame)), texts: [] });
        for (const b of bays) paint(b.ring.flatMap(([p, q]) => [p + dx, q + dy]), stateOf(b));
        const tags = new PlanTags(thin, frame, pen, t);
        for (const b of bays) {
          const mid: P2 = [b.ring.reduce((s, p) => s + p[0] / b.ring.length, 0) + dx, b.ring.reduce((s, p) => s + p[1] / b.ring.length, 0) + dy];
          const n = b.found?.moves && stateOf(b) !== 'unknown' ? `(${fmtCount(b.found.count!)})` : '';
          const two: [P2, P2] = [[mid[0], mid[1] + 0.8 * t], [mid[0], mid[1] - 0.8 * t]];
          if (n && tags.free(b.name, two[0]) && tags.free(n, two[1])) [b.name, n].forEach((s, i) => tags.put(s, two[i]!, [two[i]!], true));
          else tags.put(b.name, mid, [mid, [mid[0], mid[1] + 1.4 * t], [mid[0], mid[1] - 1.4 * t], [mid[0], mid[1] + 2.8 * t], [mid[0], mid[1] - 2.8 * t]], false);
        }
        said.forEach((text, i) => {
          const y = base - (1.1 + 1.7 * i) * t;
          const s = states[i];
          if (s) paint([x, y - 0.6 * t, x + 2.4 * t, y - 0.6 * t, x + 2.4 * t, y + 0.6 * t, x, y + 0.6 * t], s);
          else thin.texts.push({ text: '(2)', x: x + 1.2 * t, y, height: t, width: pen.wide('(2)') * t });
          thin.texts.push({ text, x: x + 3.2 * t + (pen.wide(text) * t) / 2, y, height: t, width: pen.wide(text) * t, left: true });
        });
        sheet.signs!.push(thin);
      },
    };
  }
  width(pen: Lettering): number {
    return widthFor(this.cells(pen, { w: Infinity, h: Infinity }), pen);
  }
  *lay(pen: Lettering, room: Room): Paced<PlanCut[] | null> {
    for (const { floor } of this.floors()) if (floor && !this.plans.has(floor.key)) this.plans.set(floor.key, yield* planned(this.found.site.drive, floor.z));
    yield;
    return layCells(this.cells(pen, room), { id: this.id, layer: LAYER, notes: this.notes() }, this.length.toMetre > 0 && Number.isFinite(this.length.toMetre) ? this.length.toMetre : 1, pen, room);
  }
  /** CSV: 칸마다 한 줄, 넣은 값마다 한 줄 */
  csv(): (string | number | null)[][] {
    const u = uiText;
    const { shift } = this.found.site.drive;
    const { unit } = this.say;
    const small = unit.m === 1 ? { name: 'mm', m: 1e-3 } : { name: 'in', m: 0.0254 };
    const digits = Math.max(3, coordDecimals(unit.m));
    const len = (v: number | undefined): number | null => (v === undefined ? null : Number((v / unit.m).toFixed(digits)));
    const near = (v: number | undefined): number | null => (v === undefined ? null : Number((v / small.m).toFixed(small.m === 1e-3 ? 1 : 2)));
    const [m, s] = [` (${unit.long})`, ` (${small.name})`];
    const heads = [u('구분'), u('주차 칸'), u('층'), u('결과'), u('번수'), u('들어오는 쪽'), u('가장 가까운 것'), u('남는 거리') + s, u('왼쪽에 남는 폭') + s, u('오른쪽에 남는 폭') + s, u('칸의 폭') + m, u('칸의 길이') + m, `X${m}`, `Y${m}`, u('대는 차례'), u('비고')];
    return [
      heads,
      ...this.bays.map((b) => {
        const f = b.found;
        const at = b.place?.mid ?? ([0, 1].map((k) => b.ring.reduce((z, p) => z + p[k as 0 | 1] / b.ring.length, 0)) as P2);
        return [u('주차 칸'), b.name, b.floor?.name ?? '', u(BAY_WORDS[stateOf(b)]), f?.moves ? f.count! : null, this.from(b), f?.near ? this.name(f.near.id) : '', near(f?.near?.gap), ...([0, 1] as const).map((k) => ((v) => (v !== undefined && v > 1.499 ? u('넉넉함') : near(v)))(f?.doors?.[k])), len(b.place?.wide), len(b.place?.long), len(at[0] + shift[0]), len(at[1] + shift[1]), this.steps(b).join(' / '), this.why(b)];
      }),
      ...this.given().rows.map(([k, v]) => [u('넣은 값'), k!, '', v!, ...Array<null>(heads.length - 4).fill(null)]),
    ];
  }
  /** 차의 네모(거울까지) */
  corners(p: Pose): [P2, P2, P2, P2] {
    const { long, base, front, mirror } = this.found.car!;
    return cornersOf(p, long - base - front, base + front, mirror / 2);
  }
  trips(b: Bay): Trip[] {
    return (b.found?.moves ?? []).map((m) => new Trip(m, this.found.car!.base));
  }
  /** 대는 길을 바닥 위의 선으로: 귀 넷이 지나는 줄과, 방향을 바꾸는 데마다의 차 */
  wires(b: Bay): Pick<LineSet3d, 'origin' | 'positions'> | null {
    const trips = this.trips(b);
    if (!trips.length) return null;
    const all: P3[] = [];
    const up = b.z + 0.05;
    for (const t of trips) {
      const n = Math.max(1, Math.ceil(t.long / 0.15));
      const rings = Array.from({ length: n + 1 }, (_, i) => this.corners(t.pose((t.long * i) / n)));
      rings.forEach((r, i) => i && r.forEach((p, k) => all.push([...rings[i - 1]![k]!, up], [...p, up])));
      for (const h of [up, b.z + this.found.car!.high]) for (const r of [rings[0]!, rings.at(-1)!]) r.forEach((p, k) => all.push([...p, h], [...r[(k + 1) % 4]!, h]));
    }
    const origin = all[0]!;
    return { origin: [...origin], positions: Float32Array.from(all.flatMap((p) => p.map((v, k) => v - origin[k]!))) };
  }
}
