/**
 * 물매와 고이는 자리의 표와 그림(114차, 순수 — DOM 없음): 드레인과 가장자리마다 모이는 넓이, 고이는 자리의 깊이와 부피, 지붕마다의 물매, 지붕 평면. 모으는 것은 rainjobs.ts, 셈은 raingauge.ts, 칸은 kindcell.ts와 thermsheet.ts tableCells.
 *
 * - 평면: 면마다 흐르는 쪽의 화살표와 물매, 물이 한 데로 가는 자리의 굵은 테두리, 고이는 자리의 빗금과 깊이, 넣은 물매보다 덜 기운 면의 성긴 빗금. 쓴 무늬의 뜻은 그 평면의 밑에 적는다. 화살표를 놓을 자리가 없는 좁은 면은 표에만 있다
 * - 물매는 %와 1:n으로, 깊이는 파일의 길이 단위로, 넓이는 m²(위에서 본 것), 부피는 m³로 적는다
 * - 모이는 물 = (모이는 넓이 − 위가 덮인 넓이) × 비의 세기. 관이나 드레인이 받아 낼 수 있는지는 말하지 않는다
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
import { loopsIn, type Segs } from './planarea';
import { clipSegments, type Paced, type PlanCut, type PlanLine } from './plancut';
import { strokesIn } from './progsheet';
import { type P2, type Sink, steep } from './raingauge';
import type { RainCatch, RainRoof, RainsFound, RainTilt } from './rainjobs';
import { seat, type Lettering } from './roomtext';
import { uiText } from './screen';
import { boxOf } from './shelf';
import { tableCells, WAYS, type Table } from './thermsheet';

const LAYER = 'IfcRainwater';
export const SINK_WORDS: Readonly<Record<Exclude<Sink, number>, string>> = { edge: '가장자리', gap: '판 사이의 틈', level: '평평해서 알 수 없음', none: '나갈 데 없음' };
const SIDES = ['뒤', '뒤 오른쪽', '오른쪽', '앞 오른쪽', '앞', '앞 왼쪽', '왼쪽', '뒤 왼쪽'] as const;
const ORDER: readonly Sink[] = ['edge', 'gap', 'level', 'none'];
const two = (v: number): string => fmtNum(Number(v.toFixed(2)));
export const percent = (v: number): string => fmtNum(Number((v * 100).toFixed(2)));
const ratio = (v: number): string => (v > 0 ? `1:${fmtNum(Number((1 / v).toPrecision(3)))}` : '-');
const degrees = (a: number): string => fmtNum(Number(((a * 180) / Math.PI).toFixed(2)));
/** 한 각으로 적는 차이(라디안): 0.005° */
const TILTED = 1e-4;
const litres = (v: number): string => fmtNum(Number(v.toFixed(2)));
/** 지붕의 번호는 RF1부터: R은 지붕의 종류(88차)의 번호다. 평평하다고 적는 물매: 0.01 %보다 작은 것 */
const LEVEL = 1e-4;

export interface NamedRoof extends RainRoof {
  mark: string;
  area: number;
  /** 드레인의 차례마다의 번호 */
  drainMarks: string[];
  pondMarks: string[];
}
/** 한 지붕의 면을 물매와 쪽이 같은 것끼리 */
interface Slope {
  roof: NamedRoof;
  mark: string;
  slope: number;
  way: number;
  area: number;
}

export class RainBoard {
  readonly roofs: NamedRoof[];
  readonly counts: { roofs: number; drains: number; ponds: number; deepest: number; volume: number; low: number; level: number; guessed: number; tilts: number };
  readonly say: Say;
  private readonly unit: { name: string; toMetre: number };
  constructor(readonly found: RainsFound, unit: ModelIndexData['lengthUnit']) {
    const k = unit.toMetre > 0 && Number.isFinite(unit.toMetre) ? unit.toMetre : 1;
    this.unit = { name: unit.name, toMetre: k };
    const words = sayer(k, Math.max(0, coordDecimals(k)));
    this.say = (row, total) => words(row.map((v) => v / k), total === undefined ? total : total / k);
    let [d, p] = [0, 0];
    this.roofs = found.roofs.map((r, i): NamedRoof => {
      const marks = r.drains.map(() => '');
      [...r.drains.keys()].sort((a, b) => r.drains[a]!.at[0] - r.drains[b]!.at[0] || r.drains[a]!.at[1] - r.drains[b]!.at[1]).forEach((n) => (marks[n] = `D${++d}`));
      return { ...r, mark: `RF${i + 1}`, area: r.found.pieces.reduce((s, x) => s + x.area, 0), drainMarks: marks, pondMarks: r.found.ponds.map(() => `P${++p}`) };
    });
    const ponds = this.roofs.flatMap((r) => r.found.ponds);
    this.counts = {
      roofs: this.roofs.length, drains: d, ponds: p, deepest: ponds.reduce((m, x) => Math.max(m, x.depth), 0), volume: ponds.reduce((s, x) => s + x.volume, 0),
      low: this.roofs.reduce((s, r) => s + this.low(r), 0), level: this.roofs.reduce((s, r) => s + (r.catches.find((c) => c.to === 'level')?.area ?? 0), 0), guessed: this.roofs.reduce((s, r) => s + r.drains.filter((x) => x.guess).length, 0), tilts: found.tilts.length,
    };
  }
  /** 넣은 물매보다 덜 기운 넓이 */
  private low({ found: { pieces, faces } }: RainRoof): number {
    const { least } = this.found.set;
    return least === undefined ? 0 : pieces.reduce((s, p) => s + (this.gentle(steep(faces[p.face]!.plane)) ? p.area : 0), 0);
  }
  private gentle(slope: number): boolean {
    const { least } = this.found.set;
    return least !== undefined && slope * 100 < least - 5e-3;
  }
  one(v: number): string {
    return this.say([v])[0]!;
  }
  /** 단위를 붙인 길이(피트-인치의 글에는 단위가 들어 있다) */
  long(v: number): string {
    return isFoot(this.unit.toMetre) ? this.one(v) : `${this.one(v)} ${this.unit.name}`;
  }
  private get measure(): string {
    return isFoot(this.unit.toMetre) ? 'ft-in' : this.unit.name;
  }
  private floor({ floor }: RainRoof): string {
    return floor?.name ?? '';
  }
  sink(r: NamedRoof, to: Sink): string {
    return typeof to === 'number' ? r.drainMarks[to]! : uiText(SINK_WORDS[to]);
  }
  /** 물이 가는 데마다: 드레인(물이 오지 않는 것까지), 가장자리, 틈, 모름 */
  private catches(r: NamedRoof): { c: RainCatch; mark: string; name: string }[] {
    const none = (to: number): RainCatch => ({ to, among: [], area: 0, via: 0, covered: 0, gentle: 0, rim: [] });
    const drains = [...r.drains.keys()].sort((a, b) => Number(r.drainMarks[a]!.slice(1)) - Number(r.drainMarks[b]!.slice(1)));
    return [
      ...drains.map((i) => ({ c: r.catches.find((c) => c.to === i) ?? none(i), mark: r.drainMarks[i]!, name: r.drains[i]!.name })),
      ...ORDER.flatMap((to) => ((c) => (c ? [{ c, mark: '', name: [uiText(SINK_WORDS[to as Exclude<Sink, number>]), ...(c.among.length ? [`(${c.among.map((s) => this.sink(r, s)).join(', ')})`] : [])].join(' ') }] : []))(r.catches.find((x) => x.to === to))),
    ];
  }
  private flow({ area, covered }: RainCatch): number | undefined {
    const { fall } = this.found.set;
    return fall === undefined ? undefined : (Math.max(0, area - covered) * fall) / 3600;
  }
  private way(x: number, y: number): string {
    const { north, sure } = this.found;
    const at = ((Math.round((((Math.atan2(x, y) - Math.atan2(north[0], north[1])) * 4) / Math.PI)) % 8) + 8) % 8;
    return uiText(sure ? WAYS[at]! : SIDES[at]!);
  }
  private slopes(r: NamedRoof): Slope[] {
    const by = new Map<string, Slope>();
    const areas = new Map<number, number>();
    for (const p of r.found.pieces) areas.set(p.face, (areas.get(p.face) ?? 0) + p.area);
    for (const [f, area] of areas) {
      const { plane, tag } = r.found.faces[f]!;
      const [slope, mark] = [steep(plane), r.parts.get(tag)!.mark];
      const way = slope < LEVEL ? -1 : (((Math.round((Math.atan2(0 - plane[0], 0 - plane[1]) * 180) / Math.PI) % 360) + 360) % 360);
      const key = `${mark} ${way} ${slope < LEVEL ? 0 : Math.round(slope * 1e4)}`;
      const own = by.get(key) ?? by.set(key, { roof: r, mark, slope: slope < LEVEL ? 0 : slope, way, area: 0 }).get(key)!;
      own.area += area;
    }
    return [...by.values()].sort((a, b) => a.slope - b.slope || b.area - a.area);
  }
  /** 두 판을 견줄 때 */
  totals(): { key: string; name: string; text: string }[] {
    return this.roofs.flatMap((r, i) => {
      const at = `${this.floor(r)} ${this.roofs.slice(0, i).filter((o) => this.floor(o) === this.floor(r)).length}`;
      const name = [this.floor(r), r.mark].filter(Boolean).join(' · ');
      const wet = r.found.ponds.reduce((s, p) => s + p.volume, 0);
      const same = new Map<string, number>();
      return [
        { key: `${at} area`, name, text: `${two(r.area)} m²` },
        { key: `${at} ponds`, name: `${name} ${uiText('고이는 자리')}`, text: r.found.ponds.length ? `${fmtCount(r.found.ponds.length)} (${uiText(`깊이 ${this.one(r.found.ponds.reduce((m, p) => Math.max(m, p.depth), 0))}`)}, ${fmtNum(Number(wet.toFixed(3)))} m³)` : '-' },
        ...this.catches(r).map(({ c, mark, name: own }) => ((n) => (same.set(own, n + 1), { key: `${at} ${own} ${n}`, name: `${name} ${[mark, own].filter(Boolean).join(' ')}`, text: `${two(c.area)} m²` }))(same.get(own) ?? 0)),
      ];
    });
  }

  notes(): string[] {
    const u = uiText;
    const { set, stray, odd, blind, sure, mute } = this.found;
    const { counts: c } = this;
    const covered = this.roofs.some((r) => r.catches.some((x) => x.covered > 0.01));
    return [
      u('지붕과 바깥 바닥의 맨 위에 드러난 면에서 물이 가장 가파른 쪽으로 흐른다고 보고 셈했습니다. 넓이는 위에서 본 것이고, 파라펫과 벽과 받침의 윗면은 넣지 않았습니다.'),
      u('고이는 자리는 물이 나갈 데가 없는 낮은 자리에서 가장 낮은 넘는 자리까지 찬 것입니다. 깊이가 1 mm가 안 되는 것은 세지 않았습니다. 물이 스미거나 마르는 것, 흐르는 물의 두께는 보지 않았습니다.'),
      set.gap === undefined ? u('판과 판 사이의 틈은 메운 것인지 알 수 없어 막힌 것으로 보지 않았습니다. 틈에 닿은 물은 거기로 빠집니다.') : `${u('메운 것으로 본 틈의 폭:')} ${this.long(set.gap)}`,
      ...(set.fall === undefined ? [] : [`${u('비의 세기')} ${fmtNum(set.fall)} mm/h · ${u('모이는 물은 위가 덮인 넓이를 빼고 곱한 것입니다. 드레인과 관이 받아 낼 수 있는지는 말하지 않습니다.')}`]),
      ...(set.least === undefined ? [] : [`${u('덜 기울었다고 알릴 물매:')} ${fmtNum(set.least)} % · ${u('사용자가 넣은 값이고, 앱은 어느 기준에 맞는지 말하지 않습니다.')}`]),
      ...(covered ? [u('위가 덮인 넓이는 위층의 발코니나 처마가 덮은 데입니다. 위의 지붕에서 떨어지는 물은 더하지 않았습니다.')] : []),
      ...(c.level > 0.01 ? [u('평평하게 그린 자리에서는 물이 어느 쪽으로 가는지 알 수 없습니다. 물매를 준 켜를 모형에 그렸는지 확인하세요.')] : []),
      ...(this.found.told ? [`${u(`물매(PitchAngle)가 적힌 판 ${fmtCount(this.found.told)}장 가운데 그린 윗면과 다른 것 ${fmtCount(c.tilts)}장`)} · ${u('물이 가는 데는 모두 그린 면에서 셈했습니다.')}`] : []),
      ...(c.guessed ? [u(`이름으로 알아본 드레인 ${fmtCount(c.guessed)}개`)] : []),
      ...(stray ? [u(`지붕에 놓이지 않아 넣지 않은 드레인 ${fmtCount(stray)}개`)] : []),
      ...(odd ? [u(`형상을 셈하지 못해 넣지 못한 지붕 ${fmtCount(odd)}개`)] : []),
      ...(blind.length ? [`${u('외곽선을 찾지 못해 위가 덮인 데를 모두 건물의 안으로 본 층:')} ${blind.join(' · ')}`] : []),
      u(sure ? '방위는 파일에 적힌 북쪽에서 센 여덟 쪽입니다.' : '파일에 북쪽이 적혀 있지 않아 앞 · 오른쪽 · 뒤 · 왼쪽으로 적었습니다. 앞쪽은 모형의 −Y 쪽입니다.'),
      ...(mute.length ? [`${u('해석 기능이 멈춰 넣지 못한 겹친 파일:')} ${mute.join(' · ')}`] : []),
    ];
  }

  tables(): Table[] {
    const u = uiText;
    const all = (n: number): string => u(`모두 ${fmtCount(n)}개`);
    const { set } = this.found;
    const ponds = this.roofs.flatMap((r) => r.found.ponds.map((p, i) => ({ r, p, i })));
    const { tilts } = this.found;
    return [
      {
        mark: u('물이 가는 데마다 모이는 넓이'), count: this.counts.drains ? u(`드레인 ${fmtCount(this.counts.drains)}개`) : '',
        heads: [u('지붕'), u('번호'), `${u('모이는 넓이')} (m²)`, `${u('고였다가 넘어오는 넓이')} (m²)`, `${u('위가 덮인 넓이')} (m²)`, `${u('가장 완만한 물매')} (%)`, `${u('모이는 물')} (L/s)`, u('가는 데')],
        rows: this.roofs.flatMap((r) => this.catches(r).map(({ c, mark, name }) => [r.mark, mark, two(c.area), c.via > 5e-3 ? two(c.via) : '', c.covered > 5e-3 ? two(c.covered) : '', c.area > 0 ? percent(c.gentle) : '-', ((v) => (v === undefined ? '' : litres(v)))(this.flow(c)), name])),
      },
      ...(ponds.length ? [{
        mark: u('고이는 자리'), count: all(ponds.length),
        heads: [u('번호'), u('지붕'), `${u('고인 깊이')} (${this.measure})`, `${u('고이는 넓이')} (m²)`, `${u('부피')} (m³)`, `${u('흘러드는 넓이')} (m²)`, u('넘치면 가는 데')],
        rows: ponds.map(({ r, p, i }) => [r.pondMarks[i]!, r.mark, p.level === undefined ? '-' : this.one(p.depth), p.level === undefined ? '-' : two(p.area), p.level === undefined ? '-' : fmtNum(Number(p.volume.toFixed(3))), two(r.pools[i]!.feed), this.sink(r, p.to)]),
      }] : []),
      {
        mark: u('지붕마다의 물매'), count: all(this.roofs.length),
        heads: [u('지붕'), u('층'), `${u('넓이')} (m²)`, `${u('가장 완만한 물매')} (%)`, `${u('가장 가파른 물매')} (%)`, ...(set.least === undefined ? [] : [`${u('덜 기운 넓이')} (m²)`]), `${u('평평한 넓이')} (m²)`, `${u('고이는 데로 흐르는 넓이')} (m²)`, `${u('고이는 부피')} (m³)`, u('드레인')],
        rows: this.roofs.map((r) => {
          const list = this.slopes(r).filter((s) => s.area > 0.01);
          const volume = r.found.ponds.reduce((s, p) => s + p.volume, 0);
          return [r.mark, this.floor(r), two(r.area), percent(list[0]?.slope ?? 0), percent(list.at(-1)?.slope ?? 0), ...(set.least === undefined ? [] : [two(this.low(r))]), two(list.reduce((s, x) => s + (x.slope ? 0 : x.area), 0)), two(r.pools.reduce((s, p) => s + p.feed, 0)), volume ? fmtNum(Number(volume.toFixed(3))) : '', fmtCount(r.drains.length)];
        }),
      },
      ...(tilts.length ? [{
        mark: u('적힌 물매와 그린 것이 다른 판'), count: all(tilts.length),
        heads: [u('지붕'), u('이름'), u('판의 종류'), `${u('적힌 물매')} (%)`, `${u('적힌 물매')} (°)`, `${u('그린 물매')} (%)`, `${u('그린 물매')} (°)`, `${u('다른 넓이')} (m²)`],
        rows: tilts.map((t) => [this.roofs[t.roof]?.mark ?? '-', t.name, t.mark || '-', percent(Math.tan(t.said)), degrees(t.said), this.span(t, (a) => percent(Math.tan(a))), this.span(t, degrees), two(t.off)]),
      }] : []),
      {
        mark: u('면마다의 물매'), count: '',
        heads: [u('지붕'), `${u('물매')} (%)`, '1:n', u('흐르는 쪽'), `${u('넓이')} (m²)`, u('판의 종류')],
        rows: this.roofs.flatMap((r) => this.slopes(r).filter((s) => s.area > 5e-3).map((s) => [r.mark, percent(s.slope), ratio(s.slope), s.way < 0 ? u('평평함') : this.turned(s.way), two(s.area), s.mark || '-'])),
      },
    ];
  }
  /** 완만한 것과 가파른 것. 같으면 하나로 */
  private span({ low, high }: RainTilt, say: (angle: number) => string): string {
    return high - low < TILTED ? say(high) : `${say(low)} ~ ${say(high)}`;
  }
  private turned(way: number): string {
    return ((a) => this.way(Math.sin(a), Math.cos(a)))((way * Math.PI) / 180);
  }

  private get id(): ExpressId {
    return [...this.roofs[0]!.parts.values()][0]!.id;
  }
  private cells(pen: Lettering, room: Room): Cell[] {
    const { id } = this;
    const [first, ...rest] = this.tables().map((x) => tableCells([x], { id, layer: LAYER }, pen, room));
    const plans = this.roofs.map((r) => kindCell({ id, layer: LAYER, plate: (...at) => plaque(...at), heads: [], lines: [], rows: [], mark: [r.mark, this.floor(r)].filter(Boolean).join(' · '), count: `${two(r.area)} m²`, art: this.art(r, pen) }, pen));
    return [...first!, ...plans, ...rest.flat()];
  }

  /** 지붕 하나의 평면 */
  private art(r: NamedRoof, pen: Lettering): KindCell['art'] {
    const t = DIM * pen.size;
    const { faces, pieces, ponds } = r.found;
    const whole = [...r.catches.map((c) => c.rim), ...r.blocks].filter((s) => s.length);
    const [x0, y0, x1, y1] = whole.map((s) => boxOf(s)).reduce((m, b) => [Math.min(m[0], b[0]), Math.min(m[1], b[1]), Math.max(m[2], b[2]), Math.max(m[3], b[3])], [Infinity, Infinity, -Infinity, -Infinity]);
    const pad = 1.5 * t;
    const areas = new Map<number, number>();
    for (const p of pieces) areas.set(p.face, (areas.get(p.face) ?? 0) + p.area);
    const shown = [...areas.keys()].filter((f) => areas.get(f)! > 1e-3);
    const low = shown.filter((f) => this.gentle(steep(faces[f]!.plane)));
    const words: { kind: 'arrow' | 'rim' | 'pond' | 'low'; text: string }[] = [
      ...(shown.some((f) => steep(faces[f]!.plane) >= LEVEL) ? [{ kind: 'arrow' as const, text: uiText('물이 흐르는 쪽과 물매') }] : []),
      { kind: 'rim', text: uiText('물이 한 데로 가는 자리') },
      ...(ponds.some((p) => p.level !== undefined) ? [{ kind: 'pond' as const, text: uiText('물이 고이는 자리와 깊이') }] : []),
      ...(low.length ? [{ kind: 'low' as const, text: uiText('넣은 물매보다 덜 기운 면') }] : []),
    ];
    return {
      wide: words.reduce((m, w) => Math.max(m, (3.4 + pen.wide(w.text)) * t), x1 - x0 + 2 * pad), high: y1 - y0 + 2 * pad, below: (1.7 * words.length + 0.3) * t, over: 0,
      draw: (sheet, x, base, room): void => {
        const [dx, dy] = [x + (room - (x1 - x0)) / 2 - x0, base + pad - y0];
        const go = (p: readonly number[]): number[] => p.map((v, i) => v + (i % 2 ? dy : dx));
        const rings = (s: Segs): PlanLine[] => loopsIn(s).map((l) => ({ points: go(l), closed: true }));
        const { id } = this;
        const wall: NonNullable<PlanCut['signs']>[number] = { id, layer: 'IfcWall', lines: r.blocks.flatMap(rings), texts: [] };
        const bold: typeof wall = { id, layer: LAYER, lines: [], texts: [], bold: true };
        const sign: typeof wall = { id, layer: LAYER, lines: [], texts: [] };
        const hatch = (loops: number[][], kind: 'pond' | 'low'): void => void (sheet.fills ??= []).push({ id, layer: LAYER, regions: [loops], mat: uiText(kind === 'pond' ? '물이 고이는 자리와 깊이' : '넣은 물매보다 덜 기운 면'), look: kind === 'pond' ? { tone: 0.8, color: 150, strokes: strokesIn(loops, 1, 0.45 * t) } : { tone: 0.95, color: 30, strokes: strokesIn(loops, -1, 1.1 * t) } });
        const text = (s: string, cx: number, cy: number, left = false): void => void sign.texts.push({ text: s, x: left ? cx + (pen.wide(s) * t) / 2 : cx, y: cy, height: t, width: pen.wide(s) * t, ...(left ? { left: true as const } : {}) });
        const arrow = (cx: number, cy: number, [ux, uy]: P2, half: number): void => {
          const [hx, hy] = [cx + ux * half, cy + uy * half];
          const wing = Math.min(0.5 * t, half);
          sign.lines.push({ points: [cx - ux * half, cy - uy * half, hx, hy], closed: false }, { points: [hx - ux * wing - uy * wing * 0.5, hy - uy * wing + ux * wing * 0.5, hx, hy, hx - ux * wing + uy * wing * 0.5, hy - uy * wing - ux * wing * 0.5], closed: false });
        };
        for (const f of low) for (const p of patchesOf(loopsIn(faces[f]!.segs))) hatch(p.loops.map(go), 'low');
        r.pools.forEach(({ rim }) => rim.length && patchesOf(loopsIn(rim)).forEach((p) => hatch(p.loops.map(go), 'pond')));
        r.pools.forEach(({ rim }) => sign.lines.push(...rings(rim)));
        (sheet.beyond ??= []).push({ id, layer: LAYER, lines: shown.flatMap((f) => rings(faces[f]!.segs)) });
        for (const c of r.catches) bold.lines.push(...rings(c.rim));
        // 글이 들 자리: 드레인, 웅덩이, 면의 차례로 갖는다
        const taken: number[][] = r.drains.map((d) => ring(d.at, 0.8 * t));
        const claim = (cx: number, cy: number, w: number, h: number): void => void taken.push([cx - w / 2, cy - h / 2, cx + w / 2, cy - h / 2, cx + w / 2, cy + h / 2, cx - w / 2, cy + h / 2]);
        const clear = (cx: number, cy: number, w: number, h: number): boolean => taken.every((q) => ((b) => b[0] >= cx + w / 2 || b[2] <= cx - w / 2 || b[1] >= cy + h / 2 || b[3] <= cy - h / 2)(boxOf(q)));
        // 선에 닿지 않는 자리를 먼저
        const drawn = [...r.catches.map((c) => c.rim), ...shown.map((f) => faces[f]!.segs), ...r.pools.map((p) => p.rim), ...r.blocks].flat();
        const plain = ([p, q]: P2, w: number, h: number): boolean => !clipSegments(drawn, [p - w / 2, q - h / 2, p + w / 2, q + h / 2]).length;
        r.drains.forEach((d, i) => {
          const c = r.catches.find((q) => q.to === i);
          bold.lines.push({ points: go(ring(d.at, 0.6 * t)), closed: true });
          sign.lines.push(...rings(d.rim), ...[0, Math.PI / 2].map((a): PlanLine => ({ points: go([d.at[0] - 0.6 * t * Math.cos(a), d.at[1] - 0.6 * t * Math.sin(a), d.at[0] + 0.6 * t * Math.cos(a), d.at[1] + 0.6 * t * Math.sin(a)]), closed: false })));
          const label = `${r.drainMarks[i]} ${two(c?.area ?? 0)} m²`;
          const [w, h] = [pen.wide(label) * t, 1.2 * t];
          const spots: P2[] = [[d.at[0] + 0.9 * t + w / 2, d.at[1]], [d.at[0] - 0.9 * t - w / 2, d.at[1]], [d.at[0], d.at[1] + 1.5 * t], [d.at[0], d.at[1] - 1.5 * t], [d.at[0] + 0.9 * t + w / 2, d.at[1] + 1.4 * t], [d.at[0] - 0.9 * t - w / 2, d.at[1] + 1.4 * t], [d.at[0] + 0.9 * t + w / 2, d.at[1] - 1.4 * t], [d.at[0] - 0.9 * t - w / 2, d.at[1] - 1.4 * t]];
          const inside = spots.filter(([p, q]) => p - w / 2 > x0 - pad && p + w / 2 < x1 + pad && q - h / 2 > y0 - pad && q + h / 2 < y1 + pad && clear(p, q, w, h));
          const spot = inside.find((s) => plain(s, w, h)) ?? inside[0];
          if (!spot) return;
          text(label, spot[0] + dx, spot[1] + dy);
          claim(...spot, w, h);
        });
        ponds.forEach((p, i) => {
          if (p.level === undefined) return;
          const label = `${r.pondMarks[i]} ${uiText(`깊이 ${this.one(p.depth)}`)}`;
          const w = pen.wide(label) * t;
          // 고인 자리 안에 들면 거기에, 아니면 가장 깊은 데의 곁에
          const own = r.pools[i]!.rim.length ? patchesOf(loopsIn(r.pools[i]!.rim)).map((q) => ((b) => seat(q.loops, w + 0.4 * t, 1.6 * t, [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2], { solid: taken, loose: [] }))(boxOf(q.loops[0]!))).find(Boolean) : undefined;
          const spots: P2[] = [...(own ? [own] : []), [p.at[0], p.at[1] + 1.6 * t], [p.at[0], p.at[1] - 1.6 * t], [p.at[0] + w / 2 + t, p.at[1]], [p.at[0] - w / 2 - t, p.at[1]], [p.at[0], p.at[1] + 3.2 * t], [p.at[0], p.at[1] - 3.2 * t]];
          const inside = spots.filter(([a, b]) => a - w / 2 > x0 - pad && a + w / 2 < x1 + pad && b > y0 - pad && b < y1 + pad && clear(a, b, w, 1.2 * t));
          const spot = inside.find((s) => plain(s, w, 1.2 * t)) ?? inside[0];
          if (!spot) return;
          text(label, spot[0] + dx, spot[1] + dy);
          claim(...spot, w, 1.2 * t);
        });
        for (const f of shown.sort((p, q) => areas.get(q)! - areas.get(p)!)) {
          const { plane, segs } = faces[f]!;
          const slope = steep(plane);
          const label = slope < LEVEL ? uiText('평평함') : `${percent(slope)} %`;
          const w = pen.wide(label) * t;
          for (const p of patchesOf(loopsIn(segs))) {
            const b = boxOf(p.loops[0]!);
            // 화살표는 글의 위에 놓인다. 좁으면 글만, 그것도 안 들면 화살표만 줄여서
            const spot = seat(p.loops, Math.max(w, 3 * t) + 0.4 * t, 3.4 * t, [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2], { solid: taken, loose: [] });
            if (!spot) continue;
            const [cx, cy] = [spot[0] + dx, spot[1] + dy];
            text(label, cx, cy - 0.9 * t);
            if (slope >= LEVEL) arrow(cx, cy + 0.7 * t, [0 - plane[0] / slope, 0 - plane[1] / slope], 0.9 * t);
            claim(spot[0], spot[1], Math.max(w, 3 * t), 3.2 * t);
          }
        }
        words.forEach(({ kind, text: s }, k) => {
          const v = base - (0.8 + 1.7 * k) * t;
          const chip = [x, v - 0.6 * t, x + 2.2 * t, v - 0.6 * t, x + 2.2 * t, v + 0.6 * t, x, v + 0.6 * t];
          if (kind === 'arrow') arrow(x + 1.1 * t, v, [1, 0], 0.9 * t);
          else if (kind === 'rim') bold.lines.push({ points: chip, closed: true });
          else hatch([chip], kind), sign.lines.push({ points: chip, closed: true });
          text(s, x + 3 * t, v, true);
        });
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
  /** CSV: 물이 가는 데마다, 고이는 자리마다, 지붕마다, 면마다 */
  csv(): (string | number | null)[][] {
    const u = uiText;
    const { toMetre: k } = this.unit;
    const unit = isFoot(k) ? 'ft' : this.unit.name;
    const real = (v: number | undefined, d = 3): number | null => (v === undefined ? null : Number(v.toFixed(d)));
    const len = (v: number | undefined): number | null => (v === undefined ? null : Number((v / k).toFixed(Math.max(0, coordDecimals(k)))));
    const spot = (r: NamedRoof, at: P2): [number | null, number | null] => [len(at[0] + r.origin[0] + this.shift[0]), len(at[1] + r.origin[1] + this.shift[1])];
    const house = (f: JoineryFloor | null): [string, string] => [f?.house ?? '', !f ? '' : f.house && f.name.startsWith(`${f.house} · `) ? f.name.slice(f.house.length + 3) : f.name];
    const row = (kind: string, r: NamedRoof, rest: (string | number | null)[]): (string | number | null)[] => [u(kind), ...house(r.floor), r.mark, ...rest];
    return [
      [u('구분'), u('건물'), u('층'), u('지붕'), u('번호'), u('이름'), u('가는 데'), `${u('넓이')} (m²)`, `${u('고였다가 넘어오는 넓이')} (m²)`, `${u('위가 덮인 넓이')} (m²)`, `${u('물매')} (%)`, `${u('가장 가파른 물매')} (%)`, u('흐르는 쪽'), `${u('모이는 물')} (L/s)`, `${u('고인 깊이')} (${unit})`, `${u('부피')} (m³)`, `${u('흘러드는 넓이')} (m²)`, `X (${unit})`, `Y (${unit})`, u('비고')],
      ...this.roofs.flatMap((r) => this.catches(r).map(({ c, mark, name }) => row('모이는 넓이', r, [mark, typeof c.to === 'number' ? name : '', typeof c.to === 'number' ? u('드레인') : name, real(c.area), real(c.via), real(c.covered), c.area > 0 ? real(c.gentle * 100) : null, null, '', real(this.flow(c)), null, null, null, ...(typeof c.to === 'number' ? spot(r, r.drains[c.to]!.at) : ([null, null] as const)), typeof c.to === 'number' && r.drains[c.to]!.guess ? u('이름으로 알아봄') : '']))),
      ...this.roofs.flatMap((r) => r.found.ponds.map((p, i) => row('고이는 자리', r, [r.pondMarks[i]!, '', this.sink(r, p.to), p.level === undefined ? null : real(p.area), null, null, null, null, '', null, p.level === undefined ? null : len(p.depth), p.level === undefined ? null : real(p.volume, 4), real(r.pools[i]!.feed), ...spot(r, p.at), '']))),
      ...this.roofs.map((r) => ((l) => row('지붕의 합계', r, ['', '', '', real(r.area), null, null, real((l[0]?.slope ?? 0) * 100), real((l.at(-1)?.slope ?? 0) * 100), '', null, null, real(r.found.ponds.reduce((s, p) => s + p.volume, 0), 4), real(r.pools.reduce((s, p) => s + p.feed, 0)), null, null, this.found.set.least === undefined ? '' : `${u('덜 기운 넓이')} ${two(this.low(r))} m²`]))(this.slopes(r).filter((s) => s.area > 0.01))),
      ...this.roofs.flatMap((r) => this.slopes(r).filter((s) => s.area > 5e-3).map((s) => row('면', r, [s.mark, '', '', real(s.area), null, null, real(s.slope * 100), null, s.way < 0 ? u('평평함') : this.turned(s.way), null, null, null, null, null, null, this.gentle(s.slope) ? u('넣은 물매보다 덜 기운 면') : '']))),
      ...this.found.tilts.map((t): (string | number | null)[] => [u('적힌 물매와 그린 것이 다른 판'), ...house(t.floor), this.roofs[t.roof]?.mark ?? '', t.mark, t.name, '', real(t.off), null, null, real(Math.tan(t.low) * 100), real(Math.tan(t.high) * 100), '', null, null, null, null, null, null, `${u('적힌 물매')} ${percent(Math.tan(t.said))} % (${degrees(t.said)}°)`]),
    ];
  }
  /** 장면 좌표에 더하면 파일의 좌표(m)가 되는 것 */
  shift: readonly [number, number] = [0, 0];
}
const ring = ([x, y]: P2, r: number): number[] => Array.from({ length: 16 }, (_, k) => [x + r * Math.cos((Math.PI * k) / 8), y + r * Math.sin((Math.PI * k) / 8)]).flat();
