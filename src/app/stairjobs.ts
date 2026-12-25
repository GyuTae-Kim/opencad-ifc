/**
 * 계단 상세도에 쓸 계단과 경사로를 모은다(92차, 순수 — DOM 없음): 처음 연 파일과 보이는 겹친 파일의 계단(IfcStair)과 경사로(IfcRamp), 어디에도 들지 않은 오르는 부분(IfcStairFlight · IfcRampFlight)마다 재고, 파일에 적힌 값과 견준다. 앱은 계단 상세도를 고를 때만 받는다.
 * 재는 것은 stairgauge.ts, 도면에 놓는 것은 stairsheet.ts.
 *
 * - 계단 곁과 위의 것은 겹친 파일의 것까지 함께 본다: 바닥판과 난간이 다른 파일에 있어도 첫 단의 높이와 머리 위 높이가 나온다
 * - 번호: 건물 · 층 · 자리의 차례로 계단은 ST1부터, 경사로는 RP1부터
 * - 견주기: 단의 수는 그 요소의 면에 닿은 단(아래 면이나 위 면이 그 요소의 것)을 센 것이다. 디딤판의 수에 참이나 위 바닥을 넣어 적는 프로그램이 있어 둘 다 맞는 것으로 본다. 단 너비는 가운데에서 잰 것이나 좁은 끝에서 잰 것과, 머리 위 높이는 이은 선이나 디딤면에서 잰 것과 같으면 맞는 것이다.
 *   다르다고 보는 차이는 1 mm(머리 위 높이는 5 mm)와 값의 0.5% 가운데 큰 것이다
 */
import type { ExpressId, StairFact, StairSaid } from '../contracts';
import { floorsBy, hallsIn, type CutHost } from './cutjobs';
import { pacer } from './dxf';
import type { JoineryFloor } from './joinery';
import { drawnId, fileOf, planElements, type CutElement } from './plancut';
import { gaugeStair, type Level, type StairGauge, type StairRun } from './stairgauge';

/** 파일에 적힌 값이 형상과 다른 것: 무엇이, 적힌 값과 잰 값(m나 개수), 어느 부분에 적혔는지 */
export interface StairOdd {
  key: keyof StairSaid;
  said: number;
  is: number;
  part: string;
}
export interface StairIn {
  id: ExpressId;
  mark: string;
  name: string;
  ramp: boolean;
  floor: JoineryFloor | null;
  gauge: StairGauge;
  odd: StairOdd[];
  /** 적힌 값 가운데 형상과 같은 것의 수 */
  met: number;
  /** 불이 났을 때 나가는 계단인지 적힌 것(96차) */
  exit?: boolean;
}
export interface StairsFound {
  stairs: StairIn[];
  of: ReadonlyMap<ExpressId, StairIn>;
  /** 부품에서 그 계단으로(제 것도 — 96차) */
  owner: ReadonlyMap<ExpressId, ExpressId>;
  mute: readonly string[];
}

const OUT = /^Ifc(Space|SpatialZone|External|Opening|Voiding|Virtual|Annotation|Grid)/;
/** 곁의 것으로 보는 거리(m) */
const BESIDE = 1.3;

/** 적힌 값을 그 부분의 단들과 견준다. ids가 없으면 계단 전체 */
function against({ said, name }: StairFact, runs: readonly StairRun[], ids: ReadonlySet<ExpressId> | null, out: StairOdd[]): number {
  const has = (r: StairRun, i: number): boolean => i >= 0 && i < r.treads.length && (!ids || [...r.treads[i]!.ids].some((id) => ids.has(id)));
  /** 갈라진 길은 길마다도, 모두 더한 것도 */
  const each = runs.map((r) => {
    const rises = r.rises.flatMap((v, i) => (has(r, i - 1) || has(r, i) ? [v] : []));
    const own = r.treads.filter((_, i) => has(r, i));
    const steps = own.filter((t) => !t.landing && t.slope === undefined);
    return { rises, steps, landings: own.length - steps.length, heads: own.flatMap((t) => (t.head ? [t.head] : [])) };
  });
  const seen = each.filter((e) => e.rises.length);
  if (!seen.length) return 0;
  const mean = (l: readonly number[]): number => l.reduce((s, v) => s + v, 0) / l.length;
  let met = 0;
  const put = (key: keyof StairSaid, ways: readonly number[], slack: number): void => {
    const v = said[key];
    const list = ways.filter(Number.isFinite);
    if (v === undefined || !list.length) return;
    if (list.some((w) => Math.abs(w - v) <= Math.max(slack, slack ? 5e-3 * w : 0))) met++;
    else out.push({ key, said: v, is: list[0]!, part: name });
  };
  const sums = (of: (e: (typeof seen)[number]) => number): number[] => [...seen.map(of), seen.reduce((s, e) => s + of(e), 0)];
  put('risers', sums((e) => e.rises.length), 0);
  put('treads', [...sums((e) => e.steps.length), ...sums((e) => e.steps.length + 1), ...sums((e) => e.steps.length + e.landings), ...sums((e) => e.steps.length + e.landings + 1)], 0);
  const heights = seen.flatMap((e) => e.rises.flatMap((v) => v ?? []));
  put('rise', [mean(heights)], 1e-3);
  const steps = seen.flatMap((e) => e.steps);
  put('going', [mean(steps.map((t) => t.going)), mean(steps.map((t) => t.inner ?? t.going))], 1e-3);
  const heads = seen.flatMap((e) => e.heads);
  if (heads.length) put('head', [heads.reduce((m, h) => Math.min(m, h.clear), Infinity), heads.reduce((m, h) => Math.min(m, h.tread), Infinity)], 5e-3);
  return met;
}

/** 모든 계단과 경사로. 표들처럼 숨기기 · 격리와 상관없다. 그만두었거나 처음 연 파일의 해석이 멈췄으면 null */
export async function stairsIn(host: CutHost, stopped: () => boolean): Promise<StairsFound | null> {
  const { client, tree, builder, index } = host;
  const over = host.over?.names.length ? host.over : undefined;
  const [own, more] = await Promise.all([client.stairs().catch(() => null), over ? over.stairs() : []]);
  if (!own || stopped()) return null;
  const facts = [own, ...more].flatMap((l, f) => (l ?? []).map((x): StairFact => ({ ...x, id: drawnId(f, x.id), up: x.up && drawnId(f, x.up) })));
  const partsOf = (id: ExpressId): ReadonlySet<ExpressId> => new Set([id, ...(fileOf(id) ? over!.partsOf(id) : ((n) => (n >= 0 ? tree.subtreeIds(n) : []))(tree.nodeOf(id)))]);
  const scene = over ? over.scene(builder) : builder;
  const className = (id: ExpressId): string => (fileOf(id) ? over!.className(id) : ((n) => (n >= 0 ? tree.className(n) : ''))(tree.nodeOf(id)));
  const whole = facts.filter((f) => !f.up);
  const all = whole.length ? planElements(scene.products, scene.meshes, (id) => !OUT.test(className(id)), className).filter((e) => e.bbox && !e.empty) : [];
  const floorOf = floorsBy(host, over);
  const houseOf = hallsIn(tree);
  const levels = index.storeys.filter((s) => Number.isFinite(s.elevation)).map((s): Level & { house: string } => ({ z: s.elevation - (index.shift[2] ?? 0), name: s.name || `#${s.id}`, house: ((h) => (h >= 0 ? tree.label(h) : ''))(houseOf(s.id)) }));
  const run = pacer(() => !stopped());
  const out: (Omit<StairIn, 'mark'> & { box: number[] })[] = [];
  const owner = new Map<ExpressId, ExpressId>();
  for (const f of whole) {
    const ids = partsOf(f.id);
    for (const id of ids) owner.set(id, f.id);
    const parts: CutElement[] = [];
    const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (const e of all) if (ids.has(e.id)) (parts.push(e), box.forEach((v, k) => (box[k] = (k < 3 ? Math.min : Math.max)(v, e.bbox![k]!))));
    const near = parts.length ? all.filter(({ id, bbox: b }) => !ids.has(id) && [0, 1].every((k) => b![k]! <= box[k + 3]! + BESIDE && b![k + 3]! >= box[k]! - BESIDE)) : [];
    const floor = floorOf(f.id);
    const ramp = /Ramp/.test(f.cls);
    const gauge = await run(gaugeStair(parts, near, floor?.house ? levels.filter((l) => l.house === floor.house) : levels, ramp));
    if (!gauge) return null;
    const odd: StairOdd[] = [];
    let met = against({ ...f, name: '' }, gauge.runs, null, odd);
    for (const x of facts) if (x.up === f.id) met += against({ ...x, name: x.name || `#${x.id}` }, gauge.runs, partsOf(x.id), odd);
    out.push({ id: f.id, name: f.name, ramp, floor, gauge, odd, met, ...(f.exit === undefined ? {} : { exit: f.exit }), box });
  }
  const at = (s: (typeof out)[number]): number => s.floor?.z ?? s.box[2]!;
  out.sort((a, b) => (a.floor?.house ?? '').localeCompare(b.floor?.house ?? '') || Number(a.ramp) - Number(b.ramp) || at(a) - at(b) || a.box[0]! - b.box[0]! || a.box[1]! - b.box[1]! || a.id - b.id);
  const no = [0, 0];
  const stairs = out.map(({ box: _, ...s }): StairIn => ({ ...s, mark: s.ramp ? `RP${++no[1]!}` : `ST${++no[0]!}` }));
  return { stairs, of: new Map(stairs.map((s) => [s.id, s])), owner, mute: over ? over.names.filter((_, i) => !more[i]) : [] };
}
