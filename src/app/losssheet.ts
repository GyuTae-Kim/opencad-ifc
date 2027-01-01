/**
 * 방마다의 열손실의 표와 그림(107차, 순수 — DOM 없음): 방마다 한 줄, 층과 건물의 합, 방의 면마다의 내역, 층마다 넓이로 나눈 값으로 칠한 평면. 셈은 lossjobs.ts, 칸은 kindcell.ts와 thermsheet.ts tableCells, 칸을 늘어놓는 것은 joinerysheet.ts layCells.
 *
 * - 모르는 면이 있는 방의 합은 「≥」를 앞에 붙여 적어도 그만큼이라고 말하고, 무엇을 모르는지 비고에 적는다. 빠진 면으로 열이 들어올 수 있으면 「?」다: 많은지 적은지도 모른다
 * - 층과 건물의 합은 방마다의 합을 더한 것이다. 난방하는 두 방 사이에 오간 열은 더하면 없어진다. 방으로 적히지 않은 데에 닿아 나누지 못한 이음은 층의 합에만 있다
 * - 칠은 재질의 해치(71차)와 같은 길이고, 갈래는 가장 큰 값을 다섯으로 나눈 고른 값이다. 어느 값이 좋은지는 말하지 않는다
 * - W는 정수로, 넓이와 부피는 소수 둘째 자리까지 적는다. 합은 버리지 않은 수를 더한 것이다
 */
import type { ExpressId, ModelIndexData } from '../contracts';
import { patchesOf } from './areagauge';
import { DIM } from './chains';
import { plaque } from './climbmarks';
import { fmtCount, fmtNum } from './format';
import type { JoineryFloor } from './joinery';
import { layCells, widthFor, type Cell, type Room } from './joinerysheet';
import { kindCell, type KindCell } from './kindcell';
import { AIR_HEAT } from './lossbook';
import type { LossFound, LossLine, LossRow, Meets } from './lossjobs';
import { loopsIn, segsOf } from './planarea';
import { clipSegments, type Paced, type PlanCut, type PlanLine } from './plancut';
import { seat, widthOf, type Lettering } from './roomtext';
import { uiText } from './screen';
import { boxOf, type Box } from './shelf';
import { COLD_WORDS, FILMS, PART_WORDS, SEAM_WORDS, SEAMS, stackText } from './thermbook';
import { tableCells, uText, type Table } from './thermsheet';

/** DXF에 적는 글자: 1:100에서 2 mm */
export const LOSS_PEN: Lettering = { size: 1, wide: widthOf };
const LAYER = 'IfcSpace';
export const MEET_WORDS: Readonly<Record<Meets, string>> = { air: COLD_WORDS.air, ground: COLD_WORDS.ground, room: '옆방', cool: COLD_WORDS.cool, open: '벽 없이 트인 옆방', blank: '방으로 적히지 않은 데' };
const ORDER: readonly Meets[] = ['air', 'ground', 'cool', 'room', 'open', 'blank'];
const two = (v: number): string => fmtNum(Number(v.toFixed(2)));
export const wattText = (v: number): string => fmtNum(Math.round(v) || 0);
const degrees = (v: number): string => fmtNum(Number(v.toFixed(1)));

/** 한 층(또는 온 건물)의 합 */
interface Total {
  rooms: number;
  area: number;
  volume: number;
  conduct: number;
  air: number;
  seams: number;
  loose: number;
  total: number;
  least: boolean;
  vague: boolean;
}

export class LossBoard {
  readonly counts: { rooms: number; unsure: number; cools: number };
  readonly all: Total;
  private readonly rows: LossRow[];
  constructor(readonly found: LossFound, private readonly unit: Pick<ModelIndexData['lengthUnit'], 'toMetre'>) {
    const z = (at: number): number => this.floor(at)?.z ?? Infinity;
    this.rows = [...found.rows].sort((a, b) => z(a.at) - z(b.at) || this.room(a.at).localeCompare(this.room(b.at), undefined, { numeric: true }));
    this.counts = { rooms: found.rows.length, unsure: found.rows.filter((r) => r.least || r.vague).length, cools: found.cools.length };
    this.all = this.sum(this.rows, found.loose.reduce((s, l) => s + l.watts, 0));
  }
  private sum(rows: readonly LossRow[], loose: number): Total {
    const add = (of: (r: LossRow) => number): number => rows.reduce((s, r) => s + of(r), 0);
    const spare = 1 + (this.found.set.spare ?? 0) / 100;
    return {
      rooms: rows.length, area: add((r) => this.shape(r.at).floor), volume: add((r) => this.shape(r.at).volume), conduct: add((r) => r.conduct), air: add((r) => r.air ?? 0), seams: add((r) => r.seams), loose,
      total: add((r) => r.total ?? 0) + loose * spare, least: rows.some((r) => r.least), vague: rows.some((r) => r.vague),
    };
  }
  /** 온도를 넣어 W를 낼 수 있는지 */
  get ready(): boolean {
    return this.found.rows.some((r) => r.total !== undefined);
  }
  /** 방마다의 합(두 판을 견줄 때) */
  totals(): { key: string; name: string; total: number | undefined }[] {
    return this.rows.map((r) => ((f) => ({ key: JSON.stringify([f?.name ?? '', this.room(r.at)]), name: [f?.name, this.room(r.at)].filter(Boolean).join(' · '), total: r.total }))(this.floor(r.at)));
  }
  private shape(at: number): LossFound['parts']['rooms'][number]['shape'] {
    return this.found.parts.rooms[at]!.shape;
  }
  private floor(at: number): JoineryFloor | null {
    return this.found.parts.rooms[at]!.room.floor;
  }
  room(at: number): string {
    const { title, room } = this.found.parts.rooms[at]!;
    return title || `#${room.id}`;
  }
  private marked(v: string, { least, vague }: Pick<LossRow, 'least' | 'vague'>): string {
    return vague ? `? ${v}` : least ? `≥ ${v}` : v;
  }
  private per(row: LossRow): number | undefined {
    const { floor } = this.shape(row.at);
    return row.total === undefined || !(floor > 0) ? undefined : row.total / floor;
  }
  /** 손실을 내지 못한 까닭 */
  private lack(l: LossLine): string {
    if (l.watts !== undefined) return '';
    if (l.to === 'blank' || l.to === 'open') return uiText(MEET_WORDS[l.to]);
    if (l.dt === undefined) return uiText(l.to === 'ground' ? '땅의 온도 없음' : l.to === 'cool' ? '난방하지 않는 방의 온도 없음' : '온도 없음');
    return `${uiText('열관류율 모름')}${l.name ? ` ${stackText(l.name)}` : ''}`;
  }
  /** 그 방에서 모르는 것들과 넓이 */
  private remark(r: LossRow): string {
    const by = new Map<string, number>();
    for (const l of r.lines) ((k) => k && by.set(k, (by.get(k) ?? 0) + l.area))(this.lack(l));
    return [...[...by].map(([k, a]) => `${k} ${two(a)} m²`), ...(r.change === undefined ? [uiText('환기 횟수 없음')] : [])].join(' · ');
  }
  /** 위의 방에 닿은 것은 지붕이 아니라 천장이다 */
  private part(l: LossLine): string {
    return l.part === 'none' ? '' : uiText(l.part === 'roof' && l.to !== 'air' ? '천장' : PART_WORDS[l.part]);
  }
  private meets(l: LossLine): string {
    return l.other === undefined ? uiText(MEET_WORDS[l.to]) : `${uiText(MEET_WORDS[l.to])}: ${this.room(l.other)}`;
  }
  private lines(r: LossRow): LossLine[] {
    return [...r.lines].sort((a, b) => ORDER.indexOf(a.to) - ORDER.indexOf(b.to) || (a.other ?? -1) - (b.other ?? -1) || b.area - a.area);
  }
  private floors(): { floor: JoineryFloor | null; rows: LossRow[]; loose: number }[] {
    const by = new Map<string, { floor: JoineryFloor | null; rows: LossRow[]; loose: number }>();
    for (const r of this.rows) ((f) => (by.get(f?.key ?? '') ?? by.set(f?.key ?? '', { floor: f, rows: [], loose: 0 }).get(f?.key ?? '')!).rows.push(r))(this.floor(r.at));
    for (const l of this.found.loose) ((f) => f && ((by.get(f.key) ?? by.set(f.key, { floor: f, rows: [], loose: 0 }).get(f.key)!).loose += l.watts))(this.found.parts.parts.floors[l.level]?.floor);
    return [...by.values()].sort((a, b) => (a.floor?.z ?? Infinity) - (b.floor?.z ?? Infinity));
  }

  notes(): string[] {
    const { found } = this;
    const { set, therm, parts } = found;
    const u = uiText;
    const n = fmtCount;
    const skipped = found.rows.reduce((s, r) => s + r.skipped, 0);
    const cools = found.cools.map((c) => `${this.room(c.at)}${c.temp === undefined ? '' : ` ${degrees(c.temp)} °C`}`);
    return [
      u('전도는 열관류율 × 넓이 × 온도 차, 환기는 부피 × 환기 횟수 × 공기의 열용량 × 바깥과의 온도 차입니다. 넓이와 부피는 안쪽 치수이고, 창과 문은 개구부의 크기입니다. 열관류율 표의 넓이는 바깥 치수라 서로 다릅니다.'),
      [
        ...(set.outside === undefined ? [u('바깥의 온도를 넣지 않았습니다.')] : [`${u('바깥의 온도')} ${degrees(set.outside)} °C`]),
        ...(set.earth === undefined ? [] : [`${u('땅의 온도')} ${degrees(set.earth)} °C`]),
        `${u('공기의 열용량')} ${fmtNum(set.air ?? AIR_HEAT)} Wh/(m³·K)`,
        ...(set.spare ? [`${u('여유율')} ${fmtNum(set.spare)} %`] : []),
        ...SEAMS.flatMap((s) => (therm.psi?.[s] ? [`${u(SEAM_WORDS[s])} ψ ${fmtNum(therm.psi[s]!)} W/(m·K)`] : [])),
      ].join(' · '),
      u('온도와 환기 횟수와 여유율은 사용자가 넣은 값입니다. 앱은 지역의 기온이나 규격의 값을 적지 않고, 이 표가 어느 규격에 맞는지를 판정하지 않습니다.'),
      ...(this.counts.unsure ? [u('「≥」는 모르는 면이 있어 적어도 그만큼이라는 뜻이고, 「?」는 모르는 면으로 열이 들어올 수도 있어 많은지 적은지 모른다는 뜻입니다.')] : []),
      ...(FILMS.some((f) => therm.film?.[f] !== undefined) ? [] : [u('표면 열저항을 넣지 않아 켜만으로 셈했습니다.')]),
      ...(cools.length ? [`${u('난방하지 않는 방으로 보아 합에 넣지 않은 방:')} ${cools.join(' · ')}`] : []),
      ...(skipped > 0.05 ? [u(`직각으로 닿은 벽의 끝과 위층 벽의 밑 ${two(skipped)} m²는 세지 않았습니다.`)] : []),
      ...(found.rows.some((r) => r.joints.some((j) => j.seam !== 'frame' && j.watts !== undefined)) ? [[u('바닥판의 옆면과 보의 이음은 그 위와 아래의 방에 반씩, 기둥의 이음은 닿은 방에 똑같이 나눴습니다. 앱이 정한 나누기입니다.'), ...(cools.length ? [u('난방하지 않는 방의 몫은 넣지 않았습니다.')] : [])].join(' ')] : []),
      ...(found.loose.length ? [u('방으로 적히지 않은 데에 닿은 이음은 방으로 나누지 못해 층의 합에 따로 적었습니다.')] : []),
      ...(found.unset.length ? [`${u('ψ를 넣지 않아 셈하지 않은 이음:')} ${found.unset.map((s) => `${u(SEAM_WORDS[s.seam])} ${two(s.long)} m`).join(' · ')}`] : []),
      ...(parts.bare ? [u(`형상이 없어 넣지 못한 방 ${n(parts.bare)}개`)] : []),
      ...(parts.outside ? [u(`건물 밖의 공간이라 넣지 않은 방 ${n(parts.outside)}개`)] : []),
      ...(parts.therm.found.lost.length ? [`${u('외곽선을 찾지 못해 어디가 밖인지 모르는 층:')} ${parts.therm.found.lost.map((i) => parts.parts.floors[i]!.floor.name).join(' · ')}`] : []),
      ...(parts.parts.mute.length ? [`${u('해석 기능이 멈춰 넣지 못한 겹친 파일:')} ${parts.parts.mute.join(' · ')}`] : []),
    ];
  }

  tables(): Table[] {
    const u = uiText;
    const { set } = this.found;
    const all = (n: number): string => u(`모두 ${fmtCount(n)}개`);
    const watt = (v: number | undefined): string => (v === undefined ? '-' : wattText(v));
    const whole = (names: string[], t: Total): string[] => [...names, fmtCount(t.rooms), two(t.area), wattText(t.conduct), wattText(t.air), t.seams ? wattText(t.seams) : '', t.loose ? wattText(t.loose) : '', this.ready ? this.marked(wattText(t.total), t) : '-', this.ready && t.area > 0 ? this.marked(degrees(t.total / t.area), t) : '-'];
    const floors = this.floors();
    return [
      {
        mark: u('방마다의 열손실'), count: all(this.rows.length),
        heads: [u('방'), u('층'), `${u('온도')} (°C)`, `${u('넓이')} (m²)`, `${u('부피')} (m³)`, `${u('환기 횟수')} (1/h)`, `${u('전도')} (W)`, `${u('환기')} (W)`, `${u('이음')} (W)`, `${u(set.spare ? '여유를 더한 합' : '합계')} (W)`, 'W/m²', u('비고')],
        rows: this.rows.map((r) => ((s) => [this.room(r.at), this.floor(r.at)?.name ?? '', r.temp === undefined ? '-' : degrees(r.temp), two(s.floor), two(s.volume), r.change === undefined ? '-' : fmtNum(r.change), wattText(r.conduct), watt(r.air), r.seams ? wattText(r.seams) : '', r.total === undefined ? '-' : this.marked(wattText(r.total), r), ((v) => (v === undefined ? '-' : this.marked(degrees(v), r)))(this.per(r)), this.remark(r)])(this.shape(r.at))),
      },
      {
        mark: u('층과 건물의 열손실'), count: '',
        heads: [u('층'), u('방의 수'), `${u('넓이')} (m²)`, `${u('전도')} (W)`, `${u('환기')} (W)`, `${u('이음')} (W)`, `${u('방으로 나누지 않은 이음')} (W)`, `${u(set.spare ? '여유를 더한 합' : '합계')} (W)`, 'W/m²'],
        rows: [...floors.map((f) => whole([f.floor?.name ?? u('층 없음')], this.sum(f.rows, f.loose))), ...(floors.length > 1 ? [whole([u('모든 층')], this.all)] : [])],
      },
      {
        mark: u('방의 면마다의 열손실'), count: '',
        heads: [u('방'), u('부위'), u('닿는 데'), `${u('넓이')} (m²)`, `${u('열관류율')} (W/(m²·K))`, `${u('온도 차')} (K)`, `${u('손실')} (W)`, u('번호')],
        rows: this.rows.flatMap((r) => this.lines(r).map((l) => [this.room(r.at), this.part(l) || '-', this.meets(l), two(l.area), l.u === undefined ? '-' : uText(l.u), l.dt === undefined ? '-' : degrees(l.dt), watt(l.watts), stackText(l.name)])),
      },
      ...(this.joints().length ? [{
        mark: u('방마다의 이음'), count: '',
        heads: [u('방'), `${u('길이')} (m)`, 'ψ (W/(m·K))', `${u('온도 차')} (K)`, `${u('손실')} (W)`, u('이음')],
        rows: this.joints().map(({ r, j, dt }) => [this.room(r.at), two(j.long), fmtNum(j.psi!), dt === undefined ? '-' : degrees(dt), watt(j.watts), u(SEAM_WORDS[j.seam])]),
      }] : []),
    ];
  }
  /** ψ를 넣은 이음(114차): 방의 차례로 */
  private joints(): { r: LossRow; j: LossRow['joints'][number]; dt: number | undefined }[] {
    const { outside } = this.found.set;
    return this.rows.flatMap((r) => r.joints.flatMap((j) => (j.psi === undefined ? [] : [{ r, j, dt: r.temp === undefined || outside === undefined ? undefined : r.temp - outside }])));
  }
  /** 칠의 갈래: 가장 큰 값을 다섯쯤으로 나눈 고른 걸음 */
  private get step(): number {
    const most = this.rows.reduce((m, r) => Math.max(m, this.per(r) ?? 0), 0);
    if (!(most > 0)) return 0;
    const ten = 10 ** Math.floor(Math.log10(most / 5));
    return [1, 2, 5, 10].map((k) => k * ten).find((s) => s * 5 >= most)!;
  }
  private band(v: number): string {
    const { step } = this;
    const k = Math.max(0, Math.ceil(v / step - 1e-9) - 1);
    return v <= 0 ? '≤ 0 W/m²' : `${fmtNum(Number((k * step).toPrecision(6)))} ~ ${fmtNum(Number(((k + 1) * step).toPrecision(6)))} W/m²`;
  }
  private cells(pen: Lettering, room: Room): Cell[] {
    const { id } = this.found.parts.rooms[0]!.room;
    const [first, ...rest] = this.tables().map((t) => tableCells([t], { id, layer: LAYER }, pen, room));
    const plans = this.floors().flatMap((f): Cell[] => {
      const bands = new Map<string, number>();
      for (const r of f.rows) ((v) => v !== undefined && ((k) => bands.set(k, (bands.get(k) ?? 0) + 1))(this.band(v)))(this.per(r));
      const cools = this.found.cools.filter((c) => (this.floor(c.at)?.key ?? '') === (f.floor?.key ?? '')).map((c) => c.at);
      if (!f.rows.length) return [];
      return [kindCell({ id, layer: LAYER, plate: (...at) => plaque(...at), rows: [], mark: f.floor?.name ?? uiText('층 없음'), count: uiText(`모두 ${fmtCount(f.rows.length)}개`), heads: bands.size ? [uiText('넓이로 나눈 손실'), uiText('방의 수')] : [], lines: [...bands].sort((a, b) => parseFloat(a[0]) - parseFloat(b[0])).map(([k, n]) => ({ words: [k, fmtCount(n)] })), art: this.art(f.rows, cools, f.floor, pen, id) }, pen)];
    });
    return [...first!, ...plans, ...rest.flat()];
  }
  private art(rows: readonly LossRow[], cools: readonly number[], floor: JoineryFloor | null, pen: Lettering, id: ExpressId): KindCell['art'] {
    const { rooms } = this.found.parts;
    const t = DIM * pen.size;
    const all = [...rows.map((r) => r.at), ...cools];
    const [x0, y0, x1, y1] = all.map((i) => boxOf(rooms[i]!.segs)).reduce<Box>((m, b) => [Math.min(m[0], b[0]), Math.min(m[1], b[1]), Math.max(m[2], b[2]), Math.max(m[3], b[3])], [Infinity, Infinity, -Infinity, -Infinity]);
    const pad = 1.5 * t;
    const at = floor?.z ?? 0;
    const walls = this.found.parts.prints(at + 0.3, at + 1.5);
    return {
      wide: x1 - x0 + 2 * pad,
      high: y1 - y0 + 2 * pad,
      below: 0,
      over: 0,
      draw: (sheet, x, base, room): void => {
        const [dx, dy] = [x + (room - (x1 - x0)) / 2 - x0, base + pad - y0];
        const go = (p: readonly number[]): number[] => p.map((v, i) => v + (i % 2 ? dy : dx));
        const sign: NonNullable<PlanCut['signs']>[number] = { id, layer: LAYER, lines: [], texts: [] };
        const wall: NonNullable<PlanCut['signs']>[number] = { id, layer: 'IfcWall', lines: [], texts: [] };
        // 칸을 벗어나는 긴 벽(옥탑 곁의 파라펫)은 칸에서 자른다(114차 — 전에는 종이의 테두리 밖까지 그었다)
        const frame: Box = [x0 - pad, y0 - pad, x1 + pad, y1 + pad];
        for (const segs of walls)
          for (const l of ((b) => b[0] < x1 + 1 && b[2] > x0 - 1 && b[1] < y1 + 1 && b[3] > y0 - 1)(boxOf(segs)) ? loopsIn(segs) : []) {
            const b = boxOf(l);
            if (b[0] >= frame[0] && b[1] >= frame[1] && b[2] <= frame[2] && b[3] <= frame[3]) wall.lines.push({ points: go(l), closed: true });
            else wall.lines.push(...((cut) => cut.flatMap((_, i): PlanLine[] => (i % 4 ? [] : [{ points: go(cut.slice(i, i + 4)), closed: false }])))(clipSegments(segsOf(l), frame)));
          }
        const put = (i: number, texts: readonly string[]): void => {
          const loops = loopsIn(rooms[i]!.segs);
          sign.lines.push(...loops.map((l): PlanLine => ({ points: go(l), closed: true })));
          const b = boxOf(loops[0]!);
          // 들어가는 만큼만: 이름과 W와 W/m², 이름과 W, W, 이름
          for (const list of [texts, texts.slice(0, 2), texts.slice(1, 2), texts.slice(0, 1)]) {
            if (!list.length) continue;
            const w = list.reduce((m, s) => Math.max(m, pen.wide(s) * t), 0);
            const spot = seat(loops, w + 0.6 * t, (list.length * 1.6 + 0.4) * t, [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]);
            if (!spot) continue;
            list.forEach((text, k) => sign.texts.push({ text, x: spot[0] + dx, y: spot[1] + dy + ((list.length - 1) / 2 - k) * 1.6 * t, height: t, width: pen.wide(text) * t }));
            break;
          }
        };
        for (const r of rows) {
          const v = this.per(r);
          if (v !== undefined) (sheet.fills ??= []).push({ id, layer: LAYER, regions: patchesOf(loopsIn(rooms[r.at]!.segs)).map((p) => p.loops.map(go)), mat: this.band(v) });
          put(r.at, [this.room(r.at), ...(r.total === undefined ? [] : [`${this.marked(wattText(r.total), r)} W`, `${this.marked(degrees(v ?? 0), r)} W/m²`])]);
        }
        for (const i of cools) put(i, [this.room(i), uiText('난방하지 않음')]);
        sheet.signs!.push(wall, sign);
      },
    };
  }
  width(pen: Lettering): number {
    return widthFor(this.cells(pen, { w: Infinity, h: Infinity }), pen);
  }
  *lay(pen: Lettering, room: Room): Paced<PlanCut[] | null> {
    yield;
    const k = this.unit.toMetre;
    return layCells(this.cells(pen, room), { id: this.found.parts.rooms[0]!.room.id, layer: LAYER, notes: this.notes() }, k > 0 && Number.isFinite(k) ? k : 1, pen, room);
  }
  /** CSV: 방마다, 방의 면마다, 방의 이음마다, 층마다, 건물 한 줄 */
  csv(): (string | number | null)[][] {
    const u = uiText;
    const real = (v: number | undefined, d = 3): number | null => (v === undefined ? null : Number(v.toFixed(d)));
    const house = (f: JoineryFloor | null): [string, string] => [f?.house ?? '', !f ? '' : f.house && f.name.startsWith(`${f.house} · `) ? f.name.slice(f.house.length + 3) : f.name];
    const sum = (name: string, f: JoineryFloor | null, t: Total): (string | number | null)[] => [name, ...house(f), '', '', '', '', '', null, null, real(t.area), real(t.volume), null, null, real(t.conduct, 1), real(t.air, 1), real(t.seams + t.loose, 1), this.ready ? real(t.total, 1) : null, this.ready && t.area > 0 ? real(t.total / t.area, 2) : null, t.vague ? u('모름') : t.least ? u('적어도') : ''];
    const floors = this.floors();
    const rows: (string | number | null)[][] = [
      [u('구분'), u('건물'), u('층'), u('방'), u('부위'), u('닿는 데'), u('옆방'), u('번호'), `${u('온도')} (°C)`, `${u('온도 차')} (K)`, `${u('넓이')} (m²)`, `${u('부피')} (m³)`, `${u('열관류율')} (W/(m²·K))`, `${u('환기 횟수')} (1/h)`, `${u('전도')} (W)`, `${u('환기')} (W)`, `${u('이음')} (W)`, `${u('합계')} (W)`, 'W/m²', u('비고')],
      ...this.rows.map((r): (string | number | null)[] => ((s) => [u('방'), ...house(this.floor(r.at)), this.room(r.at), '', '', '', '', r.temp ?? null, null, real(s.floor), real(s.volume), null, r.change ?? null, real(r.conduct, 1), real(r.air, 1), real(r.seams, 1), real(r.total, 1), real(this.per(r), 2), [r.vague ? u('모름') : r.least ? u('적어도') : '', this.remark(r)].filter(Boolean).join(' · ')])(this.shape(r.at))),
      ...this.rows.flatMap((r) => this.lines(r).map((l): (string | number | null)[] => [u('면'), ...house(this.floor(r.at)), this.room(r.at), this.part(l), u(MEET_WORDS[l.to]), l.other === undefined ? '' : this.room(l.other), stackText(l.name), r.temp ?? null, real(l.dt), real(l.area), null, real(l.u, 6), null, real(l.watts, 1), null, null, null, null, this.lack(l)])),
      ...this.joints().map(({ r, j, dt }): (string | number | null)[] => [u('이음'), ...house(this.floor(r.at)), this.room(r.at), u(SEAM_WORDS[j.seam]), '', '', '', r.temp ?? null, real(dt), null, null, null, null, null, null, real(j.watts, 1), null, null, '']),
      ...floors.map((f) => sum(u('층의 합계'), f.floor, this.sum(f.rows, f.loose))),
      sum(u('모든 층'), null, this.all),
    ];
    // 이음의 길이와 ψ는 이음의 줄에만 있다(114차)
    const joints = this.joints();
    const first = 1 + this.rows.length + this.rows.reduce((n, r) => n + r.lines.length, 0);
    return rows.map((row, i) => [...row.slice(0, 13), ...(i ? ((x) => (x ? [real(x.j.long), x.j.psi!] : [null, null]))(joints[i - first]) : [`${u('길이')} (m)`, 'ψ (W/(m·K))']), ...row.slice(13)]);
  }
}
