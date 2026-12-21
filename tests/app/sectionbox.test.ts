// @vitest-environment jsdom
/**
 * 9차 섹션 박스 손잡이: 순수 셈(면 차례·가운데·옮기기·끌기 거리·크기 글)과 앱(가짜 뷰어·가짜 워커)에서 손잡이 놓기·끌기·Esc·처음 크기로·끄기.
 * 가짜 뷰어는 정면(+y를 보는) 평행 투영(화면 x = 100 + 50·x, 화면 y = 300 − 50·z, 깊이 = 10 + y)과 단면 평면 목록만 흉내 낸다.
 */
import { afterEach, describe, expect, it } from 'vitest';
import type { CameraState, Pick3d, PickEvent, ProjectedPoint, SectionState, Viewer3d } from 'opencad-viewer3d';
import { IfcApp } from '../../src/app/app';
import { ModelClient } from '../../src/app/client';
import { boxPlanes, type Box6 } from '../../src/app/section';
import { boxSizeText, faceAxis, faceCenter, faceDragDistance, faceSign, faceSlot, MIN_BOX_SIZE, moveFace } from '../../src/app/sectionbox';
import { setScreenLanguage } from '../../src/app/screen';
// 다섯 언어 사전을 번역기에 넣는다(앱 번역층 대신)
import '../../site/i18n.mjs';
import type { GeometryBatch } from '../../src/contracts';
import { FakeWorker, smallIndex, tick } from './fakes';

const apps: IfcApp[] = [];

afterEach(() => {
  for (const app of apps.splice(0)) app.closeToStart();
  setScreenLanguage('ko');
  document.body.innerHTML = '';
});

/** 정면 평행 투영(눈은 −y 쪽, +y를 본다). ox: 화면 옮김(카메라가 바뀐 것처럼) */
function front(ox = 0): (p: readonly number[]) => ProjectedPoint {
  return (p) => {
    const x = 100 + ox + 50 * p[0]!, y = 300 - 50 * p[2]!;
    const onScreen = x >= 0 && x <= 800 && y >= 0 && y <= 600;
    return { x, y, depth: 10 + p[1]!, behind: false, onScreen, occluded: false, visible: onScreen };
  };
}

const mm = { name: 'MILLIMETRE', toMetre: 0.001 };

describe('section box faces (pure)', () => {
  const b: Box6 = [0, 0, 0, 4, 2, 1];

  it('numbers the faces in the order of boxPlanes (the core plane index)', () => {
    boxPlanes(b).forEach((p, i) => {
      expect(p.normal[faceAxis(i)], p.id).toBe(faceSign(i));
      expect(Math.abs(p.offset), p.id).toBe(b[faceSlot(i)]);
    });
    expect(faceCenter(b, 0)).toEqual([4, 1, 0.5]);
    expect(faceCenter(b, 3)).toEqual([2, 0, 0.5]);
    expect(faceCenter(b, 5)).toEqual([2, 1, 0]);
  });

  it('moves one face and keeps it MIN_BOX_SIZE away from the opposite face', () => {
    expect(moveFace(b, 0, 5)).toEqual([0, 0, 0, 5, 2, 1]);
    expect(moveFace(b, 1, -1)).toEqual([-1, 0, 0, 4, 2, 1]);
    expect(moveFace(b, 0, -3)[3]).toBe(MIN_BOX_SIZE);
    expect(moveFace(b, 5, 7)[2]).toBe(1 - MIN_BOX_SIZE);
    expect(b).toEqual([0, 0, 0, 4, 2, 1]);
  });

  it('turns a screen drag into a distance along the outward normal, or the vertical drag when the normal faces the eye', () => {
    const p = front();
    const d = (i: number, dx: number, dy: number): number => faceDragDistance(p, faceCenter(b, i), faceAxis(i), faceSign(i), dx, dy, 0.04);
    // ±x: 화면 오른쪽이 +x(50화소 = 1 m), 바깥으로 끌면 양수
    expect(d(0, 50, 0)).toBeCloseTo(1);
    expect(d(1, -50, 0)).toBeCloseTo(1);
    expect(d(1, 25, 7)).toBeCloseTo(-0.5);
    // ±z: 화면 위가 +z
    expect(d(4, 0, -100)).toBeCloseTo(2);
    expect(d(5, 0, -100)).toBeCloseTo(-2);
    // ±y는 눈 쪽을 바로 향한다: 위로 끌면 눈 쪽(−y) — 앞면(−y)은 바깥, 뒷면(+y)은 안쪽
    expect(d(3, 0, -50)).toBeCloseTo(1);
    expect(d(2, 0, -50)).toBeCloseTo(-1);
    expect(d(2, 80, 0)).toBe(0);
    // 면 가운데가 눈 뒤이거나 투영할 수 없으면 옮기지 않는다
    expect(faceDragDistance(() => ({ x: 0, y: 0, depth: -1, behind: true }), [0, 0, 0], 0, 1, 50, 0, 0.04)).toBe(0);
    expect(faceDragDistance(() => null, [0, 0, 0], 0, 1, 50, 0, 0.04)).toBe(0);
  });

  it('writes the box size in the model length unit like the distance measure', () => {
    expect(boxSizeText([-0.12, -0.12, -0.12, 6.12, 6.12, 1.12], mm)).toBe('섹션 박스 X 6240.0 mm · Y 6240.0 mm · Z 1240.0 mm');
    expect(boxSizeText([0, 0, 0, 4, 2.5, 1], { name: 'METRE', toMetre: 1 })).toBe('섹션 박스 X 4.000 m · Y 2.500 m · Z 1.000 m');
  });
});

/** 앱이 쓰는 뷰어 기능 가운데 단면·투영·카메라 알림만 흉내 낸 가짜 */
class FakeViewer {
  planes: { normal: number[]; offset: number; id?: string }[] = [];
  moves: [number, number][] = [];
  ox = 0;
  readonly canvas = document.createElement('canvas');
  sectionCb: ((s: SectionState | null, all: SectionState[]) => void) | null = null;
  cameraCb: ((c: CameraState) => void) | null = null;
  pickCb: ((p: Pick3d | null, e: PickEvent) => void) | null = null;
  get sections(): SectionState[] {
    return this.planes.map((p) => ({ normal: [...p.normal], offset: p.offset, id: p.id }) as unknown as SectionState);
  }
  get section(): SectionState | null {
    return this.sections[0] ?? null;
  }
  project(p: readonly number[]): ProjectedPoint {
    return front(this.ox)(p);
  }
  setSections(list: readonly { normal: readonly number[]; offset: number; id?: string }[] | null): void {
    this.planes = (list ?? []).map((p) => ({ normal: [...p.normal], offset: p.offset, id: p.id }));
    this.emit();
  }
  setSectionAxis(axis: 'x' | 'y' | 'z'): void {
    this.planes = [{ normal: axis === 'x' ? [1, 0, 0] : axis === 'y' ? [0, 1, 0] : [0, 0, 1], offset: 0 }];
    this.emit();
  }
  /** world 위치(그 축 좌표): 음의 법선 평면은 offset = −위치 */
  setSectionPosition(value: number, opts: { world?: boolean; index?: number }): void {
    const p = this.planes[opts.index ?? 0]!;
    this.moves.push([opts.index ?? 0, value]);
    p.offset = p.normal.some((x) => x < 0) ? -value : value;
    this.emit();
  }
  onSectionChange(cb: (s: SectionState | null, all: SectionState[]) => void): () => void {
    this.sectionCb = cb;
    return () => (this.sectionCb = null);
  }
  onCameraChange(cb: (c: CameraState) => void): () => void {
    this.cameraCb = cb;
    return () => (this.cameraCb = null);
  }
  onPick(cb: (p: Pick3d | null, e: PickEvent) => void): () => void {
    this.pickCb = cb;
    return () => (this.pickCb = null);
  }
  private emit(): void {
    this.sectionCb?.(this.section, this.sections);
  }
  /** 지금 평면들이 자르는 상자(+x −x +y −y +z −z 차례) */
  box(): number[] {
    const o = this.planes.map((p) => p.offset);
    return [-o[1]!, -o[3]!, -o[5]!, o[0]!, o[2]!, o[4]!];
  }
}

const asViewer = (f: FakeViewer): Viewer3d =>
  new Proxy(f, {
    get: (t, k) => (k in t ? Reflect.get(t, k, t) : typeof k === 'string' && !['then'].includes(k) ? () => undefined : undefined),
  }) as unknown as Viewer3d;

describe('section box handles in the app', () => {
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
    const positions = Float32Array.from([0, 0, 0, 6, 0, 0, 6, 6, 1]);
    const batch: GeometryBatch = {
      model: 1,
      seq: 0,
      meshes: [{ key: 'wall', positions, normals: new Int8Array(positions.length), indices: Uint32Array.from([0, 1, 2]), closed: false }],
      products: [{ id: 10, pieces: [{ mesh: 'wall', color: [1, 1, 1, 1] }], bbox: Float32Array.from([0, 0, 0, 6, 6, 1]), status: 'ok' }],
      warnings: [],
    };
    w.emit({ t: 'batch', batch });
    w.emit({ t: 'geometryDone', req, products: 1, failed: 0 });
    for (let i = 0; i < 400 && !box.fake?.pickCb; i++) await new Promise((r) => setTimeout(r, 10));
    await tick();
    const fake = box.fake!;
    const key = (k: string): void => void document.body.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
    const status = (): HTMLElement => root.querySelector<HTMLElement>('.st.box')!;
    const handles = (): HTMLElement[] => [...root.querySelectorAll<HTMLElement>('.box-handles .bh')];
    const menu = (label: string): void => {
      root.querySelector<HTMLButtonElement>('[aria-label="단면"]')!.click();
      [...document.querySelectorAll<HTMLButtonElement>('.menu .menu-item')].find((b) => b.textContent === label)!.click();
    };
    const barButton = (label: string): HTMLButtonElement => [...root.querySelectorAll<HTMLButtonElement>('.section-bar button')].find((b) => b.textContent === label)!;
    /** 손잡이 i를 (dx, dy)만큼 끈다(놓지 않으면 up = false) */
    const drag = (i: number, moves: [number, number][], up = true): void => {
      const el = handles()[i]!;
      const ev = (type: string, x: number, y: number): MouseEvent => {
        const e = new MouseEvent(type, { clientX: x, clientY: y, bubbles: true, cancelable: true });
        Object.defineProperty(e, 'pointerId', { value: 7 });
        return e;
      };
      let x = 400, y = 300;
      el.dispatchEvent(ev('pointerdown', x, y));
      for (const [dx, dy] of moves) el.dispatchEvent(ev('pointermove', (x += dx), (y += dy)));
      if (up) el.dispatchEvent(ev('pointerup', x, y));
    };
    return { app, root, fake, key, status, handles, menu, barButton, drag };
  }

  it('puts a handle on each face centre of the box around the selection and shows the size in the status bar', async () => {
    const { fake, status, handles, menu } = await opened();
    expect(status().hidden).toBe(true);
    menu('섹션 박스(고른 것 둘레)');
    expect(fake.planes.map((p) => p.id)).toEqual(['box+x', 'box-x', 'box+y', 'box-y', 'box+z', 'box-z']);
    // 형상 상자 [0, 0, 0, 6, 6, 1]에 여유 0.12 m(가장 긴 변의 2%)
    expect(fake.box()).toEqual([-0.12, -0.12, -0.12, 6.12, 6.12, 1.12]);
    expect(handles()).toHaveLength(6);
    expect(handles().every((el) => !el.hidden)).toBe(true);
    expect(handles()[0]!.style.transform).toBe('translate(406px, 275px)');
    expect(handles()[4]!.style.transform).toBe('translate(250px, 244px)');
    expect(handles()[0]!.classList.contains('bh-x')).toBe(true);
    // 눈에 가까운 앞면(−y)의 손잡이가 같은 자리의 뒷면(+y) 손잡이 위
    expect(Number(handles()[3]!.style.zIndex)).toBeGreaterThan(Number(handles()[2]!.style.zIndex));
    expect(status().hidden).toBe(false);
    expect(status().textContent).toBe('섹션 박스 X 6240.0 mm · Y 6240.0 mm · Z 1240.0 mm');
  });

  it('drags a face along its normal, restores it on Esc and goes back to the first size', async () => {
    const { fake, key, status, handles, menu, barButton, drag } = await opened();
    menu('섹션 박스(고른 것 둘레)');
    // +x 손잡이를 오른쪽으로 50화소 = 1 m(다른 면은 그대로)
    drag(0, [[30, 0], [20, 0]], false);
    expect(fake.box()[3]).toBeCloseTo(7.12);
    expect(fake.box().filter((_, k) => k !== 3)).toEqual([-0.12, -0.12, -0.12, 6.12, 1.12]);
    expect(fake.moves.every(([i]) => i === 0)).toBe(true);
    expect(status().textContent).toBe('섹션 박스 X 7240.0 mm · Y 6240.0 mm · Z 1240.0 mm');
    expect(handles()[0]!.style.transform).toBe('translate(456px, 275px)');
    expect(handles()[0]!.classList.contains('on')).toBe(true);
    // Esc: 끌던 면을 누르기 전 자리로(그 뒤 같은 포인터의 이동은 받지 않는다)
    key('Escape');
    expect(fake.box()[3]).toBeCloseTo(6.12);
    expect(status().textContent).toBe('섹션 박스 X 6240.0 mm · Y 6240.0 mm · Z 1240.0 mm');
    expect(handles()[0]!.classList.contains('on')).toBe(false);
    handles()[0]!.dispatchEvent(new MouseEvent('pointermove', { clientX: 900, clientY: 300 }));
    expect(fake.box()[3]).toBeCloseTo(6.12);
    // 위 면(+z)을 위로 끌고 놓은 뒤 「처음 크기로」
    drag(4, [[0, -25]]);
    expect(fake.box()[5]).toBeCloseTo(1.62);
    expect(status().textContent).toBe('섹션 박스 X 6240.0 mm · Y 6240.0 mm · Z 1740.0 mm');
    key('Escape');
    expect(fake.box()[5]).toBeCloseTo(1.62);
    barButton('처음 크기로').click();
    expect(fake.box()).toEqual([-0.12, -0.12, -0.12, 6.12, 6.12, 1.12]);
  });

  it('keeps a face 1 cm away from the opposite one and moves it back only once the drag comes back past it', async () => {
    const { fake, status, menu, barButton, drag } = await opened();
    menu('섹션 박스(고른 것 둘레)');
    // −x 손잡이를 안쪽(오른쪽)으로 20 m 끌면 맞은편 면(6.12) 1 cm 앞에서 멈춘다
    drag(1, [[1000, 0]]);
    expect(fake.box()[0]).toBeCloseTo(6.11);
    expect(status().textContent).toBe('섹션 박스 X 10.0 mm · Y 6240.0 mm · Z 1240.0 mm');
    // 한 끌기 안에서 되돌아오면 막히기 전 좌표(−0.12 + 20 = 19.88)에서 센다 — 19 m 되돌아오면 0.88(막힌 자리 6.11에서 19 m가 아니다)
    barButton('처음 크기로').click();
    expect(fake.box()[0]).toBeCloseTo(-0.12);
    drag(1, [[1000, 0], [-950, 0]]);
    expect(fake.box()[0]).toBeCloseTo(0.88);
  });

  it('follows the camera, ends with the box and gives way to another section', async () => {
    const { fake, status, handles, menu, barButton } = await opened();
    menu('섹션 박스(고른 것 둘레)');
    fake.ox = 200;
    fake.cameraCb!({} as CameraState);
    expect(handles()[0]!.style.transform).toBe('translate(606px, 275px)');
    // 화면 밖 면은 숨긴다
    fake.ox = 500;
    fake.cameraCb!({} as CameraState);
    expect(handles()[0]!.hidden).toBe(true);
    expect(handles()[1]!.hidden).toBe(false);
    barButton('섹션 박스 끄기').click();
    expect(fake.planes).toEqual([]);
    expect(handles().every((el) => el.hidden)).toBe(true);
    expect(status().hidden).toBe(true);
    // 다시 만든 뒤 축 단면으로 바꾸면 손잡이를 걷는다
    menu('섹션 박스(고른 것 둘레)');
    expect(status().hidden).toBe(false);
    menu('단면 X');
    expect(handles().every((el) => el.hidden)).toBe(true);
    expect(status().hidden).toBe(true);
  });

  it('shows the box size in the screen language', async () => {
    setScreenLanguage('en');
    const { status, menu } = await opened();
    menu('섹션 박스(고른 것 둘레)');
    expect(status().textContent).toBe('Section box X 6240.0 mm · Y 6240.0 mm · Z 1240.0 mm');
  });
});
