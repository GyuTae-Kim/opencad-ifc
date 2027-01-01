/**
 * 덕트의 바람 빠르기와 압력(124차)에 쓸 덕트와 이음과 끝을 모아 하나의 그물로 잇는다(순수 — DOM 없음). 적힌 것과 잰 단면은 설비 물량표(servicejobs.ts)가 읽은 것을, 이음쇠에 닿은 덕트의 끝은 거기의 touching을, 이음쇠의 입구는 mouthgauge.ts를 그대로 쓴다. 셈은 flowgauge.ts, 넣은 값은 flowbook.ts, 표와 그림은 flowsheet.ts.
 * 배수관(draingauge.ts)의 잇기를 쓰지 않는 까닭: 거기서는 맞댄 이음쇠를 하나로 묶어 끝들만 잇는다. 여기서는 바람이 어느 이음쇠를 어느 쪽으로 지나는지와, 덕트의 옆구리에 붙은 데의 앞뒤를 갈라야 한다
 *
 * - 넣는 것: 덕트(IfcDuctSegment, 갈래를 모르는 IfcFlowSegment는 덕트의 이음쇠나 끝에 포트로 이어졌을 때만)와 거기 이어진 이음쇠 · 댐퍼 · 끝 기기 · 장비. 배관과 전선과 그 이음쇠, 감지기와 제어기는 넣지 않는다
 * - 이음: 포트로 이어진 것이 먼저다. 포트가 다 이어진 부재에는 형상으로 더 잇지 않는다. 나머지는 형상으로 본다: 이음쇠나 기기의 면에서 20 mm 안에 있는 덕트의 끝, 20 mm 안에서 만난 두 덕트의 끝, 다른 덕트의 옆구리에 닿거나 든 덕트의 끝, 5 mm 안에서 닿은 두 이음쇠, 덕트의 옆구리에 닿은 이음쇠와 끝 기기.
 *   적힌 계통이 서로 다르면 형상으로 잇지 않는다: 급기와 배기의 덕트는 흔히 맞닿아 지난다
 * - 덕트의 단면은 속이 비었으면 안쪽이고, 속이 찬 것은 그려진 크기다. 보온은 따로 그린 요소라 들지 않는다. 굽은 덕트의 길이는 굽은 선을 따라 잰 것이다
 * - 끝: IfcAirTerminal과, 이어진 데가 하나뿐인 기기와 이음쇠, 이어지지 않은 덕트의 끝과 이음쇠의 입구(포트의 수, 없으면 엘보와 리듀서 둘 · 티 셋보다 이어진 데가 적은 것). 뒤의 둘은 「열린 끝」이다: 막은 것인지 끊어 그린 것인지 알 수 없어 풍량을 모르는 끝으로 둔다
 * - 풍량: 파일(끝의 Pset_AirTerminalOccurrence의 AirFlowRate, 없으면 포트의 Pset_DistributionPortTypeDuct의 VolumetricFlowRate)이 먼저고, 없으면 넣은 줄이다. 단위가 적히지 않은 값은 쓰지 않고 그렇다고 한다
 * - 뿌리: IfcFan · IfcUnitaryEquipment · IfcAirToAirHeatRecovery는 켜 두고, 사용자가 켜고 끈다. 열린 끝이 있는 덕트도 뿌리로 고를 수 있다(공조기를 그리지 않은 파일)
 * - 일의 양: 설비를 읽는 일과, 이음쇠와 기기마다 그 곁의 덕트의 수 × 그 삼각형의 수. 포트로 이어지지 않은 끝과 이음쇠는 덕트 모두의 상자와 한 번씩 견준다(끝의 수 × 덕트의 수)
 */
import type { ExpressId, ServiceFact } from '../contracts';
import { namedIn } from './checkbook';
import { floorsBy, type CutHost } from './cutjobs';
import { soup } from './ductgauge';
import { pacer } from './dxf';
import { type FlowKind, type FlowRow, type FlowSet, ATM, rowFor } from './flowbook';
import { type AirSize, airOf, areaIn, type FlowEdge, type FlowNet, type FlowNode, type FlowsSolved, gaugeFlows, type V3 } from './flowgauge';
import { growFlows, type Grown } from './flowgrow';
import type { JoineryFloor } from './joinery';
import { mouthsOf, type Mouth } from './mouthgauge';
import { shadowOf } from './areajobs';
import type { Segs } from './planarea';
import { type CutElement, drawnId, fileOf, ownId, planElements, type Paced } from './plancut';
import { type One, type ServicesRead, servicesRead, touching, within } from './servicejobs';
import type { TreeModel } from './tree';

/** 끝이 벌어져도 닿은 것으로 보는 거리, 맞닿은 것으로 보는 거리, 한자리로 보는 거리(m) */
const JOIN = 0.02;
const TOUCH = 5e-3;
const SPOT = 1e-3;
/** 끊긴 끝의 앞에서 이만큼 안에 다른 것이 있으면 알린다 */
const NEARBY = 0.3;
const FANS = /^Ifc(Fan|UnitaryEquipment|AirToAirHeatRecovery)$/;
/** 바람이 지나지 않는 것 */
const DRY = /^Ifc(Pipe|Cable|Pump|Valve|Sanitary|WasteTerminal|StackTerminal|FireSuppression|Tank|Interceptor|Electric|Light|Lamp|Outlet|Junction|Protective|Switching|Motor|Transformer|Communication|AudioVisual|Solar|Sensor|Actuator|Alarm|Controller|UnitaryControl|FlowInstrument|DistributionControl|DistributionChamber|LiquidTerminal|Conveyor|MobileTele|Signal|SpaceHeater|Medical)/;

/** 그물에 드는 부재 하나 */
export interface FlowPart {
  id: ExpressId;
  cls: string;
  name: string;
  /** 갈래의 말(줄의 「무엇」과 맞춰 본다)과 이름 · 형식 · 계통의 글 */
  kinds: FlowKind[];
  words: string;
  /** 형식의 이름이나 종류 */
  type: string;
  system: string;
  floor: JoineryFloor | null;
  /** 송풍기의 포트에 적힌 쪽: 내보내는(out) 덕트와 빨아들이는(in) 덕트 */
  outs?: { way: 'in' | 'out'; to: ExpressId[] }[];
  /** 덕트면 단면과 길이. 굽은 것은 두 끝이 없다 */
  run?: { size: AirSize | null; /** 겉의 폭과 높이 */ outer: readonly [number, number]; long: number | null; ends?: readonly [V3, V3]; bent?: true; /** 파일에 적힌 호칭이 잰 것과 다르다 */ apart?: true };
  /** 가운데 */
  at: V3;
  air?: NonNullable<ServiceFact['air']>;
}
/** 두 부재의 이음: 덕트면 축을 따라 선 자리(m). side면 옆구리다 */
interface Tie {
  a: number;
  b: number;
  s?: number | undefined;
  t?: number | undefined;
  at: V3;
  gap: number;
  by: 'port' | 'shape';
}
/** 이은 자리(그물의 nodes와 같은 차례)가 무엇인지 */
export interface FlowSpot {
  part: number;
  /** 덕트의 어느 끝인지. 이어지지 않은 덕트의 끝이면 open */
  end?: 0 | 1;
  open?: true;
}
export interface FlowSite {
  parts: FlowPart[];
  spots: FlowSpot[];
  nodes: { at: V3; part: number }[];
  edges: FlowEdge[];
  /** 뿌리로 고를 수 있는 것들: 부재와 그 자리, 처음부터 켜는지 */
  roots: { part: number; node: number; on: boolean }[];
  /** 열린 끝의 앞에 있는 다른 부재와 거리 */
  loose: { node: number; part: number; gap: number }[];
  /** 형상으로 이은 수와 포트로 이은 수 */
  known: { port: number; shape: number };
  systems: { name: string; count: number; long: number }[];
  floors: readonly JoineryFloor[];
  walls(floor: JoineryFloor | null): Segs[];
  shape(id: ExpressId): CutElement | undefined;
  files: readonly string[];
}
export interface FlowsFound {
  site: FlowSite;
  set: FlowSet;
  picked: ReadonlyMap<ExpressId, boolean>;
  net: FlowNet;
  solved: FlowsSolved;
  /** 끝마다 풍량이 어디서 왔는지(net.nodes의 차례) */
  from: ReadonlyMap<number, 'file' | 'port' | 'given' | 'bare' | 'none'>;
  air: { rho: number; mu: number } | null;
  /** 빼는 말로 뺀 부재의 수 */
  skipped: number;
  /** 넣은 줄 가운데 아무 데도 맞지 않은 것 */
  idle: { table: 'ends' | 'coef' | 'drop' | 'rough'; what: string }[];
  /** 한계를 넘는 덕트를 표의 크기로, 직접 바꾼 덕트(126차)를 넣은 크기로 바꿔 푼 것(125차). 바꿀 것이 없으면 null */
  grown: Grown | null;
}

const far = (a: Readonly<V3>, b: Readonly<V3>): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const sub = (a: Readonly<V3>, b: Readonly<V3>): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Readonly<V3>, b: Readonly<V3>): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: Readonly<V3>): V3 => ((l) => [a[0] / l, a[1] / l, a[2] / l] as V3)(Math.hypot(...a) || 1);
const along = ([p, q]: readonly [V3, V3], s: number): V3 => ((l) => [0, 1, 2].map((k) => p[k]! + ((q[k]! - p[k]!) * s) / l) as V3)(far(p, q) || 1);
const boxFar = (b: ArrayLike<number>, p: Readonly<V3>): number => Math.hypot(...[0, 1, 2].map((k) => Math.max(0, b[k]! - p[k]!, p[k]! - b[k + 3]!)));
const clamp = (v: number): number => Math.max(0, Math.min(1, v));
/** 단면에서 본 볼록한 꼴이 축을 품었는지 */
const holds = (poly: readonly V3[]): boolean => ((l) => l.every((v) => v >= 0) || l.every((v) => v <= 0))(poly.map((p, i) => ((q) => p[1] * q[2] - p[2] * q[1])(poly[(i + 1) % poly.length]!)));
const middle = (b: ArrayLike<number>): V3 => [0, 1, 2].map((k) => (b[k]! + b[k + 3]!) / 2) as V3;

/** 점이 닫힌 그물의 속인지: 아무 축과도 나란하지 않은 쪽으로 그은 줄이 면을 홀수 번 지난다 */
function within3({ P, T }: ReturnType<typeof soup>, p: Readonly<V3>): boolean {
  const d: V3 = [0.5377, 0.2913, 0.7912];
  let odd = false;
  for (let t = 0; t + 2 < T.length; t += 3) {
    const [a, b, c] = [T[t]!, T[t + 1]!, T[t + 2]!].map((i): V3 => [P[i]! - p[0], P[i + 1]! - p[1], P[i + 2]! - p[2]]) as [V3, V3, V3];
    const [u, v] = [sub(b, a), sub(c, a)];
    const h: V3 = [d[1] * v[2] - d[2] * v[1], d[2] * v[0] - d[0] * v[2], d[0] * v[1] - d[1] * v[0]];
    const det = dot(u, h);
    if (Math.abs(det) < 1e-14) continue;
    const r = (0 - dot(a, h)) / det;
    if (r < 0 || r > 1) continue;
    const q: V3 = [a[2] * u[1] - a[1] * u[2], a[0] * u[2] - a[2] * u[0], a[1] * u[0] - a[0] * u[1]];
    const s = dot(d, q) / det;
    if (s >= 0 && r + s <= 1 && dot(v, q) / det > 0) odd = !odd;
  }
  return odd;
}
/** 안쪽 단면. 둥글지도 네모나지도 타원도 아니면 null */
function insideOf({ shape }: One): AirSize | null {
  if (!shape || shape.varies || shape.w === undefined || shape.h === undefined || (shape.form !== 'round' && shape.form !== 'rect' && shape.form !== 'oval')) return null;
  const t = 2 * (shape.wall ?? 0);
  return shape.w > t && shape.h > t ? { form: shape.form, w: shape.w - t, h: shape.h - t } : null;
}
const KIND: Readonly<Record<string, FlowKind>> = { BEND: 'bend', JUNCTION: 'tee', TRANSITION: 'trans', CONNECTOR: 'link' };
const CLASS: readonly (readonly [RegExp, FlowKind])[] = [[/^IfcDamper/, 'damper'], [/^IfcAirTerminalBox/, 'box'], [/^IfcAirTerminal/, 'end'], [/^IfcFilter/, 'filter'], [/^Ifc(Coil|CooledBeam|HeatExchanger)/, 'coil'], [/^IfcDuctSilencer/, 'silencer'], [/^Ifc(UnitaryEquipment|AirToAirHeatRecovery)/, 'unit'], [/^IfcFan/, 'fan']];

/** 모은다. 처음 연 파일과 보이는 겹친 파일의 것이고 숨기기 · 격리와 상관없다. 그만두었거나 해석이 멈췄으면 null */
export async function flowSite(host: CutHost, stopped: () => boolean): Promise<FlowSite | null> {
  const read = await servicesRead(host, stopped);
  if (!read || stopped()) return null;
  return pacer(() => !stopped())(fitted(read, host));
}
function* fitted({ list, shapes, gone, mute: files }: ServicesRead, host: CutHost): Paced<FlowSite> {
  const over = host.over?.names.length ? host.over : undefined;
  const floorOf = floorsBy(host, over);
  const trees = [host.tree, ...(over ? over.piercing(host.index.shift).map((f) => f.tree as TreeModel) : [])];
  const nameOf = (id: ExpressId): string => ((t) => ((n) => (n >= 0 ? (t!.t.names[n] ?? '') : ''))(t?.nodeOf(ownId(id)) ?? -1))(trees[fileOf(id)]);
  const mated = new Map(list.map((o) => [o.id, [...new Set((o.fact.mates ?? []).map((m) => drawnId(o.file, m)).map((m) => gone.get(m) ?? m))]]));
  const by = new Map(list.map((o) => [o.id, o]));
  const airy = (o: One): boolean => o.fact.kind === 'duct' || /^Ifc(DuctFitting|Damper|AirTerminal|DuctSilencer|Fan$|UnitaryEquipment|AirToAirHeatRecovery)/.test(o.fact.cls);
  const isRun = (o: One): boolean => o.fact.kind === 'duct' || (o.fact.kind === 'flow' && mated.get(o.id)!.some((m) => ((x) => !!x && airy(x))(by.get(m))));
  const own = list.filter((o) => isRun(o) || (o.fact.kind !== 'flow' && o.fact.kind !== 'pipe' && o.fact.kind !== 'carrier' && o.fact.kind !== 'cable' && o.fact.kind !== 'cover' && !DRY.test(o.fact.cls)));
  yield;
  const measured = (o: One): boolean => isRun(o) && !!o.shape?.ends && !o.shape.guess && !o.shape.bent;
  const parts = own.map((o): FlowPart => {
    const { fact, shape } = o;
    const system = [...fact.systems].sort().join(' + ');
    const name = nameOf(o.id);
    const box = shapes.get(o.id)?.bbox;
    const size = insideOf(o);
    const [n0, n1 = n0] = fact.said.nominal ?? [];
    const near = (a: number, b: number): boolean => Math.abs(a - b) <= SPOT;
    const run = !isRun(o) ? undefined : {
      size, outer: [shape?.w ?? 0, shape?.h ?? 0] as const, long: shape?.long ?? null, ...(measured(o) ? { ends: shape!.ends! } : {}), ...(shape?.bent ? { bent: true as const } : {}),
      ...(size && n0 !== undefined && !(size.form === 'round' ? near(n0, size.w) || near(n0, shape!.w!) : [[size.w, size.h], [shape!.w!, shape!.h!]].some(([w, h]) => (near(n0, w!) && near(n1!, h!)) || (near(n0, h!) && near(n1!, w!)))) ? { apart: true as const } : {}),
    };
    const flex = !!run && (!!shape?.bent || /FLEX/i.test(fact.pre));
    const kinds = [...(flex ? (['flex'] as const) : []), ...(fact.kind === 'fitting' ? (KIND[fact.pre] ? [KIND[fact.pre]!] : []) : CLASS.flatMap(([r, k]) => (r.test(fact.cls) ? [k] : [])).slice(0, 1))];
    return { id: o.id, cls: fact.cls, name, kinds, words: [name, fact.type, fact.pre, system].join(' '), type: fact.type || fact.pre, system, ...(fact.flows && !run ? { outs: fact.flows.map(({ way, to }) => ({ way, to: to.map((m) => drawnId(o.file, m)).map((m) => gone.get(m) ?? m) })) } : {}), floor: floorOf(o.id), ...(run ? { run } : {}), at: run?.ends ? along(run.ends, (shape!.long ?? 0) / 2) : box ? middle(box) : [0, 0, 0], ...(fact.air ? { air: fact.air } : {}) };
  });
  const seat = new Map(parts.map((p, i) => [p.id, i]));
  const outer = own.map((o) => ({ w: o.shape?.w ?? 0, h: o.shape?.h ?? 0, reach: Math.max(o.shape?.w ?? 0, o.shape?.h ?? 0) / 2 }));
  const length = (i: number): number => ((r) => (r?.ends ? far(...(r.ends as [V3, V3])) : (r?.long ?? 0)))(parts[i]!.run);
  const mesh = new Map<ExpressId, ReturnType<typeof soup>>();
  const soupOf = (i: number): ReturnType<typeof soup> => ((id) => mesh.get(id) ?? mesh.set(id, ((e) => (e ? soup(e) : { P: new Float64Array(0), T: [] }))(shapes.get(id))).get(id)!)(parts[i]!.id);
  const boxOf = (i: number): ArrayLike<number> | undefined => shapes.get(parts[i]!.id)?.bbox ?? undefined;

  // ───────── 잇기 ─────────
  const ties: Tie[] = [];
  const tied = new Set<string>();
  const joined = parts.map(() => 0);
  /** 덕트마다 이어진 끝 */
  const used = new Set<string>();
  /** 포트가 다 이어진 부재: 형상으로 더 잇지 않는다 */
  const full = own.map((o) => !!o.fact.ports && o.fact.ports[1] >= o.fact.ports[0] && o.fact.ports[0] > 0);
  const strange = (i: number, j: number): boolean => ((a, b) => a.length > 0 && b.length > 0 && !a.some((s) => b.includes(s)))(own[i]!.fact.systems, own[j]!.fact.systems);
  const tie = (a: number, b: number, more: Omit<Tie, 'a' | 'b'>): void => {
    const key = a < b ? `${a} ${b}` : `${b} ${a}`;
    if (tied.has(key)) return;
    tied.add(key);
    ties.push({ a, b, ...more });
    joined[a]!++;
    joined[b]!++;
    for (const [i, s] of [[a, more.s], [b, more.t]] as const) if (parts[i]!.run?.ends && s !== undefined) (s <= SPOT && used.add(`${i} 0`), s >= length(i) - SPOT && used.add(`${i} 1`));
  };
  const foot = (i: number, p: Readonly<V3>): number => ((e) => dot(sub(p, e[0]), unit(sub(e[1], e[0]))))(parts[i]!.run!.ends!);
  /** 곧은 덕트의 단면에서 본 자리: 옆으로와 위로 */
  const across = (i: number, p: Readonly<V3>): [number, number] => {
    const [a, b] = parts[i]!.run!.ends!;
    const z = unit(sub(b, a));
    const x: V3 = Math.hypot(z[0], z[1]) < 1e-6 ? [1, 0, 0] : unit([-z[1], z[0], 0]);
    const y: V3 = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
    const d = sub(p, a);
    return [dot(d, x), dot(d, y)];
  };
  /** 덕트의 겉에서 slack까지의 속에 있는지(곧게 선 네모는 돌아간 쪽을 모르니 넓은 쪽으로 본다) */
  const inside = (i: number, p: Readonly<V3>, slack: number): boolean => {
    const { w, h } = outer[i]!;
    const [u, v] = across(i, p);
    if (own[i]!.shape?.form === 'round') return Math.hypot(u, v) <= w / 2 + slack;
    const [a, b] = parts[i]!.run!.ends!;
    const up = Math.hypot(b[0] - a[0], b[1] - a[1]) < 1e-6 * (Math.abs(b[2] - a[2]) + 1);
    return Math.abs(u) <= (up ? Math.max(w, h) : w) / 2 + slack && Math.abs(v) <= (up ? Math.max(w, h) : h) / 2 + slack;
  };
  /** 부재의 면 가운데 덕트의 겉에서 slack까지의 속에 든 데(축을 따라 잰 처음과 끝). round는 그것이 축을 두르거나 가로막는지다: 나란히 붙은 것의 면은 한쪽 가에만 든다. 덕트보다 넓은 기기는 귀가 모두 덕트의 밖에 있어, 귀가 아니라 면을 덕트의 단면으로 잘라 본다 */
  const overlap = (i: number, j: number, slack: number, from = 0, to = length(i)): { lo: number; hi: number; round: boolean } | null => {
    const { P, T } = soupOf(j);
    const { w, h } = outer[i]!;
    const [a, b] = parts[i]!.run!.ends!;
    const up = Math.hypot(b[0] - a[0], b[1] - a[1]) < 1e-6 * (Math.abs(b[2] - a[2]) + 1);
    const pipe = own[i]!.shape?.form === 'round';
    const [du, dv] = [(up && !pipe ? Math.max(w, h) : w) / 2 + slack, (up && !pipe ? Math.max(w, h) : h) / 2 + slack];
    let [lo, hi, u0, u1, v0, v1] = [Infinity, -Infinity, Infinity, -Infinity, Infinity, -Infinity];
    for (let t = 0; t + 2 < T.length; t += 3) {
      let poly = [T[t]!, T[t + 1]!, T[t + 2]!].map((k): V3 => ((q: V3) => [foot(i, q), ...across(i, q)] as V3)([P[k]!, P[k + 1]!, P[k + 2]!]));
      for (const [c, sign, most] of [[1, 1, du], [1, -1, du], [2, 1, dv], [2, -1, dv], [0, 1, to], [0, -1, 0 - from]] as const) {
        poly = poly.flatMap((p, n) => {
          const q = poly[(n + 1) % poly.length]!;
          const [x, y] = [sign * p[c]! - most, sign * q[c]! - most];
          return [...(x <= 0 ? [p] : []), ...(x < 0 !== y < 0 && x !== y ? [[0, 1, 2].map((k) => p[k]! + ((q[k]! - p[k]!) * x) / (x - y)) as V3] : [])];
        });
        if (!poly.length) break;
      }
      // 둥근 덕트는 네모의 귀가 아니라 원 안에 든 것만
      if (!poly.length || (pipe && !poly.some((p, n) => ((q) => ((d: [number, number]) => Math.hypot(p[1] + d[0] * clamp(0 - (p[1] * d[0] + p[2] * d[1]) / (d[0] ** 2 + d[1] ** 2 || 1)), p[2] + d[1] * clamp(0 - (p[1] * d[0] + p[2] * d[1]) / (d[0] ** 2 + d[1] ** 2 || 1))) <= du)([q[1] - p[1], q[2] - p[2]]))(poly[(n + 1) % poly.length]!)) && !holds(poly))) continue;
      for (const p of poly) [lo, hi, u0, u1, v0, v1] = [Math.min(lo, p[0]), Math.max(hi, p[0]), Math.min(u0, p[1]), Math.max(u1, p[1]), Math.min(v0, p[2]), Math.max(v1, p[2])];
    }
    return hi >= lo ? { lo, hi, round: u0 <= 0 && u1 >= 0 && v0 <= 0 && v1 >= 0 } : null;
  };
  /** 덕트의 끝의 바로 앞뒤에 이것의 면이 그 단면으로 들어오는지, 또는 끝이 이것의 속에 있는지. 넓은 기기의 곁에서 시작하는 덕트를 그 기기에 이어졌다고 보지 않는다 */
  const faces = (i: number, k: 0 | 1, j: number): boolean => ((s) => !!overlap(i, j, JOIN, s - JOIN, s + JOIN)?.round || within3(soupOf(j), parts[i]!.run!.ends![k]))(k ? length(i) : 0);
  /** 덕트의 어느 자리에 이것이 붙었는지. 끝의 바깥쪽에 있으면 그 끝이고, 아니면 닿은 점들의 가운데다 */
  const seatOn = (i: number, j: number): { s: number; at: V3; gap: number } | null => {
    const run = parts[i]!.run!;
    if (!run.ends) return null;
    const long = length(i);
    const [a, b] = run.ends;
    const mate = parts[j]!.run?.ends;
    const reach = outer[i]!.reach;
    const spots: V3[] = mate ? [mate[0], mate[1]] : ((P) => Array.from({ length: P.length / 3 }, (_, k): V3 => [P[k * 3]!, P[k * 3 + 1]!, P[k * 3 + 2]!]))(soupOf(j).P);
    const box = mate ? undefined : boxOf(j);
    const ends = [a, b].map((e, k) => {
      const way = unit(sub(e, k ? a : b));
      const gap = mate ? Math.min(far(e, mate[0]), far(e, mate[1])) : box ? boxFar(box, e) : Infinity;
      const ahead = dot(sub(mate ? (far(e, mate[0]) < far(e, mate[1]) ? mate[1] : mate[0]) : parts[j]!.at, e), way);
      return { s: k ? long : 0, at: e, gap, ahead };
    }).filter((x) => x.gap <= JOIN + (mate ? reach + outer[j]!.reach : 0) && x.ahead > 0 - (mate ? reach + outer[j]!.reach : 0) * 0.5).sort((x, y) => x.gap - y.gap || y.ahead - x.ahead);
    // 다른 덕트의 끝이 이 덕트의 옆구리에 있으면 옆구리다
    const near = spots.filter((p) => inside(i, p, JOIN) && ((s) => s > SPOT && s < long - SPOT)(foot(i, p)));
    if (ends[0] && !(mate && near.length && ends[0].gap > JOIN)) return ends[0];
    if (!near.length) return ends[0] ?? null;
    const s = near.reduce((n, p) => n + foot(i, p), 0) / near.length;
    return { s, at: along(run.ends, s), gap: 0 };
  };
  /** p의 점 가운데 q의 면에 닿았거나 q의 속에 든 것들의 가운데 */
  const hit = (p: number, q: number, slack: number): V3 | null => {
    const [{ P }, box] = [soupOf(p), boxOf(q)];
    if (!box) return null;
    const sum: V3 = [0, 0, 0];
    let n = 0;
    for (let k = 0; k < P.length; k += 3) {
      const at: V3 = [P[k]!, P[k + 1]!, P[k + 2]!];
      if (boxFar(box, at) <= slack && (within(soupOf(q), at, slack) || within3(soupOf(q), at))) (n++, sum.forEach((_, c) => (sum[c]! += at[c]!)));
    }
    return n ? (sum.map((v) => v / n) as V3) : null;
  };
  /** 두 이음쇠가 만난 데: 닿은 점들의 가운데, 없으면 두 상자가 겹치거나 마주 본 데의 가운데 */
  const meet = (i: number, j: number): V3 | undefined => hit(i, j, JOIN) ?? hit(j, i, JOIN) ?? ((a, b) => (a && b ? ([0, 1, 2].map((k) => (Math.max(a[k]!, b[k]!) + Math.min(a[k + 3]!, b[k + 3]!)) / 2) as V3) : undefined))(boxOf(i), boxOf(j));
  const between = (i: number, j: number, by: Tie['by']): Omit<Tie, 'a' | 'b'> => {
    const [p, q] = [parts[i]!.run ? seatOn(i, j) : null, parts[j]!.run ? seatOn(j, i) : null];
    // 포트로 이어졌다는데 형상으로는 어디인지 모르면 가까운 끝이다
    const nearest = (k: number, at: Readonly<V3>): { s: number; at: V3; gap: number } | null => ((e) => (e ? (far(e[0], at) <= far(e[1], at) ? { s: 0, at: e[0], gap: far(e[0], at) } : { s: length(k), at: e[1], gap: far(e[1], at) }) : null))(parts[k]!.run?.ends);
    const a = p ?? nearest(i, q?.at ?? parts[j]!.at);
    const b = q ?? nearest(j, a?.at ?? parts[i]!.at);
    return { s: a?.s, t: b?.s, at: a?.at ?? b?.at ?? meet(i, j) ?? parts[i]!.at, gap: Math.min(a?.gap ?? Infinity, b?.gap ?? Infinity), by };
  };
  own.forEach((o, i) => mated.get(o.id)!.forEach((m) => ((j) => j !== undefined && j !== i && !tied.has(`${Math.min(i, j)} ${Math.max(i, j)}`) && tie(Math.min(i, j), Math.max(i, j), between(Math.min(i, j), Math.max(i, j), 'port')))(seat.get(m))));
  yield;

  // 덕트의 끝에 닿은 이음쇠와 기기
  const isJoint = (o: One): boolean => !measured(o);
  const met = yield* touching(own, shapes, gone, { slack: JOIN, joins: isJoint });
  for (const [j, o] of own.entries()) {
    if (measured(o) || full[j]) continue;
    for (const m of met.get(o.id) ?? []) {
      const i = seat.get(m);
      if (i === undefined || !parts[i]!.run?.ends || full[i] || strange(i, j)) continue;
      const got = seatOn(i, j);
      if (!got || (got.s <= SPOT && used.has(`${i} 0`)) || (got.s >= length(i) - SPOT && used.has(`${i} 1`)) || !faces(i, got.s <= SPOT ? 0 : 1, j)) continue;
      tie(i, j, { s: got.s, t: undefined, at: got.at, gap: got.gap, by: 'shape' });
    }
  }
  yield;
  // 아직 이어지지 않은 덕트의 끝끼리, 그리고 다른 덕트의 옆구리에 닿은 끝
  const straight = parts.flatMap((p, i) => (p.run?.ends ? [i] : []));
  const boxes = new Map(straight.map((i) => [i, ((b) => b && Array.from(b, (v, k) => v + (k < 3 ? -JOIN : JOIN)))(boxOf(i))] as const));
  const free = straight.filter((i) => !full[i]).flatMap((i) => ([0, 1] as const).filter((k) => !used.has(`${i} ${k}`)).map((k) => ({ i, k })));
  for (const [n, { i, k }] of free.entries()) {
    if (n % 32 === 0) yield;
    if (used.has(`${i} ${k}`)) continue;
    const e = parts[i]!.run!.ends![k];
    const best = free.filter((o) => o.i !== i && !used.has(`${o.i} ${o.k}`) && !strange(i, o.i)).map((o) => ({ ...o, d: far(e, parts[o.i]!.run!.ends![o.k]) })).filter((o) => o.d <= JOIN).sort((x, y) => x.d - y.d)[0];
    if (best) {
      tie(i, best.i, { s: k ? length(i) : 0, t: best.k ? length(best.i) : 0, at: e, gap: best.d, by: 'shape' });
      continue;
    }
    const way = unit(sub(parts[i]!.run!.ends![1], parts[i]!.run!.ends![0]));
    const host_ = straight.find((j) => j !== i && !full[j] && !strange(i, j) && ((b) => !!b && boxFar(b, e) === 0)(boxes.get(j)) && inside(j, e, JOIN) && ((s) => s > SPOT && s < length(j) - SPOT)(foot(j, e)) && Math.abs(dot(way, unit(sub(parts[j]!.run!.ends![1], parts[j]!.run!.ends![0])))) < 0.95);
    if (host_ !== undefined) tie(i, host_, { s: k ? length(i) : 0, t: foot(host_, e), at: e, gap: 0, by: 'shape' });
  }
  // 서로 닿은 이음쇠와 기기
  /** 이음쇠의 입구의 수(모르면 0) */
  const mouths = (i: number): number => ((f) => (f.kind === 'fitting' ? (f.ports?.[0] ?? ({ BEND: 2, TRANSITION: 2, JUNCTION: 3 } as Record<string, number>)[f.pre] ?? 0) : 0))(own[i]!.fact);
  /** 형상으로 더 이을 수 있는 수. 굽은 덕트와 엘보와 리듀서와 지나는 기기는 둘까지, 끝 기기는 하나다: 나란히 맞닿은 디퓨저나 댐퍼를 이었다고 보면 고리가 생긴다 */
  const most = (i: number): number => ((p, f) => (p.run ? 2 : f.kind === 'fitting' ? mouths(i) || Infinity : (f.ports?.[0] ?? (p.kinds.includes('end') ? 1 : p.kinds.includes('unit') || !p.kinds.length ? Infinity : 2))))(parts[i]!, own[i]!.fact);
  const spare = (i: number): boolean => !full[i] && joined[i]! < most(i);
  /** 포트가 적히지 않은 티는 입구가 셋이 넘을 수 있다(열십자): 세어 막으면 그 너머의 끝이 말없이 빠진다. 넷째부터는 두 입구가 마주 맞댔고, 그 크기가 이미 이어진 덕트의 것일 때만이다: 나란히 붙은 두 티의 옆면도 마주 맞닿은 네모다 */
  const cross = (i: number): boolean => !own[i]!.fact.ports && own[i]!.fact.pre === 'JUNCTION';
  const faced = new Map<number, Mouth[]>();
  const mouthsAt = (i: number): Mouth[] => faced.get(i) ?? faced.set(i, ((e) => (e ? mouthsOf(e) : []))(shapes.get(parts[i]!.id))).get(i)!;
  const abut = (p: Mouth, q: Mouth): boolean => dot(p.n, q.n) < -0.99 && far(p.at, q.at) <= JOIN;
  const alike = (p: Mouth['size'], form: string, w: number, h: number): boolean => form === p.form && [[w, h], [h, w]].some(([a, b]) => Math.abs(a! - p.w) <= SPOT && Math.abs(b! - p.h) <= SPOT);
  const facing = (i: number, j: number): boolean => {
    // 이미 이어진 것: 덕트는 그 겉의 크기, 맞댄 이음쇠는 거기 맞댄 입구의 크기
    const near = ties.flatMap((t) => (t.a === i || t.a === j ? [[t.a, t.b]] : t.b === i || t.b === j ? [[t.b, t.a]] : []));
    const sizes = near.flatMap(([m, k]): Mouth['size'][] => (parts[k!]!.run ? [{ form: own[k!]!.shape?.form, ...outer[k!]! } as Mouth['size']] : mouthsAt(m!).filter((p) => mouthsAt(k!).some((q) => abut(p, q))).map((p) => p.size)));
    // 둥근 면은 입구뿐이다. 네모난 면은 몸의 옆면일 수도 있다
    const known = ({ size }: Mouth): boolean => size.form === 'round' || sizes.some((o) => alike(size, o.form, o.w, o.h));
    return mouthsAt(i).some((p) => mouthsAt(j).some((q) => abut(p, q) && (known(p) || known(q))));
  };
  const boxed = parts.flatMap((p, i) => (!p.run?.ends && boxOf(i) ? [{ i, box: boxOf(i)! }] : [])).sort((a, b) => a.box[0]! - b.box[0]!);
  for (const [n, a] of boxed.entries()) {
    yield;
    for (let k = n + 1; k < boxed.length && boxed[k]!.box[0]! <= a.box[3]! + TOUCH; k++) {
      const b = boxed[k]!;
      const extra = [a.i, b.i].filter((i) => !spare(i));
      // 나란히 놓인 두 송풍기는 맞닿아도 이어진 것이 아니다
      if (extra.some((i) => !cross(i)) || (FANS.test(parts[a.i]!.cls) && FANS.test(parts[b.i]!.cls)) || strange(a.i, b.i) || tied.has(`${Math.min(a.i, b.i)} ${Math.max(a.i, b.i)}`) || [1, 2].some((c) => b.box[c]! > a.box[c + 3]! + TOUCH || a.box[c]! > b.box[c + 3]! + TOUCH)) continue;
      if (extra.length && !facing(a.i, b.i)) continue;
      const at = hit(a.i, b.i, TOUCH) ?? hit(b.i, a.i, TOUCH);
      if (at) tie(Math.min(a.i, b.i), Math.max(a.i, b.i), { at, gap: 0, by: 'shape' });
    }
  }
  // 덕트의 옆구리에 닿은 이음쇠와 끝 기기
  for (const { i: j, box } of boxed) {
    // 이음쇠는 덕트 하나에 이어진 뒤에도 다른 덕트의 옆구리에 붙을 수 있다. 기기는 아직 아무 데도 이어지지 않은 것만이다
    if (!spare(j) || (own[j]!.fact.kind === 'device' && joined[j]! > 0) || (own[j]!.fact.kind === 'fitting' && !mouths(j) && joined[j]! > 1)) continue;
    yield;
    const got = straight.filter((i) => !full[i] && !strange(i, j) && !tied.has(`${Math.min(i, j)} ${Math.max(i, j)}`) && ((b) => !!b && [0, 1, 2].every((c) => b[c]! <= box[c + 3]! && b[c + 3]! >= box[c]!))(boxes.get(i))).flatMap((i) => ((o) => (o && o.hi - o.lo > SPOT ? [{ i, n: o.hi - o.lo, s: (o.lo + o.hi) / 2 }] : []))(overlap(i, j, TOUCH))).sort((x, y) => y.n - x.n)[0];
    if (got) tie(Math.min(got.i, j), Math.max(got.i, j), { ...(got.i < j ? { s: got.s } : { t: got.s }), at: along(parts[got.i]!.run!.ends!, got.s), gap: 0, by: 'shape' });
  }

  // ───────── 그물로 ─────────
  const nodes: FlowSite['nodes'] = [];
  const spots: FlowSpot[] = [];
  const edges: FlowEdge[] = [];
  const put = (at: V3, spot: FlowSpot): number => (spots.push(spot), nodes.push({ at, part: spot.part }) - 1);
  const hub = parts.map((p, i) => (p.run ? -1 : put(p.at, { part: i })));
  // 두 끝을 모르는 덕트(굽은 것): 이어진 차례로 처음과 끝에 둔다
  const turn = parts.map(() => 0);
  for (const t of ties) for (const k of ['a', 'b'] as const) {
    const run = parts[t[k]]!.run;
    if (run && !run.ends) t[k === 'a' ? 's' : 't'] = turn[t[k]]!++ % 2 ? (run.long ?? 1) : 0;
  }
  const tiesOn = parts.map((): Tie[] => []);
  for (const t of ties) (tiesOn[t.a]!.push(t), tiesOn[t.b]!.push(t));
  /** 덕트마다의 자리들(축을 따라) */
  const seats = new Map<number, { s: number; node: number }[]>();
  parts.forEach((p, i) => {
    if (!p.run) return;
    const long = p.run.ends ? length(i) : (p.run.long ?? 1);
    const at = (s: number): V3 => (p.run!.ends ? along(p.run!.ends, s) : (tiesOn[i]!.find((t) => (t.a === i && t.s === s) || (t.b === i && t.t === s))?.at ?? p.at));
    const list = [0, ...tiesOn[i]!.flatMap((t) => [...(t.a === i ? [t.s!] : []), ...(t.b === i ? [t.t!] : [])]).map((s) => (s <= JOIN ? 0 : s >= long - JOIN ? long : s)), long].sort((a, b) => a - b).filter((s, k, l) => !k || s - l[k - 1]! > SPOT);
    const made = list.map((s, k) => ({ s, node: put(at(s), { part: i, ...(k === 0 ? { end: 0 as const } : k === list.length - 1 ? { end: 1 as const } : {}) }) }));
    seats.set(i, made);
    const way = p.run.ends ? unit(sub(p.run.ends[1], p.run.ends[0])) : null;
    made.forEach((m, k) => k && edges.push({ a: made[k - 1]!.node, b: m.node, long: p.run!.ends ? m.s - made[k - 1]!.s : (p.run!.long ?? 0), run: i, size: p.run!.long === null ? null : p.run!.size, ways: way ? [way, [0 - way[0], 0 - way[1], 0 - way[2]]] : [null, null] }));
  });
  const nodeOn = (i: number, s: number | undefined): number => (parts[i]!.run ? seats.get(i)!.reduce((m, x) => (Math.abs(x.s - (s ?? 0)) < Math.abs(m.s - (s ?? 0)) ? x : m)).node : hub[i]!);
  const next = parts.map((): number[] => []);
  for (const t of ties) (next[t.a]!.push(t.b), next[t.b]!.push(t.a));
  /** 두 이음쇠에서 이음쇠를 따라 여섯 걸음 안에 이어진 덕트들(가까운 것부터) */
  const around = (...from: number[]): number[] => {
    const seen = new Set(from);
    const out: number[] = [];
    let ring = from;
    for (let n = 0; n < 6 && ring.length; n++) {
      const more = [...new Set(ring.flatMap((i) => next[i]!))].filter((i) => !seen.has(i));
      for (const i of more) (seen.add(i), parts[i]!.run && out.push(i));
      ring = more.filter((i) => !parts[i]!.run);
    }
    return out;
  };
  /** 이음쇠에서 이 이음 쪽으로 나가는 방향: 곧은 덕트의 축, 아니면 닿은 데에 가장 가까운 입구의 법선, 그것도 없으면 가운데에서 그 자리로 */
  const wayTo = (i: number, j: number, t: Tie): V3 | null => {
    const run = parts[j]!.run;
    const s = t.a === j ? t.s : t.t;
    if (run?.ends && s !== undefined && (s <= JOIN || s >= length(j) - JOIN)) return ((w) => (s <= JOIN ? w : ([0 - w[0], 0 - w[1], 0 - w[2]] as V3)))(unit(sub(run.ends[1], run.ends[0])));
    if (parts[i]!.run) return null;
    const near = mouthsAt(i).map((m) => ({ m, d: far(m.at, t.at) })).sort((x, y) => x.d - y.d)[0];
    return near && near.d < 0.1 + Math.max(near.m.size.w, near.m.size.h) / 2 ? near.m.n : far(parts[i]!.at, t.at) > SPOT ? unit(sub(t.at, parts[i]!.at)) : null;
  };
  for (const t of ties) {
    const [a, b] = [nodeOn(t.a, t.s), nodeOn(t.b, t.t)];
    const sideways = (i: number, n: number): boolean => !!parts[i]!.run && spots[n]!.end === undefined;
    const [wa, wb] = [wayTo(t.a, t.b, t), wayTo(t.b, t.a, t)];
    // 이음쇠끼리 맞댄 데의 단면: 지나갈 덕트가 바로 곁에 없을 때만 쓴다. 두 입구 가운데 작은 것이다(공조기의 넓은 면에 붙은 티). 입구를 잰 것은 겉이라, 이음쇠를 따라 여섯 걸음 안에 같은 겉 크기의 덕트가 있으면 그 덕트의 안쪽이다
    const face = parts[t.a]!.run || parts[t.b]!.run ? undefined : [t.a, t.b].flatMap((i) => mouthsAt(i).filter((m) => far(m.at, t.at) < TOUCH + JOIN)).map((m) => m.size).filter((m) => m.form === 'round' || m.form === 'rect' || m.form === 'oval').sort((p, q) => p.w * p.h - q.w * q.h)[0];
    const near = face ? around(t.a, t.b).filter((i) => parts[i]!.run!.ends) : [];
    const twins = !face ? [] : near.filter((i) => ((o, s) => !!parts[i]!.run!.size && s?.form === face.form && [[o.w, o.h], [o.h, o.w]].some(([w, h]) => Math.abs(w! - face.w) <= SPOT && Math.abs(h! - face.h) <= SPOT))(outer[i]!, own[i]!.shape));
    // 그런 덕트가 없으면, 가까운 덕트들의 살이 모두 같을 때 그 살을 뺀다
    const skins = near.map((i) => own[i]!.shape?.wall ?? 0);
    const skin = skins.every((v) => Math.abs(v - skins[0]!) <= SPOT / 2) ? 2 * (skins[0] ?? 0) : 0;
    const size = !face ? null : twins.length ? parts[twins[0]!]!.run!.size : { form: face.form as AirSize['form'], w: face.w - (skin < Math.min(face.w, face.h) ? skin : 0), h: face.h - (skin < Math.min(face.w, face.h) ? skin : 0) };
    const e: FlowEdge = { a, b, long: 0, run: -1, size, ...(twins.length ? { like: twins } : {}), ways: [wa, wb], ...(sideways(t.a, a) || sideways(t.b, b) ? { side: true as const } : {}) };
    // 두 덕트를 바로 맞댔는데 꺾이거나 크기가 다르다
    const [p, q] = [parts[t.a]!.run, parts[t.b]!.run];
    if (p?.ends && q?.ends && !e.side && wa && wb) {
      if (dot(wa, wb) > -0.996) e.turn = { kind: 'bend' };
      else if (p.size && q.size && Math.abs(areaIn(p.size) - areaIn(q.size)) > 0.01 * areaIn(p.size)) e.turn = { kind: 'trans' };
    }
    edges.push(e);
  }
  const edgesOn = nodes.map((): FlowEdge[] => []);
  for (const e of edges) (edgesOn[e.a]!.push(e), edgesOn[e.b]!.push(e));
  const legs = edgesOn.map((l) => l.length);
  spots.forEach((s, n) => legs[n]! < 2 && (parts[s.part]!.run || (own[s.part]!.fact.kind === 'fitting')) && (s.open = true));
  // 입구가 남은 이음쇠. 포트 없이 덕트의 옆구리에 붙은 티는 그 덕트가 두 입구다
  const flank = parts.map(() => 0);
  for (const t of ties) for (const [i, j] of [[t.a, t.b], [t.b, t.a]] as const) if (!own[i]!.fact.ports && parts[j]!.run && spots[nodeOn(j, j === t.a ? t.s : t.t)]!.end === undefined) flank[i]!++;
  parts.forEach((_, i) => own[i]!.fact.kind === 'fitting' && joined[i]! + flank[i]! < mouths(i) && (spots[hub[i]!]!.open = true));
  // 갈래가 적히지 않은 이음쇠의 갈래를 이어진 꼴에서
  parts.forEach((p, i) => {
    if (p.run || own[i]!.fact.kind !== 'fitting' || p.kinds.length) return;
    const mine = edgesOn[hub[i]!]!;
    const ways = mine.map((e) => e.ways![e.a === hub[i] ? 0 : 1]);
    const sizes = mine.flatMap((e) => ((o) => edgesOn[o]!.find((x) => x.run >= 0)?.size ?? [])(e.a === hub[i] ? e.b : e.a));
    p.kinds.push(mine.length > 2 || mine.some((e) => e.side) ? 'tee' : mine.length === 2 && ways[0] && ways[1] && dot(ways[0], ways[1]) > -0.996 ? 'bend' : sizes.length === 2 && Math.abs(areaIn(sizes[0]!) - areaIn(sizes[1]!)) > 0.01 * areaIn(sizes[0]!) ? 'trans' : 'link');
  });
  yield;

  const roots = parts.flatMap((p, i) => (!p.run && FANS.test(p.cls) && legs[hub[i]!]! > 0 ? [{ part: i, node: hub[i]!, on: true }] : []));
  // 부재의 열린 끝이 있는 덕트도 뿌리로 고를 수 있다. 둘 다 열렸으면 높은 쪽이 아니라 적힌 처음 끝이다
  const opened = new Map<number, number>();
  spots.forEach((s, n) => s.open && parts[s.part]!.run && !opened.has(s.part) && opened.set(s.part, n));
  roots.push(...[...opened].map(([part, node]) => ({ part, node, on: false })));
  roots.push(...parts.flatMap((p, i) => (!p.run && !FANS.test(p.cls) && own[i]!.fact.kind === 'device' && !p.kinds.includes('end') && !p.kinds.includes('damper') && legs[hub[i]!]! > 0 ? [{ part: i, node: hub[i]!, on: false }] : [])));
  // 끊긴 듯한 끝: 앞에 다른 것이 가까이 있다
  const loose: FlowSite['loose'] = [];
  for (const [n, s] of spots.entries()) {
    const run = parts[s.part]!.run;
    if (!s.open || !run?.ends) continue;
    const e = nodes[n]!.at;
    const way = unit(sub(e, s.end ? run.ends[0] : run.ends[1]));
    const best = parts.flatMap((p, j) => {
      if (j === s.part || tied.has(`${Math.min(j, s.part)} ${Math.max(j, s.part)}`)) return [];
      const box = boxOf(j);
      if (!box || boxFar(box, e) > NEARBY) return [];
      const gap = p.run?.ends ? Math.min(far(p.run.ends[0], e), far(p.run.ends[1], e)) : boxFar(box, e);
      const to = p.run?.ends ? (far(p.run.ends[0], e) < far(p.run.ends[1], e) ? p.run.ends[0] : p.run.ends[1]) : p.at;
      return gap <= NEARBY && dot(sub(to, e), way) > -JOIN ? [{ part: j, gap }] : [];
    }).sort((x, y) => x.gap - y.gap)[0];
    if (best) loose.push({ node: n, ...best });
  }
  const systems = new Map<string, { name: string; count: number; long: number }>();
  parts.forEach((p, i) => {
    if (!p.run) return;
    const s = systems.get(p.system) ?? { name: p.system, count: 0, long: 0 };
    systems.set(p.system, s);
    s.count++;
    s.long += length(i);
  });
  const kept = new Map<string, Segs[]>();
  const walls = (floor: JoineryFloor | null): Segs[] => {
    const key = floor?.key ?? '';
    const known = kept.get(key);
    if (known) return known;
    const scene = over ? over.scene(host.builder) : host.builder;
    const classOf = (id: ExpressId): string => ((t) => ((n) => (n >= 0 ? t!.className(n) : ''))(t?.nodeOf(ownId(id)) ?? -1))(trees[fileOf(id)]);
    const made = floor ? planElements(scene.products, scene.meshes, (id) => /^Ifc(Wall|Column)/.test(classOf(id)) && floorOf(id)?.key === floor.key, classOf).filter((e) => e.bbox && !e.empty).map(shadowOf) : [];
    kept.set(key, made);
    return made;
  };
  const floors = new Map(parts.flatMap((p) => (p.floor && p.run ? [[p.floor.key, p.floor] as const] : [])));
  return {
    parts, spots, nodes, edges, roots, loose, known: { port: ties.filter((t) => t.by === 'port').length, shape: ties.filter((t) => t.by === 'shape').length },
    systems: [...systems.values()].sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true })),
    floors: [...floors.values()].sort((a, b) => (a.house ?? '').localeCompare(b.house ?? '') || a.z - b.z),
    walls, shape: (id) => shapes.get(id), files,
  };
}
/** 뿌리로 쓰는 것들 */
export const rootsOn = (site: FlowSite, picked: ReadonlyMap<ExpressId, boolean>): FlowSite['roots'][number][] => site.roots.filter((r) => picked.get(site.parts[r.part]!.id) ?? r.on);

/** 넣은 값으로 셈한다 */
export function flowsOf(site: FlowSite, set: FlowSet, picked: ReadonlyMap<ExpressId, boolean>, sizes: ReadonlyMap<ExpressId, AirSize> = new Map()): FlowsFound {
  const { parts, spots } = site;
  const out = parts.map((p) => namedIn(set.skip, p.words));
  const roots = rootsOn(site, picked).filter((r) => !out[r.part]);
  const rooted = new Set(roots.map((r) => r.node));
  const from = new Map<number, 'file' | 'port' | 'given' | 'bare' | 'none'>();
  const hits = new Set<FlowRow>();
  const row = (table: 'ends' | 'coef' | 'drop' | 'rough', kinds: readonly FlowKind[], words: string): FlowRow | undefined => ((r) => (r && hits.add(r), r))(rowFor(set[table], kinds, words));
  const legs = spots.map(() => 0);
  const edges = site.edges.filter((e) => !out[spots[e.a]!.part] && !out[spots[e.b]!.part]).map((e): FlowEdge => {
    legs[e.a]!++;
    legs[e.b]!++;
    if (e.turn) return { ...e, turn: { kind: e.turn.kind, ...((r) => (r ? { row: r } : {}))(row('coef', [e.turn.kind], [parts[spots[e.a]!.part]!.words, parts[spots[e.b]!.part]!.words].join(' '))) } };
    if (e.run < 0) return e;
    const p = parts[e.run]!;
    const rough = row('rough', p.kinds, p.words)?.v;
    return rough === undefined ? e : { ...e, rough };
  });
  const nodes = spots.map((s, n): FlowNode => {
    const p = parts[s.part]!;
    const node: FlowNode = { part: rooted.has(n) ? 'root' : p.run ? 'duct' : p.cls === 'IfcDuctFitting' || p.kinds.some((k) => ['bend', 'tee', 'trans', 'link'].includes(k)) ? 'fitting' : 'device', at: site.nodes[n]!.at, of: s.part, ...(p.run || p.kinds.some((k) => k === 'bend' || k === 'link' || k === 'damper' || k === 'silencer') ? {} : { varies: true as const }), ...(p.kinds.includes('tee') ? { tee: true as const } : {}) };
    if (out[s.part]) return node;
    if (rooted.has(n)) return { ...node, ...((r) => (r ? { drop: r } : {}))(p.run ? undefined : row('drop', p.kinds, p.words)), ...(p.run || /^IfcFan$/.test(p.cls) ? { bare: true as const } : {}) };
    const terminal = p.kinds.includes('end');
    // 뺀 부재에 이어졌던 데도 열린 끝이다
    const leaf = legs[n]! < 2;
    const open = !!s.open || (leaf && node.part !== 'device');
    if (terminal || open || leaf) {
      const { flow, by, bare } = terminal && p.air ? p.air : ({} as Partial<NonNullable<ServiceFact['air']>>);
      const given = flow === undefined ? row('ends', terminal ? p.kinds : open ? ['open'] : p.kinds, terminal || !open ? p.words : '') : undefined;
      node.flow = flow ?? given?.v ?? null;
      from.set(n, flow !== undefined ? (by === 'port' ? 'port' : 'file') : given ? 'given' : bare !== undefined ? 'bare' : 'none');
    }
    if (node.part === 'device') {
      const drop = row('drop', p.kinds, p.words);
      const coef = drop ? undefined : row('coef', p.kinds, p.words);
      return { ...node, ...(drop ? { drop } : {}), ...(coef ? { coef } : {}) };
    }
    // 덕트의 옆구리나 여럿이 만난 자리는 이음쇠가 없어도 티다. 열린 끝의 손실 계수
    const kinds: FlowKind[] = p.run ? (open ? ['open'] : legs[n]! > 2 ? ['tee'] : []) : p.kinds;
    const coef = kinds.length ? row('coef', kinds, p.run ? '' : p.words) : undefined;
    return coef ? { ...node, coef } : node;
  });
  const air = set.temp === undefined ? null : airOf(set.temp, set.press ?? ATM);
  const net: FlowNet = { nodes, edges, roots: roots.map((r) => r.node) };
  const solved = gaugeFlows(net, air, set.side);
  // 어느 뿌리에도 이어지지 않은 끝이 같은 계통에 있으면 그 갈래의 풍량이 다라고 할 수 없다. 계통이 적히지 않았으면 어느 갈래의 것일지 모른다
  const stray = [...new Set(nodes.flatMap((n, i) => (solved.adrift[i] && !out[n.of] && n.flow !== 0 && parts[n.of]!.kinds.includes('end') ? [n.of] : [])))];
  for (const t of solved.nets) {
    const e = edges[t.edge]!;
    const system = parts[spots[e.a === t.root ? e.b : e.a]!.part]!.system;
    const mine = stray.filter((i) => !system || !parts[i]!.system || parts[i]!.system === system).length;
    if (mine) Object.assign(t, { stray: mine, sure: false });
  }
  const grown = growFlows(net, solved, set, air, new Map(parts.flatMap((p, i) => ((s) => (s && p.run ? [[i, s] as const] : []))(sizes.get(p.id)))));
  // 갈래의 차례는 같다: 이어지지 않은 끝도 그대로 있다
  for (const s of [grown?.solved, grown?.hand]) s?.nets.forEach((t, i) => solved.nets[i]!.stray && Object.assign(t, { stray: solved.nets[i]!.stray, sure: false }));
  return { site, set, picked, net, solved, grown, from, air, skipped: out.filter(Boolean).length, idle: (['ends', 'coef', 'drop', 'rough'] as const).flatMap((table) => (set[table] ?? []).filter((r) => !hits.has(r)).map((r) => ({ table, what: r.what }))) };
}
