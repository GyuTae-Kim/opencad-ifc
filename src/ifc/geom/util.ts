/**
 * 형상 계층 공용 도우미: 저장소 값 꺼내기, 가공 맥락(허용 오차·경고·시간 예산), 2D 점 도구.
 *
 * 형상 자원 엔터티(IfcCartesianPoint·IfcExtrudedAreaSolid 등)는 IFC2X3·IFC4·IFC4X3에서 인자 순서가 같아 번호로 읽는다
 * (작업 계획 「함께 지킬 규칙」). 판본마다 다른 곳은 그 자리에 주석으로 적었다. IfcRoot 아래 엔터티(제품·관계)는 이름으로 찾되,
 * 스키마 표가 모르는 이름이면 세 판본에 공통인 번호로 물러난다.
 */
import type { EntityStore, ExpressId, SchemaId } from '../../contracts';
import { StepEnum, StepRef, StepTyped, type StepValue } from '../../kernel/part21';
import type { V3 } from '../../kernel/math';
import type { Path } from './alignment';

export type P2 = [number, number];

/** 인자 목록(없으면 빈 목록) */
export function argsOf(store: EntityStore, id: ExpressId): readonly StepValue[] {
  return store.get(id)?.args ?? [];
}

export const refOf = (v: StepValue | undefined): ExpressId => (v instanceof StepRef ? v.id : 0);

export function numOf(v: StepValue | undefined, dflt = NaN): number {
  if (typeof v === 'number') return v;
  if (v instanceof StepTyped) return numOf(v.value, dflt);
  return dflt;
}

export function listOf(v: StepValue | undefined): StepValue[] {
  if (Array.isArray(v)) return v;
  // 형식 있는 목록 값(IFCLINEINDEX((1,2)) 등)은 안의 목록
  if (v instanceof StepTyped && Array.isArray(v.value)) return v.value;
  return [];
}

export function refsOf(v: StepValue | undefined): ExpressId[] {
  const out: ExpressId[] = [];
  for (const x of listOf(v)) if (x instanceof StepRef) out.push(x.id);
  return out;
}

export function numsOf(v: StepValue | undefined): number[] {
  return listOf(v).map((x) => numOf(x));
}

export function enumOf(v: StepValue | undefined): string {
  return v instanceof StepEnum ? v.value.toUpperCase() : '';
}

/** .T./.F.(.U.·없음이면 dflt) */
export function boolOf(v: StepValue | undefined, dflt: boolean): boolean {
  if (v instanceof StepEnum) {
    const s = v.value.toUpperCase();
    if (s === 'T' || s === 'TRUE') return true;
    if (s === 'F' || s === 'FALSE') return false;
  }
  if (typeof v === 'boolean') return v;
  return dflt;
}

export function textOf(v: StepValue | undefined): string {
  if (typeof v === 'string') return v;
  if (v instanceof StepTyped) return textOf(v.value);
  return '';
}

/** 이름으로 속성을 찾는다. 스키마 표가 그 이름을 모르면(undefined) 세 판본 공통 번호로 */
export function attrNamed(store: EntityStore, id: ExpressId, name: string, fallback: number): StepValue | undefined {
  let v: StepValue | undefined;
  try {
    v = store.attr(id, name);
  } catch {
    v = undefined;
  }
  return v !== undefined ? v : argsOf(store, id)[fallback];
}

/** IfcCartesianPoint → 3D(2D 점은 z = 0). 없거나 깨졌으면 null */
export function pointOf(store: EntityStore, id: ExpressId): V3 | null {
  const c = numsOf(argsOf(store, id)[0]);
  if (c.length < 2 || !c.every(Number.isFinite)) return null;
  return [c[0]!, c[1]!, c.length > 2 ? c[2]! : 0];
}

/** IfcDirection → 3D 방향(정규화 안 함, 2D는 z = 0) */
export function dirOf(store: EntityStore, id: ExpressId): V3 | null {
  if (!id) return null;
  const c = numsOf(argsOf(store, id)[0]);
  if (c.length < 2 || !c.every(Number.isFinite)) return null;
  const d: V3 = [c[0]!, c[1]!, c.length > 2 ? c[2]! : 0];
  return d[0] || d[1] || d[2] ? d : null;
}

/** 길이 비교 기준을 좌표 크기에 맞춘 것. 원점에서 먼 좌표(측량 좌표를 형상에 바로 적은 파일)는 반올림 잡음이 eps보다 크다(5000 km에서 1 nm) */
export function farEps(eps: number, coords: ArrayLike<number>): number {
  let big = 0;
  for (let k = 0; k < coords.length; k++) big = Math.max(big, Math.abs(coords[k]!));
  return Math.max(eps, big * 1e-14);
}

// ── 2D 점 도구 ──

export function area2(pts: readonly P2[]): number {
  let a = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) a += (pts[j]![0] - pts[i]![0]) * (pts[j]![1] + pts[i]![1]);
  return a / 2;
}

export function pointInRing(x: number, y: number, ring: readonly P2[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!;
    const b = ring[j]!;
    if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

/**
 * 고리에서 폭 없는 가시(왔던 선을 되짚어 가는 점)를 뺀 것(109차). 삼각화가 가시의 끝까지 걸친 겹친 삼각형을 내서, 9.0 m²인 방의 바닥이 11.1 m²가 되고
 * 입체가 열렸다. 좌표를 밀리미터로 끊어 적으면 되짚는 선이 조금 비껴 스스로 엇갈리므로, 되짚는 길이의 천분의 일보다 좁고 widest보다 좁으면 가시로 본다.
 * cut에는 뺀 점과 그 앞뒤의 점을 준다(귀를 자르듯이). 빼고 남는 것이 없으면 그대로 둔다
 */
export function spikeless<T extends readonly number[]>(ring: T[], widest = Infinity, cut?: (a: T, b: T, c: T) => void): T[] {
  const spike = (a: T, b: T, c: T): boolean => {
    const p = [b[0]! - a[0]!, b[1]! - a[1]!, (b[2] ?? 0) - (a[2] ?? 0)] as const;
    const q = [c[0]! - b[0]!, c[1]! - b[1]!, (c[2] ?? 0) - (b[2] ?? 0)] as const;
    if (p[0] * q[0] + p[1] * q[1] + p[2] * q[2] >= 0) return false;
    const [u, v] = [Math.hypot(...p), Math.hypot(...q)];
    // 폭: 짧은 쪽의 끝에서 긴 쪽의 선까지
    return Math.hypot(p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]) <= Math.min(widest, 1e-3 * Math.min(u, v)) * Math.max(u, v);
  };
  if (ring.length < 4 || !ring.some((b, k) => spike(ring.at(k - 1)!, b, ring[(k + 1) % ring.length]!))) return ring;
  const out = [...ring];
  const cuts: [T, T, T][] = [];
  for (let k = 0; k < out.length && out.length > 2; k++) {
    const [a, b, c] = [out.at(k - 1)!, out[k]!, out[(k + 1) % out.length]!];
    if (!spike(a, b, c)) continue;
    cuts.push([a, b, c]);
    out.splice(k, 1);
    if (a.every((x, i) => x === c[i])) out.splice(k % out.length, 1);
    // 앞의 두 점부터 다시 본다. 고리의 끝에서 뺐으면 처음 점의 이웃이 바뀌었다
    k = k >= out.length - 1 ? -1 : Math.max(-1, k - 3);
  }
  if (out.length < 3) return ring;
  for (const x of cuts) cut?.(...x);
  return out;
}

/** 이웃한 같은 점(허용 raw = 1 nm — 먼 좌표면 farEps)과 닫는 점, 폭 없는 가시(1 mm까지)를 뺀다 */
export function cleanRing(pts: P2[], raw: number): P2[] {
  const out: P2[] = [];
  const eps = pts.length ? farEps(raw, pts[0]!) : raw;
  for (const p of pts) {
    const q = out[out.length - 1];
    if (q && Math.abs(q[0] - p[0]) <= eps && Math.abs(q[1] - p[1]) <= eps) continue;
    out.push(p);
  }
  while (out.length > 1) {
    const a = out[0]!;
    const b = out[out.length - 1]!;
    if (Math.abs(a[0] - b[0]) <= eps && Math.abs(a[1] - b[1]) <= eps) out.pop();
    else break;
  }
  const ring = spikeless(out, 1e6 * raw);
  return ring === out ? out : cleanRing(ring, raw);
}

// ── 가공 맥락 ──

/** 형상 계산 선택 사항(장면은 미터) */
export interface GeomOptions {
  /** 파일 길이 단위 → 미터(mm 파일이면 0.001) */
  lengthToMetre: number;
  /** 평면각 단위 → 라디안(도 단위 파일이면 π/180) */
  angleToRad: number;
  /** 장면 좌표 = 모형 좌표(m) − shift */
  shift: [number, number, number];
  /** 제품 하나에 쓰는 개구부·불리언 시간 예산(ms, 기본 50) */
  budgetMs?: number;
  /** 원·호 나눔 현 높이(미터, 기본 0.001) */
  chordMetre?: number;
  /** 원·호의 한 바퀴를 적어도 이만큼 나눈다(53차 — 형상에서 수량을 셈할 때. 그릴 때의 12토막은 넓이가 4.5% 작다) */
  arcLeast?: number;
  /** 항목마다 그물을 따로 낸다(53차 — 색이 같은 조각을 합치지 않고 사상 항목도 나눠 쓰지 않는다). 겹친 입체를 가릴 때 */
  apart?: boolean;
  /** 특징 모서리(GeometryPiece 그물의 edges)를 만든다(기본 true) */
  edges?: boolean;
  /** 모형 번호(GeometryBatch.model) */
  model?: number;
  /** 뿌리 표현 맥락의 WorldCoordinateSystem을 배치 앞에 곱한다(기본 true) */
  applyWcs?: boolean;
}

export interface Warning {
  code: string;
  detail?: string;
}

/**
 * 제품 하나를 만드는 동안의 맥락. 경고를 모으고, 허용 오차를 파일 단위로 들고, 시간 예산을 잰다.
 * 형상 함수는 던지지 않는다 — 읽을 수 없는 항목은 warn 하고 null.
 */
export class Geo {
  readonly schema: SchemaId;
  /** 현 높이(파일 단위) */
  readonly chord: number;
  readonly angleToRad: number;
  /** 길이 비교 기준(파일 단위 1e-9 m 꼴) */
  readonly eps: number;
  warnings: Warning[] = [];
  deadline = Infinity;
  /**
   * 경고를 냈거나, 경고를 내며 만든 것을 기억에서 꺼내 썼다(74차). 이런 제품의 답은 혼자 차례대로 만들 때와 나눠 만들 때가 다를 수 있다:
   * 시간 한도는 붐비면 먼저 닿고, 함께 쓰는 것을 읽다 난 경고는 그것을 처음 만든 제품에만 난다
   */
  unsure = false;
  /** 시간 한도에 닿았다 */
  late = false;
  /** 표현 항목 되부름 깊이(사상·불리언 순환 막기) */
  depth = 0;
  /** 0이 아니면 반지름과 상관없이 한 바퀴를 이 토막 수로 나눈다(가늘어지는 입체의 두 단면 — profiles.ts taperedPair) */
  arcFull = 0;
  /** 지금까지 고른 한 바퀴 토막 수 가운데 가장 큰 것 */
  arcMost = 0;
  constructor(
    readonly store: EntityStore,
    readonly opts: GeomOptions,
    readonly caches: GeoCaches,
  ) {
    this.schema = store.schemaId;
    const k = opts.lengthToMetre > 0 && Number.isFinite(opts.lengthToMetre) ? opts.lengthToMetre : 1;
    this.chord = (opts.chordMetre ?? 0.001) / k;
    this.angleToRad = opts.angleToRad > 0 && Number.isFinite(opts.angleToRad) ? opts.angleToRad : 1;
    this.eps = 1e-9 / k;
  }
  /** 함께 쓰는 것(단면·곡선·사상)을 만들어 기억하기 전에 부르고, 준 값을 keep에 넘긴다 */
  fresh(): boolean {
    const before = this.unsure;
    this.unsure = false;
    return before;
  }
  /** 만든 것을 key로 기억했다 */
  keep(key: ExpressId | string, before: boolean): void {
    if (this.unsure) this.caches.odd.add(key);
    else {
      this.caches.odd.delete(key);
      this.unsure = before;
    }
  }
  /** 기억해 둔 것을 꺼내 썼다 */
  reuse(key: ExpressId | string): void {
    if (this.caches.odd.has(key)) this.unsure = true;
  }
  warn(code: string, detail?: string): void {
    this.unsure = true;
    if (this.warnings.length < 64 && !this.warnings.some((w) => w.code === code && w.detail === detail)) this.warnings.push(detail ? { code, detail } : { code });
  }
  overBudget(): boolean {
    return this.passed(this.deadline);
  }
  private passed(limit: number): boolean {
    const over = now() > limit;
    if (over) this.late = true;
    return over;
  }
  /** 지금 남은 시간의 절반을 넘겼는지 보는 함수 — 오래 걸릴 수 있는 일 하나가 뒤의 일(개구부 등)의 시간까지 다 쓰지 않게(31차) */
  halfBudget(): () => boolean {
    const t = now();
    const limit = t + (this.deadline - t) / 2;
    return () => this.passed(limit);
  }
  /** 원(반지름 r)의 중심각 sweep을 나눌 토막 수: 현 높이로 정하되 한 바퀴 12~64토막(12토막 = 30° — 매끈한 음영 문턱 안) */
  arcSegments(r: number, sweep: number): number {
    const full = 2 * Math.PI;
    let step: number;
    if (this.arcFull) step = full / this.arcFull;
    else if (!(r > 0) || this.chord >= r) step = full / 12;
    else step = Math.min(full / 12, Math.max(full / 64, 2 * Math.acos(1 - this.chord / r)));
    if (!this.arcFull && this.opts.arcLeast) step = Math.min(step, full / this.opts.arcLeast);
    this.arcMost = Math.max(this.arcMost, Math.ceil(full / step - 1e-9));
    return Math.max(1, Math.ceil(Math.abs(sweep) / step - 1e-9));
  }
}

/** 제품을 넘어 함께 쓰는 캐시(같은 단면·사상 그물) */
export interface GeoCaches {
  profiles: Map<ExpressId, unknown>;
  curves: Map<ExpressId, unknown>;
  /** 정렬 곡선의 길(alignment.ts) */
  paths: Map<ExpressId, Path | null>;
  /** 위의 것들과 사상 그물 가운데 만들며 경고가 난 것 */
  odd: Set<ExpressId | string>;
}

export function newCaches(): GeoCaches {
  return { profiles: new Map(), curves: new Map(), paths: new Map(), odd: new Set() };
}

export function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}
