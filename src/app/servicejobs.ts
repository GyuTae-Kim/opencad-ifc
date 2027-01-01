/**
 * 설비 물량표(94차)에 쓸 배관 · 덕트 · 전선관과 이음쇠 · 밸브 · 기구 · 보온을 모은다(순수 — DOM 없음): 처음 연 파일과 보이는 겹친 파일의 것을 품목마다의 몫으로. 앱은 그것을 고를 때만 받는다.
 * 적힌 것은 src/ifc/model/services.ts, 형상을 재는 것은 rungauge.ts(모델 워커), 더하는 것은 bill.ts, 표는 servicesheet.ts다.
 *
 * - 품목: 관은 갈래 · 재료 · 바깥 크기 · 호칭, 이음쇠와 밸브는 클래스 · 종류 · 타입 · 재료와 닿은 관들의 크기, 그 밖의 기구와 장비는 클래스 · 종류 · 타입이다. 재료가 적혀 있지 않으면 타입의 이름이 재료의 자리에 온다.
 *   크기는 0.1 mm까지 같으면 같은 것이다
 * - 이음쇠의 크기: 포트로 이어진 관과, 끝이 이음쇠에 닿은 관의 단면이다. 이음쇠끼리 바로 맞댄 입구는 이음쇠의 형상에서 잰다(95차 — mouthgauge.ts). 입구의 수(포트의 수, 없으면 엘보와 리듀서 둘 · 티 셋)보다 적게 알면 크기를 모르는 입구가 있다고 말한다
 * - 호칭이 일부에만 적힌 같은 관(95차): 갈래 · 재료 · 크기 · 계통이 같고 적힌 호칭이 하나뿐이면 적히지 않은 것도 그 품목이다. 계통이 다르거나 적힌 호칭이 여럿이면 짐작하지 않고 따로 둔다
 * - 보온의 두께: 속이 빈 것은 그 두께, 속이 찬 것은 덮은 관과의 지름의 차의 반이다. 계통이 없으면 덮은 관의 계통이다
 * - 같은 자리에 두 번 적은 것(겹친 파일까지)은 한 번만 센다: 관은 단면과 두 끝, 그 밖의 것은 클래스와 놓인 상자가 1 mm 안에서 같은 것이다. X자로 엇갈린 두 관은 상자가 같아도 끝이 다르다
 * - 층과 계통은 파일에 적힌 것이다. 층을 지나는 입상관은 든 층에 다 센다. 이어진 것을 따라가 계통을 짐작하지 않는다
 * - 일의 양: 설비의 수, 이음쇠마다 그 곁의 관의 끝의 수 × 이음쇠의 삼각형의 수
 */
import type { ExpressId, ServiceFact, ServiceList, ServiceShape } from '../contracts';
import type { BillPart, RunSize, ServiceTag } from './bill';
import { floorsBy, type CutHost } from './cutjobs';
import { gauge, prismsOf, soup, Spots } from './ductgauge';
import { pacer } from './dxf';
import type { JoineryFloor } from './joinery';
import { facingMouths } from './mouthgauge';
import { drawnId, fileOf, planElements, type CutElement, type Paced } from './plancut';

export interface ServicesFound {
  parts: BillPart[];
  floors: readonly JoineryFloor[];
  density: ReadonlyMap<string, number>;
  given: [];
  area: ServiceList['areaUnit'];
  volume: ServiceList['areaUnit'];
  /** 다른 것과 같은 자리에 적혀 세지 않은 것, 단면보다 짧아 파일이 민 쪽을 길이로 본 토막의 수 */
  twins: number;
  short: number;
  /** 속이 찬 상자로만 적혀 있어 길이의 근거가 없이 훨씬 긴 쪽을 길이로 본 것의 수 */
  guessed: number;
  /** 이음쇠끼리 맞대어 이음쇠의 형상에서 크기를 잰 입구의 수(95차) */
  faced: number;
  /** 포트가 적힌 것의 수와, 그 가운데 어느 포트도 이어지지 않은 것의 수 */
  ported: number;
  lone: number;
  mute: readonly string[];
}
/** 설비 하나: 적힌 것과 잰 것 */
export interface One {
  id: ExpressId;
  file: number;
  fact: ServiceFact;
  shape: ServiceShape | undefined;
}
/** 닿은 관의 크기를 함께 적는 것(이음쇠 · 밸브 · 댐퍼 · 필터) */
export const SIZED = /^Ifc(FlowController|FlowTreatmentDevice|Valve|Damper|AirTerminalBox|FlowMeter|DuctSilencer|Filter|Interceptor)$/;
/** 종류마다의 입구의 수 */
const MOUTHS: Readonly<Record<string, number>> = { BEND: 2, TRANSITION: 2, JUNCTION: 3 };
/** 같은 자리로 보는 거리(m)와, 끝이 닿았다고 보는 거리 */
const NEAR = 1e-3;
const TOUCH = 5e-3;
type V3 = [number, number, number];
const apart = (a: readonly number[], b: readonly number[]): number => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);
const middle = ([a, b]: readonly [V3, V3]): V3 => [0, 1, 2].map((k) => (a[k]! + b[k]!) / 2) as V3;

/** 0.1 mm까지의 수(mm). 반올림이 갈리는 자리를 호칭에 잘 나오지 않는 데로 옮긴다 */
const tenth = (m: number): number => Math.round(m * 1e4 - 0.013) / 10;
export const sizeKey = ({ form, w, h }: RunSize): string => (form === 'round' ? `Ø${tenth(w)}` : `${tenth(w)}x${tenth(h)}${form === 'oval' ? 'o' : ''}`);
/** cm²까지의 넓이: 600×250과 500×300처럼 같으면 넓은 것부터(차례가 갈리면 같은 이음쇠가 두 줄이 된다) */
const big = ({ w, h }: RunSize): number => Math.round(w * h * 1e4);
/** 서로 다른 크기만 큰 것부터 */
const unlike = (l: readonly RunSize[]): RunSize[] => [...new Map(l.map((s) => [sizeKey(s), s])).values()].sort((a, b) => big(b) - big(a) || tenth(b.w) - tenth(a.w));
const sizeOf = (s: ServiceShape | undefined): RunSize | null => (s?.w !== undefined && s.h !== undefined ? { form: s.form ?? '', w: s.w, h: s.h } : null);
const plain = (s: string): string => s.normalize('NFC').replace(/\s+/g, ' ').trim();

/** 어느 쪽이 길이인지 근거가 없는 상자들을, 평면에 크기를 적는 셈(79차)에 다시 묻는다: 이어진 토막들까지 더한 길이와 네 귀를 맞댄 이웃을 본다. 거기서도 정하지 못하면 재지 않은 것이다.
 * 그 셈이 보지 않는 것(45°보다 가파른 것, 끝을 비스듬히 자른 것)은 훨씬 긴 쪽을 그대로 쓰고, 보온은 덮은 관과 나란한 쪽이다 */
function* settled(list: readonly One[], shapes: ReadonlyMap<ExpressId, CutElement>): Paced<One[]> {
  if (!list.some((o) => o.shape?.guess)) return [...list];
  const all = list.flatMap((o) => ((e) => (e && o.fact.kind !== 'cover' ? [{ ...e, layer: o.fact.cls }] : []))(shapes.get(o.id)));
  const run = (e: CutElement): boolean => /Segment$/.test(e.layer);
  const { runs } = yield* gauge(all.filter(run), all.filter((e) => !run(e)));
  const by = new Map(runs.flatMap((r) => [...r.ids].map((id) => [id, r] as const)));
  const ways = new Map(list.flatMap((o) => (o.shape?.ends && !o.shape.guess ? [[o.id, o.shape.ends] as const] : [])));
  const level = ([a, b]: readonly [V3, V3], [p, q]: readonly [V3, V3]): boolean => Math.abs([0, 1, 2].reduce((s, k) => s + (b[k]! - a[k]!) * (q[k]! - p[k]!), 0)) >= 0.9998 * apart(a, b) * apart(p, q);
  // 덮은 관의 쪽을 따르는 보온은 뒤에: 그 관의 쪽도 여기서 정해질 수 있다(97차)
  const made = new Map<ExpressId, One>();
  const guessed = new Set<ExpressId>();
  for (const cover of [false, true]) for (const o of list) if ((o.fact.kind === 'cover') === cover) {
    const got = one(o);
    made.set(o.id, got);
    if (!o.shape?.guess || !got.shape?.ends) continue;
    ways.set(o.id, got.shape.ends);
    if (got.shape.guess) guessed.add(o.id);
  }
  return list.map((o) => made.get(o.id)!);

  function one(o: One): One {
    const { shape } = o;
    if (!shape?.guess) return o;
    const [r, el] = [by.get(o.id), shapes.get(o.id)];
    const { guess, ...rest } = shape;
    const [p, q] = shape.ends!;
    if (!r || !el) {
      const hosts = (o.fact.hosts ?? []).map((h) => drawnId(o.file, h)).filter((h) => ways.has(h));
      const met = hosts.filter((h) => level(ways.get(h)!, [p, q]));
      const fine = hosts.length ? met.length > 0 : guess === 'long' && (Math.abs(q[2] - p[2]) > Math.SQRT1_2 * apart(p, q) || (!!el && !prismsOf(el).length));
      return { ...o, shape: fine ? (met.some((h) => !guessed.has(h)) ? rest : { ...rest, guess: 'long' }) : { why: '어느 쪽이 길이인지 알 수 없음' } };
    }
    const long = apart(...r.ends);
    const way = [0, 1, 2].map((k) => (r.ends[1][k]! - r.ends[0][k]!) / long);
    const { P } = soup(el);
    const mid = middle(shape.ends!);
    let [lo, hi] = [Infinity, -Infinity];
    for (let i = 0; i < P.length; i += 3) ((s) => ((lo = Math.min(lo, s)), (hi = Math.max(hi, s))))((P[i]! - mid[0]) * way[0]! + (P[i + 1]! - mid[1]) * way[1]! + (P[i + 2]! - mid[2]) * way[2]!);
    const at = (s: number): V3 => mid.map((v, k) => v + way[k]! * s) as V3;
    return { ...o, shape: { form: 'rect', w: r.w, h: r.h, rim: 2 * (r.w + r.h), long: hi - lo, ends: [at(lo), at(hi)], guess: 'long' } };
  }
}

/** 긴 쪽을 길이로 짐작한 상자 g가 길이를 아는 관 s와 같은 몸인지(124차): 세 치수가 같고, 짐작한 쪽이 s의 길이면 나란하고 폭이나 높이면 직각이다. X자로 엇갈린 둘은 놓인 상자가 같아도 여기서 갈린다 */
function sameBody(g: ServiceShape, s: ServiceShape): boolean {
  const [a, b] = [g, s].map((o) => [o.w ?? 0, o.h ?? 0, o.long ?? 0].sort((x, y) => x - y)) as [number[], number[]];
  if (!g.ends || !s.ends || a.some((v, k) => Math.abs(v - b[k]!) > NEAR)) return false;
  const cos = Math.abs([0, 1, 2].reduce((m, k) => m + (g.ends![1][k]! - g.ends![0][k]!) * (s.ends![1][k]! - s.ends![0][k]!), 0)) / (apart(...g.ends) * apart(...s.ends) || 1);
  return cos > 0.9998 ? Math.abs(g.long! - s.long!) <= NEAR : cos < 0.02 && [s.w!, s.h!].some((v) => Math.abs(v - g.long!) <= NEAR);
}
/** 같은 자리에 두 번 적어 세지 않는 것 → 대신 세는 것. 빠진 것을 가리키는 보온과 포트는 대신 세는 것을 본다 */
function twinsIn(list: readonly One[], shapes: ReadonlyMap<ExpressId, CutElement>): Map<ExpressId, ExpressId> {
  const gone = new Map<ExpressId, ExpressId>();
  const spots = new Spots(NEAR);
  const kept: { one: One; box: ArrayLike<number> | undefined }[] = [];
  // 길이를 아는 것부터: 짐작한 것과 겹치면 아는 것을 센다
  for (const one of [...list].sort((a, b) => Number(!!a.shape?.guess) - Number(!!b.shape?.guess))) {
    const { shape, fact } = one;
    const box = shapes.get(one.id)?.bbox ?? undefined;
    // 상자의 가운데와 두 끝의 가운데 어느 쪽으로든 찾는다: 같은 관을 끝만 다르게 자른 것도, 어느 쪽이 길이인지 모르는 것도 만난다
    const at = [...(box ? [[0, 1, 2].map((k) => (box[k]! + box[k + 3]!) / 2) as V3] : []), ...(shape?.ends ? [middle(shape.ends)] : [])];
    const same = at.flatMap((p) => spots.at(p)).find((n) => {
      const { one: o, box: was } = kept[n]!;
      if (o.fact.kind !== fact.kind || o.fact.cls !== fact.cls) return false;
      const [a, b] = [o.shape, shape];
      const level = !!was && !!box && [0, 1, 2, 3, 4, 5].every((k) => Math.abs(was[k]! - box[k]!) <= NEAR);
      if (a && b?.guess && !a.guess && level && sameBody(b, a)) return true;
      // 한쪽이라도 어느 쪽이 길이인지 모르면 상자로 본다
      if (a?.w !== undefined && b?.w !== undefined && (Math.abs(a.w - b.w) > NEAR || Math.abs(a.h! - b.h!) > NEAR)) return false;
      if (a?.ends && b?.ends) return [[0, 1], [1, 0]].some(([i, j]) => apart(a.ends![0], b.ends![i!]!) <= 2 * NEAR && apart(a.ends![1], b.ends![j!]!) <= 2 * NEAR);
      return level;
    });
    if (same !== undefined) gone.set(one.id, kept[same]!.one.id);
    else for (const p of at) spots.add(p), kept.push({ one, box });
  }
  return gone;
}

/** 점 p에서 far 안에 그물의 면이 있는지 */
export function within({ P, T }: ReturnType<typeof soup>, p: V3, far: number): boolean {
  const sub = (i: number, o: ArrayLike<number>, at = 0): V3 => [P[i]! - o[at]!, P[i + 1]! - o[at + 1]!, P[i + 2]! - o[at + 2]!];
  const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  /** 선분 a → a + d에서 원점까지 */
  const edge = (a: V3, d: V3): number => ((t) => Math.hypot(a[0] + d[0] * t, a[1] + d[1] * t, a[2] + d[2] * t))(Math.min(1, Math.max(0, -dot(a, d) / (dot(d, d) || 1))));
  for (let t = 0; t + 2 < T.length; t += 3) {
    const [i, j, k] = [T[t]!, T[t + 1]!, T[t + 2]!];
    const [a, b, c] = [sub(i, p), sub(j, p), sub(k, p)];
    const [u, v, w] = [sub(j, P, i), sub(k, P, j), sub(i, P, k)];
    if (edge(a, u) <= far || edge(b, v) <= far || edge(c, w) <= far) return true;
    // 면의 속: 내린 발이 세 변의 같은 쪽에 있다
    const n: V3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(...n);
    if (!l || Math.abs(dot(a, n)) / l > far) continue;
    const side = (o: V3, d: V3): number => dot(n, [d[1] * -o[2] - d[2] * -o[1], d[2] * -o[0] - d[0] * -o[2], d[0] * -o[1] - d[1] * -o[0]]);
    if (side(a, u) >= 0 && side(b, v) >= 0 && side(c, w) >= 0) return true;
  }
  return false;
}
/** 그물이 끝(at)의 평면이나 그보다 관 쪽(way의 반대)에서 시작하는지 */
const reaches = ({ P }: ReturnType<typeof soup>, { at, way }: { at: V3; way: V3 }, slack: number): boolean => {
  for (let i = 0; i < P.length; i += 3) if ((P[i]! - at[0]) * way[0] + (P[i + 1]! - at[1]) * way[1] + (P[i + 2]! - at[2]) * way[2] <= slack) return true;
  return false;
};
/** 이음쇠와 밸브마다 닿은 관들. 포트로 이어진 것과, 관의 끝이 이음쇠의 면에서 관의 반지름의 한 배 반 안에 있고 이음쇠가 그 끝의 바깥쪽에 있는 것(소켓에 들어간 관까지).
 * 이음쇠는 관의 끝이 놓인 평면이나 그보다 앞에서 시작해야 한다: 비스듬히 놓은 넓은 덕트에서는 짧은 이음쇠 너머의 이음쇠도 놓인 상자가 그 끝을 덮는다(97차) */
export function* touching(list: readonly One[], shapes: ReadonlyMap<ExpressId, CutElement>, gone: ReadonlyMap<ExpressId, ExpressId>, { slack = TOUCH, joins = (o: One): boolean => o.fact.kind === 'fitting' || SIZED.test(o.fact.cls) }: { /** 끝이 이음쇠에서 이만큼 떨어져도 닿은 것이다(120차) */ slack?: number; /** 이음으로 볼 것 */ joins?: (o: One) => boolean } = {}): Paced<Map<ExpressId, Set<ExpressId>>> {
  const out = new Map<ExpressId, Set<ExpressId>>();
  const cell = 0.5;
  const bins = new Map<string, { id: ExpressId; at: V3; way: V3; reach: number }[]>();
  for (const { id, fact, shape } of list) {
    // 보온은 이음쇠에 닿아도 그 크기가 아니다
    if (!shape?.ends || shape.w === undefined || fact.kind === 'cover') continue;
    const reach = Math.hypot(shape.w, shape.form === 'round' ? 0 : shape.h!) / 2;
    shape.ends.forEach((at, k) => {
      const other = shape.ends![1 - k]!;
      const long = apart(at, other) || 1;
      const key = at.map((v) => Math.floor(v / cell)).join();
      const one = { id, at, way: [0, 1, 2].map((i) => (at[i]! - other[i]!) / long) as V3, reach };
      bins.get(key)?.push(one) ?? bins.set(key, [one]);
    });
  }
  const runs = new Set(list.filter((o) => o.fact.kind !== 'cover' && sizeOf(o.shape)).map((o) => o.id));
  for (const one of list) {
    const { id, file, fact } = one;
    if (!joins(one)) continue;
    yield;
    const met = new Set((fact.mates ?? []).map((m) => drawnId(file, m)).map((m) => gone.get(m) ?? m).filter((m) => runs.has(m)));
    out.set(id, met);
    const el = shapes.get(id);
    const box = el?.bbox;
    if (!el || !box) continue;
    const mid = [0, 1, 2].map((k) => (box[k]! + box[k + 3]!) / 2) as V3;
    let mesh: ReturnType<typeof soup> | undefined;
    const [lo, hi] = [0, 3].map((o) => [0, 1, 2].map((k) => Math.floor((box[o + k]! + (o ? slack : 0 - slack)) / cell))) as [number[], number[]];
    /** 상자에 걸친 칸들. 칸이 끝이 든 칸보다 많으면(자리를 잘못 적은 큰 상자) 그 칸들을 다 본다 */
    const all = [0, 1, 2].reduce((n, k) => n * (hi[k]! - lo[k]! + 1), 1) > bins.size;
    const cells = all ? [...bins.values()] : Array.from({ length: hi[0]! - lo[0]! + 1 }, (_, x) => Array.from({ length: hi[1]! - lo[1]! + 1 }, (_, y) => Array.from({ length: hi[2]! - lo[2]! + 1 }, (_, z) => bins.get(`${lo[0]! + x},${lo[1]! + y},${lo[2]! + z}`) ?? []))).flat(2);
    for (const e of cells.flat()) {
      if (met.has(e.id) || e.at.some((v, k) => v < box[k]! - slack || v > box[k + 3]! + slack)) continue;
      if (e.way.reduce((s, v, k) => s + v * (mid[k]! - e.at[k]!), 0) <= 0) continue;
      mesh ??= soup(el);
      if (!reaches(mesh, e, slack)) continue;
      if (within(mesh, e.at, e.reach * 1.5 + slack)) met.add(e.id);
    }
  }
  return out;
}

/** 잰 크기와 다른 호칭 */
function nominalOf({ said: { nominal } }: ServiceFact, size: RunSize | null): number[] | undefined {
  if (!nominal || !size) return nominal;
  const same = (a: number, b: number): boolean => Math.abs(a - b) <= NEAR;
  const [a, b = size.form === 'round' ? size.h : undefined] = nominal as [number, number?];
  const met = b === undefined ? same(a, size.w) || same(a, size.h) : (same(a, size.w) && same(b, size.h)) || (same(a, size.h) && same(b, size.w));
  return met ? undefined : nominal;
}

/** 굽은 것을 자른 단면은 그물의 마디 사이라 0.03%까지 좁다: 같은 크기의 곧은 관이 있으면 그 크기로 적는다(같은 관이 두 줄로 갈리지 않게) */
function snapped(list: readonly One[]): One[] {
  const bent = (o: One): boolean => !!o.shape?.bent;
  if (!list.some(bent)) return [...list];
  const sizes = new Map(list.flatMap((o) => ((s) => (s && !bent(o) ? [[`${o.fact.kind} ${sizeKey(s)}`, { kind: o.fact.kind, s }] as const] : []))(sizeOf(o.shape))));
  return list.map((o) => {
    const own = bent(o) ? sizeOf(o.shape)! : null;
    const met = own && [...sizes.values()].find(({ kind, s }) => kind === o.fact.kind && s.form === own.form && Math.abs(s.w - own.w) <= 1e-3 * s.w && Math.abs(s.h - own.h) <= 1e-3 * s.h);
    return met ? { ...o, shape: { ...o.shape, w: met.s.w, h: met.s.h } } : o;
  });
}

/** 이음쇠의 입구의 수. 이음쇠가 아니면 0 */
const mouthsIn = ({ kind, ports, pre }: ServiceFact): number => (kind === 'fitting' ? (ports?.[0] ?? MOUTHS[pre] ?? 0) : 0);
/** 관이 닿지 않은 입구를 이음쇠의 형상에서(95차) */
function mouthed(list: readonly One[], shapes: ReadonlyMap<ExpressId, CutElement>, met: ReadonlyMap<ExpressId, ReadonlySet<ExpressId>>): Paced<Map<ExpressId, RunSize[]>> {
  const by = new Map(list.map((o) => [o.id, o]));
  return facingMouths(list.flatMap((o) => {
    const shape = shapes.get(o.id);
    const mates = met.get(o.id);
    if (!shape || !mates) return [];
    const runs = [...mates].flatMap((m) => ((s) => (s?.ends && sizeOf(s) ? [{ ends: s.ends, size: sizeOf(s)! }] : []))(by.get(m)?.shape));
    return [{ id: o.id, shape, runs, blind: mouthsIn(o.fact) - mates.size }];
  }));
}
/** 호칭이 적히지 않은 관을 같은 관의 품목으로(맨 위 주석). bare는 호칭을 뺀 품목의 열쇠와, 파일에 호칭이 적혀 있는지 */
function joined(parts: readonly BillPart[], bare: ReadonlyMap<ExpressId, { tag: string; told: boolean }>): BillPart[] {
  const keyOf = (p: BillPart, tag: string): string => JSON.stringify([p.group, p.stuff, !!p.word, tag, p.mark]);
  const told = new Map<string, Map<string, ServiceTag>>();
  for (const p of parts) {
    const b = bare.get(p.id);
    if (!b?.told) continue;
    const key = keyOf(p, b.tag);
    told.set(key, (told.get(key) ?? new Map<string, ServiceTag>()).set(p.tag!, p.svc!));
  }
  return parts.map((p) => {
    const b = bare.get(p.id);
    const met = b && !b.told ? told.get(keyOf(p, b.tag)) : undefined;
    const [tag, svc] = met?.size === 1 ? [...met][0]! : [];
    return svc?.nominal ? { ...p, tag: tag!, svc: { ...p.svc!, nominal: svc.nominal, silent: true } } : p;
  });
}

/** 품목마다의 몫으로 */
function partsOf(list: readonly One[], met: ReadonlyMap<ExpressId, ReadonlySet<ExpressId>>, faced: ReadonlyMap<ExpressId, readonly RunSize[]>, gone: ReadonlyMap<ExpressId, ExpressId>, floorOf: (id: ExpressId) => JoineryFloor | null): BillPart[] {
  const by = new Map(list.map((o) => [o.id, o]));
  const bare = new Map<ExpressId, { tag: string; told: boolean }>();
  const parts = list.map(({ id, file, fact, shape }): BillPart => {
    const { kind, cls, pre, type, said } = fact;
    const hosts = (fact.hosts ?? []).map((h) => drawnId(file, h)).map((h) => gone.get(h) ?? h);
    const size = sizeOf(shape);
    const floor = floorOf(id) ?? hosts.reduce<JoineryFloor | null>((f, h) => f ?? floorOf(h), null);
    const mark = fact.systems.map((s) => plain(s) || ' ').join(' + ');
    const stuff = fact.materials.map(plain).filter(Boolean).join(' + ');
    const base = { id, mark, floor, group: kind };
    if (kind === 'fitting' || kind === 'device') {
      const mates = [...(met.get(id) ?? [])];
      const own = faced.get(id) ?? [];
      const sizes = unlike([...mates.flatMap((m) => sizeOf(by.get(m)?.shape) ?? []), ...own]);
      const mouths = met.has(id) ? mouthsIn(fact) : 0;
      const called = kind === 'fitting' && pre ? '' : plain(type);
      const svc: ServiceTag = { cls, pre, type: called, sizes, ...(!sizes.length && said.nominal ? { nominal: said.nominal } : {}) };
      const tag = [cls, pre, called, sizes.map(sizeKey).join('/') || (said.nominal?.map(tenth).join('x') ?? '')].join(' ');
      return { ...base, stuff, svc, tag, amounts: { count: 1 }, miss: [], ...(mates.length + own.length < mouths ? { blind: true as const } : {}) };
    }
    const named = stuff ? { stuff } : type ? { stuff: plain(type) } : { stuff: '재료 모름', word: true as const };
    const nominal = nominalOf(fact, size);
    const on = kind === 'cover' ? unlike(hosts.flatMap((h) => sizeOf(by.get(h)?.shape) ?? [])) : [];
    // 속이 찬 보온: 덮은 관과의 차의 반
    const gap = size && on.length === 1 && size.form === on[0]!.form ? [(size.w - on[0]!.w) / 2, (size.h - on[0]!.h) / 2] : [];
    const thick = kind !== 'cover' ? undefined : (shape?.wall ?? (gap.length && gap[0]! > 0 && Math.abs(gap[0]! - gap[1]!) <= NEAR ? gap[0]! : null));
    const least = shape?.varies && { form: shape.form ?? ('' as const), w: shape.varies[0], h: shape.varies[1] };
    // 종류는 플렉시블과 트레이처럼 다른 물건일 때만 가른다
    const other = kind === 'carrier' || pre === 'FLEXIBLESEGMENT' ? pre : '';
    const svc: ServiceTag = { cls, pre: other, type: '', sizes: size ? [size] : [], ...(least ? { least } : {}), ...(nominal ? { nominal } : {}), ...(thick === undefined ? {} : { thick, on }) };
    const tag = [other, ...(thick === undefined ? [] : [thick === null ? '?' : tenth(thick), on.map(sizeKey).join('/')]), size ? sizeKey(size) : '', least ? `> ${sizeKey(least)}` : ''].filter((s) => s !== '');
    const called = nominal ? [...tag, `(${nominal.map(tenth).join('x')})`] : tag;
    if (size) bare.set(id, { tag: tag.join(' '), told: !!said.nominal });
    const long = shape?.long;
    const broad = kind !== 'cable';
    const area = long !== undefined && broad && shape?.rim !== undefined && !least ? shape.rim * long : undefined;
    const skin = broad && shape?.form !== 'open' && area === undefined;
    const off = (a: number | undefined, b: number | undefined, share: number, floor_: number): boolean => a !== undefined && b !== undefined && Math.abs(a - b) > Math.max(floor_, share * b);
    const odd = off(said.long, long, 0.01, NEAR) || off(said.area, area, 0.01, 1e-3) || (size?.form === 'round' && off(said.outer, size.w, 0, NEAR)) || (kind === 'duct' && !!nominal && !!size);
    return { ...base, ...named, svc, tag: called.join(' '), amounts: { ...(long === undefined ? {} : { length: long }), ...(area === undefined ? {} : { area }) }, miss: [...(long === undefined ? (['length'] as const) : []), ...(skin ? (['area'] as const) : [])], ...((why) => (why ? { why } : {}))(shape?.why ?? (least && broad ? '단면이 길이를 따라 달라짐' : '')), ...(said.long ? { told: said.long } : {}), ...(odd ? { odd: true as const } : {}) };
  });
  return joined(parts, bare);
}

/** 설비마다 적힌 것과 잰 것(120차에 나눔 — 배수관의 물매가 함께 쓴다). list는 같은 자리에 두 번 적은 것을 뺀 것이고, gone은 뺀 것과 대신 세는 것이다 */
export interface ServicesRead {
  list: One[];
  shapes: ReadonlyMap<ExpressId, CutElement>;
  gone: ReadonlyMap<ExpressId, ExpressId>;
  area: ServiceList['areaUnit'];
  mute: readonly string[];
}
/** 모든 설비를 읽는다. 다른 종류표처럼 숨기기 · 격리와 상관없다. 그만두었거나 처음 연 파일의 해석이 멈췄으면 null */
export async function servicesRead(host: CutHost, stopped: () => boolean): Promise<ServicesRead | null> {
  const { client, tree, builder } = host;
  const over = host.over?.names.length ? host.over : undefined;
  const watch = { stopped };
  const [own, more] = await Promise.all([client.services(watch).catch(() => null), over ? over.services(watch) : []]);
  if (!own || stopped()) return null;
  const all = ([own, ...more] as (ServiceList | null)[]).flatMap((l, file) => (l?.services ?? []).map(({ shape, ...fact }): One => ({ id: drawnId(file, fact.id), file, fact, shape })));
  // 제 형상이 없이 부품으로 이룬 것까지
  const of = new Map<ExpressId, ExpressId>();
  for (const { id } of all) {
    const n = fileOf(id) ? -1 : tree.nodeOf(id);
    for (const p of fileOf(id) ? over!.partsOf(id) : n >= 0 ? tree.subtreeIds(n) : [id]) of.set(p, id);
  }
  const scene = over ? over.scene(builder) : builder;
  const shapes = new Map<ExpressId, CutElement>();
  for (const e of planElements(scene.products, scene.meshes, (id) => of.has(id), () => '')) {
    const id = of.get(e.id)!;
    const was = shapes.get(id);
    if (!e.bbox) continue;
    shapes.set(id, was ? { ...was, meshes: [...was.meshes, ...e.meshes], bbox: Array.from(e.bbox, (v, k) => (k < 3 ? Math.min : Math.max)(v, was.bbox![k]!)) } : { ...e, id });
  }
  const run = pacer(() => !stopped());
  const sure = await run(settled(all, shapes));
  if (!sure) return null;
  const gone = twinsIn(sure, shapes);
  if (stopped()) return null;
  return { list: snapped(sure.filter((o) => !gone.has(o.id))), shapes, gone, area: own.areaUnit, mute: over ? over.names.filter((_, i) => !more[i]) : [] };
}
/** 품목마다의 몫으로 */
export async function servicesFound(host: CutHost, stopped: () => boolean): Promise<ServicesFound | null> {
  const read = await servicesRead(host, stopped);
  if (!read) return null;
  const { list, shapes, gone, area, mute } = read;
  const over = host.over?.names.length ? host.over : undefined;
  const run = pacer(() => !stopped());
  const met = await run(touching(list, shapes, gone));
  const faced = met && (await run(mouthed(list, shapes, met)));
  if (!met || !faced || stopped()) return null;
  const parts = partsOf(list, met, faced, gone, floorsBy(host, over));
  const floors = new Map(parts.flatMap((p) => (p.floor ? [[p.floor.key, p.floor] as const] : [])));
  const ported = list.filter((o) => o.fact.ports);
  return {
    parts,
    floors: [...floors.values()].sort((a, b) => (a.house ?? '').localeCompare(b.house ?? '') || a.z - b.z),
    density: new Map(),
    given: [],
    area,
    volume: { symbol: 'm³', toSI: 1 },
    twins: gone.size,
    short: list.filter((o) => o.shape?.short).length,
    guessed: list.filter((o) => o.shape?.guess).length,
    faced: [...faced.values()].reduce((n, l) => n + l.length, 0),
    ported: ported.length,
    lone: ported.filter((o) => !o.fact.ports![1]).length,
    mute,
  };
}
