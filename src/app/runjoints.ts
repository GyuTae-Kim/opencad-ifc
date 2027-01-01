/**
 * 곧은 관과 덕트의 끝들이 이음쇠나 포트로 어디서 이어지는지(120차 배수관의 물매에서 126차에 옮김 — 행거가 함께 쓴다, 순수 — DOM 없음).
 *
 * - 이음: 이음쇠 · 밸브처럼 부르는 쪽이 이음으로 보는 것에 닿은 끝들. 포트로 이어졌거나, 끝의 앞 20 mm 안에 이음쇠의 면이 있는 것이다(servicejobs.ts touching). 서로 맞댄 이음쇠는 하나로 본다
 * - 포트로 바로 이은 두 관은 이음쇠 없는 이음이다. 한 끝은 한 이음에만 든다
 * - 기구(이음도 관도 아닌 것)에 포트로 이어진 끝을 따로 준다
 * - 형상으로 맞닿기만 한 두 끝과 옆구리의 가지는 draingauge.ts contactsOf가 본다
 * - 일의 양: 이음쇠마다 그 곁의 관의 끝의 수와, 상자가 닿은 이음쇠의 짝마다 그 점의 수
 */
import type { ExpressId } from '../contracts';
import { JOIN, type V3 } from './draingauge';
import { soup } from './ductgauge';
import { drawnId, type Paced } from './plancut';
import { type One, type ServicesRead, touching, within } from './servicejobs';

export interface RunEnd {
  id: ExpressId;
  end: 0 | 1;
}
/** 이음 하나: 끝마다 벌어진 거리, ids는 그 이음을 이루는 이음쇠들 */
export interface RunJoint {
  ends: readonly (RunEnd & { gap: number })[];
  by: 'port' | 'fitting';
  ids: readonly ExpressId[];
}
/** 관의 축의 두 끝과, 축에서 겉까지 가장 먼 데 */
export interface RunAxis {
  ends: readonly [Readonly<V3>, Readonly<V3>];
  reach: number;
}
/** 끝에서 상자까지 */
export const boxFar = (b: ArrayLike<number>, p: Readonly<V3>): number => Math.hypot(...[0, 1, 2].map((k) => Math.max(0, b[k]! - p[k]!, p[k]! - b[k + 3]!)));
/**
 * 상자에 닿은 쪽의 끝. 두 끝이 다 상자의 곁이면(짧은 관 — 돌려 놓인 이음쇠의 상자는 제 몸보다 넓다) 상자의 가운데에 가까운 쪽이다(126차): 처음 끝으로만 보면 돌린 건물의 짧고 넓은 덕트가 한쪽 이음을 잃는다
 */
function nearer({ ends }: Pick<RunAxis, 'ends'>, box: ArrayLike<number>): 0 | 1 {
  const [a, b] = ends.map((p) => boxFar(box, p)) as [number, number];
  const mid: V3 = [0, 1, 2].map((k) => (box[k]! + box[k + 3]!) / 2) as V3;
  const off = (p: Readonly<V3>): number => Math.hypot(p[0] - mid[0], p[1] - mid[1], p[2] - mid[2]);
  return (Math.abs(a - b) > JOIN ? b < a : off(ends[1]) < off(ends[0])) ? 1 : 0;
}

/** 끝의 앞에서 이음쇠의 면이 시작하는 데까지. 관의 굵기 안에 든 점이 없으면 상자까지 */
function gapTo(P: Float64Array, box: ArrayLike<number>, ends: RunAxis['ends'], end: 0 | 1, reach: number): number {
  const [at, o] = [ends[end], ends[1 - end as 0 | 1]];
  const long = Math.hypot(at[0] - o[0], at[1] - o[1], at[2] - o[2]) || 1;
  const way = [0, 1, 2].map((k) => (at[k]! - o[k]!) / long);
  let best = Infinity;
  for (let i = 0; i < P.length; i += 3) {
    const d = [P[i]! - at[0], P[i + 1]! - at[1], P[i + 2]! - at[2]];
    const ahead = d[0]! * way[0]! + d[1]! * way[1]! + d[2]! * way[2]!;
    if (Math.sqrt(Math.max(0, d[0]! ** 2 + d[1]! ** 2 + d[2]! ** 2 - ahead * ahead)) <= 1.5 * reach) best = Math.min(best, ahead);
  }
  return best < Infinity ? Math.max(0, best) : boxFar(box, at);
}

export function* jointsIn({ list, shapes, gone }: Pick<ServicesRead, 'list' | 'shapes' | 'gone'>, runs: ReadonlyMap<ExpressId, RunAxis>, isJoint: (o: One) => boolean): Paced<{ joints: RunJoint[]; fixed: RunEnd[] }> {
  const met = yield* touching(list, shapes, gone, { slack: JOIN, joins: isJoint });
  const joints = list.filter(isJoint);
  const seat = new Map(joints.map((o, i) => [o.id, i]));
  const up = joints.map((_, i) => i);
  const root = (i: number): number => {
    while (up[i] !== i) i = up[i] = up[up[i]!]!;
    return i;
  };
  const join = (a: number, b: number): void => void (up[root(a)] = root(b));
  // 서로 맞댄 이음쇠: 포트로, 없으면 한쪽의 점이 다른 쪽의 면에 닿은 것
  const mates = new Map(joints.map((o) => [o.id, (o.fact.mates ?? []).map((m) => drawnId(o.file, m)).map((m) => gone.get(m) ?? m)]));
  joints.forEach((o, i) => mates.get(o.id)!.forEach((m) => seat.has(m) && join(i, seat.get(m)!)));
  const boxed = joints.flatMap((o, i) => ((e) => (e?.bbox ? [{ i, box: e.bbox, id: o.id }] : []))(shapes.get(o.id))).sort((a, b) => a.box[0]! - b.box[0]!);
  const mesh = new Map<ExpressId, ReturnType<typeof soup>>();
  const soupOf = (id: ExpressId): ReturnType<typeof soup> => mesh.get(id) ?? mesh.set(id, soup(shapes.get(id)!)).get(id)!;
  const TOUCH = 5e-3;
  for (const [k, a] of boxed.entries()) {
    yield;
    for (let j = k + 1; j < boxed.length && boxed[j]!.box[0]! <= a.box[3]! + TOUCH; j++) {
      const b = boxed[j]!;
      if (root(a.i) === root(b.i) || [1, 2].some((c) => b.box[c]! > a.box[c + 3]! + TOUCH || a.box[c]! > b.box[c + 3]! + TOUCH)) continue;
      const hit = (p: typeof a, q: typeof a): boolean => {
        const { P } = soupOf(p.id);
        for (let n = 0; n < P.length; n += 3) {
          const at: V3 = [P[n]!, P[n + 1]!, P[n + 2]!];
          if (boxFar(q.box, at) <= TOUCH && within(soupOf(q.id), at, TOUCH)) return true;
        }
        return false;
      };
      if (hit(a, b) || hit(b, a)) join(a.i, b.i);
    }
  }
  const groups = new Map<number, RunJoint['ends'][number][]>();
  const taken = new Set<string>();
  joints.forEach((o, i) => {
    const el = shapes.get(o.id);
    for (const id of met.get(o.id) ?? []) {
      const t = runs.get(id);
      if (!t) continue;
      const end = el?.bbox ? nearer(t, el.bbox) : 0;
      if (taken.has(`${id} ${end}`)) continue;
      taken.add(`${id} ${end}`);
      const own = groups.get(root(i)) ?? groups.set(root(i), []).get(root(i))!;
      own.push({ id, end, gap: el?.bbox ? gapTo(soupOf(o.id).P, el.bbox, t.ends, end, t.reach) : 0 });
    }
  });
  // 관과 관을 바로 이은 포트
  const direct: RunJoint[] = [];
  const fixed: RunEnd[] = [];
  for (const o of list) {
    const t = runs.get(o.id);
    if (!t) continue;
    for (const m of (o.fact.mates ?? []).map((x) => drawnId(o.file, x)).map((x) => gone.get(x) ?? x)) {
      const q = runs.get(m);
      if (q) {
        if (m < o.id) continue;
        const pairs = ([[0, 0], [0, 1], [1, 0], [1, 1]] as const).map(([a, b]) => ({ a, b, d: Math.hypot(...[0, 1, 2].map((k) => t.ends[a][k]! - q.ends[b][k]!)) })).filter((x) => !taken.has(`${o.id} ${x.a}`) && !taken.has(`${m} ${x.b}`));
        if (!pairs.length) continue;
        const { a, b, d } = pairs.reduce((s, x) => (x.d < s.d ? x : s));
        taken.add(`${o.id} ${a}`).add(`${m} ${b}`);
        // 바닥을 맞춘 두 관의 가운데는 지름의 차의 반만큼 비킨다: 그만큼은 벌어진 것이 아니다
        const gap = Math.max(0, d - Math.max(t.reach, q.reach));
        direct.push({ by: 'port', ids: [], ends: [{ id: o.id, end: a, gap }, { id: m, end: b, gap }] });
      } else if (!seat.has(m)) {
        const box = shapes.get(m)?.bbox;
        const end = box ? nearer(t, box) : undefined;
        if (end !== undefined && !taken.has(`${o.id} ${end}`)) fixed.push({ id: o.id, end });
      }
    }
  }
  return { joints: [...[...groups].map(([i, ends]) => ({ ends, by: 'fitting' as const, ids: joints.flatMap((o, k) => (root(k) === i ? [o.id] : [])) })), ...direct], fixed };
}
