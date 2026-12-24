/**
 * 요소끼리 겹친 곳(57차)의 시험이 쓰는 무작위 모형과 그 답. 요소는 한 방향으로 선 볼록 기둥 하나나 여럿이고, 모두 함께 돌려 놓는다.
 * 답은 앱의 셈을 쓰지 않는다: 높이의 자리마다 단면끼리 겹친 넓이를 넣고 빼기로 셈해, 꼭 그 요소들만 겹친 곳의 부피를 내고 재질의 묶음을 센다.
 * 켜로 된 요소(62차)는 켜마다 미리 잘라 낸 기둥들로 바꿔 같은 셈에 넣는다.
 */
import { meet, area, rect, round, type P2 } from '../ifc/geom/touching';

export interface Prism {
  ring: P2[];
  z: [number, number];
}
/** 재질: 하나('콘크리트')나 여럿(['콘크리트', '단열재']), 없으면 null */
export type Stuff = string | string[] | null;
export interface Part {
  prisms: Prism[];
  mat: Stuff;
  /** 켜: 평면의 방향(단위)이나 높이로 쌓으며, 그 방향의 자리 at에서 다음 켜로 넘어간다. mat은 켜마다(at보다 하나 많다) */
  layers?: { way: P2 | 'z'; at: number[]; mat: (string | null)[] };
}
/** 켜마다 잘라 낸 기둥들 */
interface Slice extends Prism {
  id: number;
  slot: number;
  mat: Stuff;
}
function slices(p: Part, id: number): Slice[] {
  if (!p.layers) return p.prisms.map((q) => ({ ...q, id, slot: 0, mat: p.mat }));
  const { way, at, mat } = p.layers;
  const ends = [-1e6, ...at, 1e6];
  return p.prisms.flatMap((q) =>
    mat.flatMap((m, slot): Slice[] => {
      const [lo, hi] = [ends[slot]!, ends[slot + 1]!];
      if (way === 'z') {
        const z: [number, number] = [Math.max(q.z[0], lo), Math.min(q.z[1], hi)];
        return z[1] > z[0] ? [{ ring: q.ring, z, id, slot, mat: m }] : [];
      }
      const [c, s] = way;
      const strip = rect(lo, hi, -1e6, 1e6).map(([u, v]): P2 => [c * u - s * v, s * u + c * v]);
      const ring = meet(q.ring, strip);
      return ring.length > 2 && area(ring) > 1e-3 ? [{ ring, z: q.z, id, slot, mat: m }] : [];
    }),
  );
}
/** 자리마다 든 줄(−1이면 모름) */
export type Home = (id: number, slot: number) => number;
export interface Truth {
  /** 재질 사이마다 한 번만 셀 때 빠지는 부피(mm³)와, 그런 자리가 있는 짝의 수 */
  volume: number[];
  pairs: number[];
  /** 겹친 짝의 수와 요소 부피의 합 */
  count: number;
  sum: number;
  /** 줄마다 그 줄의 것만 놓고 한 번만 셀 때 빠지는 부피, 줄 사이, 줄을 모르는 것이 있어 더 빠지는 부피 */
  rows: Map<number, number>;
  across: number;
  loose: number;
  /** 짝마다 자리의 짝마다의 부피(`a,b` → `s,t` → mm³) */
  cells: Map<string, Map<string, number>>;
}
/** 두 재질의 사이(0 같음 · 1 정할 수 없음 · 2 다름) */
export function between(a: Stuff, b: Stuff): 0 | 1 | 2 {
  if (a === null || b === null) return 1;
  if (typeof a === 'string' && typeof b === 'string') return a === b ? 0 : 2;
  const [p, q] = [a, b].map((x) => (typeof x === 'string' ? [x] : x));
  return p!.some((x) => q!.includes(x)) ? 1 : 2;
}

export function truth(parts: readonly Part[], home: Home = () => 0): Truth {
  const out: Truth = { volume: [0, 0, 0], pairs: [0, 0, 0], count: 0, sum: 0, rows: new Map(), across: 0, loose: 0, cells: new Map() };
  out.sum = parts.reduce((s, p) => s + p.prisms.reduce((t, q) => t + area(q.ring) * (q.z[1] - q.z[0]), 0), 0);
  const all = parts.flatMap(slices);
  const zs = [...new Set(all.flatMap((q) => q.z))].sort((a, b) => a - b);
  for (let s = 0; s + 1 < zs.length; s++) {
    const [z, tall] = [(zs[s]! + zs[s + 1]!) / 2, zs[s + 1]! - zs[s]!];
    // 한 요소의 기둥들은 서로 떨어져 있다: 기둥마다 고른 묶음의 겹친 넓이를 (요소, 켜)의 묶음에 더한다
    const on = all.filter((q) => q.z[0] < z && q.z[1] > z);
    const joint = new Map<string, { of: Slice[]; area: number }>();
    const name = (x: Slice): string => `${x.id}.${x.slot}`;
    const walk = (from: number, of: Slice[], face: P2[] | null): void => {
      for (let k = from; k < on.length; k++) {
        const x = on[k]!;
        if (of.some((y) => y.id === x.id)) continue;
        const f = face ? meet(face, x.ring) : x.ring;
        if (f.length < 3 || Math.abs(area(f)) < 1e-3) continue;
        const next = [...of, x].sort((a, b) => a.id - b.id);
        const key = String(next.map(name));
        const at = joint.get(key);
        if (at) at.area += area(f);
        else joint.set(key, { of: next, area: area(f) });
        walk(k + 1, next, f);
      }
    };
    walk(0, [], null);
    for (const { of, area: wide } of joint.values()) {
      if (of.length < 2) continue;
      if (of.length === 2) {
        const [p, q] = of as [Slice, Slice];
        const pair = out.cells.get(`${p.id},${q.id}`) ?? out.cells.set(`${p.id},${q.id}`, new Map()).get(`${p.id},${q.id}`)!;
        pair.set(`${p.slot},${q.slot}`, (pair.get(`${p.slot},${q.slot}`) ?? 0) + wide * tall);
      }
      // 꼭 이것들만 겹친 넓이
      let only = 0;
      for (const o of joint.values()) if (of.every((x) => o.of.some((y) => name(y) === name(x)))) only += (o.of.length - of.length) % 2 ? -o.area : o.area;
      const groups = (level: number): number => {
        const left = new Set(of);
        let n = 0;
        while (left.size) {
          n++;
          const todo = [[...left][0]!];
          while (todo.length) {
            const i = todo.pop()!;
            if (!left.delete(i)) continue;
            for (const j of left) if (between(i.mat, j.mat) <= level) todo.push(j);
          }
        }
        return n;
      };
      const steps = [of.length, groups(0), groups(1), 1];
      for (let l = 0; l < 3; l++) out.volume[l]! += (steps[l]! - steps[l + 1]!) * only * tall;
      // 줄을 아는 것만 놓고 줄마다 한 번씩, 그다음 줄끼리 한 번만, 마지막으로 줄을 모르는 것까지 한 번만
      const homes = of.map((x) => home(x.id, x.slot));
      const sure = homes.filter((r) => r >= 0);
      for (const r of new Set(sure)) out.rows.set(r, (out.rows.get(r) ?? 0) + (sure.filter((x) => x === r).length - 1) * only * tall);
      out.across += Math.max(0, new Set(sure).size - 1) * only * tall;
      out.loose += (of.length - 1 - Math.max(0, sure.length - 1)) * only * tall;
    }
  }
  out.count = out.cells.size;
  for (const [pair, cells] of out.cells) {
    const [a, b] = pair.split(',').map((i) => parts[Number(i)]!);
    const mat = (p: Part, slot: string): Stuff => (p.layers ? p.layers.mat[Number(slot)]! : p.mat);
    for (const l of new Set([...cells.keys()].map((k) => between(mat(a!, k.split(',')[0]!), mat(b!, k.split(',')[1]!))))) out.pairs[l]!++;
  }
  return out;
}

/** 앞의 것과 겹치거나 맞닿게 놓은 요소들 */
export function cluster(rnd: () => number, n: number): Part[] {
  const int = (lo: number, hi: number): number => lo + Math.floor((rnd() * (hi - lo + 10)) / 10) * 10;
  const pick = <T>(l: readonly T[]): T => l[Math.floor(rnd() * l.length)]!;
  const mats: Stuff[] = ['C', 'C', 'C', 'S', ['C', 'I'], ['I', 'G'], null];
  const boxes: { x: number[]; y: number[]; z: number[] }[] = [];
  return Array.from({ length: n }, (): Part => {
    const mat = pick(mats);
    const old = boxes.length ? pick(boxes) : null;
    const span = (o: number[] | undefined, wide: number): number[] => {
      if (!o) return [0, wide];
      const w = int(100, wide);
      return pick([o, [o[1]!, o[1]! + w], [o[0]! - w, o[0]!], [o[0]!, o[0]! + w], [o[1]! - w, o[1]!], [o[0]! + int(-300, 300), o[0]! + int(-300, 300) + w + 600], [o[0]! - 200, o[1]! + 200]]);
    };
    const [x, y, z] = [span(old?.x, 2000), span(old?.y, 1500), span(old?.z, 1200)];
    boxes.push({ x, y, z });
    const zr: [number, number] = [z[0]!, z[1]!];
    const kind = rnd();
    if (kind < 0.6) return { prisms: [{ ring: rect(x[0]!, x[1]!, y[0]!, y[1]!), z: zr }], mat };
    if (kind < 0.8) return { prisms: [{ ring: round((x[0]! + x[1]!) / 2, (y[0]! + y[1]!) / 2, Math.min(x[1]! - x[0]!, y[1]! - y[0]!) / 2, pick([12, 24, 48])), z: zr }], mat };
    if (kind < 0.9) return { prisms: [{ ring: [[x[0]!, y[0]!], [x[1]!, y[0]!], [(x[0]! + x[1]!) / 2 + 30, y[1]!]], z: zr }], mat };
    // 떨어진 두 기둥
    return { prisms: [{ ring: rect(x[0]!, x[1]!, y[0]!, y[1]!), z: zr }, { ring: rect(x[1]! + 150, x[1]! + 400, y[0]!, y[1]!), z: zr }], mat };
  });
}
