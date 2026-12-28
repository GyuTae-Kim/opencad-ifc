/**
 * 요소의 형상을 재질마다 나누기(56차) — 모델 워커가 처음 쓸 때 받는 조각(quantity.ts와 함께). 자르는 셈은 src/app/layersplit.ts, 재질의 꼴은 src/ifc/model/materialform.ts.
 *
 * - 재질이 하나뿐이면 요소 전체가 그 재질이다. 켜는 켜 사이의 평면에서 자르고, 기준선이 원호이거나 꺾인 벽은 기준선을 따라 자른다(66차 — src/app/layerbend.ts). 안팎을 따로 토막 냈거나 기준선이 없으면 위에서 본 두 면 사이를 나눈다(68차 — src/app/layerstrip.ts). 이름 붙은 부분(IfcMaterialConstituentSet)은 이름이 같은 형상 부분(IfcShapeAspect)의 입체를 더한다 —
 *   비율(Fraction)은 무엇의 비율인지 적혀 있지 않은 파일이 많아 쓰지 않는다
 * - 켜를 쌓는 축과 시작하는 자리는 IFC4.3의 IfcMaterialLayerSetUsage·IfcSlab과 IFC4의 IfcWallStandardCase를 직접 읽고 따른다: 벽(AXIS2)은 배치의 y축이고 기준선(Axis 표현)에서,
 *   슬래브(AXIS3)는 돌출 입체의 Position의 z축이고 단면의 평면에서 OffsetFromReferenceLine만큼 떨어진 곳부터 DirectionSense 쪽으로 쌓는다
 */
import type { EntityStore, ExpressId, LayerFold, LayerPlanes, ProductJob } from '../contracts';
import type { Mesh3d } from 'opencad-viewer3d';
import { type Shape, shapeOf } from '../app/clashgeom';
import { type Bend, bends, splitBend } from '../app/layerbend';
import { type Axis, type CutWhy, type Layers, type Share, splitLayers } from '../app/layersplit';
import { splitStrip } from '../app/layerstrip';
import { type Gauge, type GaugeKind, gaugeShape } from '../app/solidgauge';
import { planAxes } from '../app/wallband';
import { curvePoints, Geo, type GeomOptions, mappedInfo, newCaches, partNames, placementMatrix } from '../ifc/geom';
import { type MaterialForm, materialForm, type MaterialName } from '../ifc/model';
import { attr, isA, ref, refs, str } from '../ifc/model/util';
import { cross, dot, type M4, mul, normalize, type V3 } from '../kernel/math';

/** 나눈 답(m · m² · m³). shares가 없으면 why. 둘 다 있으면 부피는 정해졌는데 넓이를 셈하지 못한 재질이 있는 까닭(contracts MaterialSplit) */
export interface Cut {
  shares?: (MaterialName & Share & { thick?: number })[];
  why?: CutWhy;
  /** 켜의 합과 형상의 두께가 다르면 그 둘(m) */
  layers?: number;
  shape?: number;
  /** 켜나 이름 붙은 부분이 놓인 자리(62차). 켜로 되었는데 자리를 정하지 못했으면 loose가 까닭. 둘 다 없으면 자리를 가를 것이 없다 */
  laid?: Laid;
  loose?: CutWhy;
}
/** 자리마다의 재질(적힌 차례). thick은 켜의 두께(m). stack은 켜의 경계(형상의 좌표)이고, 없으면 이름 붙은 부분이라 입체마다 하나의 자리에 든다 */
export interface Laid {
  of: (MaterialName & { thick?: number })[];
  stack?: LayerPlanes | LayerFold;
  /** 쌓는 쪽을 모르는데 두께가 있는 켜가 앞뒤로 같아 한쪽을 골라 놓은 것(121차): 두께가 없는 막이 어느 쪽인지는 모른다 */
  either?: true;
}
/** 그물 하나와 그것이 온 항목들 */
export type Piece = Mesh3d & { from: readonly ExpressId[] };

const word = (n: MaterialName): MaterialName => ({ name: n.name, ...(n.word ? { word: true } : {}) });
const whole = (n: MaterialName, g: Gauge): Cut => ({ shares: [{ ...word(n), volume: g.is.volume!, area: g.is.face ?? NaN }] });
/** 요소가 선 쪽: 배치의 z축(형상의 좌표) */
export const upOf = ({ world: m }: ProductJob): V3 => normalize([m[8]!, m[9]!, m[10]!]);
/**
 * 굽어도 넓은 면이라는 뜻이 서는 갈래(68차): 벽과, 면적으로 세는 마감과 판(Qto_CoveringBaseQuantities와 Qto_PlateBaseQuantities에 NetArea가 있다).
 * 난간(Qto_RailingBaseQuantities는 Length뿐)과 기둥 · 보 · 부재는 어느 면을 세는지 정해져 있지 않아 비운다
 */
export const faced = (store: EntityStore, id: ExpressId): GaugeKind => (isA(store, id, 'IfcWall') ? 'wall' : isA(store, id, 'IfcCovering') || isA(store, id, 'IfcPlate') ? 'skin' : '');
/** 형상을 다시 만들지 않아도 정해지는 답 */
export const cutPlain = (form: MaterialForm, g: Gauge): Cut | null => (form.k === 'one' ? whole(form, g) : form.k === 'many' ? { why: 'spot' } : null);

/** 부피가 정해진 형상 s를 재질마다 나눈다 */
export function* cutMaterials(store: EntityStore, form: MaterialForm, job: ProductJob, opts: GeomOptions, pieces: readonly Piece[], s: Shape, g: Gauge): Generator<void, Cut> {
  const vol = g.is.volume!;
  if (form.k === 'one' || form.k === 'many') return cutPlain(form, g)!;
  // 부분마다의 넓은 면도 벽이면 벽으로 잰다: 굽은 벽의 켜 하나가 저마다 굽은 판이다(67차)
  if (form.k === 'parts') return yield* byAspect(store, form.parts, pieces, vol, (x) => gaugeShape(x, faced(store, job.id), upOf(job)));
  const names = [...new Set(form.layers.map((l) => l.name))];
  const thick = form.layers.map((l) => l.thick * opts.lengthToMetre);
  /** 재질이 하나면 자르지 못해도 부피는 모두 그 재질이다. 켜가 여럿이면 켜마다 더해야 할 넓이는 모른다 */
  const failed = (why: CutWhy, off: Pick<Cut, 'layers' | 'shape'> = {}): Cut => {
    if (names.length > 1) return { why, loose: why, ...off };
    const [all] = whole(form.layers[0]!, g).shares!;
    return { ...(form.layers.length > 1 ? { shares: [{ ...all!, area: NaN }], why, loose: why } : { shares: [all!] }), ...off };
  };
  if (thick.some((t) => !(t >= 0)) || !thick.some((t) => t > 0)) return failed('spot');
  const of = form.layers.map((l) => names.indexOf(l.name));
  const layers: Layers = { thick, of, sense: form.use?.sense ?? 0, axes: form.use ? layerAxes(store, job, opts, form.use.axis, form.use.offset) : [] };
  const sums = names.map((_, k) => thick.reduce((t, x, i) => (of[i] === k ? t + x : t), 0));
  if (form.varies) return failed('varies');
  const soups = s.solids.map((x) => x.P);
  const path = bentAxis(store, job, opts, form);
  const bent = path && (yield* splitBend(soups, vol, { ...path, thick, of }));
  let r = bent && 'shares' in bent ? { shares: bent.shares, stack: bent.fold, ...(bent.either ? { either: true as const } : {}) } : yield* splitLayers(soups, vol, layers, g.plate ?? null);
  if ('why' in r) {
    // 기준선이 굽은 벽을 나누지 못한 까닭은 평면으로 나누지 못한 까닭보다 가깝다
    let no = bent && 'why' in bent && (r.why === 'plate' || r.why === 'thick') ? bent : r;
    if (g.bent && no.why !== 'side') {
      // 기준선이 없거나 그것과 짝이 맞지 않아도 위에서 본 윤곽이 두께가 고른 띠다: 두 면을 거기서 얻는다(68차)
      const seen = path && Math.abs(dot(cross([...path.x], [...path.y]), [...g.bent])) > 1 - 1e-9 ? path : null;
      const [x, y] = planAxes(g.bent);
      const s = yield* splitStrip(soups, vol, { x, y, ...seen, thick, of });
      if ('shares' in s) r = { shares: s.shares, stack: s.fold, ...(s.either ? { either: true as const } : {}) };
      else if (s.why !== 'path') no = s;
      else if (bent) no = { why: 'path' };
    }
    if ('why' in r) return failed(no.why, no.why === 'thick' ? { layers: no.layers!, shape: no.shape! } : {});
  }
  // 켜가 하나면 그 넓이가 곧 요소의 넓은 면이다: 두 셈의 끝자리가 달라 보이지 않게 같은 수를 적는다
  if (g.bent && form.layers.length === 1) r.shares[0]!.area = g.is.face!;
  return {
    shares: r.shares.map((x, k) => ({ ...word(form.layers[of.indexOf(k)]!), ...x, thick: sums[k]! })),
    // 막이 어느 쪽에 붙었는지에 따라 넓이가 달라 그것만 비웠다(108차)
    ...(r.shares.some((x) => Number.isNaN(x.area)) ? { why: 'side' as const } : {}),
    ...(r.stack ? { laid: { of: form.layers.map((l, i) => ({ ...word(l), thick: thick[i]! })), stack: r.stack, ...(r.either ? { either: true as const } : {}) } } : { loose: 'side' }),
  };
}

/** 이름 붙은 부분마다의 그물. 짝을 찾지 못한 그물이 하나라도 있으면 null */
export function aspectPieces(store: EntityStore, parts: readonly { name: string; at: string }[], pieces: readonly Piece[]): Map<string, Mesh3d[]> | null {
  const groups = new Map<string, Mesh3d[]>();
  for (const p of pieces) {
    const at = p.from.map((i) => partNames(store, i)).find((x) => x);
    const hit = new Set(parts.filter((c) => c.at && at?.includes(c.at)).map((c) => c.name));
    if (hit.size !== 1) return null;
    const [name] = hit;
    const list = groups.get(name!);
    if (list) list.push(p);
    else groups.set(name!, [p]);
  }
  return groups;
}

/** 이름 붙은 부분마다의 입체를 더한다. 짝을 찾지 못한 입체가 하나라도 있으면 나누지 않는다 */
function* byAspect(store: EntityStore, parts: readonly { name: string; at: string }[], pieces: readonly Piece[], vol: number, measure: (s: Shape) => Generator<void, Gauge>): Generator<void, Cut> {
  const groups = aspectPieces(store, parts, pieces);
  if (!groups) return { why: 'spot' };
  const shares: NonNullable<Cut['shares']> = [];
  for (const [name, list] of groups) {
    const g = yield* measure(yield* shapeOf(list));
    shares.push({ name, volume: g.is.volume ?? NaN, area: g.is.face ?? NaN });
  }
  // 입체 하나의 면을 여러 항목에 나눠 적은 형상은 부분마다 닫혀 있지 않다
  const sum = shares.reduce((t, x) => t + x.volume, 0);
  return Math.abs(sum - vol) <= 1e-6 * vol ? { shares, laid: { of: shares.map(({ name }) => ({ name })) } } : { why: 'spot' };
}

/** 켜를 쌓는 쪽이 적힌 요소에서 어느 켜가 위인지(88차 — 바닥 · 지붕 · 천장). 적혀 있지 않거나 옆으로 쌓았으면 없다 */
export function topLayer(store: EntityStore, job: ProductJob, opts: GeomOptions): 'first' | 'last' | undefined {
  const form = materialForm(store, job.id);
  if (form?.k !== 'layers' || !form.use) return undefined;
  const { axis, sense } = form.use;
  const ups = layerAxes(store, job, opts, axis, 0).map((a) => a.d[2] * sense);
  return ups.every((z) => z > 0.05) ? 'last' : ups.every((z) => z < -0.05) ? 'first' : undefined;
}

/** 켜를 쌓는 쪽이 적힌 곧은 벽에서 첫 켜에서 끝 켜로 가는 방향(113차 — 두께가 있는 켜가 하나뿐이고 방습지 같은 막이 붙은 벽: 켜의 경계가 없어 경계에서 읽지 못한다). 적혀 있지 않으면 없다 */
export function layerWay(store: EntityStore, job: ProductJob, opts: GeomOptions): V3 | undefined {
  const form = materialForm(store, job.id);
  if (form?.k !== 'layers' || !form.use) return undefined;
  const { axis, sense } = form.use;
  const ways = layerAxes(store, job, opts, axis, 0).map((a) => a.d.map((v) => v * sense) as V3);
  const [w] = ways;
  return w && ways.every((v) => v[0] * w[0] + v[1] * w[1] + v[2] * w[2] > 0.999) ? w : undefined;
}

/** 켜를 쌓는 축들(장면 좌표). 축 번호는 배치의 x · y · z이고, z면 돌출 입체마다 그 Position의 z축이다 */
function layerAxes(store: EntityStore, job: ProductJob, opts: GeomOptions, axis: 0 | 1 | 2, offset: number): Axis[] {
  const world = job.world as unknown as M4;
  /** 좌표계 m에서 축과 수직인 평면 가운데 축을 따라 at만큼 떨어진 것 */
  const plane = (m: M4, at: number): Axis => {
    const col = (k: number): V3 => [m[k * 4]!, m[k * 4 + 1]!, m[k * 4 + 2]!];
    const along = col(axis);
    const n = normalize(cross(col((axis + 1) % 3), col((axis + 2) % 3)));
    const d: V3 = dot(n, along) < 0 ? [-n[0], -n[1], -n[2]] : n;
    return { d, base: dot(d, [m[12]!, m[13]!, m[14]!]) + dot(d, along) * at };
  };
  const g = new Geo(store, opts, newCaches());
  if (axis !== 2) return [plane(world, axisLine(store, g, job.id, axis) + offset)];
  const out: Axis[] = [];
  const walk = (item: ExpressId, m: M4, depth: number): void => {
    const type = store.typeName(item);
    if (depth > 8) return;
    if (type === 'IFCEXTRUDEDAREASOLID' || type === 'IFCEXTRUDEDAREASOLIDTAPERED') {
      const at = ref(attr(store, item, 'Position'));
      out.push(plane(at ? mul(m, placementMatrix(store, at)) : m, offset));
    } else if (type.startsWith('IFCBOOLEAN')) walk(ref(attr(store, item, 'FirstOperand')), m, depth + 1);
    else if (type === 'IFCMAPPEDITEM') {
      const info = mappedInfo(g, item);
      for (const x of info?.items ?? []) walk(x, mul(m, info!.m), depth + 1);
    }
  };
  for (const item of job.items) walk(item, world, 0);
  return out.length ? out : [plane(world, offset)];
}

/** 기준선(Axis 표현)의 항목마다의 점들(요소의 좌표, 파일 단위). 읽지 못한 항목은 null, 적혀 있지 않으면 null */
function axisItems(store: EntityStore, g: Geo, id: ExpressId): (readonly V3[] | null)[] | null {
  const shape = ref(attr(store, id, 'Representation'));
  const rep = refs(attr(store, shape, 'Representations')).find((r) => str(attr(store, r, 'RepresentationIdentifier')).toLowerCase() === 'axis');
  return rep ? refs(attr(store, rep, 'Items')).map((c) => curvePoints(g, c)) : null;
}
/** 기준선이 켜를 쌓는 축에서 놓인 자리(파일 단위). 축과 나란하지 않으면 NaN, 적혀 있지 않으면 배치의 원점 */
function axisLine(store: EntityStore, g: Geo, id: ExpressId, axis: 0 | 1): number {
  const items = axisItems(store, g, id);
  if (!items) return 0;
  const at = items.flatMap((c) => c?.map((p) => p[axis]) ?? [NaN]);
  return at.length && at.every((v) => Math.abs(v - at[0]!) < 1e-5 / g.opts.lengthToMetre) ? at[0]! : NaN;
}

/** 원호인 기준선을 나누는 토막(한 바퀴): 형상의 토막보다 잘게 나눠야 원인지 가릴 수 있다 */
const AXIS_ROUND = 1024;
/** 굽거나 꺾인 기준선의 점들(요소의 좌표, 파일 단위). 항목이 여럿이면 끝과 시작이 맞닿은 차례로 잇는다. 곧거나, 잇지 못하거나, 켜를 y축으로 쌓지 않으면 null */
function axisPath(store: EntityStore, id: ExpressId, opts: GeomOptions, form: MaterialForm): V3[] | null {
  if (form.k !== 'layers' || (form.use && form.use.axis !== 1)) return null;
  const items = axisItems(store, new Geo(store, { ...opts, arcLeast: AXIS_ROUND }, newCaches()), id);
  if (!items?.length || items.some((x) => !x || x.length < 2)) return null;
  const [first, ...rest] = items as [readonly V3[], ...(readonly V3[])[]];
  const out = [...first];
  const near = (a: V3, b: V3): boolean => Math.hypot(a[0] - b[0], a[1] - b[1]) * opts.lengthToMetre < 1e-4;
  while (rest.length) {
    const k = rest.findIndex((c) => near(c[0]!, out.at(-1)!));
    if (k < 0) return null;
    for (const p of rest.splice(k, 1)[0]!.slice(1)) out.push(p);
  }
  return bends(out.map((p) => [p[0] * opts.lengthToMetre, p[1] * opts.lengthToMetre])) ? out : null;
}
/** 굽거나 꺾인 기준선과 켜의 쓰임을 평면의 좌표(m)로. 평면은 배치의 xy다 */
function bentAxis(store: EntityStore, job: ProductJob, opts: GeomOptions, form: MaterialForm): Pick<Bend, 'x' | 'y' | 'path' | 'use'> | null {
  const line = axisPath(store, job.id, opts, form);
  if (!line || form.k !== 'layers') return null;
  const m = job.world as unknown as M4;
  const col = (k: number): V3 => [m[k * 4]!, m[k * 4 + 1]!, m[k * 4 + 2]!];
  const x = normalize(col(0));
  const y = cross(normalize(cross(col(0), col(1))), x);
  const seen = (v: V3): [number, number] => [dot(x, v), dot(y, v)];
  const path = line.map(([a, b, c]) => seen([0, 1, 2].map((k) => m[k]! * a + m[4 + k]! * b + m[8 + k]! * c + m[12 + k]!) as unknown as V3));
  const { use } = form;
  return { x, y, path, ...(use ? { use: { offset: use.offset * Math.hypot(...col(1)), sense: use.sense, up: seen(normalize(col(1))) } } : {}) };
}

/** 형상과 놓인 방향이 같은 두 요소를 나눈 답도 같은지 가리는 열쇠: 재질의 꼴에 기준선의 자리나 형상 부분의 이름을 더한다 */
export function cutKey(store: EntityStore, id: ExpressId, items: readonly ExpressId[], form: MaterialForm, opts: GeomOptions): string {
  const names = (list: readonly ExpressId[], depth: number): unknown[] =>
    list.map((x) => {
      const rep = store.typeName(x) === 'IFCMAPPEDITEM' && depth < 8 ? ref(attr(store, ref(attr(store, x, 'MappingSource')), 'MappedRepresentation')) : 0;
      return [partNames(store, x) ?? 0, ...(rep ? names(refs(attr(store, rep, 'Items')), depth + 1) : [])];
    });
  const axis = form.k === 'layers' ? form.use?.axis : undefined;
  const at = axis === 0 || axis === 1 ? axisLine(store, new Geo(store, opts, newCaches()), id, axis) : form.k === 'parts' ? names(items, 0) : 0;
  const path = axisPath(store, id, opts, form)?.map((p) => p.map((v) => Number((v * opts.lengthToMetre).toFixed(7))));
  return JSON.stringify([form, at, ...(path ? [path] : [])]);
}
