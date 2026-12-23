/**
 * 요소끼리 겹친 곳(57차)의 시험이 쓰는 무작위 모형과 그 답. 요소는 한 방향으로 선 볼록 기둥 하나나 여럿이고, 모두 함께 돌려 놓는다.
 * 답은 앱의 셈을 쓰지 않는다: 높이의 자리마다 단면끼리 겹친 넓이를 넣고 빼기로 셈해, 꼭 그 요소들만 겹친 곳의 부피를 내고 재질의 묶음을 센다.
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
}
/** 두 재질의 사이(0 같음 · 1 정할 수 없음 · 2 다름) */
export function between(a: Stuff, b: Stuff): 0 | 1 | 2 {
  if (a === null || b === null) return 1;
  if (typeof a === 'string' && typeof b === 'string') return a === b ? 0 : 2;
  const [p, q] = [a, b].map((x) => (typeof x === 'string' ? [x] : x));
  return p!.some((x) => q!.includes(x)) ? 1 : 2;
}

/** 재질 사이마다 한 번만 셀 때 빠지는 부피(mm³)와 겹친 짝의 수, 부피의 합 */
export function truth(parts: readonly Part[]): { volume: number[]; pairs: number[]; sum: number } {
  const volume = [0, 0, 0];
  const pairs = [0, 0, 0];
  const met = new Set<string>();
  const sum = parts.reduce((s, p) => s + p.prisms.reduce((t, q) => t + area(q.ring) * (q.z[1] - q.z[0]), 0), 0);
  const zs = [...new Set(parts.flatMap((p) => p.prisms.flatMap((q) => q.z)))].sort((a, b) => a - b);
  for (let s = 0; s + 1 < zs.length; s++) {
    const z = (zs[s]! + zs[s + 1]!) / 2;
    // 한 요소의 기둥들은 서로 떨어져 있다: 기둥마다 고른 묶음의 겹친 넓이를 요소의 묶음에 더한다
    const on = parts.flatMap((p, id) => p.prisms.filter((q) => q.z[0] < z && q.z[1] > z).map((q) => ({ id, ring: q.ring })));
    const joint = new Map<string, { ids: number[]; area: number }>();
    const walk = (from: number, ids: number[], face: P2[] | null): void => {
      for (let k = from; k < on.length; k++) {
        const x = on[k]!;
        if (ids.includes(x.id)) continue;
        const f = face ? meet(face, x.ring) : x.ring;
        if (f.length < 3 || Math.abs(area(f)) < 1e-3) continue;
        const next = [...ids, x.id].sort((a, b) => a - b);
        const at = joint.get(String(next));
        if (at) at.area += area(f);
        else joint.set(String(next), { ids: next, area: area(f) });
        walk(k + 1, next, f);
      }
    };
    walk(0, [], null);
    for (const { ids } of joint.values()) {
      if (ids.length < 2) continue;
      if (ids.length === 2 && !met.has(String(ids))) {
        met.add(String(ids));
        pairs[between(parts[ids[0]!]!.mat, parts[ids[1]!]!.mat)]!++;
      }
      // 꼭 이 요소들만 겹친 넓이
      let only = 0;
      for (const o of joint.values()) if (ids.every((i) => o.ids.includes(i))) only += (o.ids.length - ids.length) % 2 ? -o.area : o.area;
      const groups = (level: number): number => {
        const left = new Set(ids);
        let n = 0;
        while (left.size) {
          n++;
          const todo = [[...left][0]!];
          while (todo.length) {
            const i = todo.pop()!;
            if (!left.delete(i)) continue;
            for (const j of left) if (between(parts[i]!.mat, parts[j]!.mat) <= level) todo.push(j);
          }
        }
        return n;
      };
      const steps = [ids.length, groups(0), groups(1), 1];
      for (let l = 0; l < 3; l++) volume[l]! += (steps[l]! - steps[l + 1]!) * only * (zs[s + 1]! - zs[s]!);
    }
  }
  return { volume, pairs, sum };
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
