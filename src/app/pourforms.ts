/**
 * 콘크리트를 치는 구획마다의 거푸집(131차, 순수 — DOM 없음): 거푸집 넓이표(101차 moldgauge.ts)가 세는 면을 구획(pourplan.ts)으로 나눈다. 구획을 나누고 부재를 모으는 것은 pourjobs.ts, 표는 poursheet.ts.
 *
 * - 다른 콘크리트에 닿은 면에는 대지 않는다: 이미 친 구획에 닿는 데가 거기다. 먼저 치는 쪽에 드는 막음판은 이음의 넓이로 따로 센다(pourgauge.ts). 그래서 구획을 모두 더하면 나누기 전의 거푸집이고, 막음판을 더하면 나눠 칠 때의 것이다
 * - 겹친 자리의 면은 그 자리를 치는 부재의 것이다: 거푸집 넓이표는 기둥이 보보다 앞서지만 여기서는 구획의 부피처럼 보가 앞선다(기둥의 머리는 보와 함께 친다). 모두 더한 것은 같다
 * - 선에 걸치지 않은 부재는 통째로 한 구획이다. 걸친 부재는 세는 면의 조각을 이음의 선들에서 자르고, 조각의 가운데에서 0.5 mm 속으로 들어선 자리가 어느 구획인지로 가른다. 굽은 면의 원호 바로잡기는 갈래마다 넓이의 몫대로다
 * - 다른 묶음의 콘크리트와 옆으로 맞닿은 데(따로 치는 벽과 벽)는 선이 아니라 이음에 없다. 먼저 치는 쪽에 막음판이 더 드는데 어느 묶음이 먼저인지 넣지 않으므로 구획에 더하지 않고 넓이만 말한다. 한 짝이 어떤 데는 맞닿고 어떤 데는 파고들었으면 모자랄 수 있어 「적어도」다
 * - 일의 양: 부재를 모을 때 거푸집 셈 한 번, 나눌 때 걸친 부재의 면의 조각 × 그 곁의 이음의 토막
 */
import type { ExpressId } from '../contracts';
import { pacer } from './dxf';
import type { Cover } from './planarea';
import type { Paced } from './plancut';
import { type Face, gaugeMolds, type MoldBody, type MoldFace, type MoldGauge, type MoldRule } from './moldgauge';
import type { MoldsFound } from './moldjobs';
import type { PourBit } from './pourplan';

/** 거푸집(m²): 옆면, 밑면, 그 밖(개구부의 옆면 · 기운 윗면 · 땅에 닿은 밑면을 넣기로 한 것) */
export interface PourForm {
  side: number;
  soffit: number;
  rest: number;
}
export const noForm = (): PourForm => ({ side: 0, soffit: 0, rest: 0 });
export const formSum = (f: PourForm): number => f.side + f.soffit + f.rest;
export const addForm = (to: PourForm, f: PourForm, by = 1): PourForm => ((to.side += f.side * by), (to.soffit += f.soffit * by), (to.rest += f.rest * by), to);
const slotOf = (face: Face): keyof PourForm => (face === 'side' || face === 'soffit' ? face : 'rest');
export interface FormSite {
  bodies: readonly MoldBody[];
  gauges: readonly (MoldGauge | null)[];
  rule: MoldRule;
  /** 땅에 닿은 밑면도 세는지 */
  soil: boolean;
  /** 거푸집을 대는 부재의 자리 */
  seat: ReadonlyMap<ExpressId, number>;
  /** 거푸집 넓이표의 것을 모두 더한 것 */
  whole: number;
}
/** 보가 기둥보다 앞서는 차례 */
const BEAM = 2.5;
/** 면에서 속으로 들어서 어느 구획인지 보는 거리(m). 구획의 둘레는 그림자의 둘레라 옆면은 꼭 그 위에 있다 */
const INTO = 5e-4;
const TIE = 1e-7;
/** 구획을 나눌 때 같은 점으로 보는 거리(pourplan.ts) */
const SAME = 1.1e-4;

/** 치는 차례로 다시 잰 거푸집. 그만두었으면 null */
export async function formSite({ site, gauges, rule, set, sums }: MoldsFound, stopped: () => boolean): Promise<FormSite | null> {
  const has = (k: string): boolean => site.bodies.some((b, i) => b.own && site.members[i] === k);
  const bodies = site.bodies.map((b, i) => (b.own && site.members[i] === 'beam' ? { ...b, rank: BEAM } : b));
  const got = has('beam') && has('column') ? await pacer(() => !stopped())(gaugeMolds(bodies, rule)) : gauges;
  return got && { bodies, gauges: got, rule, soil: set.soil === 'in', seat: new Map(site.ids.flatMap((id, i) => (site.bodies[i]!.own ? [[id, i] as const] : []))), whole: sums.faces };
}
const counts = ({ soil }: FormSite, f: Pick<MoldFace, 'face'>): boolean => soil || f.face !== 'ground';
/** 부재 하나의 나누지 않은 거푸집 */
export function formOf(site: FormSite, id: ExpressId): PourForm {
  const out = noForm();
  for (const f of site.gauges[site.seat.get(id) ?? -1]?.faces ?? []) if (counts(site, f)) out[slotOf(f.face)] += f.area;
  return out;
}

type V3 = [number, number, number];
const areaOf = (p: readonly V3[]): number => {
  const s: V3 = [0, 0, 0];
  for (let i = 1; i + 1 < p.length; i++) {
    const [a, b] = [p[i]!.map((v, k) => v - p[0]![k]!), p[i + 1]!.map((v, k) => v - p[0]![k]!)] as [V3, V3];
    for (let k = 0; k < 3; k++) s[k]! += a[(k + 1) % 3]! * b[(k + 2) % 3]! - a[(k + 2) % 3]! * b[(k + 1) % 3]!;
  }
  return Math.hypot(...s) / 2;
};
/** 삼각형 하나를 이음의 선들과 단의 높이들에서 자른 조각마다 */
function pieces(tri: readonly V3[], bits: readonly PourBit[], cuts: readonly number[]): V3[][] {
  let out: V3[][] = [[...tri]];
  const sides = [...bits.map(({ a, b }) => ((l) => (p: V3): number => ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / l)(Math.hypot(b[0] - a[0], b[1] - a[1]))), ...cuts.map((z) => (p: V3): number => p[2] - z)];
  for (const side of sides) {
    out = out.flatMap((p) => {
      const s = p.map(side);
      if (!s.some((v) => v > TIE) || !s.some((v) => v < 0 - TIE)) return [p];
      const halves: [V3[], V3[]] = [[], []];
      p.forEach((v, i) => {
        const j = (i + 1) % p.length;
        if (s[i]! >= 0) halves[0].push(v);
        if (s[i]! <= 0) halves[1].push(v);
        if ((s[i]! > 0 && s[j]! < 0) || (s[i]! < 0 && s[j]! > 0)) {
          const k = s[i]! / (s[i]! - s[j]!);
          const m = v.map((x, d) => x + (p[j]![d]! - x) * k) as V3;
          halves[0].push(m);
          halves[1].push(m);
        }
      });
      return halves.filter((h) => h.length > 2);
    });
  }
  return out;
}

/** 선에 걸친 부재(torn)마다, 구획(rooms)마다의 거푸집. cuts(낮은 것부터)를 주면 단마다 구획의 차례다: 단 × 구획의 수 + 구획 */
export function* splitForms(site: FormSite, torn: ReadonlySet<ExpressId>, bits: readonly PourBit[], rooms: readonly Cover[], cuts: readonly number[] = []): Paced<Map<ExpressId, PourForm[]>> {
  const out = new Map<ExpressId, PourForm[]>();
  const about = new Map([...torn].flatMap((id) => ((i) => (i === undefined ? [] : [[i, id] as const]))(site.seat.get(id))));
  if (!about.size) return out;
  const slots = rooms.length * (cuts.length + 1);
  /** 부재와 갈래마다: 구획마다 칠한 넓이 */
  const seen = new Map<string, Float64Array>();
  const keyOf = (i: number, f: Omit<MoldFace, 'area'>): string => `${i} ${f.face} ${f.bend} ${f.high}`;
  const paint = (body: number, of: Omit<MoldFace, 'area'>, P: number[]): void => {
    if (!about.has(body) || !counts(site, of)) return;
    const key = keyOf(body, of);
    const own = seen.get(key) ?? seen.set(key, new Float64Array(slots)).get(key)!;
    for (let o = 0; o + 8 < P.length; o += 9) {
      const tri = [0, 3, 6].map((e): V3 => [P[o + e]!, P[o + e + 1]!, P[o + e + 2]!]);
      const [u, v] = [1, 2].map((k) => tri[k]!.map((x, d) => x - tri[0]![d]!)) as [V3, V3];
      const n: V3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const l = Math.hypot(...n);
      if (!(l > 0)) continue;
      // 선에서 자르는 것은 그 자리에서, 어느 구획인지는 속으로 들어선 자리에서 본다: 옆면은 구획의 둘레나 이음의 선 위에 꼭 놓인다
      const flat = Math.hypot(n[0], n[1]);
      const [dx, dy] = flat > 1e-3 * l ? [(0 - n[0] / flat) * INTO, (0 - n[1] / flat) * INTO] : [0, 0];
      const [x0, y0, x1, y1] = [Math.min, Math.max].flatMap((f) => [0, 1].map((k) => f(tri[0]![k]!, tri[1]![k]!, tri[2]![k]!))) as [number, number, number, number];
      // 이음은 둘레에서 끝나므로 옆면에는 끝만 닿는다
      const near = bits.filter(({ a, b }) => Math.min(a[0], b[0]) <= x1 + 2 * INTO && Math.max(a[0], b[0]) >= x0 - 2 * INTO && Math.min(a[1], b[1]) <= y1 + 2 * INTO && Math.max(a[1], b[1]) >= y0 - 2 * INTO);
      // 밑면과 윗면은 단의 높이에 꼭 놓일 수 있다: 부재의 속으로 들어선 높이에서 본다
      const deep = (0 - n[2] / l) * INTO;
      const [z0, z1] = [Math.min(tri[0]![2], tri[1]![2], tri[2]![2]), Math.max(tri[0]![2], tri[1]![2], tri[2]![2])];
      for (const p of pieces(tri, near, cuts.filter((z) => z > z0 && z < z1))) {
        const [cx, cy] = [0, 1].map((k) => p.reduce((s, q) => s + q[k]!, 0) / p.length) as [number, number];
        // 비스듬히 스치는 선을 넘어서지 않게: 들어서는 길에 선이 있으면 그 앞까지만. 면을 따라가는 선(0.1 mm 안)은 넘어서야 한다
        const k = near.reduce((m, { a, b }) => {
          const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
          const side = (x: number, y: number): number => ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])) / l;
          const [s, t] = [side(cx, cy), side(cx + dx, cy + dy)];
          return Math.abs(s) > SAME && s > 0 !== t > 0 ? Math.min(m, Math.abs(s) / (Math.abs(s) + Math.abs(t)) / 2) : m;
        }, 1);
        const cell = rooms.findIndex((r) => r.has(cx + dx * k, cy + dy * k));
        if (cell < 0) continue;
        const high = p.reduce((s, q) => s + q[2], 0) / p.length + deep;
        own[cell + rooms.length * cuts.filter((z) => z <= high).length]! += areaOf(p);
      }
    }
  };
  const some = yield* gaugeMolds(site.bodies.map((b, i) => (about.has(i) ? b : { ...b, own: false })), site.rule, paint, site.bodies);
  void some;
  for (const [i, id] of about) {
    const cells = Array.from({ length: slots }, noForm);
    out.set(id, cells);
    const all = [...seen].flatMap(([k, v]) => (k.startsWith(`${i} `) ? [v] : [])).reduce((m, v) => m.map((x, c) => x + v[c]!), new Float64Array(slots));
    for (const f of site.gauges[i]!.faces) {
      if (!counts(site, f)) continue;
      const got = seen.get(keyOf(i, f));
      const sum = got?.reduce((s, v) => s + v, 0) ?? 0;
      // 칠한 조각이 없을 만큼 작은 갈래는 이 부재의 다른 면의 몫대로
      const [by, whole] = sum > 0 ? [got!, sum] : [all, all.reduce((s, v) => s + v, 0)];
      cells.forEach((c, k) => (c[slotOf(f.face)] += whole > 0 ? (f.area * by[k]!) / whole : k ? 0 : f.area));
    }
  }
  return out;
}

/** 다른 묶음의 콘크리트와 옆으로 맞닿은 넓이: 꼭 맞닿은 데는 두 쪽에서 같고, 파고든 데는 앞선 쪽에만 있다 */
export function besides({ gauges }: FormSite, groupAt: (body: number) => number): number {
  let sum = 0;
  gauges.forEach((g, i) => {
    if (!g || groupAt(i) < 0) return;
    for (const [j, area] of g.beside) if (groupAt(j) >= 0 && groupAt(j) !== groupAt(i)) ((back) => (sum += back === undefined ? area : j > i ? Math.max(area, back) : 0))(gauges[j]?.beside.get(i));
  });
  return sum;
}
