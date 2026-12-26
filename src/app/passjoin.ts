/**
 * 가까이 지나는 관들을 구멍 하나로 묶기(순수, DOM 없음 — 50차). 자리를 찾는 셈은 pass.ts, 화면은 passview.ts.
 *
 * - 묶는 거리는 필요한 구멍의 가장자리끼리의 거리다: 구멍의 여유를 더한 뒤이므로, 저마다 뚫으면 두 구멍 사이에 남을 살의 폭이다. 그 살이 넣은 거리보다 좁거나 같으면 묶는다(0이면 닿거나 겹칠 때만)
 * - 같은 부재의 같은 두 면을 지나는 것끼리만 묶는다: 떨어진 두 장이면 장마다, 켜마다 본 벽이면 켜마다, 다른 쪽 면으로 나가는 관은 따로다. 두 면이나 관의 꼴이 분명하지 않은 자리(굽은 두 면 · 갈래가 여럿 · 곧지 않음)는 묶지 않는다
 * - 묶은 구멍은 네모다: 모든 관의 두 면에서의 단면을 담는 가로·세로(벽이면 수평과 위, 바닥이면 모형의 X쪽과 Y쪽). 네모 덕트가 모두 같은 각으로 돌아갔으면 그 각을 따른다.
 *   관 하나의 구멍이 나머지를 모두 담으면(겹친 이음 부속) 그 관의 것을 그대로 쓴다
 * - 여유가 관마다 다르면(101차) 거리는 저마다의 여유를 더한 구멍에서 재고, 묶은 네모에는 든 관의 여유 가운데 가장 큰 것을 사방에 더한다
 * - 묶은 네모가 다시 다른 구멍에 그 거리 안으로 다가가면 그것까지 묶는다. 끝나면 같은 두 면의 구멍들은 서로 그 거리보다 멀다. 차례마다 가까운 짝을 한꺼번에 묶는다.
 *   하나씩 묶으면 어느 것부터 보았는지에 따라 답이 갈린다: 비스듬한 관이 홀로일 때의 둥근 구멍은 묶은 네모보다 위아래로 커서, 먼저 묶이면 곁의 관에서 멀어진다
 * - 이미 맞는 구멍을 지나는 관끼리는 묶은 네모도 그 구멍 속에 들 때만 묶는다: 저마다 맞게 뚫린 구멍들을 모자란 구멍 하나로 적지 않는다
 * - 구멍이 있는지와 요청에 담기는지는 묶은 네모로 다시 가린다(PassResult.boxed). 관 하나라도 확실하지 않으면 묶은 것도 그렇다
 */
import { BoxTree } from './clashgeom';
import { inOrder, needed, tight, type Hole, type JoinRow, type PassResult, type PassRow } from './pass';
import { boxOf, outside, sidesOf, type Cut, type P2 } from './passgeom';

/** 이만큼(m)까지는 같은 거리다: 좌표가 Float32라 원점에서 1 km면 0.06 mm씩 끊긴다 */
const SAME = 2e-4;
/** 네모 덕트가 이만큼(°) 안으로 같은 각이면 나란하다 */
const TURN = 0.5;

/** 면 위의 구멍: 둥글면 지름(dia), 아니면 e쪽의 폭과 그에 곧은 높이 */
interface Flat {
  c: P2;
  e: P2;
  w: number;
  h: number;
  dia: number;
}
const cornersOf = ({ c, e, w, h }: Flat): P2[] => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => [c[0] + (e[0] * w * i! - e[1] * h * j!) / 2, c[1] + (e[1] * w * i! + e[0] * h * j!) / 2]);
const coreOf = (x: Flat): P2[] => (x.dia ? [x.c] : cornersOf(x));

function toSide(p: P2, a: P2, b: P2): number {
  const [x, y] = [b[0] - a[0], b[1] - a[1]];
  const l = x * x + y * y;
  const f = l ? Math.min(1, Math.max(0, ((p[0] - a[0]) * x + (p[1] - a[1]) * y) / l)) : 0;
  return Math.hypot(p[0] - a[0] - x * f, p[1] - a[1] - y * f);
}
/** 두 구멍의 가장자리 사이(m). 겹치면 0보다 작거나 같다 */
export function apart(a: Flat, b: Flat): number {
  const [P, Q] = [coreOf(a), coreOf(b)];
  /** P의 어느 변의 바깥에 Q가 통째로 있는지 */
  const beyond = (P: P2[], Q: P2[]): boolean => P.length > 1 && sidesOf(P).some(([x, y, z]) => Q.every((q) => x * q[0] + y * q[1] > z));
  let least = 0;
  if ((P.length < 2 && Q.length < 2) || beyond(P, Q) || beyond(Q, P)) {
    least = Infinity;
    for (const [A, B] of [[P, Q], [Q, P]] as const) for (const p of A) B.forEach((q, i) => (least = Math.min(least, toSide(p, q, B[(i + 1) % B.length]!))));
  }
  return least - (a.dia + b.dia) / 2;
}
/** a가 b를 통째로 담는지 */
function holds(a: Flat, b: Flat): boolean {
  const S = a.dia ? null : sidesOf(cornersOf(a));
  return coreOf(b).every((p) => (S ? outside(S, p) : Math.hypot(p[0] - a.c[0], p[1] - a.c[1]) - a.dia / 2) + b.dia / 2 <= SAME);
}

/** 묶는 동안의 한 무리 */
interface Group {
  /** 자리들과, 그 가운데 나머지를 모두 담는 것(없으면 -1) */
  rows: number[];
  lead: number;
  /** 모두 이미 맞는 구멍을 지나는지 */
  good: boolean;
  /** 네모 덕트의 방향: 둥근 것뿐이면 null, 저마다 다르면 'mixed' */
  dir: P2 | 'mixed' | null;
  /** 곧은 네모 [x0, y0, x1, y1](여유 없이) */
  flat: [number, number, number, number];
  /** 묶은 네모(여유 없이)와 필요한 구멍 */
  box: Flat;
  need: Flat;
  /** 더할 여유: 든 관의 것 가운데 가장 큰 것(하나가 나머지를 담으면 그 관의 것) */
  spare: number;
}
const angleOf = (e: P2): number => (Math.atan2(e[1], e[0]) * 180) / Math.PI;
const areaOf = ({ w, h, dia }: Flat): number => (dia ? (Math.PI / 4) * dia * dia : w * h);
/** 그 두 방향의 구간을 두 변으로 하는 네모 */
const boxed = (e: P2, [x0, y0, x1, y1]: Group['flat']): Flat => {
  const [x, y] = [(x0 + x1) / 2, (y0 + y1) / 2];
  return { c: [e[0] * x - e[1] * y, e[1] * x + e[0] * y], e, w: x1 - x0, h: y1 - y0, dia: 0 };
};

/** 묶을 수 있는 자리: 두 면이 있고 그 사이를 곧게 지난다 */
const able = (x: PassRow): x is PassRow & { cut: Cut } => !!x.cut && x.doubt !== 'split' && x.doubt !== 'bent';
const LINE: P2 = [1, 0];

export interface Joined {
  /** 묶은 거리와 그때의 구멍 여유(m) */
  join: number;
  spare: number;
  /** 필요한 구멍의 목록. 묶이지 않은 자리는 그 줄 그대로다 */
  holes: Hole[];
  /** 묶인 자리 → 묶은 것과 그 번호(목록의 차례로 1부터) */
  by: Map<PassRow, { hole: JoinRow; no: number }>;
  /** 메모리가 모자라 묶지 못한 자리의 수 */
  lost: number;
}

/** 찾은 자리들을 묶는다(조금씩 — inTurns가 돌린다) */
export function* joinPasses(r: PassResult, join: number, spare: number | ((x: PassRow) => number)): Generator<void, Joined> {
  const by1 = (x: PassRow): number => (typeof spare === 'number' ? spare : spare(x));
  const sets = new Map<string, number[]>();
  r.list.forEach((x, i) => {
    if (!able(x)) return;
    const key = `${x.part} ${x.cut.family} ${x.cut.a} ${x.cut.b}`;
    (sets.get(key) ?? sets.set(key, []).get(key)!).push(i);
  });
  const made: JoinRow[] = [];
  let lost = 0;
  for (const set of sets.values()) {
    yield;
    if (set.length < 2) continue;
    const { part, cut } = r.list[set[0]!] as PassRow & { cut: Cut };
    for (const g of yield* clustered(r, set, join, by1)) {
      if (g.rows.length < 2) continue;
      if (g.lead >= 0) {
        made.push({ ...r.list[g.lead]!, rows: g.rows, spare: g.spare });
        continue;
      }
      const got = yield* r.boxed(part, cut, cornersOf(g.box));
      if (!got) lost += g.rows.length;
      else if (!g.good || (got.state === 'hole' && !tight(got, g.spare))) {
        const own = g.rows.map((i) => r.list[i]!);
        const doubt = own.find((x) => x.doubt)?.doubt;
        const ask = own[0]!.ask;
        made.push({
          ...got,
          ...(doubt ? { state: 'unsure' as const, doubt } : {}),
          // 관은 모두 한 요청에 담겼는데 네모의 모서리만 나갔다: 둥근 요청일 수 있다
          ...(got.fit !== 'in' && ask >= 0 && own.every((x) => x.fit === 'in' && x.ask === ask) ? { fit: 'unsure' as const, ask } : {}),
          run: own[0]!.run,
          rows: g.rows,
          spare: g.spare,
        });
      }
    }
  }
  made.sort(inOrder);
  const by: Joined['by'] = new Map();
  made.forEach((hole, k) => hole.rows.forEach((i) => by.set(r.list[i]!, { hole, no: k + 1 })));
  return { join, spare: typeof spare === 'number' ? spare : 0, by, lost, holes: [...r.list.filter((x) => !by.has(x)), ...made].sort(inOrder) };
}

/** 같은 두 면을 지나는 자리들을 무리로 */
function* clustered(r: PassResult, set: readonly number[], join: number, spareOf: (x: PassRow) => number): Generator<void, Group[]> {
  const rowOf = (i: number): PassRow & { cut: Cut } => r.list[i] as PassRow & { cut: Cut };
  const { cut, part } = rowOf(set[0]!);
  /** e쪽에서 자리가 차지하는 구간: 두 면의 단면을 모두 담는다 */
  const reach = (i: number, e: P2): P2 => {
    const x = rowOf(i);
    const { c, P, D } = x.cut;
    const [mid, tilt] = [c[0] * e[0] + c[1] * e[1], D[0] * e[0] + D[1] * e[1]];
    const lean = (Math.abs(tilt) * x.t) / 2;
    if (x.dia) return [mid - (x.dia / 2) * Math.hypot(1, tilt) - lean, mid + (x.dia / 2) * Math.hypot(1, tilt) + lean];
    let [lo, hi] = [Infinity, -Infinity];
    for (const p of P) [lo, hi] = [Math.min(lo, p[0] * e[0] + p[1] * e[1]), Math.max(hi, p[0] * e[0] + p[1] * e[1])];
    return [mid + lo - lean, mid + hi + lean];
  };
  const grown = (x: Flat, spare: number): Flat => ({ ...x, w: x.w + 2 * spare, h: x.h + 2 * spare });
  const alone = (i: number): Group => {
    const x = rowOf(i);
    const spare = spareOf(x);
    const { dia, w, h } = needed(x, spare);
    const { e } = x.dia ? { e: LINE } : boxOf(x.cut.P);
    const dir = x.dia ? null : Math.abs(angleOf(e)) < 0.05 ? LINE : e;
    const [[x0, x1], [y0, y1]] = [reach(i, LINE), reach(i, [0, 1])];
    const flat: Group['flat'] = [x0, y0, x1, y1];
    return { rows: [i], lead: i, good: x.state === 'hole' && !tight(x, spare), dir, flat, box: boxed(LINE, flat), spare, need: { c: x.cut.c, e, w: x.dia ? dia : w, h: x.dia ? dia : h, dia } };
  };
  const melt = (list: readonly Group[]): Group => {
    const rows = list.flatMap((g) => g.rows).sort((a, b) => a - b);
    const flat = list.reduce<Group['flat']>(([a, b, c, d], { flat: f }) => [Math.min(a, f[0]), Math.min(b, f[1]), Math.max(c, f[2]), Math.max(d, f[3])], [Infinity, Infinity, -Infinity, -Infinity]);
    const large = [...list].sort((a, b) => areaOf(b.need) - areaOf(a.need));
    const to = large.find((g) => g.dir)?.dir ?? null;
    const off = (e: Group['dir']): boolean => {
      if (!e || !to) return false;
      if (e === 'mixed' || to === 'mixed') return true;
      // 방향은 왼쪽을 가리킬 수도 있어 두 각이 90° 넘게 벌어진다
      const d = Math.abs(angleOf(e) - angleOf(to)) % 90;
      return Math.min(d, 90 - d) > TURN;
    };
    const dir = list.some((g) => off(g.dir)) ? 'mixed' : to;
    let box = boxed(LINE, flat);
    if (dir && dir !== 'mixed' && dir !== LINE) {
      const side: P2 = [-dir[1], dir[0]];
      const of = (e: P2): P2 => rows.reduce<P2>(([a, b], i) => { const [c, d] = reach(i, e); return [Math.min(a, c), Math.max(b, d)]; }, [Infinity, -Infinity]);
      const [[x0, x1], [y0, y1]] = [of(dir), of(side)];
      box = boxed(dir, [x0, y0, x1, y1]);
    }
    const best = large.find((g) => g.lead >= 0);
    const lead = best && list.every((g) => g === best || holds(best.need, g.need)) ? best : null;
    const spare = lead?.spare ?? list.reduce((m, g) => Math.max(m, g.spare), 0);
    return { rows, lead: lead?.lead ?? -1, good: list.every((g) => g.good), dir, flat, box, spare, need: lead?.need ?? grown(box, spare) };
  };
  function* near(a: Group, b: Group): Generator<void, boolean> {
    if (apart(a.need, b.need) > join + SAME) return false;
    return !a.good || !b.good || holds(a.need, b.need) || holds(b.need, a.need) || (yield* r.clear(part, cut, cornersOf(melt([a, b]).need)));
  }

  const at = set.map(alone);
  const up = at.map((_, i) => i);
  const span = (g: Group, by: number): number[] => {
    const P = coreOf(g.need);
    const more = g.need.dia / 2 + by;
    return [0, 1, 2, 3, 4, 5].map((k) => (k % 3 === 2 ? 0 : k < 3 ? P.reduce((m, p) => Math.min(m, p[k]!), Infinity) - more : P.reduce((m, p) => Math.max(m, p[k - 3]!), -Infinity) + more));
  };
  let fresh = [...at.keys()];
  // 하나씩 이어 묶이는 긴 줄에서 차례마다 나무를 다시 만들지 않게, 그 뒤에 바뀐 무리는 얼마까지 따로 본다
  let [tree, live, loose] = [null as BoxTree | null, fresh, new Set<number>()];
  while (fresh.length) {
    if (!tree || loose.size > 64) {
      live = at.flatMap((_, i) => (up[i] === i ? [i] : []));
      const B = new Float64Array(live.length * 6);
      live.forEach((i, k) => B.set(span(at[i]!, 0), k * 6));
      [tree, loose] = [yield* BoxTree.grow(live.length, B), new Set()];
    }
    const to = new Map<number, number>();
    const end = (i: number): number => {
      for (let n = to.get(i); n !== undefined; n = to.get(i)) i = n;
      return i;
    };
    for (const i of fresh) {
      yield;
      const seen = tree.hits(span(at[i]!, join + SAME)).map((k) => live[k]!).filter((j) => up[j] === j && !loose.has(j));
      for (const j of [...seen, ...loose]) {
        const [a, b] = [end(i), end(j)];
        if (a !== b && (yield* near(at[i]!, at[j]!))) to.set(Math.max(a, b), Math.min(a, b));
      }
    }
    const parts = new Map<number, number[]>();
    for (const i of to.keys()) {
      const k = end(i);
      (parts.get(k) ?? parts.set(k, [k]).get(k)!).push(i);
    }
    for (const [k, list] of parts) {
      yield;
      at[k] = melt(list.map((i) => at[i]!));
      for (const i of list) {
        up[i] = k;
        loose.delete(i);
      }
      loose.add(k);
    }
    fresh = [...parts.keys()];
  }
  return at.filter((_, i) => up[i] === i);
}
