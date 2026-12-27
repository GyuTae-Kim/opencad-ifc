// @vitest-environment jsdom
/**
 * 7차 각도·면적 측정: 도구(measure.ts)를 가짜 뷰어로, 앱(app.ts)을 가짜 뷰어·가짜 워커로 견준다.
 * 8차: 측정 값의 유효 숫자(float32 그물 끝자리 잡음)·모형 넓이 단위(AREAUNIT)·여러 면 합계(더하기 키)·마우스 아래 면 미리 강조.
 * 가짜 뷰어는 측정 도구와 앱이 쓰는 기능만 흉내 내고(찍은 점·덧그림·면 강조·고르기 알림), 나머지 함수는 아무것도 하지 않는다.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Annotation3d, MeasureFormat, MeasureHoverSnap, MeasurePoint, MeasureResult, Mesh3d, Pick3d, PickEvent, SectionState, Viewer3d } from 'opencad-viewer3d';
import { IfcApp } from '../../src/app/app';
import { ModelClient } from '../../src/app/client';
import { fmtLength, fmtNum } from '../../src/app/format';
import { fmtAngle, fmtArea, fmtMeasureLength, fmtMeasured, measureAreaUnit, MeasureTool, meshToScene, trianglesArea, type AreaUnit } from '../../src/app/measure';
import { setScreenLanguage } from '../../src/app/screen';
// 다섯 언어 사전을 번역기에 넣는다(앱 번역층 대신)
import '../../site/i18n.mjs';
import type { GeometryBatch, ModelIndexData } from '../../src/contracts';
import { FakeWorker, smallIndex, tick, until } from './fakes';

/** 만든 앱(문서 keydown을 듣는다 — 다음 시험의 키를 먼저 받아 막지 않게 시험 끝에 닫는다) */
const apps: IfcApp[] = [];

afterEach(() => {
  for (const app of apps.splice(0)) app.closeToStart();
  setScreenLanguage('ko');
  document.body.innerHTML = '';
});

/** 측정 도구·앱이 쓰는 뷰어 기능만 흉내 낸 가짜(나머지 함수는 아무것도 하지 않는다) */
class FakeViewer {
  points: MeasurePoint[] = [];
  notes: Annotation3d[] | null = null;
  preview: Pick3d | null = null;
  /** 선분 강조(잰 면 테두리 — 장면 좌표로 되돌린 것) */
  segs: number[] | null = null;
  /** 화면 점 고르기(마우스 아래 면 미리 강조)가 돌려줄 것과 받은 자리 */
  under: Pick3d | null = null;
  picked: [number, number][] = [];
  readonly canvas = document.createElement('canvas');
  /** 켜진 단면(28차 — 잰 면을 자른다) */
  sections: SectionState[] = [];
  private sectionCb: ((s: SectionState | null, all: SectionState[]) => void) | null = null;
  onSectionChange(cb: (s: SectionState | null, all: SectionState[]) => void): () => void {
    this.sectionCb = cb;
    return () => (this.sectionCb = null);
  }
  /** 코어 단면이 바뀐 것처럼: 자르는 평면들(normal·p > offset 쪽이 잘린다) */
  cut(...planes: [normal: [number, number, number], offset: number][]): void {
    this.sections = planes.map(([normal, offset]) => ({ normal, offset, axis: null, t: 0.5 }) as unknown as SectionState);
    this.sectionCb?.(this.sections[0] ?? null, this.sections);
  }
  measureMode = false;
  cleared = 0;
  hoverCbs = new Set<(s: MeasureHoverSnap | null) => void>();
  pickCb: ((p: Pick3d | null, e: PickEvent) => void) | null = null;
  measureCb: ((m: MeasureResult | null) => void) | null = null;
  format: MeasureFormat | null = null;
  get measurePoints(): MeasurePoint[] {
    return this.points.map((p) => ({ ...p }));
  }
  clearMeasure(): void {
    this.cleared++;
    this.points = [];
  }
  setAnnotations(list: readonly Annotation3d[] | null): void {
    this.notes = list ? list.map((a) => ({ ...a })) : null;
  }
  setPickPreview(p: Pick3d | null): void {
    this.preview = p;
  }
  setHighlightSegments(positions: Float32Array | null, opts: { origin?: readonly number[] } = {}): void {
    const o = opts.origin ?? [0, 0, 0];
    this.segs = positions ? [...positions].map((x, i) => x + o[i % 3]!) : null;
  }
  pick(x: number, y: number): Pick3d | null {
    this.picked.push([x, y]);
    return this.under;
  }
  onMeasureHoverChange(cb: (s: MeasureHoverSnap | null) => void): () => void {
    this.hoverCbs.add(cb);
    return () => this.hoverCbs.delete(cb);
  }
  setView(): Promise<void> {
    return Promise.resolve();
  }
  getCamera(): { fovY: number } {
    return { fovY: 0.8 };
  }
  setMeasureMode(on: boolean): void {
    this.measureMode = on;
    if (!on) this.points = [];
  }
  onMeasure(cb: (m: MeasureResult | null) => void): () => void {
    this.measureCb = cb;
    return () => (this.measureCb = null);
  }
  setMeasureFormat(fn: MeasureFormat | null): void {
    this.format = fn;
  }
  onPick(cb: (p: Pick3d | null, e: PickEvent) => void): () => void {
    this.pickCb = cb;
    return () => (this.pickCb = null);
  }
  hover(point: [number, number, number] | null): void {
    for (const cb of this.hoverCbs) cb(point ? { point, snap: 'vertex' } : null);
  }
  /** 코어가 누르기로 점 하나를 찍은 것처럼 */
  commit(point: [number, number, number]): void {
    this.points.push({ point, snap: 'vertex' });
  }
}

/** 가짜 뷰어에 없는 함수는 아무것도 하지 않는 함수로 */
const asViewer = (f: FakeViewer): Viewer3d =>
  new Proxy(f, {
    get: (t, k) => (k in t ? Reflect.get(t, k, t) : typeof k === 'string' && !['then'].includes(k) ? () => undefined : undefined),
  }) as unknown as Viewer3d;

/**
 * 판 둘이 맞댄 그물(장면 m): z = 0 평면의 L자 면(삼각형 0~4 — 2 m × 1 m 띠와 그 위 1 m × 1 m 칸, 넓이 3 m²)과
 * 그 면의 x = 0 변에 맞댄 세운 면(삼각형 5·6 — x = 0 평면 1 m × 1 m, 같은 평면이 아니라 빠진다), 같은 평면이지만 떨어진 삼각형 7(변을 맞대지 않아 빠진다)
 */
function lMesh(): { positions: Float32Array; indices: Uint32Array } {
  const positions = Float32Array.from([
    // 0~5: L자 면 꼭짓점 (0,0) (2,0) (2,1) (0,1) (0,2) (1,2)
    0, 0, 0, 2, 0, 0, 2, 1, 0, 0, 1, 0, 0, 2, 0, 1, 2, 0,
    // 6~7: 세운 면 위 꼭짓점(x = 0, z = 1)
    0, 0, 1, 0, 1, 1,
    // 8~10: 떨어진 같은 평면 삼각형(z = 0)
    5, 5, 0, 6, 5, 0, 5, 6, 0,
    // 11: (2, 1, 0)과 같은 자리의 다른 번호 꼭짓점 — 위치가 같으면 이어진 것으로 본다
    2, 1, 0,
    // 12: (1, 1, 0) — 띠와 칸이 맞대는 변의 끝
    1, 1, 0,
  ]);
  const indices = Uint32Array.from([0, 1, 11, 0, 2, 12, 0, 12, 3, 3, 12, 5, 3, 5, 4, 0, 3, 7, 0, 7, 6, 8, 9, 10]);
  return { positions, indices };
}

describe('number forms', () => {
  it('writes angles in degrees like the property panel and areas in the model length unit squared', () => {
    expect(fmtAngle(Math.PI / 2)).toBe('90°');
    expect(fmtAngle(Math.atan2(2, 3))).toBe('33.6901°');
    expect(fmtAngle(Math.PI / 2 - 1e-12)).toBe('90°');
    // 넓이 단위가 없는 색인(옛 워커·시험 대역)은 길이 단위의 제곱
    const mm2 = measureAreaUnit({ name: 'MILLIMETRE', toMetre: 0.001 });
    expect(mm2).toEqual({ name: 'mm²', toSquareMetre: 0.001 * 0.001 });
    expect(fmtArea(6, mm2)).toBe('6000000 mm²');
    expect(fmtArea(5.9999999, mm2)).toBe('6000000 mm²');
    expect(fmtArea(8.1, measureAreaUnit({ name: 'METRE', toMetre: 1 }))).toBe('8.1 m²');
    expect(fmtArea(1, measureAreaUnit({ name: 'FOOT', toMetre: 0.3048 }))).toBe('10.7639 ft²');
  });

  // 8차: 리드가 실제 WebGL로 잰 면적 글 「15360001 mm²」·「69960003 mm²」 — float32 그물에서 셈한 넓이의 끝자리 잡음을 정수 자리를 지키는 fmtNum이 드러냈다
  it('rounds measured values to six significant digits, also in the integer part, unlike file values', () => {
    const mm2 = measureAreaUnit({ name: 'mm', toMetre: 0.001 });
    expect(fmtArea(15.360000839233408, mm2)).toBe('15360000 mm²');
    expect(fmtArea(69.95999740600581, mm2)).toBe('69960000 mm²');
    expect(fmtArea(15.360001983642633, { name: 'm²', toSquareMetre: 1 })).toBe('15.36 m²');
    expect(fmtMeasured(1234567)).toBe('1234570');
    expect(fmtMeasured(0.00123456789)).toBe('0.00123457');
    // 지수 꼴(1e-9)로 쓰지 않는다
    expect(fmtMeasured(1e-9)).toBe('0.000000001');
    expect(fmtMeasured(-0.00004, 4)).toBe('0');
    // 각도는 소수 4자리까지: 거의 나란한 두 팔의 잡음은 0°
    expect(fmtAngle(1e-9)).toBe('0°');
    expect(fmtAngle(Math.PI - 1e-9)).toBe('180°');
    expect(fmtAngle((5.123456 * Math.PI) / 180)).toBe('5.1235°');
    // 거리: 소수 자리는 단위 그대로(mm 1자리 · m 3자리), 유효 숫자를 넘는 소수는 걷는다
    const mm = { name: 'mm', toMetre: 0.001 };
    expect(fmtMeasureLength(3, mm)).toBe('3000.0 mm');
    expect(fmtMeasureLength(15.3600004, mm)).toBe('15360.0 mm');
    expect(fmtMeasureLength(123.45678, mm)).toBe('123457 mm');
    expect(fmtMeasureLength(2.5, { name: 'm', toMetre: 1 })).toBe('2.500 m');
    expect(fmtMeasureLength(-4e-8, mm)).toBe('0.0 mm');
    // 파일 값(층 높이)은 6차대로 줄이지 않고, 꼴은 속성 칸과 같다(24차 — 전에는 「3000.0 mm」·「9.843 ft」)
    expect(fmtLength(123.45678, mm)).toBe('123456.8 mm');
    expect([fmtLength(3, mm), fmtLength(2.7, mm), fmtLength(0, mm), fmtLength(3, { name: 'FOOT', toMetre: 0.3048 }), fmtLength(-1.25, { name: 'METRE', toMetre: 1 })]).toEqual(['3000 mm', '2700 mm', '0 mm', `${fmtNum(3 / 0.3048)} ft`, '-1.25 m']);
    expect(fmtAngle((89.99999995 * Math.PI) / 180)).toBe('90°');
  });

  it('uses the model area unit from the index and falls back to the length unit squared when it is missing or broken', () => {
    const mm = { name: 'mm', toMetre: 0.001 };
    expect(measureAreaUnit(mm, { name: 'm²', toSquareMetre: 1 })).toEqual({ name: 'm²', toSquareMetre: 1 });
    expect(measureAreaUnit(mm, { name: 'ft²', toSquareMetre: 0.09290304 }).name).toBe('ft²');
    expect(measureAreaUnit(mm, { name: 'm²', toSquareMetre: 0 }).name).toBe('mm²');
    expect(measureAreaUnit(mm, { name: '', toSquareMetre: 1 }).name).toBe('mm²');
    expect(fmtArea(1, { name: 'ft²', toSquareMetre: 0.09290304 })).toBe('10.7639 ft²');
  });
});

describe('trianglesArea', () => {
  it('sums triangle areas through the instance matrix scale', () => {
    const { positions, indices } = lMesh();
    expect(trianglesArea(positions, indices, [0, 1, 2, 3, 4])).toBeCloseTo(3, 9);
    const scale2 = Float64Array.from([2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 2, 0, 100, 200, 300, 1]);
    expect(trianglesArea(positions, indices, [0, 1, 2, 3, 4], scale2)).toBeCloseTo(12, 9);
    // 색인 없는 그물(세 꼭짓점씩)
    expect(trianglesArea(Float32Array.from([0, 0, 0, 3, 0, 0, 0, 4, 0]), undefined, [0])).toBe(6);
  });
});

function tool(unit: { name: string; toMetre: number } = { name: 'MILLIMETRE', toMetre: 0.001 }, meshes: Record<string, Mesh3d> = {}, area?: AreaUnit) {
  const v = new FakeViewer();
  const said: (string | null)[] = [];
  const t = new MeasureTool(v, { status: (s) => said.push(s), units: () => ({ length: unit, area }), mesh: (id) => meshes[id] });
  return { v, t, said };
}

/** 선분 쌍(장면 좌표 xyz,xyz…)의 길이 합 */
function segLength(segs: readonly number[]): number {
  let sum = 0;
  for (let i = 0; i + 5 < segs.length; i += 6) sum += Math.hypot(segs[i + 3]! - segs[i]!, segs[i + 4]! - segs[i + 1]!, segs[i + 5]! - segs[i + 2]!);
  return sum;
}

describe('MeasureTool distance text', () => {
  it('writes the core distance lines in the model length unit with float32 noise removed (8th round)', () => {
    const { t } = tool({ name: 'mm', toMetre: 0.001 });
    expect(t.distanceLines({ distance: 15.3600004, dx: 15.3600004, dy: -4e-8, dz: 0 })).toEqual(['거리 15360.0 mm', 'ΔX 15360.0 mm  ΔY 0.0 mm  ΔZ 0.0 mm']);
    // 원점에서 먼 두 점(123 m) 사이 — 소수 자리 잡음은 걷고 mm 정수 자리까지
    expect(t.distanceLines({ distance: 123.45678, dx: 0, dy: 0, dz: 123.45678 })[0]).toBe('거리 123457 mm');
  });

  it('splits the plan distance along the sides of the turned drawing (69차)', () => {
    let turn = 0;
    const t = new MeasureTool(new FakeViewer(), { status: () => undefined, units: () => ({ length: { name: 'mm', toMetre: 0.001 } }), mesh: () => undefined, plan: () => true, turn: () => turn });
    // 30° 돌아간 벽을 따라 8 m, 두께 쪽으로 0.3 m
    const [c, s] = [Math.sqrt(3) / 2, 0.5];
    const m = { distance: 9, dx: 8 * c - 0.3 * s, dy: 8 * s + 0.3 * c, dz: 1 };
    const far = '평면 거리 8005.6 mm';
    expect(t.distanceLines(m)).toEqual([far, 'ΔX 6778.2 mm  ΔY 4259.8 mm']);
    turn = 30;
    expect(t.distanceLines(m)).toEqual([far, 'ΔX 8000.0 mm  ΔY 300.0 mm']);
    turn = -60;
    expect(t.distanceLines(m)).toEqual([far, 'ΔX -300.0 mm  ΔY 8000.0 mm']);
  });
});

describe('MeasureTool angle', () => {
  it('takes each point the core snapped, clears the core measure and shows the angle at the middle point', () => {
    const { v, t, said } = tool();
    t.setKind('angle');
    expect(v.hoverCbs.size).toBe(1);
    v.commit([1, 0, 0]);
    t.afterPointer();
    // 코어의 거리 측정은 비운다(두 점 거리 글을 그리지 않게)
    expect(v.points).toEqual([]);
    expect(said.at(-1)).toBe('꼭짓점을 누르세요');
    expect(v.notes).toEqual([{ kind: 'point', a: [1, 0, 0], label: '' }]);
    // 마우스 미리 보기: 첫 팔
    v.hover([0, 0, 0]);
    expect(v.notes).toEqual([{ kind: 'distance', a: [1, 0, 0], b: [0, 0, 0], label: '' }]);
    v.commit([0, 0, 0]);
    t.afterPointer();
    expect(said.at(-1)).toBe('끝점을 누르세요');
    // 둘째 팔 미리 보기는 각으로
    v.hover([1, 1, 0]);
    expect(v.notes).toEqual([{ kind: 'angle', a: [0, 0, 0], b: [1, 0, 0], c: [1, 1, 0], label: '45°' }]);
    v.hover(null);
    expect(v.notes).toEqual([{ kind: 'distance', a: [1, 0, 0], b: [0, 0, 0], label: '' }]);
    v.commit([0, 2, 0]);
    t.afterPointer();
    expect(said.at(-1)).toBe('각도 90°');
    expect(v.notes).toEqual([{ kind: 'angle', a: [0, 0, 0], b: [1, 0, 0], c: [0, 2, 0], label: '90°' }]);
    // 다 찬 각은 미리 보기로 바뀌지 않는다
    v.hover([5, 5, 5]);
    expect(v.notes![0]!.label).toBe('90°');
    // 넷째 점은 새 각의 첫 점
    v.commit([3, 3, 3]);
    t.afterPointer();
    expect(said.at(-1)).toBe('꼭짓점을 누르세요');
    expect(v.notes).toEqual([{ kind: 'point', a: [3, 3, 3], label: '' }]);
  });

  it('ignores a point on the previous one, pointer releases without a new point and other modes', () => {
    const { v, t, said } = tool();
    t.setKind('angle');
    t.afterPointer();
    expect(said).toEqual([]);
    expect(v.cleared).toBe(0);
    v.commit([1, 0, 0]);
    t.afterPointer();
    v.commit([1, 0, 0]);
    t.afterPointer();
    expect(said).toEqual(['꼭짓점을 누르세요']);
    // 면적 모드에서는 코어 측정 점을 건드리지 않는다
    t.setKind('area');
    expect(v.hoverCbs.size).toBe(0);
    v.commit([0, 0, 0]);
    t.afterPointer();
    expect(v.points).toHaveLength(1);
  });

  it('cancels the angle being drawn on Esc and then reports nothing left to cancel', () => {
    const { v, t } = tool();
    t.setKind('angle');
    v.commit([1, 0, 0]);
    t.afterPointer();
    expect(t.cancel()).toBe(true);
    expect(v.notes).toBeNull();
    expect(t.cancel()).toBe(false);
    // 다시 찍으면 첫 점부터
    v.commit([2, 0, 0]);
    t.afterPointer();
    expect(v.notes).toEqual([{ kind: 'point', a: [2, 0, 0], label: '' }]);
    t.setKind(null);
    expect(v.notes).toBeNull();
    expect(v.hoverCbs.size).toBe(0);
  });
});

describe('MeasureTool area', () => {
  const mesh = (extra: Partial<Mesh3d> = {}): Mesh3d => ({ id: '1:10', color: [1, 1, 1, 1], ...lMesh(), ...extra }) as Mesh3d;
  const hit = (index: number, more: Partial<Pick3d> = {}): Pick3d => ({ kind: 'mesh', id: '1:10', index, point: [0.5, 0.5, 0], ...more });

  it('measures the coplanar triangles joined by edges to the clicked one, in the model unit squared, and highlights that face', () => {
    const { v, t, said } = tool({ name: 'MILLIMETRE', toMetre: 0.001 }, { '1:10': mesh() });
    t.setKind('area');
    t.pickFace(hit(2));
    // L자 면 다섯(3 m²)만 — 맞댄 세운 면과 떨어진 같은 평면 삼각형은 빠진다
    expect(said.at(-1)).toBe('면적 3000000 mm²');
    expect(v.preview).toMatchObject({ id: '1:10', index: 2 });
    expect(v.notes).toEqual([{ kind: 'point', a: [0.5, 0.5, 0], label: '3000000 mm²' }]);
    // 세운 면(1 m × 1 m)
    t.pickFace(hit(6, { point: [0, 0.5, 0.5] }));
    expect(said.at(-1)).toBe('면적 1000000 mm²');
    expect(t.cancel()).toBe(true);
    expect(v.notes).toBeNull();
    expect(v.preview).toBeNull();
    expect(t.cancel()).toBe(false);
  });

  it('includes the mapped item scale and does not cap the face size', () => {
    const scale = Float64Array.from([2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 1]);
    const { t, said } = tool({ name: 'METRE', toMetre: 1 }, { '1:10': mesh({ matrix: scale }) });
    t.setKind('area');
    t.pickFace(hit(0));
    expect(said.at(-1)).toBe('면적 12 m²');
    // 삼각형 2만 개가 넘는 평평한 면(코어 미리 강조 한도 4,096개를 넘음)도 끝까지 센다: 200 × 60 칸 격자 = 24,000 삼각형, 넓이 200 × 60 m²
    const nx = 200, ny = 60;
    const pos: number[] = [];
    for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) pos.push(i, j, 0);
    const idx: number[] = [];
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        const a = j * (nx + 1) + i;
        idx.push(a, a + 1, a + nx + 2, a, a + nx + 2, a + nx + 1);
      }
    const big = { id: '1:11', color: [1, 1, 1, 1], positions: Float32Array.from(pos), indices: Uint32Array.from(idx) } as Mesh3d;
    const r = tool({ name: 'METRE', toMetre: 1 }, { '1:11': big });
    r.t.setKind('area');
    r.t.pickFace({ kind: 'mesh', id: '1:11', index: 12345, point: [1, 1, 0] });
    expect(r.said.at(-1)).toBe('면적 12000 m²');
  });

  it('goes back to the prompt for an empty click or an unknown mesh and explains a section cut face', () => {
    const { v, t, said } = tool({ name: 'METRE', toMetre: 1 }, { '1:10': mesh() });
    t.setKind('area');
    t.pickFace(hit(0));
    t.pickFace(null);
    expect(said.at(-1)).toBeNull();
    expect(v.notes).toBeNull();
    t.pickFace(hit(0, { id: '1:99' }));
    expect(said.at(-1)).toBeNull();
    t.pickFace(hit(-1, { section: true }));
    expect(said.at(-1)).toBe('단면의 잘린 면은 잴 수 없습니다. 형상의 면을 누르세요');
    expect(v.preview).toBeNull();
    // 각도 모드에서는 고르기를 보지 않는다
    t.setKind('angle');
    t.pickFace(hit(0));
    expect(v.notes).toBeNull();
  });

  it('shows a float32 face in the model area unit without trailing noise (8th round)', () => {
    // 4.8 m × 3.2 m 판(장면 m, float32) — 고치기 전 「면적 15360001 mm²」
    const plate = (x: number, y: number, w: number, h: number): Mesh3d =>
      ({ id: '1:20', color: [1, 1, 1, 1], positions: Float32Array.from([x, y, 0, x + w, y, 0, x + w, y + h, 0, x, y + h, 0]), indices: Uint32Array.from([0, 1, 2, 0, 2, 3]) }) as Mesh3d;
    const at: Pick3d = { kind: 'mesh', id: '1:20', index: 0, point: [1, 1, 0] };
    const mm = { name: 'mm', toMetre: 0.001 };
    const a = tool(mm, { '1:20': plate(0, 0, 4.8, 3.2) }, { name: 'm²', toSquareMetre: 1 });
    a.t.setKind('area');
    a.t.pickFace(at);
    expect(a.said.at(-1)).toBe('면적 15.36 m²');
    expect(a.v.notes![0]!.label).toBe('15.36 m²');
    // 넓이 단위가 없는 색인이면 mm²로 보이되 끝자리 잡음은 걷는다(고치기 전 「69959997 mm²」)
    const b = tool(mm, { '1:20': plate(3.3, 1.7, 6.6, 10.6) });
    b.t.setKind('area');
    b.t.pickFace(at);
    expect(b.said.at(-1)).toBe('면적 69960000 mm²');
    // 피트 넓이 단위
    const c = tool(mm, { '1:20': plate(0, 0, 4.8, 3.2) }, { name: 'ft²', toSquareMetre: 0.09290304 });
    c.t.setKind('area');
    c.t.pickFace(at);
    expect(c.said.at(-1)).toBe('면적 165.334 ft²');
  });

  it('adds a face to the total with the add key, removes it when clicked again and outlines every measured face', () => {
    const { v, t, said } = tool({ name: 'mm', toMetre: 0.001 }, { '1:10': mesh() }, { name: 'm²', toSquareMetre: 1 });
    t.setKind('area');
    t.pickFace(hit(2));
    expect(said.at(-1)).toBe('면적 3 m²');
    // L자 면의 테두리(둘레 8 m)
    expect(segLength(v.segs!)).toBeCloseTo(8, 5);
    // 더하기: 세운 면(1 m²)
    t.pickFace(hit(6, { point: [0, 0.5, 0.5] }), true);
    expect(said.at(-1)).toBe('면적 합계 4 m²(면 2개)');
    expect(v.notes).toEqual([
      { kind: 'point', a: [0.5, 0.5, 0], label: '3 m²' },
      { kind: 'point', a: [0, 0.5, 0.5], label: '1 m²' },
    ]);
    expect(segLength(v.segs!)).toBeCloseTo(12, 5);
    expect(v.preview).toMatchObject({ index: 6 });
    // 더하기로 빈 곳·선을 누르면 그대로
    t.pickFace(null, true);
    t.pickFace({ kind: 'line', id: 'x', index: 0, point: [0, 0, 0] } as Pick3d, true);
    expect(said.at(-1)).toBe('면적 합계 4 m²(면 2개)');
    // 이미 든 면의 다른 삼각형을 더하기로 누르면 그 면을 뺀다
    t.pickFace(hit(0), true);
    expect(said.at(-1)).toBe('면적 1 m²');
    expect(v.notes).toEqual([{ kind: 'point', a: [0, 0.5, 0.5], label: '1 m²' }]);
    expect(segLength(v.segs!)).toBeCloseTo(4, 5);
    t.pickFace(hit(5, { point: [0, 0.2, 0.2] }), true);
    expect(said.at(-1)).toBeNull();
    expect(v.notes).toBeNull();
    expect(v.segs).toBeNull();
    expect(t.cancel()).toBe(false);
    // 더하기 없이 누르면 그 면만
    t.pickFace(hit(2));
    t.pickFace(hit(6), true);
    t.pickFace(hit(6));
    expect(said.at(-1)).toBe('면적 1 m²');
    // Esc는 합계 전체를 지운다
    t.pickFace(hit(2), true);
    expect(t.cancel()).toBe(true);
    expect(v.notes).toBeNull();
    expect(v.segs).toBeNull();
    expect(v.preview).toBeNull();
  });

  it('outlines the face in scene coordinates through the mesh origin and instance matrix', () => {
    const scale = Float64Array.from([2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 2, 0, 100, 200, 300, 1]);
    expect(meshToScene({ origin: [1, 2, 3], matrix: scale }, [1, 1, 1])).toEqual([104, 206, 308]);
    expect(meshToScene({ origin: [1, 2, 3] }, [1, 1, 1, 0, 0, 0])).toEqual([2, 3, 4, 1, 2, 3]);
    const { v, t } = tool({ name: 'm', toMetre: 1 }, { '1:10': mesh({ matrix: scale, origin: [10, 0, 0] }) });
    t.setKind('area');
    t.pickFace(hit(0));
    expect(segLength(v.segs!)).toBeCloseTo(16, 4);
    // 첫 꼭짓점 (0, 0, 0) → 2 × (10, 0, 0) + (100, 200, 300)
    const xs = v.segs!.filter((_, i) => i % 3 === 0);
    expect(Math.min(...xs)).toBeCloseTo(120, 4);
    expect(Math.max(...xs)).toBeCloseTo(124, 4);
  });

  // 28차: 섹션 박스로 가린 뒤에도 자르기 전 넓이라, 보이는 4.5 m²에 「면적 10.2 m²」라고 적었다
  it('measures only the visible part of a face cut by sections, says so, and follows the planes as they move', () => {
    const { v, t, said } = tool({ name: 'm', toMetre: 1 }, { '1:10': mesh() });
    t.setKind('area');
    // x > 1.5를 자른다: 띠 1.5 × 1 + 칸 1 × 1
    v.cut([[1, 0, 0], 1.5]);
    t.pickFace(hit(2));
    expect(said.at(-1)).toBe('보이는 부분 면적 2.5 m²');
    expect(v.notes).toEqual([{ kind: 'point', a: [0.5, 0.5, 0], label: '2.5 m²' }]);
    // 테두리도 잘린 자리에서 닫힌다: 1.5 + 1 + 0.5 + 1 + 1 + 2
    expect(segLength(v.segs!)).toBeCloseTo(7, 5);
    expect(Math.max(...v.segs!.filter((_, i) => i % 3 === 0))).toBeCloseTo(1.5, 5);
    // 코어 미리 강조는 잘리기 전 면 전체를 칠하므로 두지 않는다. 가리킨 잘린 면도 보이는 부분의 테두리만(떠나면 걷는다)
    expect(v.preview).toBeNull();
    v.cut([[1, 0, 0], 1.5], [[0, 0, 1], 0.5]);
    t.hoverFace(hit(6, { point: [0, 0.5, 0.2] }));
    expect(v.preview).toBeNull();
    expect(segLength(v.segs!)).toBeCloseTo(7 + 3, 5);
    t.hoverFace(null);
    expect(segLength(v.segs!)).toBeCloseTo(7, 5);
    // 상자처럼 여러 평면: 0.25 ≤ x ≤ 1.5 · y ≤ 0.5(누른 점은 남는 쪽)
    v.cut([[1, 0, 0], 1.5], [[-1, 0, 0], -0.25], [[0, 1, 0], 0.5]);
    t.recut();
    expect(said.at(-1)).toBe('보이는 부분 면적 0.625 m²');
    expect(segLength(v.segs!)).toBeCloseTo(3.5, 5);
    // 돌린 단면(55차): x + y ≤ 1.5인 세모꼴만 남는다. 테두리의 빗변은 1.5·√2
    v.cut([[Math.SQRT1_2, Math.SQRT1_2, 0], 1.5 * Math.SQRT1_2]);
    t.recut();
    expect(said.at(-1)).toBe('보이는 부분 면적 1.125 m²');
    expect(segLength(v.segs!)).toBeCloseTo(3 + 1.5 * Math.SQRT2, 5);
    // 누른 점이 잘려 나가면 글은 남은 부분 안으로 옮긴다
    v.cut([[-1, 0, 0], -1.5]);
    t.recut();
    expect(said.at(-1)).toBe('보이는 부분 면적 0.5 m²');
    const at = v.notes![0]!.a;
    expect(at[0] > 1.5 && at[0] < 2 && at[1] > 0 && at[1] < 1).toBe(true);
    // 더한 면(x = 0의 세운 면)이 통째로 잘리면 글 없이 합계에 0으로 든다
    t.pickFace(hit(6, { point: [0, 0.5, 0.5] }), true);
    expect(said.at(-1)).toBe('보이는 부분 면적 합계 0.5 m²(면 2개)');
    expect(v.notes).toHaveLength(1);
    // 면과 만나지 않는 평면과 면 위에 놓인 평면(층 평면이 바닥 면에 닿는 때)은 자르지 않은 것과 같다
    v.cut([[1, 0, 0], 5], [[0, 0, -1], 0]);
    t.recut();
    expect(said.at(-1)).toBe('면적 합계 4 m²(면 2개)');
    v.cut();
    t.recut();
    expect(said.at(-1)).toBe('면적 합계 4 m²(면 2개)');
    expect(segLength(v.segs!)).toBeCloseTo(12, 5);
  });

  // 29차: 단면이 바뀔 때마다(섹션 박스 면을 끄는 틀마다) 마지막 면을 그물에서 다시 찾아 한 번 더 쟀다
  it('measures every face once when the sections move, without looking for the last face in the mesh again', () => {
    const { v, t, said } = tool({ name: 'm', toMetre: 1 }, { '1:10': mesh() });
    t.setKind('area');
    v.cut([[1, 0, 0], 1.5]);
    t.pickFace(hit(2));
    t.pickFace(hit(6, { point: [0, 0.5, 0.5] }), true);
    const cuts = vi.spyOn(t as unknown as { cut(f: unknown): void }, 'cut');
    const finds = vi.spyOn(t as unknown as { faceAt(p: unknown): unknown }, 'faceAt');
    v.cut([[1, 0, 0], 1]);
    t.recut();
    expect(said.at(-1)).toBe('보이는 부분 면적 합계 3 m²(면 2개)');
    expect([cuts.mock.calls.length, finds.mock.calls.length]).toEqual([2, 0]);
    // 잰 면을 다시 가리켜도 찾지 않고, 재지 않은 면은 찾는다
    t.hoverFace(hit(2));
    expect(finds).toHaveBeenCalledTimes(0);
    t.hoverFace(hit(5, { point: [0, 0.2, 0.2] }));
    t.pickFace(hit(2));
    expect(finds).toHaveBeenCalled();
  });

  it('cuts the face in scene coordinates through the mesh origin and instance matrix', () => {
    const scale = Float64Array.from([2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 2, 0, 100, 200, 300, 1]);
    const { v, t, said } = tool({ name: 'm', toMetre: 1 }, { '1:10': mesh({ matrix: scale, origin: [10, 0, 0] }) });
    t.setKind('area');
    // 장면 x 120~124의 띠와 120~122의 칸을 x = 123에서 자른다
    v.cut([[1, 0, 0], 123]);
    t.pickFace(hit(0, { point: [121, 201, 300] }));
    expect(said.at(-1)).toBe('보이는 부분 면적 10 m²');
  });

  it('previews the face under the pointer and goes back to the last measured face when it leaves', () => {
    const { v, t } = tool({ name: 'm', toMetre: 1 }, { '1:10': mesh() });
    t.setKind('area');
    t.hoverFace(hit(6));
    expect(v.preview).toMatchObject({ id: '1:10', index: 6 });
    t.hoverFace(null);
    expect(v.preview).toBeNull();
    t.pickFace(hit(2));
    t.hoverFace(hit(7));
    expect(v.preview).toMatchObject({ index: 7 });
    // 선·모르는 그물·잘린 면은 면이 아니다 — 잰 면으로 돌린다
    t.hoverFace({ kind: 'edge', id: '1:10', index: 0, point: [0, 0, 0] } as Pick3d);
    expect(v.preview).toMatchObject({ index: 2 });
    t.hoverFace(hit(7, { id: '1:99' }));
    expect(v.preview).toMatchObject({ index: 2 });
    t.hoverFace(hit(-1, { section: true }));
    expect(v.preview).toMatchObject({ index: 2 });
    // 미리 강조는 잰 면·상태 막대를 바꾸지 않는다
    expect(v.notes).toHaveLength(1);
    // 각도 모드에서는 보지 않는다
    t.setKind('angle');
    t.hoverFace(hit(6));
    expect(v.preview).toBeNull();
  });
});

describe('measuring in the app', () => {
  async function opened(areaUnit?: AreaUnit, map?: ModelIndexData['map']) {
    document.body.innerHTML = '<div id="app"></div>';
    const root = document.getElementById('app')!;
    const box: { worker?: FakeWorker; fake?: FakeViewer } = {};
    const app = new IfcApp(root, {
      client: new ModelClient({ createModelWorker: () => (box.worker = new FakeWorker()) }),
      viewer: () => asViewer((box.fake = new FakeViewer())),
    });
    app.mount();
    apps.push(app);
    void app.openFile(new Blob(['ISO-10303-21;']), 'small.ifc');
    await until(() => box.worker?.last('open'));
    const w = box.worker!;
    const req = w.last('open')!.req!;
    w.emit({ t: 'index', req, data: { ...smallIndex(), ...(areaUnit ? { areaUnit } : {}), ...(map ? { map } : {}) } });
    const { positions, indices } = lMesh();
    const batch: GeometryBatch = {
      model: 1,
      seq: 0,
      meshes: [{ key: 'wall', positions, normals: new Int8Array(positions.length), indices, closed: false }],
      products: [{ id: 10, pieces: [{ mesh: 'wall', color: [1, 1, 1, 1] }], bbox: Float32Array.from([0, 0, 0, 6, 6, 1]), status: 'ok' }],
      warnings: [],
    };
    w.emit({ t: 'batch', batch });
    w.emit({ t: 'geometryDone', req, products: 1, failed: 0 });
    // 뷰어 코어 조각(import)을 받고 가짜 뷰어를 만들 때까지
    await until(() => box.fake?.pickCb);
    await tick();
    const fake = box.fake!;
    const key = (k: string): void => void document.body.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
    const status = (): HTMLElement => root.querySelector<HTMLElement>('.st.measure')!;
    const release = (): void => void root.querySelector('.viewport')!.dispatchEvent(new Event('pointerup', { bubbles: true }));
    return { app, root, fake, key, status, release };
  }

  it('measures an angle with A: snapped points from the core, the status line and Esc to cancel then end', async () => {
    const { root, fake, key, status, release } = await opened();
    key('a');
    expect(fake.measureMode).toBe(true);
    expect(status().hidden).toBe(false);
    expect(status().textContent).toBe('세 점을 누르세요(가운데 점이 꼭짓점)');
    expect(root.querySelector('[aria-label="측정"]')!.classList.contains('on')).toBe(true);
    for (const p of [
      [1, 0, 0],
      [0, 0, 0],
      [1, 1, 0],
    ] as [number, number, number][]) {
      fake.commit(p);
      release();
    }
    expect(status().textContent).toBe('각도 45°');
    expect(fake.notes).toEqual([{ kind: 'angle', a: [0, 0, 0], b: [1, 0, 0], c: [1, 1, 0], label: '45°' }]);
    // Esc: 그린 각을 지우고 안내로, 한 번 더 누르면 측정을 끝낸다
    key('Escape');
    expect(fake.notes).toBeNull();
    expect(status().textContent).toBe('세 점을 누르세요(가운데 점이 꼭짓점)');
    key('Escape');
    expect(status().hidden).toBe(true);
    expect(fake.measureMode).toBe(false);
  });

  it('measures the clicked face with R in the model length unit squared without changing the selection', async () => {
    const { app, fake, key, status } = await opened();
    key('r');
    // 면적은 코어 측정 모드가 아니라 고르기 알림으로 면을 잰다
    expect(fake.measureMode).toBe(false);
    expect(status().textContent).toBe('잴 면을 누르세요(Shift를 누른 채 누르면 면을 더함, 터치는 누를 때마다 더함)');
    const e = { clicks: 1, button: 0, pointerType: 'mouse', altKey: false, ctrlKey: false, shiftKey: false, metaKey: false } as PickEvent;
    fake.pickCb!({ kind: 'mesh', id: '1:10', index: 1, point: [1, 0.5, 0] }, e);
    expect(status().textContent).toBe('면적 3000000 mm²');
    expect(app.snapshot().selected).toEqual([]);
    // 같은 키로 끝낸다
    key('r');
    expect(status().hidden).toBe(true);
    expect(fake.notes).toBeNull();
    // 측정이 아니면 고르기
    fake.pickCb!({ kind: 'mesh', id: '1:10', index: 1, point: [1, 0.5, 0] }, e);
    expect(app.snapshot().selected).toEqual([10]);
  });

  it('adds faces with Shift, uses the model area unit from the index and previews the face under the mouse (8th round)', async () => {
    const { app, root, fake, key, status } = await opened({ name: 'm²', toSquareMetre: 1 });
    key('r');
    const e = (shiftKey: boolean) => ({ clicks: 1, button: 0, pointerType: 'mouse', altKey: false, ctrlKey: false, shiftKey, metaKey: false }) as PickEvent;
    fake.pickCb!({ kind: 'mesh', id: '1:10', index: 1, point: [1, 0.5, 0] }, e(false));
    expect(status().textContent).toBe('면적 3 m²');
    fake.pickCb!({ kind: 'mesh', id: '1:10', index: 5, point: [0, 0.5, 0.5] }, e(true));
    expect(status().textContent).toBe('면적 합계 4 m²(면 2개)');
    expect(app.snapshot().selected).toEqual([]);
    // 마우스 아래 면: 포인터를 옮기면 프레임마다 한 번 골라 그 면을 미리 강조한다(누른 채 끌기는 보지 않는다)
    const view = root.querySelector('.viewport')!;
    const move = (x: number, y: number, buttons = 0): void => void view.dispatchEvent(new MouseEvent('pointermove', { clientX: x, clientY: y, buttons, bubbles: true }));
    const frame = (): Promise<void> => new Promise((r) => requestAnimationFrame(() => r()));
    fake.under = { kind: 'mesh', id: '1:10', index: 7, point: [5.2, 5.2, 0] };
    move(10, 20, 1);
    await frame();
    expect(fake.picked).toEqual([]);
    move(30, 40);
    move(31, 41);
    await frame();
    await frame();
    expect(fake.picked).toEqual([[31, 41]]);
    expect(fake.preview).toMatchObject({ index: 7 });
    view.dispatchEvent(new MouseEvent('pointerleave'));
    expect(fake.preview).toMatchObject({ index: 5 });
    // 다른 측정에서는 고르지 않는다
    key('m');
    move(50, 60);
    await frame();
    expect(fake.picked).toHaveLength(1);
  });

  it('adds every touched face to the total without Shift and clears the total on an empty touch (9th round)', async () => {
    const { app, fake, key, status } = await opened({ name: 'm²', toSquareMetre: 1 });
    key('r');
    const touch = { clicks: 1, button: 0, pointerType: 'touch', altKey: false, ctrlKey: false, shiftKey: false, metaKey: false } as PickEvent;
    fake.pickCb!({ kind: 'mesh', id: '1:10', index: 1, point: [1, 0.5, 0] }, touch);
    expect(status().textContent).toBe('면적 3 m²');
    fake.pickCb!({ kind: 'mesh', id: '1:10', index: 5, point: [0, 0.5, 0.5] }, touch);
    expect(status().textContent).toBe('면적 합계 4 m²(면 2개)');
    expect(fake.notes?.map((n) => n.label)).toEqual(['3 m²', '1 m²']);
    // 이미 든 면을 다시 누르면 뺀다, 단면의 잘린 면은 합계를 두고 알린다
    fake.pickCb!({ kind: 'mesh', id: '1:10', index: 6, point: [0, 0.2, 0.2] }, { ...touch, clicks: 2 });
    expect(status().textContent).toBe('면적 3 m²');
    fake.pickCb!({ kind: 'mesh', id: '1:10', index: 5, point: [0, 0.5, 0.5] }, touch);
    fake.pickCb!({ kind: 'mesh', id: '1:10', index: -1, point: [0, 0, 0], section: true }, touch);
    expect(status().textContent).toBe('단면의 잘린 면은 잴 수 없습니다. 형상의 면을 누르세요');
    expect(fake.notes).toHaveLength(2);
    // 빈 곳을 누르면 지우고 첫 안내로
    fake.pickCb!(null, touch);
    expect(fake.notes).toBeNull();
    expect(status().textContent).toBe('잴 면을 누르세요(Shift를 누른 채 누르면 면을 더함, 터치는 누를 때마다 더함)');
    // 마우스는 그대로 바꿔 잰다(더하기 키가 없으면 한 면)
    const mouse = { ...touch, pointerType: 'mouse' };
    fake.pickCb!({ kind: 'mesh', id: '1:10', index: 1, point: [1, 0.5, 0] }, mouse);
    fake.pickCb!({ kind: 'mesh', id: '1:10', index: 5, point: [0, 0.5, 0.5] }, mouse);
    expect(status().textContent).toBe('면적 1 m²');
    expect(app.snapshot().selected).toEqual([]);
    // 측정이 아니면 터치도 한 요소 고르기 그대로
    key('r');
    fake.pickCb!({ kind: 'mesh', id: '1:10', index: 1, point: [1, 0.5, 0] }, touch);
    fake.pickCb!(null, touch);
    expect(app.snapshot().selected).toEqual([]);
  });

  it('lists the Shift row for adding faces in the keys dialog (9th round)', async () => {
    const { root } = await opened();
    root.querySelector<HTMLButtonElement>('[aria-label="문서 메뉴"]')!.click();
    [...document.querySelectorAll<HTMLButtonElement>('.menu .menu-item')].find((b) => b.textContent === '단축키')!.click();
    await vi.waitFor(() => expect(document.querySelector('dialog .keys-list')).not.toBeNull());
    const rows = [...document.querySelectorAll('dialog .keys-list dt')].map((dt) => `${dt.textContent} ${dt.nextElementSibling!.textContent}`);
    expect(rows).toContain('Shift 면적 측정에서 Shift를 누른 채 누르면 면을 더함(터치는 누를 때마다 더함)');
    expect(rows.indexOf('R 면적 측정') + 1).toBe(rows.findIndex((r) => r.startsWith('Shift ')));
  });

  it('writes the distance status and the core label through the measure tool (8th round)', async () => {
    const { fake, key, status } = await opened();
    key('m');
    const m = { a: [0, 0, 0], b: [15.3600004, 0, 0], distance: 15.3600004, dx: 15.3600004, dy: 0, dz: 0 } as MeasureResult;
    fake.measureCb!(m);
    expect(status().textContent).toBe('거리 15360.0 mm');
    expect(fake.format!({ ...m, units: 'm' } as Parameters<MeasureFormat>[0], { lines: ['core'] } as Parameters<MeasureFormat>[1])).toEqual([
      '거리 15360.0 mm',
      'ΔX 15360.0 mm  ΔY 0.0 mm  ΔZ 0.0 mm',
    ]);
    fake.measureCb!(null);
    expect(status().textContent).toBe('두 점을 누르세요');
  });

  it('measures the plan distance and the plan angle while a storey plan is on, whatever heights the points snapped to (27차)', async () => {
    const { app, fake, key, status, release } = await opened();
    key('m');
    // 너비 1.2 m 창: 한쪽은 창턱(z 0.9), 다른 쪽은 절단면(z 1.2)에 붙었다
    const m = { a: [1, 0, 0.9], b: [2.2, 0, 1.2], distance: Math.hypot(1.2, 0.3), dx: 1.2, dy: 0, dz: 0.3 } as MeasureResult;
    const label = (): string[] => fake.format!({ ...m, units: 'm' } as Parameters<MeasureFormat>[0], { lines: ['core'] } as Parameters<MeasureFormat>[1]);
    fake.measureCb!(m);
    expect(status().textContent).toBe('거리 1236.9 mm');
    app.planStorey(4);
    // 켜고 끄면 재어 둔 글도 바뀐다
    expect(status().textContent).toBe('평면 거리 1200.0 mm');
    expect(label()).toEqual(['평면 거리 1200.0 mm', 'ΔX 1200.0 mm  ΔY 0.0 mm']);
    app.clearSection();
    expect(status().textContent).toBe('거리 1236.9 mm');
    app.planStorey(4);
    app.planStorey(null);
    expect(status().textContent).toBe('거리 1236.9 mm');
    expect(label()[1]).toBe('ΔX 1200.0 mm  ΔY 0.0 mm  ΔZ 300.0 mm');
    // 각도: 위에서 본 직각 — 점의 높이가 달라도 90°
    const corner = (): void => {
      for (const p of [[1, 0, 0], [0, 0, 1.2], [0, 2, 3]] as [number, number, number][]) {
        fake.commit(p);
        release();
      }
    };
    app.planStorey(4);
    key('a');
    corner();
    expect(status().textContent).toBe('평면 각도 90°');
    expect(fake.notes).toEqual([{ kind: 'angle', a: [0, 0, 0], b: [1, 0, 0], c: [0, 2, 0], label: '90°' }]);
    app.planStorey(null);
    key('m');
    key('a');
    corner();
    expect(status().textContent).toBe('각도 120.925°');
  });

  it('measures the face again when a section is switched on, moved or off in the app (28차)', async () => {
    const { fake, key, status } = await opened();
    key('r');
    fake.pickCb!({ kind: 'mesh', id: '1:10', index: 2, point: [0.5, 0.5, 0] }, { clicks: 1 } as PickEvent);
    const whole = status().textContent!;
    expect(whole).toMatch(/^면적 /);
    fake.cut([[1, 0, 0], 1.5]);
    const cut = status().textContent!;
    expect(cut).toMatch(/^보이는 부분 면적 /);
    expect(parseFloat(cut.replace(/^\D+/, '')) / parseFloat(whole.replace(/^\D+/, ''))).toBeCloseTo(2.5 / 3, 6);
    fake.cut();
    expect(status().textContent).toBe(whole);
  });

  it('offers the three kinds in the measure button menu, switches between them and shows the keys', async () => {
    const { root, fake, key, status } = await opened();
    const button = root.querySelector<HTMLButtonElement>('[aria-label="측정"]')!;
    expect(button.getAttribute('aria-haspopup')).toBe('menu');
    button.click();
    const items = (): HTMLButtonElement[] => [...document.querySelectorAll<HTMLButtonElement>('.menu .menu-item')];
    expect(items().map((b) => b.textContent)).toEqual(['거리 측정M', '각도 측정A', '면적 측정R', '측정 끝내기Esc']);
    expect(items()[3]!.disabled).toBe(true);
    items()[1]!.click();
    expect(status().textContent).toBe('세 점을 누르세요(가운데 점이 꼭짓점)');
    button.click();
    expect(items().map((b) => b.getAttribute('aria-checked'))).toEqual(['false', 'true', 'false', null]);
    items()[0]!.click();
    expect(status().textContent).toBe('두 점을 누르세요');
    expect(fake.measureMode).toBe(true);
    // 거리에서 A는 각도로 바꾼다(끄지 않는다)
    key('a');
    expect(status().textContent).toBe('세 점을 누르세요(가운데 점이 꼭짓점)');
    button.click();
    items()[3]!.click();
    expect(status().hidden).toBe(true);
    expect(button.classList.contains('on')).toBe(false);
  });

  it('rewrites the measure status in the new language when the language changes while a document is open (27차)', async () => {
    const { app, root, fake, key, status } = await opened();
    const change = (l: string): void => {
      setScreenLanguage(l);
      root.dispatchEvent(new CustomEvent('languagechange', { detail: l }));
    };
    key('m');
    change('de');
    expect(status().textContent).toBe('Klicken Sie auf zwei Punkte');
    fake.measureCb!({ a: [0, 0, 0], b: [1, 0, 0], distance: 1, dx: 1, dy: 0, dz: 0 } as MeasureResult);
    const texts = ['en', 'ja', 'zh-CN', 'ko', 'de'].map((l) => (change(l), status().textContent));
    expect(texts).toEqual(['Distance 1000.0 mm', '距離 1000.0 mm', '距离 1000.0 mm', '거리 1000.0 mm', 'Abstand 1000.0 mm']);
    app.planStorey(4);
    expect(status().textContent).toBe('Abstand im Grundriss 1000.0 mm');
  });

  // 35차: 지도 변환이 있는 파일에서 찍은 점의 지도 좌표(측정 값은 그대로)
  it('shows the map coordinates of the last picked point for distance and angle, and hides them when the points go away', async () => {
    // 동 = 200000 − y, 북 = 500000 + x, 높이 = 10 + z(m)
    const { app, root, fake, key, status, release } = await opened(undefined, { unit: 'm', toMetre: 1, digits: 3, rows: [[0, -1, 0, 200000], [1, 0, 0, 500000], [0, 0, 1, 10]] });
    const map = root.querySelector<HTMLElement>('.st.map')!;
    const shown = (): string | null => (map.hidden ? null : map.textContent);
    key('m');
    expect(shown()).toBeNull();
    fake.commit([1, 2, 0.5]);
    release();
    expect(shown()).toBe('찍은 점의 지도 좌표 E 199998 m · N 500001 m · H 10.5 m');
    expect(status().textContent).toBe('두 점을 누르세요');
    fake.commit([4, 6, 0.5]);
    release();
    expect(shown()).toBe('찍은 점의 지도 좌표 E 199994 m · N 500004 m · H 10.5 m');
    // 거리의 점은 코어가 쥔다: 지우면 측정 알림(null)이 온다
    fake.clearMeasure();
    fake.measureCb!(null);
    expect(shown()).toBeNull();
    key('a');
    fake.commit([1, 0, 0]);
    release();
    expect(shown()).toBe('찍은 점의 지도 좌표 E 200000 m · N 500001 m · H 10 m');
    // 층 평면에서는 점의 높이가 화면에 보이지 않는다
    app.planStorey(4);
    expect(shown()).toBe('찍은 점의 지도 좌표 E 200000 m · N 500001 m');
    key('Escape');
    expect(shown()).toBeNull();
    // 면적은 점을 찍는 측정이 아니다
    key('r');
    fake.pickCb!({ kind: 'mesh', id: '1:10', index: 1, point: [1, 0.5, 0] }, { clicks: 1 } as PickEvent);
    expect(shown()).toBeNull();
  });

  it('shows no map coordinates for a file without a map conversion', async () => {
    const { root, fake, key, release } = await opened();
    key('m');
    fake.commit([1, 2, 0.5]);
    release();
    expect(root.querySelector<HTMLElement>('.st.map')!.hidden).toBe(true);
  });

  it('shows the measure prompts and results in the screen language', async () => {
    setScreenLanguage('en');
    const { fake, key, status, release } = await opened();
    key('a');
    expect(status().textContent).toBe('Click three points (the middle one is the vertex)');
    fake.commit([1, 0, 0]);
    release();
    expect(status().textContent).toBe('Click the vertex');
    fake.commit([0, 0, 0]);
    release();
    fake.commit([0, 3, 0]);
    release();
    expect(status().textContent).toBe('Angle 90°');
    key('r');
    expect(status().textContent).toBe('Click a face to measure (hold Shift to add more faces; on touch every tap adds one)');
    fake.pickCb!({ kind: 'mesh', id: '1:10', index: 0, point: [1, 0.5, 0] }, { clicks: 1 } as PickEvent);
    expect(status().textContent).toBe('Area 3000000 mm²');
    fake.pickCb!({ kind: 'mesh', id: '1:10', index: 5, point: [0, 0.5, 0.5] }, { clicks: 1, shiftKey: true } as PickEvent);
    expect(status().textContent).toBe('Total area 4000000 mm² (2 faces)');
  });
});
