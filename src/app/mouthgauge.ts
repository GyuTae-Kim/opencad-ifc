/**
 * 이음쇠끼리 바로 맞댄 입구의 크기를 이음쇠의 형상에서 잰다(95차 설비 물량표, 순수 — DOM 없음). 그런 입구에는 크기를 읽을 관이 없다. 부르는 것은 servicejobs.ts.
 *
 * - 입구: 이음쇠의 평평한 면 가운데 바깥 테두리가 원 · 네모 · 타원인 것. 서로 다른 두 이음쇠의 그런 면이 한 평면에서 등을 맞대고 가운데가 같으면 맞댄 입구다
 * - 그 면은 이음쇠의 바깥이라 소켓이나 플랜지처럼 관보다 굵을 수 있다. 그래서 관이 닿은 다른 입구에서 면과 관의 크기를 견준 것(짝)을 먼저 모은다: 제 이음쇠에서 같은 크기의 면에 닿은 관, 없으면 다른 이음쇠들에서 그 크기의 면에 닿은
 *   단 하나의 관의 크기를 쓴다. 짝이 없는 크기(리듀서의 작은 쪽)는, 그 이음쇠의 짝이 모두 같은 크기일 때만 면의 크기를 그대로 쓴다.
 *   그렇게 안 입구도 그 이음쇠의 짝이 되어 잇달아 맞댄 이음쇠로 이어진다. 근거가 없거나 맞댄 두 쪽의 답이 다르면 모르는 것이다
 * - 끝에 뚜껑이 없는 면만의 이음쇠는 입구를 찾지 못한다
 * - 일의 양: 이음쇠마다 (삼각형의 수) × (법선이 비슷한 평면의 수), 맞댄 면 찾기는 입구의 수, 크기를 정하는 것은 맞댄 입구의 수 × (이음쇠 하나의 입구의 수 + 서로 다른 크기의 수)
 */
import type { RunSize } from './bill';
import { traceLoops } from './beyond';
import { soup, Spots } from './ductgauge';
import { measured, seated, viewOf } from './framegauge';
import type { CutElement, Paced } from './plancut';
import { faceOf } from './rungauge';

type V3 = [number, number, number];
/** 같은 크기로 보는 차이, 면이 맞닿았다고 보는 거리(m)와, 한 평면으로 보는 거리 */
const SAME = 5e-4;
const TOUCH = 5e-3;
const FLAT = 2e-5;
/** 화면에 그린 그물의 점은 float32라, 원점에서 먼 만큼 반올림이 커진다(512 m에서 0.03 mm). 그 세 배 남짓 */
const FAR = 2e-7;
const dot = (a: Readonly<V3>, b: Readonly<V3>): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** 평평한 끝 하나: 가운데와 바깥쪽, 바깥 크기 */
export interface Mouth {
  at: V3;
  n: V3;
  size: RunSize;
}
/** 끝이 이음쇠에 닿은 관: 두 끝과 크기 */
export interface MouthRun {
  ends: readonly [V3, V3];
  size: RunSize;
}

/** 이음쇠의 평평한 면들 가운데 관의 끝일 수 있는 것 */
export function mouthsOf(el: CutElement): Mouth[] {
  const { P, T } = soup(el);
  interface Plane {
    n: V3;
    d: number;
    tris: number[];
  }
  const planes = new Map<string, Plane[]>();
  const spot = (i: number): V3 => [P[i]!, P[i + 1]!, P[i + 2]!];
  const slack = FAR * P.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  // 가장 넓은 삼각형의 법선도 조금 기울어 뚜껑의 건너편에서 그만큼 더 벗어난다
  const flat = Math.max(FLAT, 2 * slack);
  const faces: { t: number; m: V3; l: number; lean: number; points: [V3, V3, V3] }[] = [];
  for (let t = 0; t + 2 < T.length; t += 3) {
    const [a, b, c] = [spot(T[t]!), spot(T[t + 1]!), spot(T[t + 2]!)];
    const [u, v] = [[b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]]] as [V3, V3];
    const n: V3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(...n);
    if (l < 1e-9) continue;
    // 점의 반올림이 삼각형의 높이만큼에서 법선을 기울이는 각: 먼 데의 가는 삼각형은 0.01을 넘는다(97차)
    const wide = Math.max(Math.hypot(...u), Math.hypot(...v), Math.hypot(b[0] - c[0], b[1] - c[1], b[2] - c[2]));
    faces.push({ t, m: [n[0] / l, n[1] / l, n[2] / l], l, lean: Math.min(0.3, (slack * wide) / l), points: [a, b, c] });
  }
  // 넓은 삼각형부터: 원을 나눈 가는 삼각형의 법선은 그물의 반올림에 흔들려 평면을 정하지 못한다
  for (const { t, m, lean, points } of faces.sort((a, b) => b.l - a.l)) {
    const reach = 0.04 + 4 * lean;
    const near = m.map((x) => ((from) => Array.from({ length: Math.round(x * 4 + reach) - from + 1 }, (_, i) => from + i))(Math.round(x * 4 - reach))) as [number[], number[], number[]];
    const keys = near[0].flatMap((x) => near[1].flatMap((y) => near[2].map((z) => `${x},${y},${z}`)));
    const own = keys.flatMap((k) => planes.get(k) ?? []).find((q) => dot(q.n, m) > 0.9999 - (lean * lean) / 2 && points.every((p) => Math.abs(dot(q.n, p) - q.d) < flat));
    if (own) own.tris.push(t);
    else ((key) => planes.get(key)?.push({ n: m, d: dot(m, points[0]), tris: [t] }) ?? planes.set(key, [{ n: m, d: dot(m, points[0]), tris: [t] }]))(m.map((x) => Math.round(x * 4)).join());
  }
  const name = (p: V3): string => p.map((x) => Math.round(x * 1e5)).join();
  return [...planes.values()].flat().flatMap(({ n, tris }): Mouth[] => {
    const view = viewOf(n);
    // 두 삼각형이 나눠 쓰는 변을 빼면 테두리다
    const edges = new Map<string, [V3, V3]>();
    for (const t of tris)
      for (const [i, j] of [[0, 1], [1, 2], [2, 0]] as const) {
        const [a, b] = [spot(T[t + i]!), spot(T[t + j]!)];
        const [p, q] = [name(a), name(b)];
        if (!edges.delete(`${q} ${p}`)) edges.set(`${p} ${q}`, [a, b]);
      }
    const loops = traceLoops([...edges.values()].flatMap(([a, b]) => [dot(view.u, a), dot(view.v, a), dot(view.u, b), dot(view.v, b)]), 1e-5);
    const area = (l: readonly number[]): number => l.reduce((s, x, i) => (i % 2 ? s : s + x * l[(i + 3) % l.length]! - l[(i + 2) % l.length]! * l[i + 1]!), 0) / 2;
    // 한 평면에 떨어져 놓인 입구들은 저마다. 속이 빈 것의 안쪽 고리는 크기와 상관없다
    const most = loops.reduce((m, l) => Math.max(m, Math.abs(area(l))), 0);
    const sign = Math.sign(loops.map(area).find((a) => Math.abs(a) === most) ?? 0);
    return loops.flatMap((loop): Mouth[] => {
      if (Math.sign(area(loop)) !== sign) return [];
      const c = measured([loop]);
      if (!c) return [];
      const { form, w, h } = faceOf(seated(c, view, true), slack);
      if (form === 'open' || form === '') return [];
      const [x, y] = [(c.box[0] + c.box[2]) / 2, (c.box[1] + c.box[3]) / 2];
      const z = dot(n, spot(T[tris[0]!]!));
      const upright = Math.abs(n[2]) > 0.995;
      return [{ at: [0, 1, 2].map((k) => view.u[k]! * x + view.v[k]! * y + n[k]! * z) as V3, n, size: { form, w: upright ? Math.max(w, h) : w, h: upright ? Math.min(w, h) : h } }];
    });
  });
}

const alike = (a: RunSize, b: RunSize): boolean => a.form === b.form && [[a.w, a.h, b.w, b.h], [a.w, a.h, b.h, b.w]].some(([p, q, r, s]) => Math.abs(p! - r!) <= SAME && Math.abs(q! - s!) <= SAME);
/** 관의 끝이 이 입구에 있거나 그 속에 들어갔는지 */
function holds({ at, n, size }: Mouth, { ends, size: own }: MouthRun): boolean {
  const reach = 0.75 * Math.hypot(own.w, own.form === 'round' ? 0 : own.h) + TOUCH;
  return ends.some((p, k) => {
    const q = ends[1 - k]!;
    const long = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) || 1;
    const off: V3 = [p[0] - at[0], p[1] - at[1], p[2] - at[2]];
    const along = dot(off, n);
    return ((p[0] - q[0]) * n[0] + (p[1] - q[1]) * n[1] + (p[2] - q[2]) * n[2]) / long < -0.99 && along <= TOUCH && along >= -reach && Math.hypot(off[0] - along * n[0], off[1] - along * n[1], off[2] - along * n[2]) <= Math.max(TOUCH, 0.05 * Math.max(size.w, size.h));
  });
}

/** 물을 이음쇠 하나: 형상과 닿은 관들, 크기를 모르는 입구의 수(0이면 짝을 모으는 데만 쓴다) */
export interface MouthAsk<Id> {
  id: Id;
  shape: CutElement;
  runs: readonly MouthRun[];
  blind: number;
}
/** 이음쇠마다 맞댄 입구의 크기들. 맞댄 면이 모르는 입구보다 많으면 어느 것이 입구인지 몰라 답하지 않는다 */
export function* facingMouths<Id>(list: readonly MouthAsk<Id>[]): Paced<Map<Id, RunSize[]>> {
  const out = new Map<Id, RunSize[]>();
  if (!list.some((x) => x.blind > 0)) return out;
  type Seen = { of: number; mouth: Mouth; run?: RunSize };
  const all: Seen[] = [];
  const own: Seen[][] = [];
  /** 서로 다른 크기의 면마다 거기 닿은 관의 크기들 */
  const pairs: { face: RunSize; runs: RunSize[] }[] = [];
  const spots = new Spots(TOUCH);
  for (const [of, { shape, runs }] of list.entries()) {
    const mine = mouthsOf(shape).map((mouth): Seen => ((run) => ({ of, mouth, ...(run ? { run } : {}) }))(runs.find((r) => holds(mouth, r))?.size));
    own.push(mine);
    for (const m of mine) {
      all.push(m);
      spots.add(m.mouth.at);
      if (!m.run) continue;
      const known = pairs.find((p) => alike(p.face, m.mouth.size));
      if (!known) pairs.push({ face: m.mouth.size, runs: [m.run] });
      else if (!known.runs.some((r) => alike(r, m.run!))) known.runs.push(m.run);
    }
    yield;
  }
  /** 그 이음쇠의 근거로 본 입구의 크기 */
  const sizeAt = (of: number, face: RunSize): RunSize | null => {
    const mine = own[of]!.filter((m) => m.run);
    const known = mine.find((m) => alike(m.mouth.size, face));
    if (known) return known.run!;
    const met = pairs.find((p) => alike(p.face, face))?.runs;
    if (met) return met.length === 1 ? met[0]! : null;
    return mine.length && mine.every((m) => alike(m.mouth.size, m.run!)) ? face : null;
  };
  /** 맞댄 입구들과, 이음쇠마다 그 차례 */
  const joints: { a: Seen; b: Seen; size?: RunSize }[] = [];
  const at = list.map((): number[] => []);
  for (const [k, m] of all.entries()) {
    if (m.run) continue;
    const other = spots.at(m.mouth.at).find((n) => n > k && !all[n]!.run && all[n]!.of !== m.of && dot(all[n]!.mouth.n, m.mouth.n) < -0.999);
    if (other === undefined) continue;
    const b = all[other]!;
    for (const i of [m.of, b.of]) at[i]!.push(joints.length);
    joints.push({ a: m, b });
  }
  // 한 입구의 크기를 알면 그 이음쇠의 근거가 되어 잇달은 이음쇠로 이어진다. 한 입구는 한 번만 정한다
  const left = joints.map((_, i) => i);
  for (let n = 0; n < left.length; n++) {
    const j = joints[left[n]!]!;
    if (j.size) continue;
    const [p, q] = [sizeAt(j.a.of, j.a.mouth.size), sizeAt(j.b.of, j.b.mouth.size)];
    const got = p ?? q;
    if (!got || (p && q && !alike(p, q))) continue;
    j.size = j.a.run = j.b.run = got;
    left.push(...[j.a.of, j.b.of].flatMap((i) => at[i]!.filter((k) => !joints[k]!.size)));
  }
  for (const [i, { id, blind }] of list.entries()) {
    const sizes = at[i]!.flatMap((k) => joints[k]!.size ?? []);
    if (sizes.length && at[i]!.length <= blind) out.set(id, sizes);
  }
  return out;
}
