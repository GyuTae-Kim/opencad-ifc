/**
 * 구멍 도면을 종이에 놓는다(100차, 순수 — DOM 없음): 앞에 구멍의 표, 이어서 층마다의 평면과 벽 · 보마다의 정면. 셈은 holegauge.ts, 칸은 kindcell.ts · joinerysheet.ts layCells, 치수 줄은 chains.ts, DXF는 dxf.ts.
 *
 * - 평면: 구멍이 있는 데를 잘라 그린다. 바닥판의 구멍에는 번호와 크기와, 축(없으면 벽면)에서 잰 두 치수. 2 m 안에 모인 구멍은 한 줄로 이어 적는다. 벽과 보의 구멍에는 번호와 축에서의 거리만, 그 벽의 그림의 번호와 보는 쪽
 * - 벽의 그림: 보이는 벽의 귀와 곁에 선 벽의 면에서 구멍의 가운데까지(아래), 축에서(위), 층 바닥에서 고른 높이까지(왼쪽). 보면 위아래로 남는 춤(오른쪽)
 * - 그림에 놓지 못한 치수는 말없이 빼지 않고 어느 구멍인지 적는다. 값은 표에 모두 있다
 * - 결정(2026-12-26) 축척: 그림마다 같은 축척이되, 용지에 들지 않는 그림만 저마다 더 작게 그리고 그 축척을 머리에 적는다. 긴 벽 하나 때문에 모든 구멍이 점이 되지 않게. DXF는 늘 1:1이다
 * - 일의 양: 그림마다 구멍의 수 × 놓아 볼 자리의 수
 */
import type { ExpressId } from '../contracts';
import { chainsOf, DIM, type Chains, type View } from './chains';
import { coordDecimals } from './dxf';
import { isFoot, isRough, lengthNumber, sayer, type Say } from './footinch';
import { fmtCount } from './format';
import { sparesIn, type HoleItem, type HolePlan, type HoleView, type HolesMade, type P2, type Ref } from './holegauge';
import type { HoleKind, HoleSet, Level, SpareRule } from './holebook';
import type { HolesFound } from './holejobs';
import { drop } from './interiormarks';
import { layCells, widthFor, wrapped, type Cell, type Room } from './joinerysheet';
import { kindCell } from './kindcell';
import { DOUBTS, FITS, isJoin, type PassRow } from './pass';
import { clipSegments, type Paced, type PlanCut, type PlanLine } from './plancut';
import { widthOf, type Lettering, type TextLine } from './roomtext';
import { uiText } from './screen';
import { boxOf, meets, readable, type Box } from './shelf';
import { crosses, crossesBox, Taken } from './sidetags';
import type { Quad } from './walldims';

/** DXF에 적는 글자: 1:50에서 2.5 mm */
export const HOLE_PEN: Lettering = { size: 0.625, wide: widthOf };
type Sign = NonNullable<PlanCut['signs']>[number];
const LAYER = 'IfcOpeningElement';
/** 한 줄로 이어 적는 구멍 사이의 거리(m)와 그림의 둘레에 두는 거리 */
const NEAR = 2;
const AROUND = 0.8;
/** 그림을 줄여 보는 배수들 */
const FOLDS = [1, 2, 4, 5, 10, 20, 40, 100, 200];
/** 이름표를 놓아 볼 거리(글자 높이의 비)와 방향, 무엇을 덮거나 지난 자리의 값 */
const SPOTS = [0.35, 1.2, 2.4, 3.8, 5.5, 7.5, 10, 13, 17, 22, 28];
const ROUND: readonly P2[] = [[1, 1], [-1, 1], [1, -1], [-1, -1], [0, 1], [0, -1], [1, 0], [-1, 0], [0.5, 1], [-0.5, 1], [0.5, -1], [-0.5, -1], [1, 0.5], [-1, 0.5], [1, -0.5], [-1, -0.5]];
const CLASH = 10;
export const LEVEL_WORDS: Readonly<Record<Level, string>> = { low: '구멍의 밑', mid: '구멍의 가운데', high: '구멍의 위' };
const WAYS: Readonly<Record<Ref['way'], string>> = { right: '오른쪽', left: '왼쪽', up: '위쪽', down: '아래쪽' };
const FROM: Readonly<Record<Exclude<Ref['from'], 'axis'>, string>> = { wall: '벽면', slab: '바닥판의 끝', end: '벽의 귀' };

/** 여유를 다르게 넣는 갈래의 이름 */
export const KIND_WORDS: Readonly<Record<HoleKind, string>> = { pipe: '배관', duct: '덕트', cable: '전선관과 케이블' };

/** 센 것 */
export interface HoleCounts {
  holes: number;
  slabs: number;
  walls: number;
  beams: number;
  /** 난 개구부가 모자란 것, 이미 맞게 난 것, 확실하지 않은 것, 그림을 낼 수 없는 것 */
  short: number;
  done: number;
  unsure: number;
  blind: number;
  /** 넣은 한계보다 작은 보의 구멍 */
  past: number;
  /** 보온이 지나지 않는 것 */
  bare: number;
  /** 여유를 더하지 않은 것, 여유까지 더하면 맞춘 요청보다 큰 것, 지나는 관이 없는 요청(101차) */
  plain: number;
  tight: number;
  idle: number;
  rough: number;
}
/** 이제까지 그린 것과 놓지 못한 치수로 보아 용지에 들 수 있는지. 아니면 거기서 그친다 */
type Roomy = (left: readonly string[]) => boolean;
type Draw = (pic: Pic, roomy: Roomy) => readonly string[];
/** 그림 하나를 이루는 것들(종이에 놓을 크기의 m) */
class Pic {
  readonly cut: { id: ExpressId; layer: string; lines: PlanLine[] }[] = [];
  readonly thin: { id: ExpressId; layer: string; lines: PlanLine[] }[] = [];
  readonly dash: { id: ExpressId; layer: string; lines: PlanLine[] }[] = [];
  readonly signs: Sign[] = [];
  readonly dims: Sign[] = [];
  /** 놓은 글과 선, 그리고 구멍들: 보조선은 다른 구멍을 지나도 되지만 글은 안 된다 */
  readonly taken: Taken;
  readonly holes: Taken;
  /** 글이 덮으면 안 되는 선: 부재의 윤곽 · 치수 · 지시선. 축과 앞에 선 것은 taken에만 있다 */
  readonly hard: Taken;
  constructor(readonly pen: Lettering) {
    // 줄인 그림에서도 칸 하나에 글 몇 개만 든다
    const size = 6 * DIM * pen.size;
    [this.taken, this.holes, this.hard] = [new Taken(size), new Taken(size), new Taken(size)];
  }
  get t(): number {
    return DIM * this.pen.size;
  }
  text(text: string, x: number, y: number, turn = 0): TextLine {
    return { text, x, y, height: this.t, width: this.pen.wide(text) * this.t, ...(turn ? { turn } : {}) };
  }
  /** 네모 q에 글이나 구멍이 있는지 */
  full(q: Quad, b = boxOf(q.flat())): boolean {
    return this.taken.said(q, undefined, b) || this.holes.said(q, undefined, b);
  }
  /** 그은 선들을 비킬 것으로 적어 둔다 */
  lined(list: readonly { lines: readonly PlanLine[] }[], hard = false): void {
    for (const l of list.flatMap((e) => e.lines)) for (const [a, b, c, d] of pairs(l.closed ? loopSegs(l.points) : loopSegs(l.points).slice(0, -4))) this.taken.line([a!, b!], [c!, d!]), hard && this.hard.line([a!, b!], [c!, d!]);
  }
  /** 모든 점과 글의 상자 */
  box(): Box {
    const points = [...this.cut, ...this.thin, ...this.dash, ...this.signs, ...this.dims].flatMap((e) => e.lines.map((l) => boxOf(l.points)));
    const texts = [...this.signs, ...this.dims].flatMap((e) => e.texts.map((l) => boxOf(quadOf(l).flat())));
    return [...points, ...texts].reduce<Box>((m, b) => [Math.min(m[0], b[0]), Math.min(m[1], b[1]), Math.max(m[2], b[2]), Math.max(m[3], b[3])], [Infinity, Infinity, -Infinity, -Infinity]);
  }
}
/** 글이 차지하는 네모. pad만큼 둘레를 둔다 */
function quadOf({ x, y, width, height, turn = 0 }: TextLine, pad = 0): Quad {
  const [w, h] = [width / 2 + pad, height / 2 + pad];
  if (!turn) return [[x - w, y - h], [x + w, y - h], [x + w, y + h], [x - w, y + h]];
  const a = (turn * Math.PI) / 180;
  const [c, s] = [Math.cos(a), Math.sin(a)];
  return [[-w, -h], [w, -h], [w, h], [-w, h]].map(([p, q]): P2 => [x + p! * c - q! * s, y + p! * s + q! * c]) as Quad;
}
/** 글의 네모(돌지 않은 것)와 상자 사이의 거리와, 두 가운데의 거리 */
const lagOf = (q: Quad, b: Box): [number, number] => ((a) => [Math.hypot(Math.max(0, a[0] - b[2], b[0] - a[2]), Math.max(0, a[1] - b[3], b[1] - a[3])), Math.hypot(a[0] + a[2] - b[0] - b[2], a[1] + a[3] - b[1] - b[3]) / 2])(boxOf(q.flat()));
const squareOf = ([x0, y0, x1, y1]: Box): Quad => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]] as Quad;
const dot = (a: Readonly<P2>, b: Readonly<P2>): number => a[0] * b[0] + a[1] * b[1];
const low = (l: readonly number[]): number => l.reduce((m, v) => Math.min(m, v), Infinity);
const high = (l: readonly number[]): number => l.reduce((m, v) => Math.max(m, v), -Infinity);
/** 1 mm 안에서 같은 자리는 하나로 */
const merged = (l: readonly number[], gap = 1e-3): number[] => [...l].sort((a, b) => a - b).filter((v, i, all) => !i || v - all[i - 1]! > gap);
const loopSegs = (p: readonly number[]): number[] => p.flatMap((_, i) => (i % 2 ? [] : [p[i]!, p[i + 1]!, p[(i + 2) % p.length]!, p[(i + 3) % p.length]!]));

/** 구멍 도면 한 벌. files는 함께 본 겹친 파일들의 이름 */
export class HoleBoard {
  readonly counts: HoleCounts;
  private readonly k: number;
  private readonly say: Say;
  private readonly spareAt: (x: PassRow) => number;
  constructor(
    readonly found: HolesFound,
    readonly made: HolesMade,
    private readonly unit: { name: string; toMetre: number },
    private readonly set: HoleSet,
    private readonly files: readonly string[] = [],
  ) {
    const k = (this.k = unit.toMetre > 0 && Number.isFinite(unit.toMetre) ? unit.toMetre : 1);
    const words = sayer(k, Math.max(0, coordDecimals(k) - 1));
    this.say = (row, total) => words(row.map((v) => v / k), total === undefined ? total : total / k);
    this.spareAt = sparesIn(found, set);
    const { items, views } = made;
    const count = (is: (x: HoleItem) => unknown): number => items.filter(is).length;
    const beams = new Set(views.filter((v) => v.beam).flatMap((v) => v.holes));
    this.counts = { holes: items.length, slabs: count((x) => x.slab), walls: count((x) => !x.slab && !beams.has(x)), beams: beams.size, short: count((x) => this.lacks(x)), done: count((x) => x.hole.state === 'hole' && !this.lacks(x)), unsure: count((x) => x.hole.state === 'unsure'), blind: count((x) => x.blind), past: count((x) => this.beyond(x).length), bare: count((x) => x.wrap.stops), plain: count((x) => !x.spare), tight: count((x) => this.shortBy(x.ask).length), idle: this.idle().length, rough: items.flatMap((x) => [this.sizeOf(x), ...x.refs.map((r) => this.one(r.far))]).filter((t) => t.split(' × ').some(isRough)).length };
  }
  one(v: number): string {
    return this.say([v])[0]!;
  }
  /** 부호를 적은 높이 */
  level(v: number): string {
    const text = this.one(Math.abs(v));
    return /[1-9]/.test(text) ? `${v < 0 ? '-' : '+'}${text}` : '±0';
  }
  sizeOf({ need: { dia, w, h }, blind }: HoleItem): string {
    return blind ? uiText('크기를 알 수 없음') : dia ? `Ø${this.one(dia)}` : `${this.one(w)} × ${this.one(h)}`;
  }
  /** 난 개구부가 모자라는지. 1 mm까지는 모자란 것이 아니다. 네모나 원이 아닌 개구부는 관에서 구멍 벽까지의 거리로도 본다 */
  private lacks(x: HoleItem): boolean {
    const { made, hole } = x;
    return hole.state === 'short' || (!!made && (made.round > 1e-3 || !!made.short?.some((v) => v > 1e-3))) || (hole.state === 'hole' && hole.gap !== null && hole.gap < x.spare - 1e-3);
  }
  /** 넣은 한계보다 작은 것들 */
  private beyond({ beam }: HoleItem): string[] {
    const { rest, end } = this.set;
    if (!beam) return [];
    return [
      ...(rest !== undefined && Math.min(beam.up, beam.down) < rest - 5e-5 ? [uiText(`남는 춤이 넣은 한계 ${this.one(rest)}보다 작음`)] : []),
      ...(end !== undefined && Math.min(beam.left, beam.right) < end - 5e-5 ? [uiText(`보의 끝에서의 거리가 넣은 한계 ${this.one(end)}보다 작음`)] : []),
    ];
  }
  /** 구멍의 상태와, 난 개구부의 크기와 모자라는 만큼 */
  stateOf(x: HoleItem): string {
    const { made, hole } = x;
    const size = made ? (made.dia ? `Ø${this.one(made.dia)}` : `${this.one(made.w)} × ${this.one(made.h)}`) : '';
    if (hole.state === 'unsure') return [uiText('확실하지 않음'), size].filter(Boolean).join(' ');
    if (hole.state === 'none') return uiText('구멍 없음');
    if (!this.lacks(x)) return [uiText('구멍 있음'), size].filter(Boolean).join(' ');
    const by = this.shortBy(made);
    return `${uiText(hole.state === 'short' ? '구멍 모자람' : '여유 모자람')}${size ? ` ${size}` : ''}${by.length ? `: ${by.join(' · ')}` : ''}`;
  }
  /** 구멍이 난 개구부나 요청 밖으로 나간 쪽과 만큼 */
  private shortBy(made: HoleItem['made']): string[] {
    return made?.short ? (['left', 'right', 'down', 'up'] as const).flatMap((w, i) => (made.short![i]! > 1e-3 ? [`${uiText(WAYS[w])} ${this.one(made.short![i]!)}`] : [])) : made && made.round > 1e-3 ? [`${uiText('반지름')} ${this.one(made.round)}`] : [];
  }
  /** 맞춘 구멍 요청의 글: 담기는지(관으로 본 것), 요청의 크기, 여유까지 든 구멍이 나간 만큼 */
  askText({ hole, ask }: HoleItem): string {
    if (!hole.fit) return '-';
    const [size, by] = [ask ? (ask.dia ? `Ø${this.one(ask.dia)}` : `${this.one(ask.w)} × ${this.one(ask.h)}`) : '', this.shortBy(ask)];
    return `${uiText(FITS[hole.fit])}${size ? ` ${size}` : ''}${by.length ? `${hole.fit === 'in' ? `, ${uiText('여유까지는 모자람')}` : ''}: ${by.join(' · ')}` : ''}`;
  }
  /** 지나는 관이 없는 구멍 요청: 이름과 층 */
  private idle(): string[] {
    const { r, whom } = this.found;
    const met = new Set(r.list.map((x) => x.ask));
    const names = new Map(r.asks.filter((a) => !met.has(a.ask)).map((a) => [a.ask, `${whom(a.ask).name || `#${whom(a.ask).id}`}${a.floor ? ` (${a.floor.name})` : ''}`]));
    return [...names.values()];
  }
  /** 갈래와 크기마다의 여유 */
  private spares(): string {
    const { spare, by = [] } = this.set;
    const of = ({ kind, to }: SpareRule): string => `${uiText(kind ? KIND_WORDS[kind] : '모든 관')}${to === undefined ? '' : ` ${uiText(`크기 ${this.one(to)}까지`)}`}`;
    return [...by.map((r) => `${of(r)} ${this.one(r.spare)}`), `${uiText('그 밖')} ${this.one(spare)}`].join(' · ');
  }
  /** 자리의 글: 「A에서 오른쪽 1200」 */
  placeOf({ refs }: Pick<HoleItem, 'refs'>): string[] {
    return refs.map((r) => ((name, far) => uiText(r.way === 'right' ? `${name}에서 오른쪽으로 ${far}` : r.way === 'left' ? `${name}에서 왼쪽으로 ${far}` : r.way === 'up' ? `${name}에서 위쪽으로 ${far}` : `${name}에서 아래쪽으로 ${far}`))(r.from === 'axis' ? r.tag : uiText(FROM[r.from]), this.one(r.far)));
  }
  /** 든 관들의 크기 */
  pipesOf({ rows, wrap }: HoleItem): string {
    if (rows.length > 1) return uiText(`관 ${fmtCount(rows.length)}개`);
    const [{ dia, w, h }] = rows as [HoleItem['rows'][number]];
    const by = wrap.thick ? wrap.thick * 2 : 0;
    const size = dia ? `Ø${this.one(dia - by)}` : `${this.one(w - by)} × ${this.one(h - by)}`;
    return wrap.thick ? uiText(`${size} + 보온 ${this.one(wrap.thick)}`) : size;
  }
  /** 구멍마다 더 알릴 것들(번호 없이) */
  notesOf(x: HoleItem): string[] {
    const { hole, lean, wrap, beam, rows } = x;
    const way = ([a, b]: P2): string => [...(Math.abs(a) > 1e-3 ? [`${uiText(WAYS[a > 0 ? 'right' : 'left'])} ${this.one(Math.abs(a))}`] : []), ...(Math.abs(b) > 1e-3 ? [`${uiText(WAYS[b > 0 ? 'up' : 'down'])} ${this.one(Math.abs(b))}`] : [])].join(' · ');
    const angle = Number(hole.angle.toFixed(1));
    return [
      ...(hole.doubt ? [uiText(DOUBTS[hole.doubt])] : []),
      ...(lean ? [uiText(x.slab ? `비스듬히 지남(${angle}°): 윗면에서는 가운데에서 ${way(lean[0])}, 아랫면에서는 ${way(lean[1])}` : `비스듬히 지남(${angle}°): 보는 쪽 면에서는 가운데에서 ${way(lean[0])}, 뒤쪽 면에서는 ${way(lean[1])}`)] : []),
      ...(hole.turn > 0.05 && !hole.dia ? [uiText(`네모가 ${Number(hole.turn.toFixed(1))}° 돌아감`)] : []),
      ...(rows.length > 1 ? [`${uiText('함께 지나는 관:')} ${rows.map((r) => (r.dia ? `Ø${this.one(r.dia)}` : `${this.one(r.w)} × ${this.one(r.h)}`)).join(' · ')}`] : []),
      ...(wrap.stops ? [uiText('보온은 이 부재를 지나지 않음')] : []),
      ...(beam ? [uiText(`위로 남는 춤 ${this.one(beam.up)}, 아래로 남는 춤 ${this.one(beam.down)}, 보의 왼쪽 끝에서 ${this.one(beam.left)}, 오른쪽 끝에서 ${this.one(beam.right)}`)] : []),
      ...this.beyond(x),
    ];
  }
  private called({ no, beam, cls }: Pick<HoleView, 'no' | 'beam' | 'cls'>): string {
    return `${uiText(beam ? '보' : /^IfcWall/.test(cls) ? '벽' : '부재')} ${no}`;
  }
  /** 그림의 이름 */
  titleOf({ no, name, floor, t, beam, cls }: HoleView): string {
    return [this.called({ no, beam, cls }), ...(floor ? [floor.name] : []), ...(name ? [name] : []), ...(/^Ifc(Wall|Beam)/.test(cls) ? [] : [cls]), uiText(`두께 ${this.one(t)}`)].join(' · ');
  }
  planName({ floor }: HolePlan): string {
    return `${floor?.name ?? uiText('층 없음')} · ${uiText('구멍 평면')}`;
  }
  whereOf(x: HoleItem): string {
    if (x.slab) return uiText('바닥판');
    const v = this.made.views.find((o) => o.no === x.cell);
    return v ? this.called(v) : uiText('굽은 벽');
  }

  private heads(): string[] {
    const { counts: c, set, found } = this;
    const n = fmtCount;
    return [
      uiText(`설비가 지나는 구멍 ${n(c.holes)}개: 바닥판 ${n(c.slabs)}개, 벽 ${n(c.walls)}개, 보 ${n(c.beams)}개`),
      set.by?.length ? `${uiText('크기: 관의 바깥(보온이 지나면 보온의 바깥)에 사방으로 여유를 더한 것입니다. 비스듬히 지나면 두 면의 단면을 모두 담습니다.')} ${uiText('여유:')} ${this.spares()}` : set.spare ? uiText(`크기: 관의 바깥(보온이 지나면 보온의 바깥)에 사방으로 여유 ${this.one(set.spare)}를 더한 것입니다. 비스듬히 지나면 두 면의 단면을 모두 담습니다.`) : uiText('크기: 여유를 넣지 않아 관의 바깥(보온이 지나면 보온의 바깥) 그대로입니다. 비스듬히 지나면 두 면의 단면을 모두 담습니다.'),
      uiText('자리: 모두 구멍의 가운데에서 잰 거리입니다. 오른쪽과 위쪽은 바닥판의 구멍이면 평면에서, 벽과 보의 구멍이면 그 그림에서 본 것이고, 벽의 구멍은 벽을 따라 잽니다.'),
      uiText('높이: 파일에 적힌 층 높이(±0)에서 잽니다. 마감 바닥의 높이인지 골조의 높이인지는 파일에 적혀 있지 않습니다. 벽 앞 바닥판의 윗면이 다르면 그림에 그 높이를 적습니다.') + ` ${uiText(set.level === 'low' ? '그림의 치수는 구멍의 밑까지입니다.' : set.level === 'high' ? '그림의 치수는 구멍의 위까지입니다.' : '그림의 치수는 구멍의 가운데까지입니다.')}`,
      ...(this.made.views.length ? [uiText('벽과 보의 그림: 평면의 물방울 표시에 든 번호가 그림의 번호이고, 뾰족한 쪽으로 마주 보고 그린 것입니다. 둥근 이름이 붙은 파선은 축입니다.')] : []),
      ...(set.join === undefined ? [] : [uiText(`가장자리 사이가 ${this.one(set.join)} 안인 구멍은 하나로 묶었습니다.`)]),
      ...(this.made.items.some(({ hole, spare }) => isJoin(hole) && hole.rows.some((i) => this.spareAt(found.r.list[i]!) < spare - 1e-9)) ? [uiText('여유가 다른 관을 함께 묶은 구멍에는 그 가운데 큰 여유를 더했습니다.')] : []),
      ...(found.r.asked ? [uiText('구멍 요청: 요청에 담기는지는 관으로 보고, 여유까지 더한 구멍이 요청보다 크면 어느 쪽으로 얼마나 큰지 적습니다.')] : []),
      ...(c.idle ? [`${uiText(`지나는 관이 없어 넣지 않은 구멍 요청 ${n(c.idle)}개:`)} ${this.idle().join(' · ')}`] : []),
      ...(c.unsure ? [uiText(`확실하지 않은 구멍 ${n(c.unsure)}개: 까닭은 그림 밑에 있습니다.`)] : []),
      ...(found.twins ? [uiText(`같은 자리에 두 번 적힌 구멍 ${n(found.twins)}개는 한 번만 셌습니다.`)] : []),
      ...(this.files.length ? [`${uiText('함께 본 겹친 파일:')} ${this.files.join(' · ')}`] : []),
    ];
  }

  /** 구멍의 표. 한 쪽에 다 들지 않으면 여러 칸으로, 용지보다 넓으면 둘로 나눈다 */
  private table(pen: Lettering, { w: wide, h: tall }: Room): Cell[] {
    const t = DIM * pen.size;
    const { items } = this.made;
    const asked = this.found.r.asked > 0;
    const long = isFoot(this.k) ? 'ft-in' : this.unit.name;
    const heads = [uiText('번호'), uiText('층'), uiText('부재'), `${uiText('구멍 크기')} (${long})`, `${uiText('관')} (${long})`, uiText('자리'), uiText('밑'), uiText('가운데'), uiText('위'), uiText('계통'), uiText('구멍 상태'), ...(asked ? [uiText('구멍 요청')] : [])];
    const rows = items.map((x) => [x.no, x.floor?.name ?? uiText('층 없음'), this.whereOf(x), this.sizeOf(x), this.pipesOf(x), this.placeOf(x).join(' · ') || '-', ...(x.slab ? ['-', '-', '-'] : x.blind ? ['-', this.level(x.mid), '-'] : [x.low, x.mid, x.high].map((v) => this.level(v))), x.systems.join(' · ') || '-', this.stateOf(x), ...(asked ? [this.askText(x)] : [])]);
    const most = Math.max(4, Math.floor((Math.min(tall, 400 * t) / t - 40) / 1.75));
    const plate = (x: number, y: number, w: number, h: number): PlanLine => ((a, b) => ({ points: [x - a, y - b, x + a, y - b, x + a, y + b, x - a, y + b], closed: true }))(w / 2 + h * 0.6, h * 0.85);
    const put = (at: readonly number[], more: boolean): Cell[] =>
      Array.from({ length: Math.ceil(rows.length / most) }, (_, i) => ({ ...kindCell({ id: 0, layer: LAYER, mark: uiText('구멍의 표') + (i || more ? ` ${uiText('(이어서)')}` : ''), plate, count: uiText(`${fmtCount(items.length)}개`), rows: [], heads: at.map((c) => heads[c]!), lines: rows.slice(i * most, (i + 1) * most).map((r) => ({ words: at.map((c) => r[c]!) })), art: null }, pen), key: `table ${i}`, alone: true as const }));
    const all = heads.map((_, i) => i);
    const whole = put(all, false);
    return whole.every((c) => c.w <= wide) ? whole : [...put([0, 1, 2, 3, 4, 5], false), ...put([0, ...all.slice(6)], true)];
  }

  /**
   * 같은 글자로 그린 그림은 다시 그리지 않는다: 용지를 가로와 세로로 놓아 볼 때.
   * 글을 놓기 전에도 용지를 넘는 그림(fits가 거짓)은 거기서 그치고(null) 그 상자만 남긴다. 이름표를 놓는 셈이 가장 길고, 놓으면 그림은 커지기만 한다(109차)
   */
  private sketches = new Map<string, { pic: Pic; left: readonly string[]; box: Box; whole: boolean }>();
  private sketched = '';
  private drawn(key: string, pen: Lettering, draw: Draw, fits: (b: Box, left: readonly string[]) => boolean): { pic: Pic; left: readonly string[]; box: Box } | null {
    const of = `${pen.size} ${pen.least}`;
    if (of !== this.sketched) (this.sketches = new Map()), (this.sketched = of);
    let own = this.sketches.get(key);
    if (!own || (!own.whole && fits(own.box, own.left))) {
      const pic = new Pic(pen);
      let whole = true;
      const left = draw(pic, (now) => (whole = fits(pic.box(), now)));
      this.sketches.set(key, (own = { left, pic, box: pic.box(), whole }));
    }
    return own.whole ? own : null;
  }
  /** 그림 하나의 칸: 용지에 들 때까지 줄여 본다 */
  private cell(key: string, id: ExpressId, mark: string, title: string, rows: (left: readonly string[]) => string[], draw: (f: number) => Draw, pen: Lettering, room: Room): Cell {
    const t = DIM * pen.size;
    const pad = 0.6 * t;
    const last = FOLDS[FOLDS.length - 1]!;
    let out!: Cell;
    for (const f of FOLDS) {
      const scale = f === 1 ? '' : ` · ${uiText('축척')} 1:${Math.round(pen.size * 80 * f)}`;
      const headsIn = (w: number): string[] => wrapped(title + scale, (w - 2 * pad - (mark ? 3.4 * t : 0)) / t, pen.wide);
      const linesIn = (w: number, left: readonly string[]): string[] => rows(left).flatMap((s) => wrapped(s, (w - 2 * pad) / t, pen.wide));
      const talls = (heads: readonly string[], lines: readonly string[]): [number, number] => [heads.length * 1.6 * t + 1.2 * t, lines.length ? lines.length * 1.6 * t + pad : 0];
      // 머리와 밑의 글은 칸이 용지만큼 넓을 때 가장 낮다
      const own = this.drawn(`${key} ${f}`, pen, draw(f), ([x0, y0, x1, y1], left) => f === last || (x1 - x0 + 2 * pad <= room.w && (room.h === Infinity || ((h) => y1 - y0 + 2 * pad + h[0] + h[1] <= room.h)(talls(headsIn(room.w), linesIn(room.w, left))))));
      if (!own) continue;
      const { pic, left } = own;
      const [x0, y0, x1, y1] = own.box;
      const w = Math.max(x1 - x0 + 2 * pad, 26 * t);
      const [heads, lines] = [headsIn(w), linesIn(w, left)];
      const [head, foot] = talls(heads, lines);
      const tall = y1 - y0 + 2 * pad;
      out = {
        w, head, tall, foot, drop: pad - y0, key, marked: false,
        put: (sheet, x, top, base, floor, lowest) => {
          const sign: Sign = { id, layer: LAYER, lines: [], texts: [] };
          const text = (s: string, at: number, y: number): void => void sign.texts.push({ text: s, x: at + (pen.wide(s) * t) / 2, y, height: t, width: pen.wide(s) * t, left: true });
          sign.lines.push({ points: [x, lowest, x + w, lowest, x + w, top, x, top], closed: true });
          const cut = top - head;
          sign.lines.push({ points: [x, cut, x + w, cut], closed: false });
          if (lines.length) sign.lines.push({ points: [x, floor, x + w, floor], closed: false });
          if (mark) {
            const [lx, ly] = [x + pad + 1.2 * t, (top + cut) / 2 - 0.2 * t];
            sign.lines.push(drop(lx, ly, pen.wide(mark) * t, t, [0, 1]));
            sign.texts.push({ text: mark, x: lx, y: ly, height: t, width: pen.wide(mark) * t });
          }
          heads.forEach((s, n) => text(s, x + pad + (mark ? 3.2 * t : 0), top - 0.6 * t - (0.8 + 1.6 * n) * t));
          lines.forEach((s, n) => text(s, x + pad, floor - pad / 2 - (0.8 + 1.6 * n) * t));
          sheet.signs!.push(sign);
          const dx = x + (w - x1 + x0) / 2 - x0;
          const go = (l: PlanLine): PlanLine => ({ ...l, points: l.points.map((v, i) => v + (i % 2 ? base : dx)) });
          const moved = <T extends { lines: PlanLine[] }>(list: readonly T[]): T[] => list.map((e) => ({ ...e, lines: e.lines.map(go) }));
          const said = (list: readonly Sign[]): Sign[] => moved(list).map((e) => ({ ...e, texts: e.texts.map((l) => ({ ...l, x: l.x + dx, y: l.y + base })) }));
          sheet.elements.push(...moved(pic.cut));
          (sheet.beyond ??= []).push(...moved(pic.thin));
          (sheet.overhead ??= []).push(...moved(pic.dash));
          sheet.signs!.push(...said(pic.signs));
          sheet.tags!.push(...said(pic.dims));
        },
      };
      if (w <= room.w && head + tall + foot <= room.h) break;
    }
    return out;
  }

  /** 줄인 그림에서도 치수는 온 값이다 */
  private scaled(f: number): Say {
    return (row, total) => this.say(row.map((v) => v * f), total === undefined ? total : total * f);
  }
  /**
   * 번호와 크기를 구멍 곁의 빈 데에. 멀면 지시선을 긋는다. 글은 다른 글 · 구멍 · 윤곽 · 치수 · 지시선을 덮지 않고, 지시선은 다른 글과 다른 구멍을 지나지 않는 데를 먼저 고른다(101차).
   * 다 놓은 뒤에도 무엇을 덮거나 지나는 것은 걷고 다시 놓아 본다. 그래도 남으면 지시선이 구멍의 변 어디에서든 나와 비스듬히 가는 자리까지 넓혀 본다(108차 — 한 줄로 늘어선 구멍 열다섯에서 가운데 것들이 빈 데를 두고도 치수선을 덮었다).
   * 놓지 못하면 가장 덜 겹치는 데. 일의 양: 구멍의 수 × 자리 백여 개 × 네 번까지, 남은 것마다 자리 수천 개 × 두 번까지
   */
  private labels(pic: Pic, sign: Sign, list: readonly { words: string; box: Box }[], home?: Box): void {
    const { t, pen } = pic;
    interface Put {
      cost: number;
      text: TextLine;
      line: [P2, P2] | null;
    }
    /** 글이 덮은 것까지의 값 */
    const covers = (base: number, text: TextLine, least: number): number => {
      if (base >= least) return base;
      const q = quadOf(text, 0.2 * t);
      const b = boxOf([...q[0]!, ...q[2]!]);
      const cost = pic.full(q, b) ? base + 100 : base;
      const over = (l: readonly number[]): boolean => crossesBox(l, ...b);
      return cost < least ? cost + (pic.hard.drawn(q, over, b) ? 45 : pic.taken.drawn(q, over, b) ? 4 : 0) : cost;
    };
    /** 자리 하나의 값. least보다 작지 않으면 셈을 그친다 */
    const price = (box: Box, base: number, text: TextLine, line: Put['line'], least: number, over = covers(base, text, least)): number => {
      let cost = over;
      if (cost >= least) return cost;
      if (!line) {
        // 지시선이 없으면 가장 가까운 구멍의 것으로 읽힌다(108차)
        const own = lagOf(quadOf(text), box);
        const near = quadOf(text, own[0] + 0.4 * t);
        let astray = false;
        pic.holes.said(near, (o) => void (astray ||= ((l) => l[0] < own[0] - 0.1 * t || (l[0] < own[0] + 0.1 * t && l[1] < own[1] - 1e-6))(lagOf(quadOf(text), boxOf(o.flat())))));
        return astray ? cost + 12 : cost;
      }
      const [p, e] = line;
      const thin = [p, e, e, p] as unknown as Quad;
      if (pic.taken.said(thin)) cost += 90;
      // 제 구멍의 귀에서 시작한다
      if (cost < least) pic.holes.said(thin, ([o]) => void (Math.hypot(o[0] - box[0], o[1] - box[1]) > 1e-9 && (cost += 90)));
      if (cost < least && pic.hard.drawn(thin, (l) => meets(l as Box, [...p, ...e]))) cost += 8;
      return cost;
    };
    const best = ({ words, box }: (typeof list)[number]): Put & { base: number } => {
      const [cx, cy, hw, hh, w] = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2, (box[2] - box[0]) / 2, (box[3] - box[1]) / 2, (pen.wide(words) * t) / 2];
      let out: (Put & { base: number }) | null = null;
      for (const far of SPOTS) {
        // 자리의 값은 거리보다 작지 않다
        if (out && out.cost <= far) break;
        for (const [i, j] of ROUND) {
          const [x, y] = [cx + i * (hw + w + far * t * (j ? 0.7 : 1)), cy + j * (hh + t / 2 + far * t * (i ? 0.7 : 1))];
          const text = pic.text(words, x, y);
          const line: Put['line'] = far > 1 ? [[cx + i * hw, cy + j * hh], Math.abs(i) === 1 ? [x - i * (w + 0.1 * t), y] : [x - i * w, y - j * t * 0.7]] : null;
          const base = far + (home && (y - t < home[1] || y + t > home[3] || x - w < home[0] || x + w > home[2]) ? 3 : 0);
          const cost = price(box, base, text, line, out?.cost ?? Infinity);
          if (!out || cost < out.cost) out = { cost, text, line, base };
        }
      }
      return out!;
    };
    /** 지시선이 구멍의 네 변의 여러 데에서 나와 그 바깥의 자리들로 비스듬히 가는 것까지. 가까운 것부터 보고, 값이 거리보다 작아지면 그친다 */
    const reach = ({ words, box }: (typeof list)[number], from: Put & { base: number }): Put & { base: number } => {
      const [c, half, w]: [P2, P2, number] = [[(box[0] + box[2]) / 2, (box[1] + box[3]) / 2], [(box[2] - box[0]) / 2, (box[3] - box[1]) / 2], (pen.wide(words) * t) / 2];
      const size: P2 = [w, t / 2];
      let out = from;
      for (const far of SPOTS.slice(1)) {
        if (out.cost <= far) break;
        // k = 1은 위아래, 0은 좌우의 변에서
        for (const k of [1, 0] as const)
          for (const s of [-1, 1])
            for (let n = 0; n <= 16; n++) {
              const by = (n % 2 ? 1 : -1) * Math.ceil(n / 2) * 2 * t;
              const base = far + Math.abs(by / t) * 0.5;
              if (base >= out.cost) break;
              const at: P2 = k ? [c[0] + by, c[1] + s * (half[1] + size[1] + far * t)] : [c[0] + s * (half[0] + size[0] + far * t), c[1] + by];
              const text = pic.text(words, ...at);
              const past = home && (at[1] - t < home[1] || at[1] + t > home[3] || at[0] - w < home[0] || at[0] + w > home[2]) ? 3 : 0;
              const over = covers(base + past, text, out.cost);
              if (over >= out.cost) continue;
              for (const q of [0, -1, 1]) {
                const p: P2 = k ? [c[0] + q * half[0], c[1] + s * half[1]] : [c[0] + s * half[0], c[1] + q * half[1]];
                const e: P2 = k ? [Math.min(at[0] + w, Math.max(at[0] - w, p[0])), at[1] - s * 0.7 * t] : [at[0] - s * (w + 0.1 * t), at[1]];
                const cost = price(box, base + past, text, [p, e], out.cost, over);
                if (cost < out.cost) out = { cost, text, line: [p, e], base: base + past };
              }
            }
      }
      return out;
    };
    const put = ({ text, line }: Put): { off: boolean }[] => [pic.taken.text(quadOf(text, 0.1 * t)), ...(line ? [pic.taken.line(...line), pic.hard.line(...line)] : [])];
    /** seen은 이것을 본 뒤에 다른 것이 움직였는지 가리는 때 */
    const done = list.map((x) => ((p) => ({ p, marks: put(p), seen: -1 }))(best(x)));
    // 셋에 하나가 넘게 겹치면 이 크기의 그림에는 자리가 없는 것이다: 옮겨도 다른 데서 겹친다
    const hopeless = done.filter(({ p }) => p.cost >= 45).length > Math.max(12, done.length / 3);
    let clock = 0;
    for (const wide of [false, true])
      for (let turn = 0, moved = !hopeless; turn < (wide ? 1 : 3) && moved; turn++) {
        moved = false;
        done.forEach((d, i) => {
          if (!wide && d.seen === clock) return;
          const [x, { base, text, line }] = [list[i]!, d.p];
          for (const m of d.marks) m.off = true;
          // 뒤에 놓은 것이 이것을 덮었는지까지 다시 본다. 비어 있으면 그대로 둔다
          const now = price(x.box, base, text, line, Infinity);
          let next = now < CLASH ? d.p : best(x);
          if (wide && Math.min(now - base, next.cost - next.base) >= CLASH) next = reach(x, next);
          if (next.cost < now - 1e-9) (d.p = next), (moved = true), clock++;
          d.marks = put(d.p);
          d.seen = clock;
        });
      }
    for (const { p } of done) sign.texts.push(p.text), p.line && sign.lines.push({ points: p.line.flat(), closed: false });
  }
  /** 줄 하나를 비는 자리에. 어디에도 비지 않으면 false */
  private chain(pic: Pic, sign: Sign, make: (n: P2) => { chain: Chains; base: number; view: View }[], ways: readonly P2[]): boolean {
    const { t } = pic;
    let best: { lines: [P2, P2][]; texts: TextLine[]; cost: number } | null = null;
    for (const n of ways)
      for (const { chain, base } of make(n))
        for (let k = 0; k < 9; k++) {
          const lines: [P2, P2][] = [];
          const texts: TextLine[] = [];
          chain.draw(base + k * 0.9 * t, false, (...p) => p.slice(1).forEach((q, i) => lines.push([p[i]!, q])), (l) => void texts.push(l));
          const quads = texts.map((l) => quadOf(l, 0.08 * t));
          if (quads.some((q) => pic.full(q)) || lines.some(([p, q]) => pic.taken.said(((x) => [p, q, x, p] as unknown as Quad)(q)))) continue;
          const cost = k + quads.filter((q) => pic.taken.drawn(q, (l) => crosses(l, q))).length * 2.5;
          if (!best || cost < best.cost) best = { lines, texts, cost };
        }
    if (!best) return false;
    for (const [p, q] of best.lines) sign.lines.push({ points: [...p, ...q], closed: false }), pic.taken.line(p, q);
    for (const l of best.texts) sign.texts.push(l), pic.taken.text(quadOf(l));
    return true;
  }

  /** 벽이나 보의 정면. 그림에 놓지 못한 것들을 돌려준다 */
  private drawView(pic: Pic, v: HoleView, f: number, roomy: Roomy): string[] {
    const { t, pen } = pic;
    const z0 = v.floor?.z ?? 0;
    const flat = v.holes.map((x) => x.ring.map((p): P2 => [p[0] * v.u[0] + p[1] * v.u[1], p[2]]));
    const at = v.holes.map((x): P2 => [x.at[0] * v.u[0] + x.at[1] * v.u[1], x.at[2]]);
    const all = boxOf(v.loops.flat());
    const axes = v.axes.filter((a) => a.used);
    const marks = [...flat.flat().map((p) => p[0]), ...v.stops, ...axes.map((a) => a.s)];
    const whole = all[2] - all[0] <= 8;
    const tops = flat.flat().map((p) => p[1]);
    const short = all[3] - all[1] <= 5;
    // 긴 벽은 구멍과 그 치수가 닿는 데만, 높은 벽은 그 층의 것만
    const crop: Box = [whole ? all[0] : Math.max(all[0], low(marks) - AROUND), short ? all[1] : Math.max(all[1], Math.min(z0, low(tops)) - AROUND), whole ? all[2] : Math.min(all[2], high(marks) + AROUND), short ? all[3] : Math.min(all[3], high(tops) + 1.5)];
    const wide: Box = [Math.min(crop[0], low(marks)) - 0.3, crop[1] - 0.3, Math.max(crop[2], high(marks)) + 0.3, crop[3] + 0.3];
    const go = (p: readonly number[]): number[] => p.map((x, i) => (x - (i % 2 ? z0 : crop[0])) / f);
    const lines = (loops: readonly (readonly number[])[], b: Box): PlanLine[] =>
      loops.flatMap((p) => ((o): PlanLine[] => (o[0] >= b[0] && o[1] >= b[1] && o[2] <= b[2] && o[3] <= b[3] ? [{ points: go(p), closed: true }] : pairs(clipSegments(loopSegs(p), b)).map((s): PlanLine => ({ points: go(s), closed: false }))))(boxOf(p)));
    pic.cut.push({ id: v.id, layer: v.cls, lines: lines(v.loops, crop) });
    for (const e of v.front) pic.thin.push({ id: e.id, layer: 'IfcWall', lines: lines(e.loops, wide) });
    const [x0, , x1] = go(crop) as Box;
    // 치수 줄은 앞에 선 벽과 바닥판의 선 밖에서 시작한다
    const lined = pic.box();
    const [bottom, top] = [Math.min(go(crop)[1]!, 0), go(crop)[3]!];
    const [y0, y1] = [Math.min(bottom, lined[1]), Math.max(top, lined[3])];
    const own: Sign = { id: v.id, layer: LAYER, lines: [], texts: [], bold: true };
    const said: Sign = { id: v.id, layer: LAYER, lines: [], texts: [] };
    const dims: Sign = { id: v.id, layer: LAYER, lines: [], texts: [] };
    const boxes = flat.map((ring) => boxOf(go(ring.flat())));
    v.holes.forEach((x, i) => {
      own.lines.push({ points: go(flat[i]!.flat()), closed: true });
      pic.holes.text(squareOf(boxes[i]!));
      const [cx, cy] = go(at[i]!) as P2;
      const r = Math.max(0.3 * t, Math.min(...[boxes[i]![2] - boxes[i]![0], boxes[i]![3] - boxes[i]![1]]) * 0.25);
      said.lines.push({ points: [cx - r, cy, cx + r, cy], closed: false }, { points: [cx, cy - r, cx, cy + r], closed: false });
      // 비스듬한 관은 두 면에서의 자리를 파선으로
      if (x.lean) for (const [dx, dy] of x.lean) pic.dash.push({ id: v.id, layer: LAYER, lines: [{ points: go(sectionOf(x, v.u).flatMap((p) => [p[0] + dx, p[1] + dy])), closed: true }] });
    });
    pic.lined(pic.thin);
    pic.lined(pic.cut, true);
    // 층의 바닥과, 그와 다른 앞의 바닥판
    const right = Math.max(x1, lined[2]) + 0.4 * t;
    if (v.floor) said.lines.push({ points: [x0 - 0.5 * t, 0, right, 0], closed: false }), said.texts.push({ ...leftText(pic, `${v.floor.name} ±0`, right + 0.3 * t, 0.65 * t), left: true });
    v.decks.forEach((d, i) => {
      pic.dash.push({ id: v.id, layer: 'IfcSlab', lines: [{ points: [x0, d / f, right, d / f], closed: false }] });
      said.texts.push({ ...leftText(pic, uiText(`바닥판의 윗면 ${this.level(d)}`), right + 0.3 * t, -(0.75 + 1.5 * i) * t), left: true });
    });
    for (const l of said.texts) pic.taken.text(quadOf(l));

    const say = this.scaled(f);
    const draw = (c: Chains, foot: number, [dx, dy]: P2): void => c.draw(foot, false, (...p) => void dims.lines.push({ points: p.flatMap(([a, b]) => [a + dx, b + dy]), closed: false }), (l) => void dims.texts.push({ ...l, x: l.x + dx, y: l.y + dy }));
    const mark = (l: readonly number[], w = 0): { t: number; w: number }[] => merged(l, 1e-3 / f).map((s) => ({ t: s, w }));
    const across = (s: number): number => (s - crop[0]) / f;
    const below = mark([...v.stops.map(across), ...at.map((p) => across(p[0]))], y0 - bottom);
    if (below.length > 1) draw(chainsOf({ n: [0, -1], u: [1, 0] }, below, say, pen), 0, [0, y0]);
    if (v.axes.length) {
      const over = axes.length ? chainsOf({ n: [0, 1], u: [1, 0] }, mark([...axes.map((a) => across(a.s)), ...at.map((p) => across(p[0]))], top - y1), say, pen) : null;
      if (over) draw(over, 0, [0, y1]);
      const high = y1 + (over?.depth ?? 0);
      const lines: PlanLine[] = [];
      for (const { tag, s } of v.axes) {
        if (s < wide[0] || s > wide[2]) continue;
        const x = across(s);
        lines.push({ points: [x, bottom, x, high + 0.4 * t], closed: false });
        const own = pic.text(tag, x, high + 1.5 * t);
        said.lines.push(bubble(x, own.y, own.width, t));
        said.texts.push(own);
        pic.taken.text(quadOf(own, 0.35 * t));
      }
      pic.dash.push({ id: v.id, layer: 'IfcGrid', lines });
    }
    // 높이가 같은 구멍끼리 한 줄
    const heights = new Map<string, { h: number; names: string[] }>();
    for (const x of v.holes) ((h, k) => ((o) => (o ? o.names.push(x.no) : heights.set(k, { h, names: [x.no] })))(heights.get(k)))(x[this.set.level], x[this.set.level].toFixed(3));
    let foot = 0;
    const left = Math.min(x0, across(low(marks)), lined[0]);
    const lost: string[] = [];
    const list = [...heights.values()].sort((a, b) => a.h - b.h);
    const room = Math.max(12, 60 / Math.max(1, f / 4));
    list.forEach(({ h, names }, i) => {
      if (i >= room || Math.abs(h) < 1e-3) return void (Math.abs(h) < 1e-3 || lost.push(...names));
      const c = chainsOf({ n: [-1, 0], u: [0, 1] }, merged([0, h / f], 1e-6).map((s) => ({ t: s, w: 0 })), say, pen);
      // 넷까지는 한 줄에 하나씩, 많으면 네 줄로
      const by = Math.ceil(names.length / 4);
      const words = names.flatMap((_, k) => (k % by ? [] : [names.slice(k, k + by).join(' ')]));
      const wide = Math.max(c.depth, high(words.map((s) => pen.wide(s) * t)) + 0.6 * t);
      draw(c, foot, [left, 0]);
      // 번호는 줄의 밑에: 위에 적으면 다른 줄의 보조선이 지난다
      words.forEach((s, k) => dims.texts.push(pic.text(s, left - foot - wide / 2, Math.min(h / f, c.lo, 0) - (1 + 1.5 * k) * t)));
      foot += wide;
    });
    // 보: 위아래로 남는 춤
    if (v.beam) {
      let from = v.floor ? pen.wide(`${v.floor.name} ±0`) * t + 1.5 * t : 0;
      const seen = new Set<string>();
      v.holes.forEach((x, i) => {
        if (!x.beam) return;
        const ys = flat[i]!.map((p) => p[1]);
        const row = [low(ys) - x.beam.down, low(ys), high(ys), high(ys) + x.beam.up].map((z) => (z - z0) / f);
        const key = row.map((y) => (y * f).toFixed(3)).join();
        if (seen.has(key)) return;
        seen.add(key);
        const same = v.holes.filter((o, k) => o.beam && [low(flat[k]!.map((p) => p[1])) - o.beam.down, low(flat[k]!.map((p) => p[1])), high(flat[k]!.map((p) => p[1])), high(flat[k]!.map((p) => p[1])) + o.beam.up].map((z) => (z - z0).toFixed(3)).join() === key).map((o) => o.no);
        const c = chainsOf({ n: [1, 0], u: [0, 1] }, merged(row, 1e-6).map((s) => ({ t: s, w: 0 })), say, pen);
        draw(c, from, [Math.max(x1, lined[2]), 0]);
        const words = same.length > 3 ? `${same.slice(0, 3).join(' ')} …` : same.join(' ');
        dims.texts.push(pic.text(words, Math.max(x1, lined[2]) + from + Math.max(c.depth, pen.wide(words) * t) / 2, Math.max(row[3]!, c.hi) + 0.9 * t));
        from += Math.max(c.depth, pen.wide(words) * t + 0.6 * t);
      });
    }
    pic.signs.push(said, own);
    pic.dims.push(dims);
    if (!roomy(lost)) return lost;
    // 번호와 크기는 치수를 다 놓은 뒤에: 치수의 자리는 정해져 있다
    for (const l of dims.texts) pic.taken.text(quadOf(l, 0.1 * t));
    pic.lined([dims], true);
    pic.lined(pic.dash);
    this.labels(pic, said, v.holes.map((x, i) => ({ words: `${x.no} ${this.sizeOf(x)}`, box: boxes[i]! })), go(crop) as Box);
    return lost;
  }

  /** 층의 평면. 치수를 놓지 못한 구멍의 번호들을 돌려준다 */
  private drawPlan(pic: Pic, p: HolePlan, f: number, roomy: Roomy): string[] {
    const { t, pen } = pic;
    const sides = p.sides.flatMap(({ view, holes }) => holes.map((x) => ({ view, x })));
    const spots = [...p.slabs, ...sides.map((s) => s.x)];
    const marks = spots.flatMap((x) => [...x.ring.flatMap((q) => [q[0], q[1]]), x.at[0], x.at[1], ...x.refs.flatMap((r) => r.foot)]);
    const near = boxOf(marks);
    const all = boxOf([...p.walls, ...p.decks].flatMap((w) => w.loops.flat()));
    const pad = Math.max(AROUND, 0.12 * Math.max(near[2] - near[0], near[3] - near[1]));
    // 층이 작으면 온 층을, 크면 구멍과 그 축이 있는 데를
    const crop: Box = all[2] - all[0] <= Math.max(12, (near[2] - near[0]) * 1.6) && all[3] - all[1] <= Math.max(12, (near[3] - near[1]) * 1.6) ? [Math.min(all[0], near[0]) - 0.2, Math.min(all[1], near[1]) - 0.2, Math.max(all[2], near[2]) + 0.2, Math.max(all[3], near[3]) + 0.2] : [near[0] - pad, near[1] - pad, near[2] + pad, near[3] + pad];
    const go = (q: readonly number[]): number[] => q.map((v, i) => (v - crop[i % 2]!) / f);
    const lines = (loops: readonly (readonly number[])[]): PlanLine[] => loops.flatMap((q) => ((o): PlanLine[] => (o[0] >= crop[0] && o[1] >= crop[1] && o[2] <= crop[2] && o[3] <= crop[3] ? [{ points: go(q), closed: true }] : pairs(clipSegments(loopSegs(q), crop)).map((s) => ({ points: go(s), closed: false }))))(boxOf(q)));
    for (const w of p.walls) ((l) => l.length && pic.thin.push({ id: w.id, layer: 'IfcWall', lines: l }))(lines(w.loops));
    for (const d of p.decks) ((l) => l.length && pic.cut.push({ id: d.id, layer: 'IfcSlab', lines: l }))(lines(d.loops));
    pic.lined([...pic.thin, ...pic.cut], true);
    const id = p.walls[0]?.id ?? p.decks[0]?.id ?? 0;
    const own: Sign = { id, layer: LAYER, lines: [], texts: [], bold: true };
    const said: Sign = { id, layer: LAYER, lines: [], texts: [] };
    const dims: Sign = { id, layer: LAYER, lines: [], texts: [] };
    const flat = (x: HoleItem): P2 => go([x.at[0], x.at[1]]) as P2;

    // 축: 그림을 지나는 것들과 그 이름
    const axes = new Map<string, number[]>();
    for (const { tag, points: q } of this.found.axes) {
      if (!tag.trim() || q.length < 6) continue;
      const [a, b]: [P2, P2] = [[q[0]!, q[1]!], [q[q.length - 3]!, q[q.length - 2]!]];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (!l) continue;
      const d: P2 = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
      const by = 1e4;
      const seg = q.length === 6 ? clipSegments([a[0] - d[0] * by, a[1] - d[1] * by, a[0] + d[0] * by, a[1] + d[1] * by], crop) : clipSegments(q.flatMap((_, i) => (i % 3 || i + 5 >= q.length ? [] : [q[i]!, q[i + 1]!, q[i + 3]!, q[i + 4]!])), crop);
      if (seg.length) axes.set(`${tag} ${seg.map((v) => v.toFixed(2)).join()}`, [...seg]);
    }
    const lines2: PlanLine[] = [];
    for (const [key, seg] of axes) {
      const tag = key.slice(0, key.lastIndexOf(' '));
      const s = go(seg);
      const [a, b] = [s.slice(0, 2), s.slice(-2)] as [P2, P2];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const d: P2 = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
      const [w, more] = [pen.wide(tag) * t, 1.2 * t];
      const first = readable(d)[0] === d[0] && readable(d)[1] === d[1];
      // 이름은 왼쪽 · 아래 끝에
      const [end, out]: [P2, P2] = first ? [a, [0 - d[0], 0 - d[1]]] : [b, d];
      const r = Math.max(w / 2 + 0.35 * t, 0.85 * t);
      const c: P2 = [end[0] + out[0] * (more + r), end[1] + out[1] * (more + r)];
      for (const q of pairs(s)) lines2.push({ points: q, closed: false });
      lines2.push({ points: [...end, end[0] + out[0] * more, end[1] + out[1] * more], closed: false });
      said.lines.push(bubble(c[0], c[1], w, t));
      const text = pic.text(tag, ...c);
      said.texts.push(text);
      pic.taken.text(squareOf([c[0] - r, c[1] - r, c[0] + r, c[1] + r]));
      pairs(s).forEach(([x, y, z, q]) => pic.taken.line([x!, y!], [z!, q!]));
    }
    if (lines2.length) pic.dash.push({ id, layer: 'IfcGrid', lines: lines2 });

    // 구멍들
    const boxes = new Map<HoleItem, Box>();
    for (const x of p.slabs) {
      const ring = go(x.ring.flatMap((q) => [q[0], q[1]]));
      own.lines.push({ points: ring, closed: true });
      const b = boxOf(ring);
      boxes.set(x, b);
      const c = flat(x);
      const r = Math.max(0.3 * t, Math.min(b[2] - b[0], b[3] - b[1]) * 0.25);
      said.lines.push({ points: [c[0] - r, c[1], c[0] + r, c[1]], closed: false }, { points: [c[0], c[1] - r, c[0], c[1] + r], closed: false });
      if (x.lean) for (const [dx, dy] of x.lean) pic.dash.push({ id, layer: LAYER, lines: [{ points: go(x.ring.flatMap((q) => [q[0] + dx, q[1] + dy])), closed: true }] });
      pic.holes.text(squareOf(b));
    }
    // 벽의 구멍: 평면에서 같은 자리면 번호를 모아 적는다
    const holes: { view: HoleView; at: P2; names: string[]; items: HoleItem[]; box: Box }[] = [];
    for (const { view, x } of sides) {
      const same = holes.find((h) => h.view === view && Math.hypot(h.items[0]!.at[0] - x.at[0], h.items[0]!.at[1] - x.at[1]) < 0.02);
      if (same) {
        same.names.push(x.no);
        same.items.push(x);
        continue;
      }
      const s = x.ring.map((q) => q[0] * view.u[0] + q[1] * view.u[1] - x.at[0] * view.u[0] - x.at[1] * view.u[1]);
      const [a, b, h] = [low(s), high(s), view.t / 2];
      const quad = ([[a, -h], [b, -h], [b, h], [a, h]] as P2[]).flatMap(([i, j]) => [x.at[0] + view.u[0] * i + view.look[0] * j, x.at[1] + view.u[1] * i + view.look[1] * j]);
      const ring = go(quad);
      own.lines.push({ points: ring, closed: true });
      pic.holes.text(squareOf(boxOf(ring)));
      holes.push({ view, at: flat(x), names: [x.no], items: [x], box: boxOf(ring) });
    }
    pic.signs.push(said, own);
    pic.dims.push(dims);
    if (!roomy([])) return [];
    // 벽의 그림의 표시: 보는 사람 쪽에서 벽을 가리킨다
    const pointers = (): void => p.sides.forEach(({ view }) => {
      const own = holes.filter((h) => h.view === view);
      if (!own.length) return;
      const mid = own[own.length >> 1]!;
      const w = pen.wide(view.no) * t;
      const r = Math.max(w / 2 + 0.35 * t, 0.85 * t) * Math.SQRT2;
      let best: P2 | null = null;
      for (const far of [0.4, 1.6, 3, 4.6, 6.5, 9]) for (const s of [2, -2, 3.5, -3.5, 5, -5, 0, 7, -7]) {
        const c: P2 = [mid.at[0] - view.look[0] * (view.t / 2 / f + r + far * t) + view.u[0] * s * t, mid.at[1] - view.look[1] * (view.t / 2 / f + r + far * t) + view.u[1] * s * t];
        if (!best && !pic.full(squareOf([c[0] - r, c[1] - r, c[0] + r, c[1] + r]))) best = c;
      }
      const c: P2 = best ?? [mid.at[0] - view.look[0] * (view.t / 2 / f + r), mid.at[1] - view.look[1] * (view.t / 2 / f + r)];
      said.lines.push(drop(c[0], c[1], w, t, view.look));
      said.texts.push(pic.text(view.no, ...c));
      pic.taken.text(squareOf([c[0] - r, c[1] - r, c[0] + r, c[1] + r]));
    });

    // 치수: 같은 데서 재고 가까이 모인 것끼리 한 줄
    const say = this.scaled(f);
    const lost = new Set<string>();
    /** e쪽으로 잰 거리들: from은 축이나 벽면의 자리, list는 [구멍, 자리, 깊이쪽 상자] */
    const row = (e: P2, foot: P2, list: { no: string; at: P2; box: Box }[]): void => {
      const u = readable(e);
      const done = this.chain(pic, dims, (n) => {
        const deep = (b: Box): number => high([[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]].map((q) => dot(q as P2, n)));
        const base = high(list.map((x) => deep(x.box)));
        const stops = [{ t: dot(foot, u), w: base }, ...list.map((x) => ({ t: dot(x.at, u), w: deep(x.box) }))].sort((a, b) => a.t - b.t).filter((m, i, l) => !i || m.t - l[i - 1]!.t > 1e-3 / f);
        return stops.length < 2 ? [] : [{ chain: chainsOf({ n, u }, stops, say, pen), base, view: { n, u } }];
      }, [[u[1], 0 - u[0]], [0 - u[1], u[0]]]);
      if (!done && list.some((x) => Math.abs(dot(x.at, u) - dot(foot, u)) > 1e-3 / f)) for (const x of list) lost.add(x.no);
    };
    for (const i of [0, 1]) {
      const groups = new Map<string, { u: P2; list: HoleItem[] }>();
      for (const x of p.slabs) {
        const r = x.refs[i];
        if (!r) continue;
        const e: P2 = [x.at[0] - r.foot[0], x.at[1] - r.foot[1]];
        const l = Math.hypot(...e);
        if (l < 1e-3) continue;
        const u = readable([e[0] / l, e[1] / l]);
        const key = `${u.map((v) => v.toFixed(3)).join()} ${dot(r.foot, u).toFixed(3)}`;
        // 방향은 온 값으로 쥔다: 셋째 자리로 줄이면 5 m 떨어진 데서 2 mm가 어긋난다
        (groups.get(key) ?? groups.set(key, { u, list: [] }).get(key)!).list.push(x);
      }
      for (const { u, list } of groups.values()) {
        for (const near of clustered(list, NEAR)) row(u, go(near[0]!.refs[i]!.foot) as P2, near.map((x) => ({ no: x.no, at: flat(x), box: boxes.get(x)! })));
      }
    }
    for (const { view } of p.sides) {
      const groups = new Map<string, typeof holes>();
      for (const h of holes) if (h.view === view && h.items[0]!.refs[0]?.from === 'axis') ((k) => (groups.get(k) ?? groups.set(k, []).get(k)!).push(h))(h.items[0]!.refs[0]!.tag);
      for (const list of groups.values()) row(view.u, go(list[0]!.items[0]!.refs[0]!.foot) as P2, list.map((h) => ({ no: h.names.join(' · '), at: h.at, box: h.box })));
    }
    if (!roomy([...lost])) return [...lost];
    // 번호와 크기, 그림의 표시는 치수를 놓은 뒤에: 지시선으로 비킬 수 있다
    pic.lined([dims], true);
    this.labels(pic, said, [...p.slabs.map((x) => ({ words: `${x.no} ${this.sizeOf(x)}`, box: boxes.get(x)! })), ...holes.map((h) => ({ words: h.names.join(' · '), box: h.box }))]);
    pointers();
    return [...lost];
  }

  private *cells(pen: Lettering, room: Room): Paced<Cell[]> {
    const out = this.table(pen, room);
    const list = (items: readonly HoleItem[]): string[] => items.flatMap((x) => ((l) => (l.length ? [`${x.no}: ${l.join(' · ')}`] : []))(this.notesOf(x)));
    const missing = (left: readonly string[], of: string): string[] => (left.length ? [`${uiText(of)} ${left.join(' · ')}`] : []);
    for (const p of this.made.plans) {
      yield;
      out.push(this.cell(`plan ${p.key}`, p.walls[0]?.id ?? p.decks[0]?.id ?? 0, '', this.planName(p), (left) => [...missing(left, '자리가 없어 치수를 표에만 적은 구멍:'), ...list(p.slabs)], (f) => (pic, roomy) => this.drawPlan(pic, p, f, roomy), pen, room));
    }
    for (const v of this.made.views) {
      yield;
      out.push(this.cell(v.no, v.id, v.no, this.titleOf(v), (left) => [...missing(left, '높이를 표에만 적은 구멍:'), ...list(v.holes)], (f) => (pic, roomy) => this.drawView(pic, v, f, roomy), pen, room));
    }
    return out;
  }
  width(pen: Lettering): number {
    const steps = this.cells(pen, { w: Infinity, h: Infinity });
    for (let s = steps.next(); ; s = steps.next()) if (s.done) return widthFor(s.value, pen);
  }
  *lay(pen: Lettering, room: Room): Paced<PlanCut[] | null> {
    const cells = yield* this.cells(pen, room);
    return layCells(cells, { id: this.made.views[0]?.id ?? 0, layer: LAYER, notes: this.heads() }, this.k, pen, room);
  }

  /** 구멍마다 한 줄 */
  csv(): (string | number | null)[][] {
    const u = uiText;
    const { k, found } = this;
    const long = isFoot(k) ? 'ft' : this.unit.name;
    const len = (v: number | undefined): number | null => (v === undefined ? null : lengthNumber(v / k, k, Math.max(0, coordDecimals(k) - 1)));
    const metre = (p: readonly number[]): number[] => p.map((v, i) => Number((v + found.shift[i]!).toFixed(4)));
    const whom = (e: number): { name: string; cls: string; guid: string } => ((x) => ({ ...x, guid: found.guids.get(x.id) ?? '' }))(found.whom(e));
    const head = ['번호', '층', '부재', '부재 클래스', '부재 이름', '부재 GlobalId'].map(u);
    const sizes = ['구멍 지름', '구멍 폭', '구멍 높이', '여유', '보온 두께', '부재 두께'].map((s) => `${u(s)} (${long})`);
    const refs = [1, 2].flatMap((i) => [`${u('잰 데')} ${i}`, `${u('어느 쪽')} ${i}`, `${u('구멍까지 거리')} ${i} (${long})`]);
    const levels = ['층 바닥에서 밑', '층 바닥에서 가운데', '층 바닥에서 위'].map((s) => `${u(s)} (${long})`);
    const states = [u('구멍 상태'), ...['난 구멍의 지름', '난 구멍의 폭', '난 구멍의 높이', '모자람: 왼쪽', '모자람: 오른쪽', '모자람: 아래쪽', '모자람: 위쪽', '모자람: 반지름'].map((s) => `${u(s)} (${long})`)];
    const beams = ['위로 남는 춤', '아래로 남는 춤', '왼쪽 끝에서', '오른쪽 끝에서'].map((s) => `${u(s)} (${long})`);
    const asks = ({ hole, ask }: HoleItem): (string | number | null)[] => [hole.fit ? u(FITS[hole.fit]) : '', ...(hole.ask < 0 ? ['', ''] : ((w) => [w.name, w.guid])(whom(hole.ask))), ask?.dia ? len(ask.dia) : null, ask ? len(ask.w) : null, ask ? len(ask.h) : null, ...[0, 1, 2, 3].map((i) => (ask?.short?.[i]! > 1e-3 ? len(ask!.short![i]!) : null)), ask && ask.round > 1e-3 ? len(ask.round) : null];
    return [
      [...head, ...sizes, u('관'), u('설비 이름'), u('설비 GlobalId'), u('계통'), ...refs, ...levels, `${u('비스듬한 각')} (°)`, ...states, ...beams, ...(found.r.asked ? [u('구멍 요청'), u('요청 이름'), u('요청 GlobalId'), ...['요청의 지름', '요청의 폭', '요청의 높이', '요청 밖으로: 왼쪽', '요청 밖으로: 오른쪽', '요청 밖으로: 아래쪽', '요청 밖으로: 위쪽', '요청 밖으로: 반지름'].map((s) => `${u(s)} (${long})`)] : []), 'X (m)', 'Y (m)', 'Z (m)', u('비고')],
      ...this.made.items.map((x) => {
        const part = whom(x.hole.part);
        const runs = [...new Set(x.rows.flatMap((r) => [r.run, ...(r.also < 0 ? [] : [r.also])]))].map(whom);
        const { need, made, beam, blind } = x;
        const lack = (i: number): number | null => (made?.short?.[i]! > 1e-3 ? len(made!.short![i]!) : null);
        const all = [0, 1].flatMap((i) => ((r) => (r ? [r.from === 'axis' ? r.tag : u(FROM[r.from]), u(WAYS[r.way]), len(r.far)] : ['', '', null]))(x.refs[i]));
        return [
          x.no, x.floor?.name ?? '', this.whereOf(x), part.cls, part.name, part.guid,
          need.dia && !blind ? len(need.dia) : null, blind ? null : len(need.dia || need.w), blind ? null : len(need.dia || need.h), len(x.spare), x.wrap.thick ? len(x.wrap.thick) : null, x.hole.t ? len(x.hole.t) : null,
          this.pipesOf(x), runs.map((r) => r.name).join(' + '), runs.map((r) => r.guid).join(' + '), x.systems.join(' · '), ...all,
          ...(x.slab ? [null, null, null] : x.blind ? [null, len(x.mid), null] : [len(x.low), len(x.mid), len(x.high)]), Number.isFinite(x.hole.angle) ? Number(x.hole.angle.toFixed(1)) : null,
          this.stateOf(x).split(/ [Ø\d~-]/)[0]!, made?.dia ? len(made.dia) : null, made ? len(made.w) : null, made ? len(made.h) : null, lack(0), lack(1), lack(2), lack(3), made && made.round > 1e-3 ? len(made.round) : null,
          ...(beam ? [len(beam.up), len(beam.down), len(beam.left), len(beam.right)] : [null, null, null, null]), ...(found.r.asked ? asks(x) : []), ...metre(x.at), this.notesOf(x).join(' · '),
        ];
      }),
    ];
  }
}
const leftText = (pic: Pic, text: string, x: number, y: number): TextLine => ((l) => ({ ...l, x: x + l.width / 2 }))(pic.text(text, x, y));
/** 넷씩 */
const pairs = (seg: readonly number[]): number[][] => seg.flatMap((_, i) => (i % 4 ? [] : [seg.slice(i, i + 4)]));
/** 축 이름의 둥근 테두리 */
const bubble = (x: number, y: number, w: number, t: number): PlanLine => ((r) => ({ points: Array.from({ length: 24 }, (_, i) => (i * Math.PI) / 12).flatMap((a) => [x + r * Math.cos(a), y + r * Math.sin(a)]), closed: true }))(Math.max(w / 2 + 0.35 * t, 0.85 * t));
/** 벽의 그림의 좌표에서 두께 가운데의 관의 단면(여유 없이) */
function sectionOf(x: HoleItem, u: P2): P2[] {
  const { hole, ring, need } = x;
  const [w, h] = [hole.w / (need.dia || need.w), hole.h / (need.dia || need.h)];
  const c: P2 = [hole.at[0] * u[0] + hole.at[1] * u[1], hole.at[2]];
  return ring.map((p) => [c[0] + (p[0] * u[0] + p[1] * u[1] - c[0]) * w, c[1] + (p[2] - c[1]) * h]);
}
/** 서로 far 안에 이어진 것끼리. 일의 양: 수의 제곱(한 층의 같은 축에서 잰 구멍) */
function clustered(list: readonly HoleItem[], far: number): HoleItem[][] {
  const out: HoleItem[][] = [];
  const left = new Set(list);
  for (const first of list) {
    if (!left.delete(first)) continue;
    const own = [first];
    for (const x of own) for (const y of left) if (Math.hypot(x.at[0] - y.at[0], x.at[1] - y.at[1]) <= far) left.delete(y), own.push(y);
    out.push(own);
  }
  return out;
}
/** 구멍의 관들의 도면 번호(앞 판과 견줄 때) */
export const pipesIn = (found: HolesFound, x: HoleItem): ExpressId[] => [...new Set(x.rows.flatMap((r) => [r.run, ...(r.also < 0 ? [] : [r.also])]).map((e) => found.whom(e).id))].sort((a, b) => a - b);
