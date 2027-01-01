/**
 * 덕트의 바람 빠르기와 압력의 표와 그림(124차, 순수 — DOM 없음): 송풍기마다의 풍량과 압력, 구간마다의 빠르기와 손실, 끝마다의 압력, 빠지거나 끊긴 것, 층마다의 평면. 모으는 것은 flowjobs.ts, 셈은 flowgauge.ts, 넣은 값은 flowbook.ts, 칸은 kindcell.ts와 thermsheet.ts tableCells.
 *
 * - 번호: 송풍기에서 나가는 갈래는 N1, 구간은 D1(갈래마다 송풍기에서 가까운 것부터), 끝은 E1, 빠지거나 끊긴 것은 X1
 * - 구간: 풍량과 단면이 같은 채로 이어진 덕트들이다. 갈라지거나 단면이 바뀌는 데에서 나뉜다. 구간의 이음의 손실은 그 구간으로 들어오는 이음과 속의 이음의 것이다
 * - 풍량은 m³/h, 빠르기는 m/s, 압력은 Pa로 적는다. 크기와 길이만 파일의 단위다
 * - 평면: 덕트를 빠르기의 띠로 칠하고, 구간의 번호와 빠르기, 가장 불리한 끝까지의 길, 한계를 넘은 구간, 열린 끝을 적는다. 곧게 선 덕트는 단면으로 그린다
 * - 한계에 드는 크기: 그 풍량이 넣은 빠르기와 1 m의 마찰 안에서 지나는 가장 작은 지름이나, 높이를 그대로 둔 가장 작은 폭이다. 파는 치수가 아니다
 * - 한 치수 크게 해 보기(125차 — flowgrow.ts): 넣은 크기의 표에서 고른 것과 사람이 직접 바꾼 것(126차)을 나눠 적고, 직접 바꾼 것만의 압력과 모두 바꿨을 때의 압력을 적는다
 * - 어느 기준에 맞는지와 소음은 말하지 않는다
 */
import type { ExpressId, ModelIndexData } from '../contracts';
import { DIM } from './chains';
import { plaque } from './climbmarks';
import { coordDecimals } from './dxf';
import { ATM } from './flowbook';
import { type AirSize, equalOf, type FlowEnd, type FlowMiss, type FlowPiece, type FlowTree, type Lack, type V3 } from './flowgauge';
import { type Grow, justFits, limitAt, overBy } from './flowgrow';
import type { FlowPart, FlowsFound } from './flowjobs';
import { isFoot, sayer, type Say } from './footinch';
import { fmtCount, fmtNum } from './format';
import type { JoineryFloor } from './joinery';
import { layCells, widthFor, type Cell, type Room } from './joinerysheet';
import { kindCell, type KindCell } from './kindcell';
import { loopsIn } from './planarea';
import { fileOf, type Paced, type PlanCut } from './plancut';
import { clipped, PlanTags } from './plantags';
import type { Lettering } from './roomtext';
import { uiText } from './screen';
import { type Box, boxOf } from './shelf';
import { tableCells, type Table } from './thermsheet';

const LAYER = 'IfcDuctSegment';
export const PLACE_WORDS = { main: '주덕트', leg: '가지', tail: '끝 덕트', either: '주덕트나 가지' } as const;
const WAY_WORDS = { out: '내보냄', in: '빨아들임' } as const;
export const LACK_WORDS: Readonly<Record<Lack, string>> = { coef: '손실 계수가 없음', side: '티의 꺾이는 쪽 계수가 없음', drop: '기기의 압력이나 계수가 없음', size: '이음의 단면을 모름', rough: '거칠기가 없음', flow: '지나는 풍량을 모름' };
const DARK_WORDS = { end: '너머에 풍량을 모르는 끝이 있음', loop: '고리로 이어짐', root: '너머에 다른 송풍기가 있음', air: '공기의 온도를 넣지 않음' } as const;
const FROM_WORDS = { file: '파일', port: '파일의 포트', given: '넣은 값', bare: '단위가 적히지 않음', none: '알 수 없음' } as const;
/** 빠지거나 끊긴 것의 갈래 */
export type GapKind = Lack | 'end' | 'bare' | 'open' | 'loop' | 'root' | 'adrift' | 'blank' | 'loose';
export const GAP_WORDS: Readonly<Record<GapKind, string>> = { ...LACK_WORDS, end: '끝의 풍량을 모름', bare: '적힌 풍량에 단위가 없음', open: '열린 끝(막은 것인지 끊긴 것인지 모름)', loop: '고리로 이어져 풍량이 나뉘는 몫을 모름', root: '한 갈래에 송풍기가 둘 이상', adrift: '어느 송풍기에도 이어지지 않은 끝', blank: '덕트의 단면을 재지 못함', loose: '가까이 있지만 떨어진 이음' };

const GROW_WORDS: Readonly<Record<NonNullable<Grow['why']>, string>> = { table: '넣은 표에 한계에 드는 크기가 없음', round: '둥근 덕트의 지름을 넣지 않음', rect: '네모 덕트의 변을 넣지 않음', oval: '타원 덕트는 바꿔 보지 않음' };

/** 풍량과 단면이 같은 채로 이어진 덕트들 */
export interface FlowLine {
  no: string;
  pieces: FlowPiece[];
  net: number;
  part: FlowPart;
  size: AirSize | null;
  long: number;
  flow: number | null;
  least: number;
  why?: FlowPiece['why'];
  speed?: number;
  rate?: number;
  pa?: number;
  /** 들어오는 이음과 속의 이음의 손실. lacks는 그 가운데 모르는 것 */
  loss: number;
  lacks: Lack[];
  place: FlowPiece['place'];
  between: boolean;
  limit?: number;
  over: boolean;
  /** 1 m의 마찰이 넣은 한계를 넘었다(125차) */
  rough?: true;
  /** 한계에 드는 크기 */
  need?: AirSize;
}
/** 바꿔 볼 덕트의 한 줄: 한 구간에서 같은 크기로 바꿀 것들 */
export interface FlowGrow {
  line: FlowLine;
  grow: Grow;
  long: number;
  speed?: number;
  rate?: number;
  /** 그 구간은 넘지 않지만 같은 덕트의 다른 구간이 넘어 함께 바뀐다 */
  along: boolean;
  /** 바꿔도 한계를 넘는 데가 있다(직접 바꾼 것만) */
  still?: true;
}
export interface FlowTail {
  no: string;
  end: FlowEnd;
  part: FlowPart;
  open: boolean;
  /** 가장 불리한 끝보다 남는 압력. 둘 다 빠짐없이 알 때만 */
  spare?: number;
  worst: boolean;
}
export interface FlowHead {
  no: string;
  tree: FlowTree;
  part: FlowPart;
  way?: 'in' | 'out';
  system: string;
}
export interface FlowGap {
  no: string;
  kind: GapKind;
  /** 무엇인지와 어디에 있는지 */
  what: string;
  floors: string[];
  count: number;
  ids: ExpressId[];
  at: V3[];
  /** 떨어진 거리 */
  far?: number;
}
const round = (v: number, d: number): string => fmtNum(Number(v.toFixed(d)));

/** DXF에서 빠르기의 칸마다의 색(느린 데는 파랑, 빠른 데는 빨강 — 모형의 칠과 같은 차례) */
const BAND_COLORS = [150, 130, 90, 50, 30, 10] as const;
export class FlowBoard {
  readonly lines: FlowLine[];
  readonly tails: FlowTail[];
  readonly heads: FlowHead[];
  readonly gaps: FlowGap[];
  /** 한 치수 크게 해 볼 덕트들과, 모두 바꿨을 때의 갈래들(heads의 차례) */
  readonly grows: FlowGrow[];
  readonly grown: FlowTree[] | null;
  /** 직접 바꾼 것만의 갈래들(126차). 표에서 고른 것이 섞였을 때만 */
  readonly handed: FlowTree[] | null;
  readonly counts: { parts: number; over: number; fast: number; rough: number; fastest: number; between: number; apart: number };
  /** 빠르기의 띠(m/s): 띠 하나의 너비와 수 */
  readonly band: { step: number; count: number };
  readonly say: Say;
  /** 장면 좌표에 더하면 파일의 좌표(m)가 되는 것 */
  shift: readonly [number, number, number] = [0, 0, 0];
  private readonly unit: { name: string; toMetre: number };
  constructor(readonly found: FlowsFound, unit: ModelIndexData['lengthUnit']) {
    const k = unit.toMetre > 0 && Number.isFinite(unit.toMetre) ? unit.toMetre : 1;
    this.unit = { name: unit.name, toMetre: k };
    const words = sayer(k, Math.max(0, coordDecimals(k) - 1));
    this.say = (row, total) => words(row.map((v) => v / k), total === undefined ? total : total / k);
    const { solved: { pieces, ends, nets, losses }, net, site, set, from } = found;
    const partAt = (n: number): FlowPart => site.parts[site.spots[n]!.part]!;
    // ───────── 구간 ─────────
    const piece = new Map(pieces.map((p) => [p.edge, p]));
    const up = new Map<number, number>();
    const entry = new Map<number, number[]>();
    for (const { path } of ends) {
      let last = -1;
      let links: number[] = [];
      for (const e of path) {
        links.push(e);
        if (!piece.has(e)) continue;
        if (last >= 0) up.set(e, last);
        entry.set(e, links);
        [last, links] = [e, []];
      }
    }
    const lossOn = new Map<number, typeof losses>();
    for (const l of losses) (lossOn.get(l.edge) ?? lossOn.set(l.edge, []).get(l.edge)!).push(l);
    const same = (a: AirSize | null, b: AirSize | null): boolean => (!a || !b ? a === b : a.form === b.form && Math.abs(a.w - b.w) < 5e-4 && Math.abs(a.h - b.h) < 5e-4);
    const lineOf = new Map<number, FlowLine>();
    this.lines = [];
    for (const p of pieces) {
      const e = net.edges[p.edge]!;
      const mother = up.has(p.edge) ? lineOf.get(up.get(p.edge)!) : undefined;
      const into = (entry.get(p.edge) ?? [p.edge]).flatMap((x) => lossOn.get(x) ?? []);
      const join = mother && mother.pieces.at(-1)!.edge === up.get(p.edge) && mother.flow === p.flow && mother.least === p.least && mother.why === p.why && mother.place === p.place && same(mother.size, e.size) && p.why !== 'loop';
      const line: FlowLine = join ? mother : { no: '', pieces: [], net: p.net, part: partAt(p.from), size: e.size, long: 0, flow: p.flow, least: p.least, ...(p.why ? { why: p.why } : {}), loss: 0, lacks: [], place: p.place, between: false, over: false };
      if (!join) this.lines.push(line);
      lineOf.set(p.edge, line);
      line.pieces.push(p);
      line.long += e.long;
      line.loss += into.reduce((s, l) => s + l.pa, 0);
      line.lacks.push(...into.flatMap((l) => (l.miss ? [l.miss] : [])));
      if (p.speed !== undefined) line.speed = p.speed;
      if (p.rate !== undefined) line.rate = Math.max(line.rate ?? 0, p.rate);
      if (p.pa !== undefined) line.pa = (line.pa ?? 0) + p.pa;
      else if (p.speed !== undefined && found.air) line.lacks.push('rough');
      line.between ||= p.zone === 'between';
    }
    const nth = this.lines.map((l, i) => ({ l, i })).sort((a, b) => a.l.net - b.l.net || a.i - b.i);
    this.lines = nth.map(({ l }, i) => {
      const limit = limitAt(set, l.place);
      const past = overBy(set, l);
      const over = past.speed || past.rate;
      // 한 구간의 거칠기가 갈리면(플렉시블) 마찰이 가장 큰 덕트의 것으로
      const need = over && l.size && l.flow ? justFits(set, l.pieces[0]!, l.size, found.air, l.pieces.reduce<number | undefined>((m, p) => ((r) => (r === undefined ? m : Math.max(m ?? 0, r)))(net.edges[p.edge]!.rough), undefined)) : undefined;
      return Object.assign(l, { no: `D${i + 1}`, ...(limit === undefined ? {} : { limit }), over, ...(past.rate ? { rough: true as const } : {}), ...(need ? { need } : {}) });
    });
    // ───────── 한 치수 크게 해 보기 ─────────
    const { grown } = found;
    this.grown = grown?.solved.nets ?? null;
    this.handed = grown?.hand?.nets ?? null;
    const after = new Map(grown?.solved.pieces.map((p) => [p.edge, p]));
    this.grows = !grown ? [] : this.lines.flatMap((line) => {
      const by: FlowGrow[] = [];
      for (const p of line.pieces) {
        const grow = grown.grows.get(net.edges[p.edge]!.run);
        if (!grow) continue;
        const own = by.find((g) => g.grow.why === grow.why && g.grow.hand === grow.hand && same(g.grow.now ?? null, grow.now ?? null)) ?? ((g) => (by.push(g), g))({ line, grow, long: 0, along: true } as FlowGrow);
        const [o, q] = [overBy(set, p), after.get(p.edge)!];
        own.long += net.edges[p.edge]!.long;
        own.along &&= !o.speed && !o.rate;
        if (grow.hand && ((x) => x.speed || x.rate)(overBy(set, q))) own.still = true;
        if (q.speed !== undefined) own.speed = Math.max(own.speed ?? 0, q.speed);
        if (q.rate !== undefined) own.rate = Math.max(own.rate ?? 0, q.rate);
      }
      return by;
    });
    // ───────── 끝과 송풍기 ─────────
    this.tails = ends.map((end, i): FlowTail => {
      const tree = nets[end.net]!;
      const best = tree.worst >= 0 ? ends[tree.worst]! : undefined;
      return { no: `E${i + 1}`, end, part: partAt(end.node), open: !partAt(end.node).kinds.includes('end'), worst: tree.worst === i, ...(tree.sure && end.pa !== null && !end.miss.length && best ? { spare: tree.pa - end.pa } : {}) };
    });
    this.heads = nets.map((tree, i): FlowHead => {
      const part = partAt(tree.root);
      const e = net.edges[tree.edge]!;
      const mate = partAt(e.a === tree.root ? e.b : e.a);
      const ways = new Set(tree.ends.flatMap((x) => this.tails[x]!.part.air?.way ?? []));
      const way = part.outs?.find((o) => o.to.includes(mate.id))?.way ?? (ways.size === 1 ? (ways.has('supply') ? 'out' : 'in') : undefined);
      return { no: `N${i + 1}`, tree, part, ...(way ? { way } : {}), system: mate.system || part.system };
    });
    // ───────── 빠지거나 끊긴 것 ─────────
    const gaps = new Map<string, Omit<FlowGap, 'no'>>();
    const gap = (kind: GapKind, what: string, part: FlowPart, at: V3, more: { key?: string; far?: number } = {}): void => {
      const key = `${kind} ${more.key ?? what}`;
      const own = gaps.get(key) ?? { kind, what, floors: [], count: 0, ids: [], at: [], ...(more.far === undefined ? {} : { far: more.far }) };
      gaps.set(key, own);
      if (own.ids.includes(part.id) && own.at.some((p) => Math.hypot(p[0] - at[0], p[1] - at[1], p[2] - at[2]) < 1e-3)) return;
      own.count++;
      own.ids.push(part.id);
      own.at.push(at);
      if (part.floor && !own.floors.includes(part.floor.name)) own.floors.push(part.floor.name);
    };
    const kindName = (p: FlowPart): string => [p.type || p.name || p.cls].join('');
    const miss = (m: FlowMiss): void => {
      const n = m.node ?? net.edges[m.edge!]!.a;
      const p = partAt(n);
      if (m.why === 'size' && m.edge !== undefined) gap('blank', this.partName(p), p, net.nodes[n]!.at, { key: String(p.id) });
      else gap(m.why, kindName(p), p, net.nodes[n]!.at);
    };
    for (const t of this.tails) {
      const at = net.nodes[t.end.node]!.at;
      if (t.end.flow === null) gap(from.get(t.end.node) === 'bare' ? 'bare' : t.open ? 'open' : 'end', t.open ? this.partName(t.part) : kindName(t.part), t.part, at, t.open ? { key: String(t.end.node) } : {});
      t.end.miss.forEach(miss);
    }
    for (const e of found.solved.loops) if (net.edges[e]!.run >= 0) ((p) => gap('loop', this.partName(p), p, net.nodes[net.edges[e]!.a]!.at))(partAt(net.edges[e]!.a));
    for (const t of nets) for (const r of t.rivals) gap('root', this.partName(partAt(r)), partAt(r), net.nodes[r]!.at);
    for (const p of pieces) if (p.flow !== null && !net.edges[p.edge]!.size) ((q) => gap('blank', this.partName(q), q, net.nodes[p.from]!.at, { key: String(q.id) }))(partAt(p.from));
    found.solved.adrift.forEach((v, n) => v && from.has(n) && partAt(n).kinds.includes('end') && gap('adrift', kindName(partAt(n)), partAt(n), net.nodes[n]!.at));
    const seen = new Set<string>();
    for (const l of site.loose) {
      const [a, b] = [site.spots[l.node]!.part, l.part];
      const key = [a, b].sort((x, y) => x - y).join();
      if (seen.has(key)) continue;
      seen.add(key);
      gap('loose', `${this.partName(site.parts[a]!)} ~ ${this.partName(site.parts[b]!)}`, site.parts[a]!, net.nodes[l.node]!.at, { key, far: l.gap });
      gaps.get(`loose ${key}`)!.ids.push(site.parts[b]!.id);
    }
    const order: GapKind[] = ['root', 'loop', 'loose', 'adrift', 'open', 'bare', 'end', 'blank', 'coef', 'side', 'drop', 'size', 'rough', 'flow'];
    this.gaps = [...gaps.values()].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || b.count - a.count).map((g, i) => ({ ...g, no: `X${i + 1}` }));
    const fastest = this.lines.reduce((m, l) => Math.max(m, l.speed ?? 0), 0);
    const step = [0.5, 1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10, 15, 20, 30, 50, 100].find((v) => v * 5 >= fastest - 1e-9) ?? Math.ceil(fastest / 5);
    this.band = { step, count: Math.max(1, Math.ceil((fastest - 1e-9) / step)) };
    this.counts = { parts: site.parts.filter((p) => p.run).length, over: this.lines.filter((l) => l.over).length, fast: this.lines.filter((l) => this.fast(l)).length, rough: this.lines.filter((l) => l.rough).length, fastest, between: this.lines.filter((l) => l.between).length, apart: site.parts.filter((p) => p.run?.apart).length };
  }
  /** 빠르기가 넣은 한계를 넘었는지 */
  fast(l: FlowLine): boolean {
    return l.limit !== undefined && l.speed !== undefined && l.speed > l.limit * (1 + 1e-6);
  }
  one(v: number): string {
    return this.say([v])[0]!;
  }
  /** 단위를 붙인 길이 */
  long(v: number): string {
    return isFoot(this.unit.toMetre) ? this.one(v) : `${this.one(v)} ${this.unit.name}`;
  }
  private get measure(): string {
    return isFoot(this.unit.toMetre) ? 'ft-in' : this.unit.name;
  }
  partName(p: FlowPart): string {
    return p.name || p.type || p.cls;
  }
  systemName(s: string): string {
    return s || uiText('계통 없음');
  }
  size(s: AirSize | null | undefined): string {
    return !s ? uiText('알 수 없음') : s.form === 'round' ? `Ø${this.one(s.w)}` : `${this.one(s.w)}×${this.one(s.h)}`;
  }
  /** 시간당 m³. 모르는 끝이 너머에 있어 모르면 아는 끝만 더한 것에 ≥. 고리나 다른 송풍기 때문에 모르는 것은 더 적을 수도 있어 모른다고만 한다 */
  flow(v: number | null, least = 0): string {
    return v === null ? (least > 0 ? `≥ ${round(least * 3600, 1)}` : uiText('알 수 없음')) : round(v * 3600, 1);
  }
  speed(v: number | undefined): string {
    return v === undefined ? '' : round(v, 2);
  }
  pa(v: number | undefined | null): string {
    return v === undefined || v === null ? '' : round(v, 1);
  }
  /** 띠의 이름: 「2 ~ 4 m/s」 */
  bandName(i: number): string {
    return `${fmtNum(i * this.band.step)} ~ ${fmtNum((i + 1) * this.band.step)} m/s`;
  }
  bandOf(v: number): number {
    return Math.min(this.band.count - 1, Math.max(0, Math.ceil(v / this.band.step - 1e-9) - 1));
  }
  private lacks(l: readonly Lack[]): string {
    const by = new Map<Lack, number>();
    for (const x of l) by.set(x, (by.get(x) ?? 0) + 1);
    return [...by].map(([w, n]) => uiText(LACK_WORDS[w]) + (n > 1 ? ` ${fmtCount(n)}` : '')).join(', ');
  }
  /** 구간의 비고 */
  why(l: FlowLine): string {
    const u = uiText;
    return [
      ...(l.why ? [u(DARK_WORDS[l.why])] : []),
      ...(l.over ? [`${u(!l.rough ? '한계를 넘음' : this.fast(l) ? '빠르기와 1 m의 마찰이 한계를 넘음' : '1 m의 마찰이 한계를 넘음')}${l.need ? ` (${u('한계에 드는 크기')} ${this.size(this.up(l.need))})` : ''}`] : []),
      // 풍량을 모르는 까닭은 앞에 적었다
      ...((own) => (own.length ? [this.lacks(own)] : []))(l.lacks.filter((x) => x !== 'flow')),
      ...(l.between ? [u('층류와 난류의 사이라 큰 쪽으로 셈함')] : []),
    ].join(' · ');
  }
  /** 모자라지 않게 파일 단위의 끝자리에서 올린 크기 */
  private up(s: AirSize): AirSize {
    const q = isFoot(this.unit.toMetre) ? 0.0254 : 1e-3;
    const top = (v: number): number => Math.ceil(v / q - 1e-6) * q;
    return { form: s.form, w: top(s.w), h: s.form === 'round' ? top(s.w) : s.h };
  }
  /** 구간 하나를 한 줄로 */
  told(l: FlowLine): string {
    return [`${this.size(l.size)}`, `${uiText('풍량')} ${this.flowOf(l)} m³/h`, ...(l.speed === undefined ? [] : [`${uiText('빠르기')} ${this.speed(l.speed)} m/s`]), ...(l.limit === undefined ? [] : [`${uiText('한계')} ${fmtNum(l.limit)} m/s`]), ...(l.rough ? [`${round(l.rate!, 2)} Pa/m`, `${uiText('한계')} ${fmtNum(this.found.set.rate!)} Pa/m`] : []), ...(l.need ? [`${uiText('한계에 드는 크기')} ${this.size(this.up(l.need))}`] : [])].join(' · ');
  }
  /** 끝의 비고 */
  tell(t: FlowTail): string {
    const u = uiText;
    const { end } = t;
    return [
      ...(t.worst ? [u('가장 불리한 끝')] : []), ...(t.open ? [u(end.flow === 0 ? '막힌 끝으로 봄' : '열린 끝')] : []),
      ...(end.why && end.flow !== 0 ? [u(end.why === 'end' && end.flow === null ? '이 끝의 풍량을 모름' : end.why === 'end' ? '길에 풍량을 모르는 구간이 있음' : DARK_WORDS[end.why])] : []),
      ...(end.miss.length ? [`${u('빠짐:')} ${this.lacks(end.miss.map((m) => m.why))}`] : []),
    ].join(' · ');
  }
  flowOf(l: Pick<FlowLine, 'flow' | 'least' | 'why'>): string {
    return this.flow(l.flow, l.why === 'end' ? l.least : 0);
  }
  flowAt({ tree }: FlowHead): string {
    // 같은 계통에 이어지지 않은 끝이 있으면 그 몫만큼 더 있을 수 있다
    return tree.stray ? this.flow(null, tree.rivals.length ? 0 : tree.least) : this.flow(tree.flow, tree.rivals.length ? 0 : tree.least);
  }
  /** 송풍기가 낼 압력: 빠짐이 있으면 ≥ */
  pressure({ tree }: Pick<FlowHead, 'tree'>, unit = ''): string {
    return tree.worst < 0 ? uiText('알 수 없음') : `${tree.sure ? '' : '≥ '}${this.pa(tree.pa)}${unit}`;
  }
  tail(h: FlowHead): FlowTail | undefined {
    return h.tree.worst < 0 ? undefined : this.tails[h.tree.worst];
  }
  /** 한 송풍기의 빨아들이는 쪽과 내보내는 쪽을 더한 것. 쪽을 다 알 때만 */
  sums(): { part: FlowPart; pa: number; sure: boolean }[] {
    const by = new Map<number, FlowHead[]>();
    for (const h of this.heads) by.set(h.tree.root, [...(by.get(h.tree.root) ?? []), h]);
    return [...by.values()].flatMap((l) => {
      if (l.length < 2 || l.some((h) => !h.way || h.tree.worst < 0) || new Set(l.map((h) => h.way)).size < 2) return [];
      const most = (w: 'in' | 'out'): number => l.filter((h) => h.way === w).reduce((m, h) => Math.max(m, h.tree.pa), 0);
      // 송풍기 속의 손실은 두 쪽에 다 들었다: 한 번만 센다
      const own = this.found.net.nodes[l[0]!.tree.root]!.drop?.v ?? 0;
      return [{ part: l[0]!.part, pa: most('in') + most('out') - own, sure: l.every((h) => h.tree.sure) }];
    });
  }

  notes(): string[] {
    const u = uiText;
    const { set, site, air, skipped, idle } = this.found;
    const n = fmtCount;
    const row = (label: string, unit: string, rows: typeof set.coef, shown: (v: number) => number): string[] => (rows?.length ? [`${u(label)} ${rows.map((r) => `${r.what} ${[r.v, ...(r.side === undefined ? [] : [r.side])].map((v) => fmtNum(Number(shown(v).toPrecision(7)))).join(' / ')}${unit}`).join(' · ')}`] : []);
    return [
      u('풍량은 끝의 것을 송풍기 쪽으로 더했고, 빠르기는 그것을 덕트의 안쪽 단면으로 나눈 것입니다. 바람이 새는 것과 온도가 달라지는 것은 보지 않았습니다.'),
      ...(air ? [
        `${u('공기의 온도')} ${fmtNum(set.temp!)} °C · ${u('기압')} ${fmtNum((set.press ?? ATM) / 1000)} kPa · ${u('밀도')} ${round(air.rho, 4)} kg/m³ · ${u('점도')} ${(air.mu * 1e5).toFixed(3)} × 10⁻⁵ Pa·s`,
        u('곧은 덕트의 마찰은 Darcy-Weisbach의 식에 수력 지름(4 × 넓이 ÷ 둘레)과 실제 빠르기를 넣었고, 마찰 계수는 Colebrook-White의 식(레이놀즈 수 2300까지는 64 ÷ Re)입니다. 등가 지름은 견주어 보라고 적었고 셈에는 쓰지 않았습니다.'),
        u(set.side === 'fan' ? '이음의 손실 계수는 이음의 송풍기 쪽(모인 쪽) 동압에 곱했습니다.' : '이음의 손실 계수는 이음의 끝 쪽(갈래) 동압에 곱했습니다.'),
        u('압력은 모두 전압(정압 + 동압)입니다. 정압으로 적힌 기기의 값은 동압을 더해 넣어야 맞습니다.'),
      ] : [u('공기의 온도를 넣지 않아 압력은 셈하지 않았습니다.')]),
      ...row('끝의 풍량(넣은 값):', ' m³/h', set.ends, (v) => v * 3600), ...row('손실 계수:', '', set.coef, (v) => v), ...row('기기의 압력:', ' Pa', set.drop, (v) => v), ...row('거칠기:', ' mm', set.rough, (v) => v * 1000),
      ...(set.rate === undefined ? [] : [`${u('넘지 말 1 m의 마찰:')} ${fmtNum(set.rate)} Pa/m${this.lines.some((l) => l.speed && l.rate === undefined) ? ` · ${u('공기의 온도와 안벽의 거칠기를 모르는 구간은 견주지 않았습니다.')}` : ''}`]),
      ...(this.grown ? [
        ...(this.grows.some((g) => !g.grow.hand) ? [u('한 치수 크게 해 보기: 한계를 넘은 덕트마다 넣은 크기의 표에서 한계에 드는 가장 작은 크기를 골라 모두 바꾸고 압력을 처음부터 다시 더했습니다. 풍량은 그대로 두었습니다.')] : []),
        ...(this.grows.some((g) => g.grow.hand) ? [u('직접 바꾼 덕트는 넣은 크기 그대로 셈했습니다. 풍량은 그대로 두었고, 바꿔도 한계를 넘으면 비고에 적었습니다.')] : []),
        u('바꾼 덕트의 이음쇠도 바꾼 크기로 보았습니다. 크기가 달라지는 데에 새로 들 리듀서의 손실은 넣지 않았으니, 실제로 드는 압력은 그만큼 더 큽니다.'),
        ...((['round', 'rect'] as const).flatMap((k) => (set[k] ? [`${u(k === 'round' ? '바꿔 볼 둥근 덕트의 안지름:' : '바꿔 볼 네모 덕트의 안쪽 변:')} ${set[k].map((v) => this.one(v)).join(' · ')}`] : []))),
      ] : []),
      ...(this.gaps.some((g) => g.kind in LACK_WORDS) ? [u('「빠짐」이 있는 길의 압력은 아는 것만 더한 값입니다. 송풍기가 내야 할 압력은 그보다 큽니다.')] : []),
      u('너머에 끝이 하나뿐인 구간을 「끝 덕트」, 그 송풍기의 풍량의 절반이 넘게 지나는 구간을 「주덕트」, 나머지를 「가지」로 보았습니다.'),
      ...this.sums().map((s) => `${this.partName(s.part)}: ${u('빨아들이는 쪽과 내보내는 쪽을 더한 압력')} ${s.sure ? '' : '≥ '}${this.pa(s.pa)} Pa`),
      u('어느 기준에 맞는지와 얼마나 시끄러운지는 말하지 않습니다.'),
      ...(site.known.shape ? [u(`포트로 이어져 있지 않아 맞닿은 꼴로 이은 데 ${n(site.known.shape)}곳`)] : []),
      ...(this.counts.apart ? [u(`파일에 적힌 호칭이 잰 단면과 다른 덕트 ${n(this.counts.apart)}개는 잰 것으로 셈했습니다.`)] : []),
      ...(skipped ? [u(`빼는 말이 든 부재 ${n(skipped)}개는 넣지 않았습니다.`)] : []),
      ...(idle.length ? [`${u('쓰이지 않은 줄(맞는 것이 없거나 앞의 줄에 먼저 맞음):')} ${idle.map((i) => i.what).join(' · ')}`] : []),
      ...(site.files.length ? [`${u('해석 기능이 멈춰 넣지 못한 겹친 파일:')} ${site.files.join(' · ')}`] : []),
    ];
  }
  /** 두 판을 견줄 때: 송풍기의 갈래와 끝마다 */
  totals(): { key: string; name: string; text: string }[] {
    const used = new Map<string, number>();
    const nth = (name: string): string => ((n) => (used.set(name, n), `${name} ${n}`))((used.get(name) ?? 0) + 1);
    return [
      ...this.heads.map((h) => ((name) => ({ key: nth(name), name, text: [`${uiText('풍량')} ${this.flowAt(h)} m³/h`, `${uiText('압력')} ${this.pressure(h, ' Pa')}`].join(', ') }))([this.partName(h.part), this.systemName(h.system)].join(' · '))),
      ...this.tails.filter((t) => t.end.flow !== 0).map((t) => ((name) => ({ key: nth(name), name, text: [`${uiText('풍량')} ${this.flow(t.end.flow)} m³/h`, ...(t.end.pa === null ? [] : [`${uiText('압력')} ${t.end.miss.length ? '≥ ' : ''}${this.pa(t.end.pa)} Pa`])].join(', ') }))([t.part.floor?.name ?? '', this.partName(t.part)].filter(Boolean).join(' · '))),
    ];
  }

  tables(): Table[] {
    const u = uiText;
    const m = ` (${this.measure})`;
    const count = (n: number): string => u(`모두 ${fmtCount(n)}개`);
    return [
      {
        mark: u('송풍기마다의 풍량과 압력'), count: count(this.heads.length),
        heads: [u('번호'), u('송풍기나 뿌리'), u('계통'), u('바람의 쪽'), `${u('풍량')} (m³/h)`, u('끝의 수'), u('가장 불리한 끝'), `${u('내야 할 압력')} (Pa)`, u('비고')],
        rows: this.heads.map((h) => [h.no, this.partName(h.part), this.systemName(h.system), h.way ? u(WAY_WORDS[h.way]) : '', this.flowAt(h), fmtCount(h.tree.ends.length), ((t) => (t ? `${t.no} ${this.partName(t.part)}` : ''))(this.tail(h)), this.pressure(h), this.headWhy(h)]),
      },
      {
        mark: u('구간마다의 빠르기와 손실'), count: count(this.lines.length),
        heads: [u('번호'), u('송풍기의 갈래'), u('층'), u('크기') + m, u('등가 지름') + m, u('길이') + m, `${u('풍량')} (m³/h)`, `${u('빠르기')} (m/s)`, `${u('한계')} (m/s)`, 'Pa/m', `${u('마찰')} (Pa)`, `${u('이음의 손실')} (Pa)`, u('덕트의 자리'), u('비고')],
        rows: this.lines.map((l) => [l.no, this.heads[l.net]!.no, l.part.floor?.name ?? '', this.size(l.size), ((d) => (l.size && l.size.form === 'rect' && d !== undefined ? `Ø${this.one(d)}` : ''))(l.size ? equalOf(l.size) : undefined), this.one(l.long), this.flowOf(l), this.speed(l.speed), l.limit === undefined ? '' : fmtNum(l.limit), l.rate === undefined ? '' : round(l.rate, 2), this.pa(l.pa), l.loss ? this.pa(l.loss) : '', u(PLACE_WORDS[l.place]), this.why(l)]),
      },
      ...(this.grown ? [
        {
          mark: u('바꿔 볼 덕트'), count: count(this.grows.length),
          heads: [u('번호'), u('층'), u('고른 데'), u('지금 크기') + m, u('바꿀 크기') + m, u('길이') + m, `${u('빠르기')} (m/s)`, 'Pa/m', u('비고')],
          rows: this.grows.map((g) => [g.line.no, g.line.part.floor?.name ?? '', u(g.grow.hand ? '직접 바꿈' : '크기의 표'), this.size(g.grow.was), g.grow.now ? this.size(g.grow.now) : '-', this.one(g.long), this.turned(this.speed(g.line.speed), g.grow.now && this.speed(g.speed)), g.line.rate === undefined ? '' : this.turned(round(g.line.rate, 2), g.grow.now && g.rate !== undefined ? round(g.rate, 2) : undefined), this.growWhy(g)]),
        },
        ...(this.found.air ? [{
          mark: u('모두 바꿨을 때의 압력'), count: '',
          heads: [u('번호'), u('송풍기나 뿌리'), u('가장 불리한 끝'), `${u('지금 내야 할 압력')} (Pa)`, ...(this.handed ? [`${u('직접 바꾼 것만')} (Pa)`] : []), `${u('바꾼 뒤')} (Pa)`, `${u('줄어드는 압력')} (Pa)`],
          rows: this.heads.map((h, i) => ((t) => [h.no, this.partName(h.part), this.turned(this.endName(h.tree), this.endName(t)), this.pressure(h), ...(this.handed ? [this.pressure({ tree: this.handed[i]! })] : []), this.pressure({ tree: t }), h.tree.worst < 0 || t.worst < 0 ? '' : this.pa(h.tree.pa - t.pa)])(this.grown![i]!)),
        }] : []),
      ] : []),
      {
        mark: u('끝마다의 압력'), count: count(this.tails.length),
        heads: [u('번호'), u('송풍기의 갈래'), u('층'), u('덕트의 끝'), `${u('풍량')} (m³/h)`, u('풍량이 온 데'), u('송풍기까지의 길이') + m, `${u('드는 압력')} (Pa)`, `${u('댐퍼로 줄일 몫')} (Pa)`, u('비고')],
        rows: this.tails.map((t) => [t.no, this.heads[t.end.net]!.no, t.part.floor?.name ?? '', this.partName(t.part), this.flow(t.end.flow), u(FROM_WORDS[this.found.from.get(t.end.node) ?? 'none']), this.one(t.end.long), t.end.pa === null ? '' : `${t.end.miss.length ? '≥ ' : ''}${this.pa(t.end.pa)}`, t.worst || !t.spare ? '' : this.pa(t.spare), this.tell(t)]),
      },
      ...(this.gaps.length ? [{
        mark: u('빠지거나 끊긴 것'), count: count(this.gaps.length), heads: [u('번호'), u('무엇'), u('수'), u('층'), u('벌어진 거리') + m, u('까닭')],
        rows: this.gaps.map((g) => [g.no, g.what, fmtCount(g.count), g.floors.join(', '), g.far === undefined ? '' : this.one(g.far), u(GAP_WORDS[g.kind])]),
      }] : []),
    ];
  }
  /** 「앞 → 뒤」. 뒤가 없거나 같으면 앞만 */
  private turned(was: string, now: string | undefined): string {
    return now === undefined || now === was ? was : `${was} → ${now}`;
  }
  private endName({ worst }: FlowTree): string {
    return worst < 0 ? '' : `${this.tails[worst]!.no} ${this.partName(this.tails[worst]!.part)}`;
  }
  private growWhy({ grow, along, still }: FlowGrow): string {
    return grow.hand ? (still ? uiText('바꿔도 한계를 넘음') : '') : grow.why ? uiText(GROW_WORDS[grow.why]) : along ? uiText('한계 안이지만 같은 덕트의 다른 구간이 넘어 함께 바뀜') : '';
  }
  /** 모두 바꿨을 때(nets — 직접 바꾼 것만이면 handed) 송풍기마다 「120 → 85 Pa」. 갈래가 없거나 압력을 모르면 빈 배열 */
  saved(nets = this.grown): string[] {
    return !nets || !this.found.air ? [] : this.heads.flatMap((h, i) => ((t) => (h.tree.worst < 0 || t.worst < 0 ? [] : [`${h.no} ${this.pressure(h)} → ${this.pressure({ tree: t }, ' Pa')}${t.worst !== h.tree.worst ? ` (${uiText('가장 불리한 끝')} ${this.turned(this.tails[h.tree.worst]!.no, this.tails[t.worst]!.no)})` : ''}`]))(nets[i]!));
  }
  private headWhy(h: FlowHead): string {
    const u = uiText;
    const { tree } = h;
    const ends = tree.ends.map((i) => this.tails[i]!);
    const [dark, miss] = [ends.filter((t) => t.end.flow !== 0 && t.end.pa === null).length, ends.filter((t) => t.end.miss.length).length];
    return [
      ...(tree.rivals.length ? [`${u('같은 갈래의 다른 송풍기:')} ${tree.rivals.map((r) => this.partName(this.found.site.parts[this.found.site.spots[r]!.part]!)).join(', ')}`] : []),
      ...(tree.loops ? [u('고리로 이어진 데가 있음')] : []),
      ...(tree.stray ? [u(`같은 계통에 이어지지 않은 끝 ${fmtCount(tree.stray)}개`)] : []),
      ...(!this.found.air ? [u(DARK_WORDS.air)] : dark ? [u(`압력을 모르는 끝 ${fmtCount(dark)}개`)] : []),
      ...(miss ? [u(`손실이 빠진 끝 ${fmtCount(miss)}개`)] : []),
      ...(tree.sure ? [u('빠짐없이 셈함')] : []),
    ].join(' · ');
  }

  private get id(): ExpressId {
    return (this.lines[0]?.part ?? this.found.site.parts[0]!).id;
  }
  private cells(pen: Lettering, room: Room): Cell[] {
    const { id } = this;
    const [first, ...rest] = this.tables().map((x) => tableCells([x], { id, layer: LAYER }, pen, room));
    const floors = [...new Map(this.lines.flatMap((l) => l.pieces.map((p) => this.floorOf(p))).map((f) => [f?.key ?? '', f])).values()].sort((a, b) => (a?.z ?? Infinity) - (b?.z ?? Infinity));
    const plans = floors.map((f) => ((own) => kindCell({ id, layer: LAYER, plate: (...at) => plaque(...at), heads: [], lines: [], rows: [], mark: `${f?.name ?? uiText('층 없음')} ${uiText('덕트 평면')}`, count: uiText(`구간 ${fmtCount(own.length)}개`), art: this.plan(f, own, pen) }, pen))(this.lines.filter((l) => l.pieces.some((p) => (this.floorOf(p)?.key ?? '') === (f?.key ?? '')))));
    // 표와 평면을 한 줄에 놓으면 높은 평면만큼 표의 위가 빈다: 평면끼리만 나란히 둔다
    return [...[...first!].map((c) => ({ ...c, alone: true as const })), ...plans, ...rest.flat().map((c) => ({ ...c, alone: true as const }))];
  }
  private floorOf(p: FlowPiece): JoineryFloor | null {
    return this.found.site.parts[this.found.net.edges[p.edge]!.run]!.floor;
  }
  /** 가장 불리한 끝까지의 길의 토막들 */
  private worstPaths(): Set<number> {
    return new Set(this.tails.flatMap((t) => (t.worst ? t.end.path : [])));
  }
  /** 한 층의 평면 */
  private plan(floor: JoineryFloor | null, own: readonly FlowLine[], pen: Lettering): KindCell['art'] {
    const { id, found } = this;
    const t = DIM * pen.size;
    const key = floor?.key ?? '';
    const { nodes, edges } = found.net;
    const at = (n: number): [number, number] => [nodes[n]!.at[0], nodes[n]!.at[1]];
    const mine = own.map((l) => ({ l, on: l.pieces.filter((p) => (this.floorOf(p)?.key ?? '') === key) }));
    const tails = this.tails.filter((x) => (x.part.floor?.key ?? '') === key);
    const cuts = this.gaps.filter((g) => g.kind === 'open' || g.kind === 'loose' || g.kind === 'adrift').flatMap((g) => g.at.flatMap((p, i) => ((part) => ((part?.floor?.key ?? '') === key ? [{ no: g.no, p, i }] : []))(found.site.parts.find((x) => x.id === g.ids[i]))));
    const heads = this.heads.filter((h) => (h.part.floor?.key ?? '') === key);
    const pts = [...mine.flatMap(({ on }) => on.flatMap((p) => [...at(p.from), ...at(p.to)])), ...tails.flatMap((x) => at(x.end.node)), ...heads.flatMap((h) => at(h.tree.root)), ...cuts.flatMap(({ p }) => [p[0], p[1]])];
    const [x0, y0, x1, y1] = boxOf(pts);
    const pad = 5 * t;
    const walls = found.site.walls(floor).filter((s) => s.length && ((b) => b[0] < x1 + 1 && b[2] > x0 - 1 && b[1] < y1 + 1 && b[3] > y0 - 1)(boxOf(s)));
    const worst = this.worstPaths();
    const bands = [...new Set(mine.flatMap(({ l }) => (l.speed === undefined ? [] : [this.bandOf(l.speed)])))].sort((a, b) => a - b);
    const legend = [...bands.map((b) => this.bandName(b)), uiText('가장 불리한 끝까지의 길'), uiText('× 열리거나 떨어진 이음')];
    return {
      wide: Math.max(x1 - x0 + 2 * pad, (3.4 + Math.max(...legend.map((s) => pen.wide(s)))) * t), high: y1 - y0 + 2 * pad, below: (1.7 * legend.length + 0.4) * t, over: 0,
      draw: (sheet, x, base, room): void => {
        const [dx, dy] = [x + (room - (x1 - x0)) / 2 - x0, base + pad - y0];
        type Sign = NonNullable<PlanCut['signs']>[number];
        const frame: Box = [x0 + dx - pad, y0 + dy - pad, x1 + dx + pad, y1 + dy + pad];
        const wall: Sign = { id, layer: 'IfcWall', lines: walls.flatMap((s) => loopsIn(s).flatMap((p) => clipped(p, dx, dy, frame))), texts: [] };
        const thin: Sign = { id, layer: LAYER, lines: [], texts: [] };
        const bold: Sign = { id, layer: LAYER, lines: [], texts: [], bold: true };
        const tags = new PlanTags(thin, frame, pen, t);
        const fill = (ring: number[], band: number): void => void (sheet.fills ??= []).push({ id, layer: LAYER, regions: [[ring]], mat: this.bandName(band), look: { tone: 0.94 - 0.49 * (band / Math.max(1, this.band.count - 1)), color: BAND_COLORS[Math.round((band / Math.max(1, this.band.count - 1)) * (BAND_COLORS.length - 1))]!, strokes: [] } });
        const go = (n: number): [number, number] => ((p) => [p[0] + dx, p[1] + dy])(at(n)) as [number, number];
        const around = (cx: number, cy: number, w: number, nx: number, ny: number, far = 2, off = 0): [number, number][] => [0.5, 1.9, 3.3, 4.7, 6.1, 7.5, 8.9].slice(0, far).flatMap((d) => [1, -1].map((side): [number, number] => ((o) => [cx + nx * o, cy + ny * o])(side * (off + d * t + (Math.abs(nx) * w + Math.abs(ny) * 1.2 * t) / 2))));
        for (const { l, on } of mine) for (const p of on) {
          const e = edges[p.edge]!;
          const { run } = found.site.parts[e.run]!;
          const [[ax, ay], [bx, by]] = [go(p.from), go(p.to)];
          const long = Math.hypot(bx - ax, by - ay);
          const rise = Math.abs(nodes[p.from]!.at[2] - nodes[p.to]!.at[2]);
          const [w, h] = [Math.max(run!.outer[0], 1e-3), Math.max(run!.outer[1], 1e-3)];
          // 곧게 선 덕트는 단면으로
          const ring = rise > long ? (run!.size?.form === 'round' ? Array.from({ length: 16 }, (_, k) => [ax + (w / 2) * Math.cos((k * Math.PI) / 8), ay + (w / 2) * Math.sin((k * Math.PI) / 8)]).flat() : [ax - w / 2, ay - h / 2, ax + w / 2, ay - h / 2, ax + w / 2, ay + h / 2, ax - w / 2, ay + h / 2])
            : ((ux, uy) => [ax + uy * w / 2, ay - ux * w / 2, bx + uy * w / 2, by - ux * w / 2, bx - uy * w / 2, by + ux * w / 2, ax - uy * w / 2, ay + ux * w / 2])((bx - ax) / (long || 1), (by - ay) / (long || 1));
          if (l.speed !== undefined) fill(ring, this.bandOf(l.speed));
          (l.over ? bold : thin).lines.push({ points: ring, closed: true });
          if (worst.has(p.edge) && long > 1e-3) bold.lines.push({ points: [ax, ay, bx, by], closed: false });
          const n = Math.max(1, Math.ceil(long / t));
          const [hx, hy] = rise > long ? [w / 2, h / 2] : [(Math.abs(by - ay) / (long || 1)) * (w / 2), (Math.abs(bx - ax) / (long || 1)) * (w / 2)];
          for (let i = 0; i <= n; i++) ((px, py) => tags.block([px - hx - 0.2 * t, py - hy - 0.2 * t, px + hx + 0.2 * t, py + hy + 0.2 * t]))(ax + ((bx - ax) * i) / n, ay + ((by - ay) * i) / n);
        }
        for (const { p } of cuts) tags.block([p[0] + dx - 0.7 * t, p[1] + dy - 0.7 * t, p[0] + dx + 0.7 * t, p[1] + dy + 0.7 * t]);
        // 한계를 넘은 구간의 글부터 자리를 갖는다
        for (const { l, on } of [...mine].sort((a, b) => Number(b.l.over) - Number(a.l.over))) {
          const best = on.reduce<FlowPiece | null>((m, p) => ((len) => (m && len(m) >= len(p) ? m : p))((q: FlowPiece) => edges[q.edge]!.long), null);
          if (!best) continue;
          const [[ax, ay], [bx, by]] = [go(best.from), go(best.to)];
          const long = Math.hypot(bx - ax, by - ay);
          const w = (found.site.parts[edges[best.edge]!.run]!.run!.outer[0] ?? 0) / 2;
          const text = [l.no, this.speed(l.speed)].filter(Boolean).join(' ');
          const [nx, ny] = long > 1e-3 ? [0 - (by - ay) / long, (bx - ax) / long] : [0.7, 0.7];
          const wide = pen.wide(text) * t;
          // 글은 눕혀 쓴다: 선 덕트의 곁에서는 글의 높이만 있으면 된다
          if (l.over || Math.abs(nx) * 1.2 * t + Math.abs(ny) * wide <= Math.max(long, 3 * t)) tags.put(text, [(ax + bx) / 2, (ay + by) / 2], [0.5, 0.3, 0.7].flatMap((s) => around(ax + (bx - ax) * s, ay + (by - ay) * s, wide, nx, ny, l.over ? 7 : 2, w)), l.over);
        }
        const spin = (cx: number, cy: number, text: string, far: number): [number, number][] => [0, 1, 2, 3].flatMap((k) => around(cx, cy, pen.wide(text) * t, Math.cos((k * Math.PI) / 4 + 0.6), Math.sin((k * Math.PI) / 4 + 0.6), far));
        for (const h of heads) ((c) => tags.put(`${h.no} ${this.flowAt(h)}`, c, spin(c[0], c[1], h.no, 5), true))(go(h.tree.root));
        for (const x_ of tails) ((c) => tags.put(x_.no, c, spin(c[0], c[1], x_.no, x_.worst ? 6 : 2), x_.worst))(go(x_.end.node));
        for (const { no, p } of cuts) {
          const c: [number, number] = [p[0] + dx, p[1] + dy];
          bold.lines.push(...[1, -1].map((s) => ({ points: [c[0] - 0.6 * t, c[1] - 0.6 * t * s, c[0] + 0.6 * t, c[1] + 0.6 * t * s], closed: false })));
          tags.put(no, c, spin(c[0], c[1], no, 5), true);
        }
        legend.forEach((text, i) => {
          const y = base - (1.1 + 1.7 * i) * t;
          if (i < bands.length) ((ring) => (fill(ring, bands[i]!), thin.lines.push({ points: ring, closed: true })))([x, y - 0.5 * t, x + 2.2 * t, y - 0.5 * t, x + 2.2 * t, y + 0.5 * t, x, y + 0.5 * t]);
          else if (i === bands.length) bold.lines.push({ points: [x, y, x + 2.2 * t, y], closed: false });
          const at_ = i > bands.length ? x : x + 3 * t;
          thin.texts.push({ text, x: at_ + (pen.wide(text) * t) / 2, y, height: t, width: pen.wide(text) * t, left: true });
        });
        sheet.signs!.push(wall, thin, bold);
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
  /** CSV: 송풍기 · 구간 · 끝 · 빠지거나 끊긴 것마다 한 줄 */
  csv(): (string | number | null)[][] {
    const u = uiText;
    const { toMetre: k } = this.unit;
    const unit = ` (${isFoot(k) ? 'ft' : this.unit.name})`;
    const len = (v: number | undefined): number | null => (v === undefined ? null : Number((v / k).toFixed(Math.max(0, coordDecimals(k)))));
    const real = (v: number | undefined | null, d = 4): number | null => (v === undefined || v === null || !Number.isFinite(v) ? null : Number(v.toFixed(d)));
    const hour = (v: number | null): number | null => (v === null ? null : real(v * 3600, 3));
    const house = (f: JoineryFloor | null): [string, string] => [f?.house ?? '', !f ? '' : f.house && f.name.startsWith(`${f.house} · `) ? f.name.slice(f.house.length + 3) : f.name];
    const at = (p: Readonly<V3> | undefined): (number | null)[] => [0, 1, 2].map((i) => (p ? len(p[i]! + this.shift[i]!) : null));
    const { nodes } = this.found.net;
    return [
      [u('구분'), u('번호'), u('송풍기의 갈래'), u('건물'), u('층'), u('계통'), u('이름'), u('폭이나 지름') + unit, u('높이') + unit, u('등가 지름') + unit, u('길이') + unit, `${u('풍량')} (m³/h)`, `${u('아는 끝만 더한 풍량')} (m³/h)`, `${u('빠르기')} (m/s)`, `${u('한계')} (m/s)`, 'Pa/m', `${u('마찰')} (Pa)`, `${u('이음의 손실')} (Pa)`, `${u('압력')} (Pa)`, u('빠짐없이 셈함'), `${u('댐퍼로 줄일 몫')} (Pa)`, u('수'), u('비고'), `X${unit}`, `Y${unit}`, `Z${unit}`],
      ...this.heads.map((h): (string | number | null)[] => [u('송풍기'), h.no, h.no, ...house(h.part.floor), this.systemName(h.system), this.partName(h.part), null, null, null, null, h.tree.stray ? null : hour(h.tree.flow), h.tree.rivals.length ? null : hour(h.tree.least), null, null, null, null, null, h.tree.worst < 0 ? null : real(h.tree.pa), u(h.tree.sure ? '예' : '아니요'), null, h.tree.ends.length, [h.way ? u(WAY_WORDS[h.way]) : '', ((t) => (t ? `${u('가장 불리한 끝')} ${t.no}` : ''))(this.tail(h)), this.headWhy(h)].filter(Boolean).join(' · '), ...at(nodes[h.tree.root]!.at)]),
      ...this.lines.map((l): (string | number | null)[] => [u('덕트 구간'), l.no, this.heads[l.net]!.no, ...house(l.part.floor), this.systemName(l.part.system), [...new Set(l.pieces.map((p) => this.partName(this.found.site.parts[this.found.net.edges[p.edge]!.run]!)))].join(', '), len(l.size?.w), l.size?.form === 'round' ? null : len(l.size?.h), len(l.size ? equalOf(l.size) : undefined), len(l.long), hour(l.flow), l.flow === null && l.why !== 'end' ? null : hour(l.least), real(l.speed), l.limit ?? null, real(l.rate), real(l.pa), real(l.loss), null, null, null, null, [u(PLACE_WORDS[l.place]), this.why(l)].filter(Boolean).join(' · '), ...at(nodes[l.pieces[0]!.from]!.at)]),
      ...this.grows.map((g): (string | number | null)[] => [u('바꿔 볼 덕트'), g.line.no, this.heads[g.line.net]!.no, ...house(g.line.part.floor), this.systemName(g.line.part.system), '', len(g.grow.now?.w), g.grow.now?.form === 'round' ? null : len(g.grow.now?.h), null, len(g.long), hour(g.line.flow), null, g.grow.now ? real(g.speed) : null, g.line.limit ?? null, g.grow.now ? real(g.rate) : null, null, null, null, null, null, null, [u(g.grow.hand ? '직접 바꿈' : '크기의 표'), `${u('지금 크기')} ${this.size(g.grow.was)}`, this.growWhy(g)].filter(Boolean).join(' · '), null, null, null]),
      ...([['직접 바꾼 갈래', this.handed], ['모두 바꾼 갈래', this.grown]] as const).flatMap(([what, nets]) => (nets && this.found.air ? this.heads.map((h, i): (string | number | null)[] => ((t) => [u(what), h.no, h.no, ...house(h.part.floor), this.systemName(h.system), this.partName(h.part), null, null, null, null, null, null, null, null, null, null, null, t.worst < 0 ? null : real(t.pa), u(t.sure ? '예' : '아니요'), null, null, `${u('가장 불리한 끝')} ${this.turned(this.endName(h.tree), this.endName(t))}`, null, null, null])(nets[i]!)) : [])),
      ...this.tails.map((t): (string | number | null)[] => [u('덕트의 끝'), t.no, this.heads[t.end.net]!.no, ...house(t.part.floor), this.systemName(t.part.system), this.partName(t.part), null, null, null, len(t.end.long), hour(t.end.flow), null, null, null, null, null, null, real(t.end.pa), t.end.pa === null ? null : u(t.end.miss.length ? '아니요' : '예'), t.worst ? null : real(t.spare), null, [u(FROM_WORDS[this.found.from.get(t.end.node) ?? 'none']), this.tell(t)].filter(Boolean).join(' · '), ...at(nodes[t.end.node]!.at)]),
      ...this.gaps.map((g): (string | number | null)[] => [u('빠지거나 끊긴 것'), g.no, '', '', g.floors.join(', '), '', g.what, null, null, null, len(g.far), null, null, null, null, null, null, null, null, null, null, g.count, u(GAP_WORDS[g.kind]), ...at(g.at[0])]),
    ];
  }
  /** 이슈에 붙일 부재: 처음 연 파일의 것 */
  owner = (ids: readonly ExpressId[]): ExpressId => ids.find((id) => !fileOf(id)) ?? 0;
  /** 구간의 덕트들과 그 사이의 이음쇠들 */
  idsOf(l: FlowLine): ExpressId[] {
    const on = new Set(l.pieces.flatMap((p) => [p.from, p.to]));
    const { edges } = this.found.net;
    const near = edges.flatMap((e) => (e.run < 0 && (on.has(e.a) || on.has(e.b)) ? [e.a, e.b] : []));
    return [...new Set([...on, ...near].map((n) => this.found.site.parts[this.found.site.spots[n]!.part]!.id))];
  }
  spots(l: FlowLine): [V3, V3] {
    const { nodes } = this.found.net;
    return [nodes[l.pieces[0]!.from]!.at, nodes[l.pieces.at(-1)!.to]!.at];
  }
}
