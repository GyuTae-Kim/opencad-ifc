/**
 * 앞 판과 달라진 곳을 도면에 구름과 번호로 두른다(90차, 순수 — DOM 없음). 같은 도면을 앞 판의 모형에서도 만들어(revision.ts) 선끼리 견준다. 도면 묶음에서 켰을 때만 받는다.
 *
 * - 무엇을 달라진 것으로 보는지는 「비교」 탭과 같은 셈(compare.ts)이다: 더해지거나 빠지거나, 자리나 형상이 달라진 요소만 본다. 그 요소의 선 가운데 앞 판의 같은 종류의 선으로 덮이지 않는 데를 두른다.
 *   그래서 이 도면에서 그대로인 것(높이만 달라진 벽의 평면, 다른 층의 것, 절단면에 보이지 않는 것)에는 구름이 없고, 다른 것이 비켜서 새로 보이게 된 그대로인 것에도 없다.
 *   속성만 달라진 것도 없다. 다만 문을 여는 쪽과 방의 이름 · 번호 · 넓이, 층의 이름과 높이는 도면에 보이므로 그 선이나 글을 두른다
 * - 자른 선, 너머의 선, 위쪽의 파선은 따로 견준다: 절단 높이 아래로 낮아진 벽은 같은 자리에 있어도 다르게 보인다
 * - 크기는 그대로이고 옮겨지기만 한 것은 남은 토막만이 아니라 앞뒤의 윤곽을 다 두른다: 식탁을 100 mm 옮기면 앞뒤의 변만 달라져 구름이 둘로 갈렸다
 * - 구름은 달라진 선을 따라간다: 종이의 2 mm 칸으로 나눠 달라진 선이 지나는 칸과 그 곁의 칸을 한 덩어리로 묶고 그 둘레를 5 mm쯤의 호로 두른다. 6 mm 안의 것끼리 한 구름이 된다.
 *   큰 지붕의 처마처럼 둘러선 것은 둘러선 대로 두르므로, 그 안의 그대로인 데를 덮지 않는다. 안에 선도 글도 없으면 안쪽은 두르지 않는다
 * - 글(91차): 구름의 둘레가 치수나 방의 글, 번호의 테두리를 호 하나(5 mm)보다 길게 지나면 그 글을 다 안는 데까지 구름을 키운다. 짧게 지나거나, 키우면 다른 구름과 붙거나, 글이 구름보다 넓으면 글의 자리만큼 둘레를 비운다.
 *   빠진 것의 파선도 글의 자리에서는 비운다. 키우기만 하므로 둘러야 할 것이 구름 밖으로 나가지 않는다
 * - 전개도와 상세도의 칸(92차): 구름도 번호도 앞 판의 파선도 제 칸 안에 둔다(confined · cloudsOver의 room). 칸의 변에 가까운 호는 납작해진다. 방이 좁아져 앞 판의 자리가 칸 밖이면 그 토막은 그리지 않는다
 * - 개구부에 꼭 맞는 문과 창은 정면에서 제 겉선이 개구부의 변과 겹쳐 한 번만 그려지고 그 선은 벽의 것이다. 그런 문과 창은 끼운 벽의 달라진 선이 그 둘레에 있으면 함께 적는다
 * - 빠진 것은 앞 판의 자리에 파선으로 그린다. 옮긴 것은 앞 자리와 지금 자리를 함께 두르고, 멀리 옮겨 앞 자리의 구름이 따로 떨어지면 그 속에 앞 판의 선을 파선으로 그린다(빈 구름이 되지 않게)
 * - 결정(2026-12-25): 0.5 mm 안은 같은 선이다. 그물이 float32라 그 아래는 도면에서 가릴 수 없다. 그보다 작게 달라진 것은 목록에만 적는다
 * - 일의 양: 달라진 요소의 토막마다 그 곁에 있는 앞 판의 달라진 토막, 달라진 선이 지나는 칸의 수(글을 안으려고 키웠으면 한 번 더), 구름마다 도면의 토막의 수
 */
import type { ExpressId } from '../contracts';
import { DIM } from './chains';
import type { Drawing, DrawingCounts, Dressed } from './dxf';
import { DRAWING_AXES, drawingSign, growBounds, toEnd, type CutOptions, type Paced, type PlanCut, type PlanLine } from './plancut';
import { PLAIN, type Lettering, type TextLine } from './roomtext';
import { inLoop } from './beyond';
import { boxOf, Near, Shelf, within, type Box } from './shelf';
import { intoFrame } from './turnedcut';

type P2 = [number, number];
/** 구름 하나: 둘레와 번호를 두른 세모, 번호의 글(묶음에서 이어지는 번호라 쪽을 적을 때 넣는다), 두른 것들(견준 목록의 차례) */
export interface Cloud {
  lines: PlanLine[];
  text: TextLine;
  rows: number[];
  /** 앞 판의 선만 있던 자리(옮겨 가고 남은 데)면 그 선들 */
  was?: PlanLine[];
}
/** 견준 목록의 줄을 요소마다: 자리나 형상이 달라졌거나 더해지고 빠진 것(shape)과 달라진 모든 것(any). 지금 모형의 번호와 앞 판의 번호로 따로 */
export interface Changed {
  shape: { now: ReadonlyMap<ExpressId, number>; was: ReadonlyMap<ExpressId, number> };
  any: { now: ReadonlyMap<ExpressId, number>; was: ReadonlyMap<ExpressId, number> };
  /** 빠진 것의 줄들과, 크기는 그대로이고 자리만 옮긴 것의 줄들 */
  gone: ReadonlySet<number>;
  moved: ReadonlySet<number>;
  /** 층의 줄들과 지금 모형에서의 이름 */
  storeys: readonly (readonly [row: number, name: string])[];
  /** 함께 달라진 벽에 끼운 문과 창: 그 줄과 벽의 줄, 지금 자리와 앞 자리의 상자(장면 m) */
  fills: readonly { row: number; host: number; boxes: readonly ArrayLike<number>[] }[];
}
/** 달라진 토막 하나(m)와 그 줄 */
export interface Trace {
  seg: readonly [number, number, number, number];
  row: number;
  /** 앞 판의 것 */
  old?: true;
}

/** 같은 선으로 보는 거리, 남은 토막으로 보는 가장 짧은 길이(m) */
const SAME = 5e-4;
const BIT = 5e-3;
/** 문과 창에서 이만큼(m) 안에 있는 벽의 토막은 그 개구부의 것이다 */
const NEXT = 0.1;
/** 1:100 종이의 m(글자 높이 DIM이 2.5 mm다): 묶는 칸 2 mm, 호의 현 5 mm. 안쪽 고리는 이보다 넓은 것(칸의 수)만 그린다 */
const CELL = 0.16;
const CHORD = 2.5;
const HOLE = 150;
/** 글의 자리에서 비우는 여유(칸의 비 — 0.3 mm) */
const ROOM = 0.15;
/** 칸의 변에서 구름의 둘레(호의 현)와 앞 판의 토막까지 띄우는 거리(묶는 칸의 비). 그림은 칸의 변에서 0.75보다 안쪽이다(interiorsheet.ts의 pad) */
const EDGE = 0.35;
const KEEP = 0.7;

const segsOf = ({ points: p, closed }: PlanLine, k: number, put: (s: [number, number, number, number]) => void): void => {
  for (let i = closed ? 0 : 2; i < p.length; i += 2) {
    const j = (i || p.length) - 2;
    put([p[j]! * k, p[j + 1]! * k, p[i]! * k, p[i + 1]! * k]);
  }
};
/** 문 열림의 선들 */
const swung = (list: PlanCut['swings']): { id: ExpressId; layer: string; lines: PlanLine[] }[] =>
  (list ?? []).map(({ id, layer, leaves, marks }) => ({
    id,
    layer,
    lines: [
      ...(marks ?? []).flat(),
      ...leaves.flatMap(({ hinge, tip, radius, from, to }): PlanLine[] => {
        const sweep = ((to - from + 360) % 360) / 12;
        return [{ points: [...hinge, ...tip], closed: false }, { points: Array.from({ length: 13 }, (_, i) => ((from + sweep * i) * Math.PI) / 180).flatMap((a) => [hinge[0] + radius * Math.cos(a), hinge[1] + radius * Math.sin(a)]), closed: false }];
      }),
    ],
  }));
type Drawn = readonly { id: ExpressId; layer: string; lines: readonly PlanLine[] }[];
/** 견줄 선들의 갈래 */
const kindsOf = (p: PlanCut): [name: string, list: Drawn, any?: true][] => [['cut', p.elements], ['beyond', p.beyond ?? []], ['over', p.overhead ?? []], ['ceiling', p.ceiling ?? []], ['swing', swung(p.swings), true], ['climb', p.climbs ?? []], ['grid', p.grids?.map((g) => ({ id: g.id, layer: g.layer, lines: g.lines })) ?? []]];

/** 토막에서 other에 덮이지 않는 데들 */
function bared(a: readonly [number, number, number, number], other: Near, segs: readonly number[]): [number, number, number, number][] {
  const l = Math.hypot(a[2] - a[0], a[3] - a[1]);
  if (!(l > 1e-6)) return [];
  const u: P2 = [(a[2] - a[0]) / l, (a[3] - a[1]) / l];
  const b = boxOf(a);
  const spans: P2[] = [];
  for (const i of other.at([b[0] - SAME, b[1] - SAME, b[2] + SAME, b[3] + SAME])) {
    const [s0, t0, s1, t1] = [0, 2].flatMap((j) => ((x, y) => [x * u[0] + y * u[1], y * u[0] - x * u[1]])(segs[i + j]! - a[0], segs[i + j + 1]! - a[1])) as [number, number, number, number];
    const slope = (t1 - t0) / (s1 - s0);
    if (!(Math.abs(slope) < 0.05)) continue;
    let [from, to] = [Math.min(s0, s1), Math.max(s0, s1)];
    if (Math.abs(slope) > 1e-9) {
      const [p, q] = [(-SAME - t0) / slope + s0, (SAME - t0) / slope + s0];
      [from, to] = [Math.max(from, Math.min(p, q)), Math.min(to, Math.max(p, q))];
    } else if (Math.abs(t0) > SAME) continue;
    if (to > from) spans.push([from, to]);
  }
  const out: [number, number, number, number][] = [];
  let at = 0;
  const least = Math.min(BIT, l / 2);
  for (const [from, to] of [...spans.sort((p, q) => p[0] - q[0]), [l, l] as P2]) {
    if (from - at > least) out.push([a[0] + u[0] * at, a[1] + u[1] * at, a[0] + u[0] * Math.min(l, from), a[1] + u[1] * Math.min(l, from)]);
    at = Math.max(at, to);
  }
  return out;
}

/** 도면에서 달라진 토막들과, 앞 판의 자리에 그릴 빠진 것의 선들(도면의 단위). k는 도면 단위의 m 배율 */
export function* tracesOf(now: PlanCut, was: PlanCut | null, { shape, any, gone, moved }: Changed, k: number): Paced<{ traces: Trace[]; lost: PlanLine[] }> {
  const traces: Trace[] = [];
  const lost: PlanLine[] = [];
  /** 자르지 않은 선만 남은 줄들 */
  const [soft, hard] = [new Set<number>(), new Set<number>()];
  const before = new Map((was ? kindsOf(was) : []).map(([name, list]) => [name, list]));
  // 겉모습이 같은 클래스는 함께 본다
  const plain = (s: string): string => s.replace(/(StandardCase|ElementedCase)$/, '');
  for (const [name, list, wide] of kindsOf(now)) {
    const of = wide ? any : shape;
    const by = new Map<string, [Trace[], Trace[]]>();
    const add = (side: 0 | 1, from: Drawn, rows: ReadonlyMap<ExpressId, number>): void => {
      for (const e of from) {
        const row = rows.get(e.id);
        if (row === undefined) continue;
        const own = by.get(plain(e.layer)) ?? by.set(plain(e.layer), [[], []]).get(plain(e.layer))!;
        for (const l of e.lines) segsOf(l, k, (seg) => own[side].push({ seg, row }));
      }
    };
    add(0, list, of.now);
    add(1, before.get(name) ?? [], of.was);
    for (const [a, b] of by.values()) {
      const flat = [a, b].map((l) => l.flatMap((t) => t.seg)) as [number[], number[]];
      const near = flat.map((s) => new Near(s)) as [Near, Near];
      const from = traces.length;
      for (const side of [0, 1] as const)
        for (const [i, { seg, row }] of [a, b][side].entries()) {
          if (i % 256 === 255) yield;
          for (const s of bared(seg, near[1 - side]!, flat[1 - side]!)) {
            traces.push({ seg: s, row, ...(side ? { old: true as const } : {}) });
            (name === 'beyond' || name === 'over' ? soft : hard).add(row);
            if (side && gone.has(row)) lost.push({ points: s.map((v) => v / k), closed: false });
          }
        }
      // 조금 옮긴 것은 나란한 변이 겹쳐 끝만 남는다: 통째로 옮긴 것이므로 윤곽을 다 두른다
      const sides = [new Set<number>(), new Set<number>()] as const;
      for (const t of traces.slice(from)) if (moved.has(t.row)) sides[t.old ? 1 : 0].add(t.row);
      for (const side of [0, 1] as const) for (const { seg, row } of [a, b][side]) if (sides[0].has(row) && sides[1].has(row)) traces.push({ seg, row, ...(side ? { old: true as const } : {}) });
    }
    yield;
  }
  return { traces: unveiled(traces, [...soft].filter((r) => !hard.has(r)), shape), lost };
}
/**
 * 다른 것이 비켜서 드러나거나 새로 가려졌을 뿐인 선을 뺀다: 두 판에 다 있는 것의 너머의 선이 한 판에만 남았고(크기나 자리가 달라졌으면 두 판의 선이 다 남는다), 모두 다른 것의 달라진 선이 두른 네모 안이다.
 * 문을 없애 메운 벽 밑으로 들어간 바닥판의 앞선이 그렇다
 */
function unveiled(traces: Trace[], soft: readonly number[], { now, was }: Changed['shape']): Trace[] {
  const both = new Set(now.values());
  const kept = new Set([...was.values()].filter((r) => both.has(r)));
  const by = new Map<number, Trace[]>();
  for (const t of traces) by.get(t.row)?.push(t) ?? by.set(t.row, [t]);
  const mild = new Set(soft);
  const boxes = soft.length ? [...by].flatMap(([r, list]) => (mild.has(r) ? [] : [boxOf(list.flatMap((t) => t.seg))])) : [];
  const out = new Set(
    soft.filter((row) => {
      const own = by.get(row)!;
      if (!kept.has(row) || new Set(own.map((t) => !!t.old)).size > 1) return false;
      const box = boxOf(own.flatMap((t) => t.seg));
      return boxes.some((b) => box[0] >= b[0] - NEXT && box[1] >= b[1] - NEXT && box[2] <= b[2] + NEXT && box[3] <= b[3] + NEXT);
    }),
  );
  return out.size ? traces.filter((t) => !out.has(t.row)) : traces;
}

/** 달라진 토막들의 덩어리 하나: 둘레의 고리들과 거기 든 줄들, 모두 앞 판의 토막이면 그것들 */
interface Blob {
  loops: P2[][];
  rows: number[];
  was?: Trace[];
}
const STEP = 2 ** 26;
const cellKey = (x: number, y: number): number => (x + STEP / 2) * STEP + y + STEP / 2;
/** 달라진 토막들을 가까운 것끼리 묶은 덩어리마다: 둘레의 고리들(m — 바깥은 반시계, 큰 구멍은 시계 방향)과 거기 든 줄들. size는 글자의 배율(Lettering), texts는 둘레가 지나지 않을 글의 상자들(m) */
export function blobsOf(traces: readonly Trace[], size: number, texts: readonly Box[] = []): Blob[] {
  const cell = CELL * size;
  const key = cellKey;
  const near = new Set<number>();
  /** 토막이 지나는 칸마다 그 토막들의 차례 */
  const core = new Map<number, Set<number>>();
  for (const [index, { seg: [x0, y0, x1, y1] }] of traces.entries()) {
    const n = Math.max(1, Math.ceil((Math.hypot(x1 - x0, y1 - y0) / cell) * 2));
    for (let i = 0; i <= n; i++) {
      const [x, y] = [Math.floor((x0 + ((x1 - x0) * i) / n) / cell), Math.floor((y0 + ((y1 - y0) * i) / n) / cell)];
      const at = key(x, y);
      const own = core.get(at);
      if (own) {
        own.add(index);
        continue;
      }
      core.set(at, new Set([index]));
      for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) near.add(key(x + dx, y + dy));
    }
  }
  const got = rimmed(near, core, traces, cell);
  if (!texts.length) return got.blobs;
  const shelf = new Shelf<Box>();
  for (const b of texts) shelf.add(b, b);
  const owner = new Map(got.cells.flatMap((l, i) => l.map((at) => [at, i] as const)));
  const size0 = near.size;
  for (const [i, { loops }] of got.blobs.entries())
    for (const b of crossedBy(loops.map((l) => scallop(l, size)), shelf, ROOM * cell, CHORD * cell)) {
      const [x0, y0, x1, y1] = b.map((v, n) => Math.floor(v / cell) + (n < 2 ? -1 : 1)) as Box;
      const more: number[] = [];
      let apart = true;
      for (let x = x0 - 1; x <= x1 + 1 && apart; x++)
        for (let y = y0 - 1; y <= y1 + 1 && apart; y++) {
          const at = owner.get(key(x, y));
          apart = at === undefined || at === i;
          if (at === undefined && x >= x0 && x <= x1 && y >= y0 && y <= y1) more.push(key(x, y));
        }
      if (apart && more.length <= got.cells[i]!.length) for (const at of more) (near.add(at), owner.set(at, i));
    }
  return near.size > size0 ? rimmed(near, core, traces, cell).blobs : got.blobs;
}
/** 선들이 most보다 길게 지나는 글의 상자들(사방으로 more만큼 넓혀서) */
function crossedBy(lines: readonly PlanLine[], shelf: Shelf<Box>, more: number, most: number): Box[] {
  const long = new Map<Box, number>();
  for (const l of lines) segsOf(l, 1, (s) => void shelf.some(wider(boxOf(s), more), (b) => ((w) => (w && long.set(b, (long.get(b) ?? 0) + (w[1] - w[0]) * Math.hypot(s[2] - s[0], s[3] - s[1])), false))(within(s, 0, wider(b, more)))));
  return [...long].flatMap(([b, v]) => (v > most ? [b] : []));
}
const wider = ([a, b, c, d]: Box, by: number): Box => [a - by, b - by, c + by, d + by];
/** 칸들을 이어진 것끼리 나누고 그 둘레를 두른 것과, 덩어리마다의 칸들 */
function rimmed(near: ReadonlySet<number>, core: ReadonlyMap<number, ReadonlySet<number>>, traces: readonly Trace[], cell: number): { blobs: Blob[]; cells: number[][] } {
  const key = cellKey;
  const sides = [[1, 0], [0, 1], [-1, 0], [0, -1]] as const;
  const seen = new Set<number>();
  const out: (Blob & { cells: number[] })[] = [];
  for (const start of near) {
    if (seen.has(start)) continue;
    seen.add(start);
    const own = [start];
    const held = new Set<number>();
    /** 둘레의 변: 시작하는 귀마다. 안이 왼쪽이다 */
    const edges = new Map<number, number[]>();
    for (let i = 0; i < own.length; i++) {
      const at = own[i]!;
      for (const r of core.get(at) ?? []) held.add(r);
      const [x, y] = [Math.floor(at / STEP) - STEP / 2, (at % STEP) - STEP / 2];
      const corners = [[1, 0], [1, 1], [0, 1], [0, 0]] as const;
      sides.forEach(([dx, dy], s) => {
        const to = key(x + dx, y + dy);
        if (near.has(to)) {
          if (!seen.has(to)) (seen.add(to), own.push(to));
          return;
        }
        const from = corners[s]!;
        const p = key(x + from[0], y + from[1]);
        edges.get(p)?.push(s) ?? edges.set(p, [s]);
      });
    }
    const loops: P2[][] = [];
    // 변이 하나뿐인 귀에서 시작한다: 귀만 닿은 칸들의 둘레가 거기서 갈리지 않게
    for (const [first, list] of [...edges].sort((p, q) => p[1].length - q[1].length))
      while (list.length) {
        const loop: P2[] = [];
        let [p, s] = [first, list.pop()!];
        for (;;) {
          const [x, y] = [Math.floor(p / STEP) - STEP / 2, (p % STEP) - STEP / 2];
          loop.push([x * cell, y * cell]);
          // s번째 변은 그 방향에서 왼쪽으로 돈 쪽으로 간다
          const [dx, dy] = sides[(s + 1) % 4]!;
          p = key(x + dx, y + dy);
          const next = edges.get(p);
          if (p === first || !next?.length) break;
          // 귀에서 두 변이 나가면 왼쪽으로 도는 것부터: 귀만 닿은 칸은 따로 두른다
          const turn = next.findIndex((n) => n === (s + 1) % 4);
          s = next.splice(turn < 0 ? 0 : turn, 1)[0]!;
        }
        const area = areaOf(loop);
        if (area > 0 || -area > HOLE * cell * cell) loops.push(loop);
      }
    const list = [...held].map((i) => traces[i]!);
    out.push({ cells: own, loops, rows: [...new Set(list.map((t) => t.row))].sort((a, b) => a - b), ...(list.every((t) => t.old) ? { was: list } : {}) });
  }
  // 위에서 아래로, 왼쪽에서 오른쪽으로(5 cm까지 같은 높이면 같은 줄)
  const top = (b: (typeof out)[number]): P2 => ((box) => [box[0], -box[3]])(boxOf(b.loops.flat(2)));
  const list = out.map((b) => ({ b, at: top(b) })).sort((p, q) => (Math.abs(p.at[1] - q.at[1]) > cell * 4 ? p.at[1] - q.at[1] : p.at[0] - q.at[0])).map((x) => x.b);
  return { blobs: list.map(({ cells: _, ...b }) => b), cells: list.map((b) => b.cells) };
}
/** 선들에서 글의 상자들(사방으로 more만큼 넓혀서) 속을 지나는 데를 비운 것. 지나지 않는 선은 그대로다(상자도 선도 같은 단위). 비우고 남은 토막 가운데 least보다 짧은 것은 뺀다 */
export function clearOf(lines: readonly PlanLine[], texts: Shelf<Box>, more = 0, least = 0): PlanLine[] {
  return lines.flatMap((l) => {
    const out: number[][] = [];
    /** 비운 데가 있는지와, 앞 토막의 끝까지 그렸는지 */
    let [cut, on] = [false, false];
    segsOf(l, 1, (s) => {
      const gaps: P2[] = [];
      texts.some(wider(boxOf(s), more), (b) => ((w) => (w && gaps.push(w), false))(within(s, 0, wider(b, more))));
      const at = (t: number): P2 => [s[0] + (s[2] - s[0]) * t, s[1] + (s[3] - s[1]) * t];
      let from = 0;
      for (const [a, b] of [...gaps.sort((p, q) => p[0] - q[0]), [1, 1] as P2]) {
        if (a > from) {
          if (on && !from) out.at(-1)!.push(...at(a));
          else out.push([...at(from), ...at(a)]);
        }
        from = Math.max(from, b);
        on = a === 1;
      }
      cut ||= gaps.length > 0;
      on &&= !gaps.some((g) => g[1] === 1);
    });
    const long = (p: readonly number[]): number => p.reduce((s, v, i) => (i % 2 && i > 2 ? s + Math.hypot(v - p[i - 2]!, p[i - 1]! - p[i - 3]!) : s), 0);
    return cut ? out.flatMap((points) => (least && long(points) < least ? [] : [{ points, closed: false }])) : [l];
  });
}

const areaOf = (loop: readonly P2[]): number => loop.reduce((sum, a, i) => ((b) => sum + a[0] * b[1] - b[0] * a[1])(loop[(i + 1) % loop.length]!), 0) / 2;
/** 선분에서 네모 안의 데(없으면 null) */
export function insideBox(seg: readonly [number, number, number, number], box: Box): [number, number, number, number] | null {
  const [x0, y0, x1, y1] = seg;
  let [from, to] = [0, 1];
  for (const [a, d, lo, hi] of [[x0, x1 - x0, box[0], box[2]], [y0, y1 - y0, box[1], box[3]]] as const) {
    if (!d) {
      if (a < lo || a > hi) return null;
      continue;
    }
    const [p, q] = [(lo - a) / d, (hi - a) / d];
    [from, to] = [Math.max(from, Math.min(p, q)), Math.min(to, Math.max(p, q))];
  }
  return from < to ? [x0 + (x1 - x0) * from, y0 + (y1 - y0) * from, x0 + (x1 - x0) * to, y0 + (y1 - y0) * to] : null;
}
/** 칸(m) 안의 토막들만. gone은 토막이 모두 칸 밖이라 두를 데가 없는 줄들 */
export function confined(traces: readonly Trace[], room: Box, size: number): { traces: Trace[]; gone: number[] } {
  const box = wider(room, 0 - KEEP * CELL * size);
  const kept = traces.flatMap((t): Trace[] => ((seg) => (seg ? [{ ...t, seg }] : []))(insideBox(t.seg, box)));
  const held = new Set(kept.map((t) => t.row));
  return { traces: kept, gone: [...new Set(traces.flatMap((t) => (held.has(t.row) ? [] : [t.row])))] };
}
/** 고리를 칸 안으로 당긴 것 */
function pulled(loop: readonly P2[], room: Box, size: number): P2[] {
  const [x0, y0, x1, y1] = wider(room, 0 - EDGE * CELL * size);
  const out = loop.map(([x, y]): P2 => [Math.min(x1, Math.max(x0, x)), Math.min(y1, Math.max(y0, y))]);
  return out.filter((p, i) => ((q) => p[0] !== q[0] || p[1] !== q[1])(out[(i + 1) % out.length]!));
}
/** 고리를 따라 바깥으로 부푼 호들(m). chord는 호의 현이 묶는 칸의 몇 배인지. room이 있으면 호가 그 네모를 나가지 않게 납작해진다 */
export function scallop(loop: readonly P2[], size: number, chord = CHORD, room?: Box): PlanLine {
  const cell = CELL * size;
  const long = loop.map((a, i) => ((b) => Math.hypot(b[0] - a[0], b[1] - a[1]))(loop[(i + 1) % loop.length]!));
  const whole = long.reduce((s, v) => s + v, 0);
  const n = Math.max(4, Math.round(whole / (cell * chord)));
  const at: P2[] = [];
  let [i, past] = [0, 0];
  for (let j = 0; j < n; j++) {
    const d = (whole * j) / n;
    while (past + long[i]! <= d && i < loop.length - 1) past += long[i++]!;
    const [a, b] = [loop[i]!, loop[(i + 1) % loop.length]!];
    const f = (d - past) / long[i]!;
    at.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]);
  }
  // 안이 왼쪽이라 바깥은 오른쪽이다
  return {
    points: at.flatMap((a, j) => {
      const b = at[(j + 1) % n]!;
      const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
      // 호의 가운데가 현에서 0.3만큼 나간다
      const [ox, oy] = [0.3 * dy, -0.3 * dx];
      const fit = room ? Math.max(0, Math.min(1, ox ? (ox > 0 ? room[2] - Math.max(a[0], b[0]) : Math.min(a[0], b[0]) - room[0]) / Math.abs(ox) : 1, oy ? (oy > 0 ? room[3] - Math.max(a[1], b[1]) : Math.min(a[1], b[1]) - room[1]) / Math.abs(oy) : 1)) : 1;
      return [0, 1, 2, 3, 4].flatMap((s) => ((t) => [a[0] + dx * t + dy * 1.2 * fit * t * (1 - t), a[1] + dy * t - dx * 1.2 * fit * t * (1 - t)])(s / 5));
    }),
    closed: true,
  };
}
/** 번호를 두르는 세모(가운데와 글의 너비 · 높이) */
export const delta = (x: number, y: number, wide: number, high: number): PlanLine => ((a) => ({ points: [x - a, y - high * 0.8, x + a, y - high * 0.8, x, y + high * 1.6], closed: true }))(Math.max(wide * 1.2, high * 1.1));
/** 번호의 글의 크기: 세 자리까지 들어가는 너비로 잡아 둔다 */
const DIGITS = '000';

/** 덩어리들에 구름과 번호를 놓는다(도면의 단위로). texts는 비킬 글의 상자들(둘레가 지나면 그만큼 비운다), lines는 되도록 비킬 토막들, room은 구름과 번호가 벗어나지 않을 네모(전개도의 칸)(m) */
export function cloudsOver(blobs: ReturnType<typeof blobsOf>, pen: Lettering, k: number, texts: readonly Box[], lines: readonly number[], room?: Box): Cloud[] {
  const t = DIM * pen.size * 0.9;
  const wide = pen.wide(DIGITS) * t;
  const taken = [...texts];
  const meets = (a: Box, b: Box): boolean => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
  const boxAt = (x: number, y: number): Box => boxOf(delta(x, y, wide, t).points);
  // 안쪽 고리는 그 안에 그대로인 것이 있을 때만
  const holds = (loop: readonly P2[]): boolean => {
    const [p, b] = [loop.flat(), boxOf(loop.flat())];
    const on = (x: number, y: number): boolean => x > b[0] && x < b[2] && y > b[1] && y < b[3] && inLoop(p, x, y);
    if (texts.some((t) => on((t[0] + t[2]) / 2, (t[1] + t[3]) / 2))) return true;
    for (let i = 0; i + 3 < lines.length; i += 4) if (on((lines[i]! + lines[i + 2]!) / 2, (lines[i + 1]! + lines[i + 3]!) / 2)) return true;
    return false;
  };
  const shapes = blobs.map(({ loops }) => loops.map((l) => (room ? pulled(l, room, pen.size) : l)).flatMap((l) => (l.length > 2 && (areaOf(l) > 0 || holds(l)) ? [scallop(l, pen.size, CHORD, room)] : [])));
  const shelf = new Shelf<Box>();
  for (const b of texts) shelf.add(b, b);
  const rims = shapes.map((l) => l.flatMap((s) => s.points));
  const alls = rims.map(boxOf);
  return blobs.map(({ rows, was }, i): Cloud => {
    const rim = rims[i]!;
    const all = alls[i]!;
    const reach = wide * 1.2 + t * 2;
    const by: Box = [all[0] - 2 * reach, all[1] - 2 * reach, all[2] + 2 * reach, all[3] + 2 * reach];
    const own: number[] = [];
    for (let j = 0; j + 3 < lines.length; j += 4) if (Math.min(lines[j]!, lines[j + 2]!) < by[2] && Math.max(lines[j]!, lines[j + 2]!) > by[0] && Math.min(lines[j + 1]!, lines[j + 3]!) < by[3] && Math.max(lines[j + 1]!, lines[j + 3]!) > by[1]) own.push(lines[j]!, lines[j + 1]!, lines[j + 2]!, lines[j + 3]!);
    // 둘레의 점마다 바깥으로 비켜서: 오른쪽 위부터
    const mid: P2 = [(all[0] + all[2]) / 2, (all[1] + all[3]) / 2];
    const count = rim.length / 2;
    const step = Math.max(1, Math.floor(count / 40));
    let best: { x: number; y: number; cost: number } | null = null;
    const weigh = (x: number, y: number): void => {
      const box = boxAt(x, y);
      // 제 구름의 둘레에 걸치지 않게
      let cross = 0;
      for (let n = 0; n < rim.length && cross < 4; n += 2) if (rim[n]! > box[0] && rim[n]! < box[2] && rim[n + 1]! > box[1] && rim[n + 1]! < box[3]) cross++;
      let cost = cross * 0.5 + taken.filter((b) => meets(b, box)).length * 20;
      if (room && !(box[0] > room[0] && box[1] > room[1] && box[2] < room[2] && box[3] < room[3])) cost += 200;
      alls.forEach((r, n) => n !== i && meets(r, box) && (cost += 0.5));
      for (let n = 0; n + 3 < own.length && cost < 60; n += 4) if (within(own, n, box)) cost += 0.4;
      cost += Math.hypot(x - Math.max(all[2], mid[0]), y - all[3]) / (reach * 40) + (x > all[0] && x < all[2] && y > all[1] && y < all[3] ? 1.5 : 0);
      if (!best || cost < best.cost) best = { x, y, cost };
    };
    for (let j = 0; j < count; j += step) {
      const [px, py] = [rim[j * 2]!, rim[j * 2 + 1]!];
      for (const [dx, dy] of [[1, 1], [1, 0], [0, 1], [-1, 1], [1, -1], [-1, 0], [0, -1], [-1, -1]] as const) weigh(px + dx * (wide * 1.2 + t * 0.3), py + dy * t * 1.7 - (dy ? 0 : t * 0.4));
    }
    // 둘레의 곁에는 글에 닿지 않는 자리가 없으면 칸 전체에서(가로세로 스무 자리씩)
    if (room && best!.cost >= 20) for (let a = 1; a < 20; a++) for (let b = 1; b < 20; b++) weigh(room[0] + ((room[2] - room[0]) * a) / 20, room[1] + ((room[3] - room[1]) * b) / 20);
    const { x, y } = best!;
    taken.push(boxAt(x, y));
    const down = (p: readonly number[]): number[] => p.map((v) => v / k);
    return { lines: [...clearOf(shapes[i]!, shelf, ROOM * CELL * pen.size, CELL * pen.size), delta(x, y, wide, t)].map((l) => ({ points: down(l.points), closed: l.closed })), text: { text: '', x: x / k, y: y / k, height: t / k, width: wide / k }, rows, ...(was ? { was: was.map((x) => ({ points: down(x.seg), closed: false })) } : {}) };
  });
}

const boxText = (l: TextLine, k: number): Box => {
  const [w, h] = l.turn && Math.abs(l.turn % 180) > 45 ? [l.height, l.width] : [l.width, l.height];
  return [(l.x - w / 2) * k, (l.y - h / 2) * k, (l.x + w / 2) * k, (l.y + h / 2) * k];
};
const ring = ([a, b, c, d]: Box, row: number): Trace[] => [[a, b, c, b], [c, b, c, d], [c, d, a, d], [a, d, a, b]].map((seg) => ({ seg: seg as [number, number, number, number], row }));
/** 구름이 지나지 않을 글의 자리들(m): 방의 글은 줄을 모두 묶어서, 번호와 표시는 그 테두리까지 */
export function spotsOf(p: Pick<PlanCut, 'rooms' | 'grids' | 'dims' | 'inner' | 'tags' | 'signs' | 'levels'>, k: number): Box[] {
  const framed = ({ lines, texts }: { lines: readonly PlanLine[]; texts: readonly TextLine[] }): Box[] => {
    const rims = lines.flatMap((l) => (l.closed ? [boxOf(l.points)] : []));
    return texts.map((l) => {
      const [t, h] = [boxText(l, 1), 3 * l.height];
      const rim = rims.find((r) => r[0] < l.x && r[2] > l.x && r[1] < l.y && r[3] > l.y && r[2] - r[0] < t[2] - t[0] + h && r[3] - r[1] < t[3] - t[1] + h);
      return (rim ? boxOf([...t, ...rim]) : t).map((v) => v * k) as Box;
    });
  };
  return [
    ...(p.rooms ?? []).map((e) => boxOf(e.lines.flatMap((l) => boxText(l, k)))),
    ...[...(p.grids ?? []).flatMap((e) => [...e.tags, ...(e.dims?.texts ?? [])]), ...(p.dims?.texts ?? []), ...(p.inner?.texts ?? []), ...(p.levels?.texts ?? [])].map((l) => boxText(l, k)),
    ...[...(p.tags ?? []), ...(p.signs ?? [])].flatMap(framed),
  ];
}
const wordsOf = (p: PlanCut | undefined): Map<ExpressId, TextLine[]> => new Map((p?.rooms ?? []).map((r) => [r.id, r.lines]));

/** 제 토막이 하나도 없는 문과 창에, 그 둘레에 있는 벽의 토막들을(맨 위 주석) */
function fitted(traces: readonly Trace[], fills: Changed['fills'], cut: CutOptions): Trace[] {
  if (!fills.length) return [];
  const by = new Map<number, Trace[]>();
  for (const t of traces) by.get(t.row)?.push(t) ?? by.set(t.row, [t]);
  const [ua, va] = DRAWING_AXES[cut.axis ?? 2]!;
  return fills.flatMap(({ row, host, boxes }) => {
    if (by.has(row) || !by.has(host)) return [];
    return boxes.flatMap((b) => {
      const all = [0, 1, 2, 3, 4, 5, 6, 7].flatMap((i) => {
        const p = [i & 1 ? b[3]! : b[0]!, i & 2 ? b[4]! : b[1]!, i & 4 ? b[5]! : b[2]!];
        const q = cut.frame ? intoFrame(cut.frame, p) : p;
        // 돌린 도면의 shift는 이미 틀의 것이다(dxf.ts)
        return [(q[ua]! + (cut.shift[ua] ?? 0)) * drawingSign(cut), q[va]! + (cut.shift[va] ?? 0)];
      });
      const [x0, y0, x1, y1] = boxOf(all);
      const near = [x0 - NEXT, y0 - NEXT, x1 + NEXT, y1 + NEXT] as const;
      return by.get(host)!.filter(({ seg: [a, c, e, f] }) => [a, e].every((x) => x > near[0] && x < near[2]) && [c, f].every((y) => y > near[1] && y < near[3])).map((t) => ({ ...t, row }));
    });
  });
}

/** 도면에 구름을 얹은 것. was는 앞 판에서 만든 같은 도면(없었으면 null). changed는 달라진 데가 있는지 */
export interface Revised extends Drawing {
  changed: boolean;
}
export function* revised(d: Drawing, was: Drawing | null, of: Changed): Paced<Revised> {
  const k = d.cut.toMetre > 0 && Number.isFinite(d.cut.toMetre) ? d.cut.toMetre : 1;
  // 층의 이름과 높이는 치수를 넣은 도면에만 있다
  const sized = of.storeys.length > 0 && (d.cut.axis ?? 2) !== 2;
  const [now, old] = [(yield* d.dressing(sized)).plan, was && (yield* was.dressing(sized)).plan];
  const { traces, lost } = yield* tracesOf(now, old, of, k);
  const flush = fitted(traces, of.fills, d.cut);
  traces.push(...flush);
  for (const t of flush) if (t.old && of.gone.has(t.row)) lost.push({ points: t.seg.map((v) => v / k), closed: false });
  // 방의 글: 같은 방의 앞 판의 글과 견준다
  const [said, past] = [wordsOf(now), wordsOf(old ?? undefined)];
  const words = (l: readonly TextLine[] | undefined): string => (l ?? []).map((x) => x.text).join('\n');
  const before = new Map([...of.any.was].map(([id, row]) => [row, past.get(id)]));
  const olds = [...of.any.was].flatMap(([id]) => (past.has(id) ? [past.get(id)!] : []));
  /** 글이 달라진 방들과, 사라진 글의 자리 */
  const rooms = new Map([...of.any.now].filter(([id, row]) => said.has(id) && words(said.get(id)) !== words(before.get(row)) && !olds.some((l) => words(l) === words(said.get(id)) && Math.hypot(l[0]!.x - said.get(id)![0]!.x, l[0]!.y - said.get(id)![0]!.y) * k < 0.5)));
  const here = new Set([...of.any.now].flatMap(([id, row]) => (said.has(id) ? [row] : [])));
  for (const [id, row] of of.any.was) if (past.has(id) && !here.has(row) && ![...rooms.keys()].some((r) => words(said.get(r)) === words(past.get(id)))) if (of.gone.has(row)) for (const l of past.get(id)!) traces.push(...ring(boxText(l, k), row));
  const known = new Set((old?.levels?.texts ?? []).map((l) => l.text));
  const levels = sized ? new Map((now.levels?.texts ?? []).filter((l) => !known.has(l.text)).flatMap((l) => of.storeys.filter(([, name]) => name && l.text.includes(name)).slice(0, 1).map(([row]) => [l.text, row] as const))) : new Map<string, number>();
  const lines: number[] = [];
  for (const e of [...now.elements, ...(now.beyond ?? [])]) for (const l of e.lines) segsOf(l, k, (s) => lines.push(...s));
  yield;
  const bare: [number, number, number, number] = [...d.bare];
  for (const l of lost) growBounds(bare, l.points);
  const drawing: Revised = {
    ...d,
    bare,
    changed: traces.length > 0 || rooms.size > 0 || levels.size > 0,
    dress: (...how) => toEnd(drawing.dressing(...how)),
    *dressing(on, letters = PLAIN, ...how): Paced<Dressed> {
      const got = yield* d.dressing(on, letters, ...how);
      const more: Trace[] = [];
      for (const r of got.plan.rooms ?? []) if (rooms.has(r.id)) for (const l of r.lines) more.push(...ring(boxText(l, k), rooms.get(r.id)!));
      for (const l of got.plan.levels?.texts ?? []) if (levels.has(l.text)) more.push(...ring(boxText(l, k), levels.get(l.text)!));
      const spots = spotsOf(got.plan, k);
      const clouds = cloudsOver(blobsOf([...traces, ...more], letters.size, spots), letters, k, spots, lines);
      const b: [number, number, number, number] = [...got.plan.bounds!];
      const dashed = cleared([...lost, ...leftIn(clouds, of.gone)], spots, k);
      for (const l of [...dashed, ...clouds.flatMap((c) => c.lines)]) growBounds(b, l.points);
      const counts: DrawingCounts = { ...got.counts, clouds: clouds.map(({ rows, was }) => ({ rows, ...(was ? { was: true as const } : {}) })) };
      return { plan: { ...got.plan, ...(clouds.length ? { clouds } : {}), ...(dashed.length ? { lost: dashed } : {}), bounds: b }, counts };
    },
  };
  return drawing;
}
/** 앞 판의 선들(도면의 단위)에서 글의 자리(m)를 비운 것 */
export function cleared(lines: readonly PlanLine[], spots: readonly Box[], k: number): PlanLine[] {
  const shelf = new Shelf<Box>();
  for (const b of spots) shelf.add(b, b);
  const by = (l: readonly PlanLine[], f: number): PlanLine[] => l.map((x) => ({ ...x, points: x.points.map((v) => v * f) }));
  return lines.length && spots.length ? by(clearOf(by(lines, k), shelf), 1 / k) : [...lines];
}
/** 앞 자리만 두른 구름들 속의 선들. 빠진 것이 든 구름에는 그 선이 이미 있다(창을 없앤 벽의 개구부는 창과 같은 자리다) */
export const leftIn = (clouds: readonly Cloud[], gone: ReadonlySet<number>): PlanLine[] => clouds.flatMap((c) => (c.was && !c.rows.some((r) => gone.has(r)) ? c.was : []));
/** 표의 칸이나 줄을 두르는 구름. 글에 닿지 않게 잔 호를 안쪽으로 부풀린다. 번호는 칸이면 머리의 두른 번호와 개수 사이에, 줄이면(aside) 표의 오른쪽 밖에 놓는다 */
export function cloudOn([x0, y0, x1, y1]: Box, pen: Lettering, k: number, aside = false): Cloud {
  const full = DIM * pen.size;
  const t = full * 0.9;
  const wide = pen.wide(DIGITS) * t;
  // 마감표의 줄은 글의 위아래가 좁다
  const [inset, chord] = aside ? [0.05 * full, 0.6] : [0.1 * full, 1.25];
  const corners: P2[] = [[x0 + inset, y0 + inset], [x0 + inset, y1 - inset], [x1 - inset, y1 - inset], [x1 - inset, y0 + inset]];
  const [x, y] = aside ? [x1 + Math.max(wide * 1.2, t * 1.1) + 0.2 * full, (y0 + y1) / 2 - 0.35 * t] : [x0 + 7.8 * full, y1 - 1.58 * full];
  const down = (l: PlanLine): PlanLine => ({ points: l.points.map((v) => v / k), closed: true });
  return { lines: [down(scallop(corners, pen.size, chord)), down(delta(x, y, wide, t))], text: { text: '', x: x / k, y: y / k, height: t / k, width: wide / k }, rows: [] };
}
