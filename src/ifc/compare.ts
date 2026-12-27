/**
 * 두 판의 모델 견주기(39차) — 모델 워커 쪽: 요소마다 견줄 자료(값·층·형식·배치·형상 정의의 지문)와, 지문이 다른 요소의 형상.
 * 두 파일은 번호(#n)가 서로 다르므로 번호로는 아무것도 견주지 않는다. 짝 맞추기와 판정은 화면 쪽 src/app/compare.ts.
 *
 * - 형상 정의의 지문: 표현 항목과 개구부에서 참조(#n)를 그 내용으로 풀어 셈한 값이라, 번호를 새로 매겨 내보낸 파일도 정의가 같으면 같다.
 *   지문이 같으면 형상을 만들지 않는다. 다르면(정의가 바뀌었거나 수의 반올림·표현 방식만 다르거나) 그 요소만 형상을 만들어 꼭짓점을 견준다
 * - 색(스타일)·층(IfcPresentationLayerAssignment)·관계는 견주지 않는다
 */
import type { DigestValue, ElementDigest, EntityStore, ExpressId, GeometryBatch, MeshBuffer, PropValue, ShapeSample, ShapeSamples } from '../contracts';
import { transformPoint } from '../kernel/math';
import { StepBinary, StepEnum, StepRef, StepTyped, type StepValue } from '../kernel/part21';
import { buildProducts, planProductJob, productAnchor, productMatrix, resendShared, resetGeometrySession, type GeomOptions } from './geom';
import { attributeSet, classificationsOf, effectiveSets, forgetSets, materialOf, modelUnits, storeyOf, typeObjectOf, valueLabel, type ModelUnits, type PropEntry } from './model';
import { classOf, nameOf } from './model/util';

/** 형상 하나를 만드는 시간 한도(ms). 화면에 그릴 때(50)보다 길게 둔다 — 한도에 걸리면 덜 뚫린 형상이 나와 두 판이 달라 보인다 */
const BUDGET_MS = 500;
/** 풀어 둔 속성 세트를 이만큼까지만 쥔다(요소마다 세트가 따로인 큰 모형에서 메모리를 지킨다) */
const KEEP_SETS = 20_000;

/** 지문의 기억(여러 요소가 함께 쓰는 정의를 한 번만 셈한다) */
export type Prints = Map<ExpressId, number>;

export function digest(store: EntityStore, ids: ArrayLike<ExpressId>, geom: GeomOptions, prints: Prints): ElementDigest[] {
  const units = modelUnits(store);
  const opts: GeomOptions = { ...geom, shift: [0, 0, 0] };
  const out = Array.from(ids, (id): ElementDigest => {
    const type = typeObjectOf(store, id);
    const storey = storeyOf(store, id);
    return {
      cls: classOf(store, id),
      name: nameOf(store, id),
      type: type ? nameOf(store, type) : '',
      storey: storey ? [store.guid(storey) ?? '', nameOf(store, storey)] : null,
      values: JSON.stringify(valuesOf(store, id, type, units)),
      at: placeOf(store, id, opts),
      shape: shapePrint(store, id, opts, prints),
    };
  });
  forgetSets(store, KEEP_SETS);
  return out;
}

// ───────────────────────── 값 ─────────────────────────

/** 번호가 이름을 대신한 글(「IfcTable #12」)에서 번호를 뺀다 — 번호는 내보낼 때마다 다르다 */
const unnumbered = (s: string): string => s.replace(/ ?#\d+$/, '');

function label(v: PropValue): string {
  if (v.k === 'ref') return unnumbered(v.label);
  if (v.k === 'list') return v.v.map((x) => (x.k === 'list' ? `(${label(x)})` : label(x))).join(', ');
  return valueLabel(v);
}

/** 수뿐인 값이면 그 수들과 단위 */
function numbers(v: PropValue): { nums: number[]; unit: string } | null {
  if (v.k === 'num') return { nums: [v.v], unit: v.unit ?? '' };
  if (v.k === 'range') return { nums: [v.lower ?? NaN, v.upper ?? NaN], unit: v.unit ?? '' };
  if (v.k !== 'list' || !v.v.length) return null;
  const all = v.v.map(numbers);
  const unit = all[0]?.unit ?? '';
  return all.every((n) => n && n.unit === unit) ? { nums: all.flatMap((n) => n!.nums), unit } : null;
}

function valuesOf(store: EntityStore, id: ExpressId, type: ExpressId, units: ModelUnits): DigestValue[] {
  const out: DigestValue[] = [];
  /** 모형이 정한 단위(기호로 찾는다)의 SI 배율. 속성에 따로 붙은 단위면 그 속성의 척도(e.scale) */
  const si = (n: { nums: number[]; unit: string }, e?: PropEntry): number[] | undefined => {
    if (e?.norm !== undefined && e.scale) return [e.norm * e.scale.toSI + (e.scale.offset ?? 0)];
    const u = n.unit ? [...units.byType.values()].find((x) => x.symbol === n.unit) : undefined;
    return u && n.nums.map((v) => v * u.toSI + (u.offset ?? 0));
  };
  const add = (kind: DigestValue[0], set: string, name: string, v: PropValue, e?: PropEntry): void => {
    const n = numbers(v);
    if (!n) return void out.push([kind, set, unnumbered(name), label(v)]);
    const row: DigestValue = [kind, set, unnumbered(name), label(v), n.nums, n.unit];
    const s = si(n, e);
    if (s) row.push(s);
    out.push(row);
  };
  for (const p of attributeSet(store, id, units).props) if (p.name !== 'GlobalId' && p.name !== 'Name') add('attributes', '', p.name, p.value);
  for (const { set, hide } of effectiveSets(store, id, type)) for (const e of set.entries) if (!hide?.has(e.view.name.toLowerCase())) add(set.kind, set.name, e.view.name, e.view.value, e);
  for (const v of materialOf(store, id)?.views ?? []) for (const p of v.props) add('material', unnumbered(v.name), p.name, p.value);
  for (const v of classificationsOf(store, id)) for (const p of v.props) add('classification', v.name, p.name, p.value);
  return out;
}

// ───────────────────────── 배치와 형상 정의 ─────────────────────────

export function placeOf(store: EntityStore, id: ExpressId, opts: GeomOptions): number[] | null {
  if (!(store.attr(id, 'ObjectPlacement') instanceof StepRef)) return null;
  try {
    const m = productMatrix(store, id);
    const k = opts.lengthToMetre > 0 ? opts.lengthToMetre : 1;
    const at = [m[0]!, m[1]!, m[2]!, m[4]!, m[5]!, m[6]!, m[8]!, m[9]!, m[10]!, m[12]! * k, m[13]! * k, m[14]! * k];
    return at.every(Number.isFinite) ? at : null;
  } catch {
    return null;
  }
}

const f64 = new Float64Array(1);
const u32 = new Uint32Array(f64.buffer);

/** 순서대로 넣은 것들의 53비트 지문 */
class Print {
  private a = 0x9e3779b9 | 0;
  private b = 0x85ebca6b | 0;

  int(n: number): this {
    this.a = Math.imul(this.a ^ n, 0x9e3779b1);
    this.a ^= this.a >>> 15;
    this.b = Math.imul(((this.b << 13) | (this.b >>> 19)) ^ n, 0xc2b2ae35);
    this.b ^= this.b >>> 13;
    return this;
  }
  num(v: number): this {
    // -0은 0으로
    f64[0] = v + 0;
    return this.int(u32[0]!).int(u32[1]!);
  }
  text(s: string): this {
    this.int(s.length);
    for (let i = 0; i < s.length; i++) this.int(s.charCodeAt(i));
    return this;
  }
  done(): number {
    return ((this.b >>> 0) & 0x1fffff) * 2 ** 32 + (this.a >>> 0);
  }
}

/** 한 번만 쓰이거나 잎인 것(점·방향·면·고리…)은 기억하지 않는다 — 면 모임이 큰 파일에서 기억이 형상보다 커진다 */
const COMMON = /^IFC(CARTESIANPOINT$|DIRECTION|VECTOR|VERTEX|POLYLOOP|EDGELOOP|ORIENTEDEDGE|FACE(OUTER)?BOUND|FACE$|INDEXEDPOLYGONALFACE)/;

/** 엔터티 하나의 지문: 형 이름과 인자, 참조는 가리키는 것의 지문으로. busy는 도는 중인 것(되돌아오는 참조가 있는 깨진 파일) */
function printOf(store: EntityStore, id: ExpressId, prints: Prints, busy: Set<ExpressId>): number {
  const known = prints.get(id);
  if (known !== undefined) return known;
  const e = store.get(id);
  if (!e || busy.has(id)) return e ? 1 : 0;
  busy.add(id);
  const p = new Print().text(store.typeName(id));
  const value = (v: StepValue | undefined): void => {
    if (typeof v === 'number') p.int(1).num(v);
    else if (v instanceof StepRef) p.int(2).num(printOf(store, v.id, prints, busy));
    else if (Array.isArray(v)) {
      p.int(3).int(v.length);
      for (const x of v) value(x);
    } else if (typeof v === 'string') p.int(4).text(v);
    else if (v instanceof StepEnum) p.int(5).text(v.value);
    else if (v instanceof StepTyped) {
      p.int(6).text(v.type);
      value(v.value);
    } else if (v instanceof StepBinary) p.int(7).text(v.hex);
    else p.int(8);
  };
  for (const v of e.args) value(v);
  busy.delete(id);
  const n = p.done();
  if (!COMMON.test(store.typeName(id))) prints.set(id, n);
  return n;
}

export function shapePrint(store: EntityStore, id: ExpressId, opts: GeomOptions, prints: Prints): string {
  try {
    const job = planProductJob(store, id, opts);
    if (!job) return '';
    const items = (list: readonly ExpressId[]): number[] => list.map((x) => printOf(store, x, prints, new Set())).sort((a, b) => a - b);
    const p = new Print().num(opts.lengthToMetre).num(opts.angleToRad);
    for (const n of items(job.items)) p.num(n);
    // 개구부를 적은 차례는 상관없다. 제품에 대한 자리는 셈의 끝자리를 뺀다(어긋나도 형상을 만들어 견줄 뿐이다)
    const holes = job.openings.map((o) => {
      const q = new Print();
      for (const n of items(o.items)) q.num(n);
      for (const v of o.rel) q.num(Math.round(v * 1e6) / 1e6);
      return q.done();
    });
    for (const n of holes.sort((a, b) => a - b)) p.int(9).num(n);
    return p.done().toString(36);
  } catch {
    return '?';
  }
}

// ───────────────────────── 형상 ─────────────────────────

/** 요소들의 그릴 형상(41차 — 앞 판에만 있는 요소를 3D에 옅게 보일 때). 나눠 쓰는 그물은 그것을 처음 쓰는 묶음에만 실리므로, 화면은 이어 부른 것을 함께 쥔다 */
export function drawnShapes(store: EntityStore, ids: ArrayLike<ExpressId>, geom: GeomOptions, shift: [number, number, number]): GeometryBatch {
  const opts: GeomOptions = { ...geom, shift };
  const jobs = Array.from(ids).flatMap((id) => {
    try {
      return planProductJob(store, id, opts) ?? [];
    } catch {
      return [];
    }
  });
  return buildProducts(store, jobs, opts);
}

/** 여는 동안 시간 한도에 걸린 요소를 수량을 셀 때와 같은 시간으로 다시 만든다(113차). 쓰는 사상의 그물도 모두 싣는다 */
export function mended(store: EntityStore, id: ExpressId, geom: GeomOptions): GeometryBatch {
  resendShared(store);
  const job = planProductJob(store, id, geom);
  return buildProducts(store, job ? [job] : [], { ...geom, budgetMs: BUDGET_MS });
}

/** 요소마다 형상을 만들어 꼭짓점·상자·넓이·부피를 낸다. 화면에 보낸 그물의 기록과 섞이지 않게 앞뒤로 형상 기록을 비운다(다 그린 뒤에만 부른다) */
export function shapeSamples(store: EntityStore, ids: ArrayLike<ExpressId>, geom: GeomOptions): ShapeSamples {
  resetGeometrySession(store);
  const parts: number[][] = [];
  const shapes: (ShapeSample | null)[] = [];
  /** 여러 요소가 나눠 쓰는 그물(처음 쓰는 요소에만 실려 온다) */
  const shared = new Map<string, MeshBuffer>();
  let at = 0;
  for (const id of Array.from(ids)) {
    let made: ReturnType<typeof sample> = null;
    try {
      made = sample(store, id, geom, shared);
    } catch {
      /* 만들지 못한 형상은 null */
    }
    if (made) parts.push(made.points);
    shapes.push(made && { ...made.shape, from: at, to: (at += made.points.length) });
  }
  resetGeometrySession(store);
  const points = new Float32Array(at);
  let k = 0;
  for (const p of parts) {
    points.set(p, k);
    k += p.length;
  }
  return { points, shapes };
}

/**
 * 요소 하나의 형상을 그 가까이에 원점을 두고 만드는 옵션. float32 그물의 끝자리가 두 판에서 다르게 끊기지 않고, 먼 좌표에서도 자릿수를 잃지 않는다.
 * 배치는 원점이고 측량 좌표를 형상의 점에 적은 파일도 있어 형상의 첫 점을 본다(41차 — 배치만 보던 때는 4 000 km에서 0.25 m씩 끊겼다)
 */
export function closeBy(store: EntityStore, id: ExpressId, geom: GeomOptions): GeomOptions {
  const near = productAnchor(store, id)?.map((v) => v * geom.lengthToMetre) ?? placeOf(store, id, geom)?.slice(9);
  return { ...geom, shift: (near ? near.map(Math.round) : [...geom.shift]) as [number, number, number], budgetMs: BUDGET_MS, edges: false };
}

function sample(store: EntityStore, id: ExpressId, geom: GeomOptions, shared: Map<string, MeshBuffer>): { points: number[]; shape: Omit<ShapeSample, 'from' | 'to'> } | null {
  const opts = closeBy(store, id, geom);
  const origin = opts.shift;
  const job = planProductJob(store, id, opts);
  if (!job) return null;
  const batch = buildProducts(store, [job], opts);
  const own = new Map(batch.meshes.map((m) => [m.key, m]));
  for (const m of batch.meshes) if (!m.key.startsWith(`${id}:`)) shared.set(m.key, m);
  if (batch.products[0]!.status !== 'ok') return null;
  const points: number[] = [];
  let area = 0;
  let volume = 0;
  let rim = 0;
  const mid: [number, number, number] = [0, 0, 0];
  /** 닫힌 입체인지(아니면 부피가 기준점에 따라 달라져 뜻이 없다) */
  let closed = true;
  for (const piece of batch.products[0]!.pieces) {
    const m = own.get(piece.mesh) ?? shared.get(piece.mesh);
    if (!m) continue;
    closed &&= m.closed;
    const o = m.origin ?? [0, 0, 0];
    const base = points.length;
    for (let i = 0; i < m.positions.length; i += 3) {
      const p: [number, number, number] = [m.positions[i]! + o[0], m.positions[i + 1]! + o[1], m.positions[i + 2]! + o[2]];
      points.push(...(piece.matrix ? transformPoint(piece.matrix, p) : p));
    }
    const v = (i: number): [number, number, number] => {
      const j = base + m.indices[i]! * 3;
      return [points[j]!, points[j + 1]!, points[j + 2]!];
    };
    for (let i = 0; i + 2 < m.indices.length; i += 3) {
      const [a, b, c] = [v(i), v(i + 1), v(i + 2)];
      const [ux, uy, uz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const [wx, wy, wz] = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const n = [uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx] as const;
      const own = Math.hypot(...n) / 2;
      area += own;
      rim += Math.hypot(ux, uy, uz) + Math.hypot(wx, wy, wz) + Math.hypot(wx - ux, wy - uy, wz - uz);
      for (let k = 0; k < 3; k++) mid[k]! += (own * (a[k]! + b[k]! + c[k]!)) / 3;
      volume += (a[0] * n[0] + a[1] * n[1] + a[2] * n[2]) / 6;
    }
  }
  if (!points.length) return null;
  const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (let i = 0; i < points.length; i++) {
    const [k, x] = [i % 3, points[i]!];
    if (x < box[k]!) box[k] = x;
    if (x > box[k + 3]!) box[k + 3] = x;
  }
  // 넓이가 없는 형상이면 상자의 가운데
  const at = mid.map((v, k) => (area > 0 ? v / area : (box[k]! + box[k + 3]!) / 2)) as [number, number, number];
  return { points, shape: { origin, box, area, volume: closed ? volume : 0, mid: at, rim } };
}
