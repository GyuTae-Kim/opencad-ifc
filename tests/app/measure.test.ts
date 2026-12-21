// @vitest-environment jsdom
/**
 * 7차 각도·면적 측정: 도구(measure.ts)를 가짜 뷰어로, 앱(app.ts)을 가짜 뷰어·가짜 워커로 견준다.
 * 가짜 뷰어는 측정 도구와 앱이 쓰는 기능만 흉내 내고(찍은 점·덧그림·면 강조·고르기 알림), 나머지 함수는 아무것도 하지 않는다.
 */
import { afterEach, describe, expect, it } from 'vitest';
import type { Annotation3d, MeasureHoverSnap, MeasurePoint, Mesh3d, Pick3d, PickEvent, Viewer3d } from 'opencad-viewer3d';
import { IfcApp } from '../../src/app/app';
import { ModelClient } from '../../src/app/client';
import { fmtAngle, fmtArea } from '../../src/app/format';
import { MeasureTool, trianglesArea } from '../../src/app/measure';
import { setScreenLanguage } from '../../src/app/screen';
// 다섯 언어 사전을 번역기에 넣는다(앱 번역층 대신)
import '../../site/i18n.mjs';
import type { GeometryBatch } from '../../src/contracts';
import { FakeWorker, smallIndex, tick } from './fakes';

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
  measureMode = false;
  cleared = 0;
  hoverCbs = new Set<(s: MeasureHoverSnap | null) => void>();
  pickCb: ((p: Pick3d | null, e: PickEvent) => void) | null = null;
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
  onMeasureHoverChange(cb: (s: MeasureHoverSnap | null) => void): () => void {
    this.hoverCbs.add(cb);
    return () => this.hoverCbs.delete(cb);
  }
  setMeasureMode(on: boolean): void {
    this.measureMode = on;
    if (!on) this.points = [];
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
    const mm = { name: 'MILLIMETRE', toMetre: 0.001 };
    // 정수 자리를 줄이지 않는다(속성 칸 fmtNum과 같은 꼴)
    expect(fmtArea(6, mm)).toBe('6000000 mm²');
    expect(fmtArea(5.9999999, mm)).toBe('6000000 mm²');
    expect(fmtArea(8.1, { name: 'METRE', toMetre: 1 })).toBe('8.1 m²');
    expect(fmtArea(1, { name: 'FOOT', toMetre: 0.3048 })).toBe('10.7639 ft²');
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

function tool(unit = { name: 'MILLIMETRE', toMetre: 0.001 }, meshes: Record<string, Mesh3d> = {}) {
  const v = new FakeViewer();
  const said: (string | null)[] = [];
  const t = new MeasureTool(v, { status: (s) => said.push(s), unit: () => unit, mesh: (id) => meshes[id] });
  return { v, t, said };
}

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
});

describe('measuring in the app', () => {
  async function opened() {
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
    for (let i = 0; i < 5 && !box.worker?.last('open'); i++) await tick();
    const w = box.worker!;
    const req = w.last('open')!.req!;
    w.emit({ t: 'index', req, data: smallIndex() });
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
    for (let i = 0; i < 400 && !box.fake?.pickCb; i++) await new Promise((r) => setTimeout(r, 10));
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
    expect(status().textContent).toBe('잴 면을 누르세요');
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
    fake.pickCb!({ kind: 'mesh', id: '1:10', index: 0, point: [1, 0.5, 0] }, { clicks: 1 } as PickEvent);
    expect(status().textContent).toBe('Area 3000000 mm²');
  });
});
