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
import { boxSizeText, faceAxis, faceCenter, faceDragDistance, faceFromInput, faceInputText, faceSign, faceSlot, MIN_BOX_SIZE, moveFace } from '../../src/app/sectionbox';
import { setScreenLanguage } from '../../src/app/screen';
// 다섯 언어 사전을 번역기에 넣는다(앱 번역층 대신)
import '../../site/i18n.mjs';
import type { GeometryBatch, ModelIndexData } from '../../src/contracts';
import { FakeWorker, smallIndex, tick, until } from './fakes';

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

/** 앱이 쓰는 뷰어 기능 가운데 단면·투영·카메라 알림·그리기 방식만 흉내 낸 가짜 */
class FakeViewer {
  planes: { normal: number[]; offset: number; id?: string }[] = [];
  moves: [number, number][] = [];
  ox = 0;
  mode = 'shadedEdges';
  readonly canvas = document.createElement('canvas');
  sectionCb: ((s: SectionState | null, all: SectionState[]) => void) | null = null;
  cameraCb: ((c: CameraState) => void) | null = null;
  pickCb: ((p: Pick3d | null, e: PickEvent) => void) | null = null;
  /** 코어처럼 법선이 ±축이면 그 축을 axis로 알린다(setSections로 둔 상자·층 평면의 평면도 — 코어 makeSection) */
  get sections(): SectionState[] {
    return this.planes.map((p) => {
      const k = p.normal.findIndex((x, i) => Math.abs(x) === 1 && p.normal.every((y, j) => j === i || y === 0));
      return { normal: [...p.normal], offset: p.offset, id: p.id, axis: k < 0 ? null : 'xyz'[k] } as unknown as SectionState;
    });
  }
  /** 코어 측정 모드(12차 — 서는 동안 고른 측정이 선 뒤 걸리는지) */
  measureMode = false;
  setMeasureMode(on: boolean): void {
    this.measureMode = on;
  }
  getRenderMode(): string {
    return this.mode;
  }
  setRenderMode(m: string): void {
    this.mode = m;
  }
  async setView(): Promise<void> {}
  get section(): SectionState | null {
    return this.sections[0] ?? null;
  }
  project(p: readonly number[]): ProjectedPoint {
    return front(this.ox)(p);
  }
  /** 코어처럼 keepView 없이 새 장면을 세우면 단면을 걷고 알린다(코어 viewer.ts setScene — 첫 형상 묶음이 오면 앱이 부른다) */
  setScene(_scene: unknown, opts?: { keepView?: boolean }): void {
    if (opts?.keepView || !this.planes.length) return;
    this.planes = [];
    this.emit();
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

/**
 * 실제 앱(가짜 워커·가짜 뷰어)에 작은 모형을 연다. shift: 색인의 좌표 옮김(장면 = 모형(m) − shift),
 * beforeIndex: 색인이 오기 전(파일 읽는 중)에 할 일. 11차: storeys는 색인의 층 목록을 바꾸고, viewer 'fail'은 3D 보기 시작 실패(WebGL2 없음 —
 * 코어 생성자가 던짐), 'none'은 3D 보기 없이(noViewer), holdGeometry는 형상 묶음을 돌려준 sendGeometry()를 부를 때까지 미룬다.
 * 12차: whileStarting은 파일을 연 바로 뒤(3D 보기가 서는 중 — 뷰어 코어 조각을 받는 동안)에 할 일
 */
async function opened(
  opts: {
    shift?: [number, number, number];
    beforeIndex?: () => void;
    storeys?: ModelIndexData['storeys'];
    viewer?: 'fail' | 'none';
    holdGeometry?: boolean;
    whileStarting?: () => void;
  } = {},
) {
  document.body.innerHTML = '<div id="app"></div>';
  const root = document.getElementById('app')!;
  const box: { worker?: FakeWorker; fake?: FakeViewer } = {};
  const app = new IfcApp(root, {
    client: new ModelClient({ createModelWorker: () => (box.worker = new FakeWorker()) }),
    viewer: () => {
      if (opts.viewer === 'fail') throw new Error('WebGL2 context is not available');
      return asViewer((box.fake = new FakeViewer()));
    },
    noViewer: opts.viewer === 'none',
  });
  app.mount();
  apps.push(app);
  void app.openFile(new Blob(['ISO-10303-21;']), 'small.ifc');
  opts.whileStarting?.();
  await until(() => box.worker?.last('open'));
  const w = box.worker!;
  const req = w.last('open')!.req!;
  opts.beforeIndex?.();
  w.emit({ t: 'index', req, data: { ...smallIndex(), ...(opts.shift ? { shift: opts.shift } : {}), ...(opts.storeys ? { storeys: opts.storeys } : {}) } });
  const positions = Float32Array.from([0, 0, 0, 6, 0, 0, 6, 6, 1]);
  const batch: GeometryBatch = {
    model: 1,
    seq: 0,
    meshes: [{ key: 'wall', positions, normals: new Int8Array(positions.length), indices: Uint32Array.from([0, 1, 2]), closed: false }],
    products: [{ id: 10, pieces: [{ mesh: 'wall', color: [1, 1, 1, 1] }], bbox: Float32Array.from([0, 0, 0, 6, 6, 1]), status: 'ok' }],
    warnings: [],
  };
  const sendGeometry = async (): Promise<void> => {
    w.emit({ t: 'batch', batch });
    w.emit({ t: 'geometryDone', req, products: 1, failed: 0 });
    await tick();
  };
  if (!opts.holdGeometry) await sendGeometry();
  // 3D 보기가 서거나(가짜 뷰어가 고르기 알림을 받음) 시작 실패를 알릴 때까지
  const settled = (): boolean => (opts.viewer ? toasts(root).some((t) => t.includes('3D 보기를 시작하지 못했습니다')) || opts.viewer === 'none' : !!box.fake?.pickCb);
  await until(() => settled());
  await tick();
  const fake = box.fake!;
  const key = (k: string): void => void document.body.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  const status = (): HTMLElement => root.querySelector<HTMLElement>('.st.box')!;
  const handles = (): HTMLElement[] => [...root.querySelectorAll<HTMLElement>('.box-handles .bh')];
  const menu = (label: string): void => {
    root.querySelector<HTMLButtonElement>('[aria-label="단면"]')!.click();
    // 체크된 항목은 글 앞에 ✓가 붙으므로 항목 이름 칸으로 찾는다
    [...document.querySelectorAll<HTMLButtonElement>('.menu .menu-item')].find((b) => b.querySelector('.menu-label')!.textContent === label)!.click();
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
  return { app, root, fake, key, status, handles, menu, barButton, drag, sendGeometry };
}

/** 알림 글들 */
const toasts = (root: HTMLElement): string[] => [...root.querySelectorAll('.toast .toast-text')].map((t) => t.textContent ?? '');

describe('section box handles in the app', () => {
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

/** 단면 메뉴를 열어 항목 이름 → aria-checked(라디오 항목이 아니면 null, 막힌 항목은 'disabled')를 읽고 닫는다 */
function readMenu(root: HTMLElement): Record<string, string | null> {
  const btn = root.querySelector<HTMLButtonElement>('[aria-label="단면"]')!;
  btn.click();
  const out: Record<string, string | null> = {};
  for (const b of document.querySelectorAll<HTMLButtonElement>('.menu .menu-item')) out[b.querySelector('.menu-label')!.textContent!] = b.disabled ? 'disabled' : b.getAttribute('aria-checked');
  btn.click();
  return out;
}

/** 층 목록에서 그 층 줄의 칩(「이 층만 보기」·「평면」) — 목록은 다시 그려지므로 그때마다 찾는다 */
function storeyChip(root: HTMLElement, storey: string, label: string): HTMLButtonElement {
  const row = [...root.querySelectorAll('.plist.storeys .plist-row')].find((r) => r.querySelector('.plist-name .ftext')?.textContent === storey)!;
  return [...row.querySelectorAll<HTMLButtonElement>('.chip')].find((b) => b.textContent === label)!;
}

describe('section state in the menu and the buttons (10차)', () => {
  const none = { '단면 X': 'false', '단면 Y': 'false', '단면 Z(수평)': 'false', '섹션 박스(고른 것 둘레)': 'false' };

  it('checks the axis section or the section box that is on, nothing in a storey plan, and lights the section button while a cut is on', async () => {
    const { root, fake, menu } = await opened();
    const lit = (): boolean => root.querySelector<HTMLButtonElement>('[aria-label="단면"]')!.classList.contains('on');
    // 어긋남을 하나씩 세도록 soft로 본다
    expect.soft(readMenu(root), '처음').toEqual({ ...none, '단면 끄기': 'disabled' });
    expect.soft(lit(), '처음 단추').toBe(false);
    menu('단면 Y');
    expect.soft(readMenu(root), '축 단면').toEqual({ ...none, '단면 Y': 'true', '단면 끄기': null });
    expect.soft(lit(), '축 단면 단추').toBe(true);
    // 섹션 박스: 코어는 상자의 첫 평면(+x)을 축 단면 x로 알린다 — 「단면 X」가 아니라 「섹션 박스」에 체크
    menu('섹션 박스(고른 것 둘레)');
    expect(fake.sections[0]!.axis).toBe('x');
    let m = readMenu(root);
    expect.soft(m['단면 X'], '섹션 박스 중 단면 X').toBe('false');
    expect.soft(m['섹션 박스(고른 것 둘레)'], '섹션 박스 중 섹션 박스').toBe('true');
    expect.soft(lit(), '섹션 박스 단추').toBe(true);
    // 층 평면 보기: 수평 평면 하나(코어는 축 단면 z로 알린다) — 축 단면도 섹션 박스도 아니다
    storeyChip(root, '1층', '평면').click();
    expect(fake.sections.map((s) => [s.id, s.axis])).toEqual([['plan', 'z']]);
    expect(storeyChip(root, '1층', '평면').getAttribute('aria-pressed')).toBe('true');
    m = readMenu(root);
    expect.soft(m['단면 Z(수평)'], '층 평면 중 단면 Z').toBe('false');
    expect.soft(m['단면 끄기'], '층 평면 중 단면 끄기').toBe(null);
    expect.soft(lit(), '층 평면 단추').toBe(true);
    // 단면 메뉴로 끄면 층 목록의 「평면」 눌림도 걷는다(층 격리는 그대로)
    menu('단면 끄기');
    expect(fake.planes).toEqual([]);
    expect.soft(storeyChip(root, '1층', '평면').getAttribute('aria-pressed'), '끈 뒤 평면 칩').toBe('false');
    expect.soft(storeyChip(root, '1층', '이 층만 보기').getAttribute('aria-pressed'), '끈 뒤 층만 칩').toBe('true');
    expect.soft(root.querySelector<HTMLElement>('.st.iso')!.hidden, '끈 뒤 격리 글').toBe(false);
    expect.soft(lit(), '끈 뒤 단추').toBe(false);
    expect.soft(readMenu(root), '끈 뒤').toEqual({ ...none, '단면 끄기': 'disabled' });
  });

  it('leaves the storey plan when only elements outside that storey are shown (23차)', async () => {
    // 전에는 1층 평면의 자른 높이가 남아, 2층 「이 층만 보기」를 누르면 2층이 모두 잘려 빈 화면이었다
    const { app, root, fake } = await opened();
    const chips = (): string[] => ['1층', '2층'].flatMap((s) => ['이 층만 보기', '평면'].filter((c) => storeyChip(root, s, c).getAttribute('aria-pressed') === 'true').map((c) => `${s} ${c}`));
    storeyChip(root, '1층', '평면').click();
    expect(fake.planes.map((p) => p.offset)).toEqual([1.2]);
    storeyChip(root, '2층', '이 층만 보기').click();
    expect.soft(fake.planes, '다른 층만 보기').toEqual([]);
    expect.soft(chips(), '다른 층만 보기').toEqual(['2층 이 층만 보기']);
    expect.soft(root.querySelector('.st.iso')!.textContent).toContain('2층');
    // 그 층의 것만 추려 보는 동안은 층 평면 그대로
    storeyChip(root, '1층', '평면').click();
    app.select([10, 13]);
    app.isolateSelected();
    expect.soft(chips(), '그 층의 벽과 다른 층 슬래브').toEqual(['1층 평면']);
    expect.soft(fake.planes.map((p) => p.offset)).toEqual([1.2]);
    // 다른 층의 슬래브만 보면 끈다
    app.select([13]);
    app.isolateSelected();
    expect.soft(fake.planes, '다른 층 슬래브만').toEqual([]);
    expect.soft(chips(), '다른 층 슬래브만').toEqual([]);
  });

  it('keeps X-ray on when it was turned on while the file was still being read', async () => {
    const xray = (): HTMLButtonElement => document.querySelector<HTMLButtonElement>('[aria-label="X-ray"]')!;
    const { fake } = await opened({
      beforeIndex: () => void document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'x', bubbles: true, cancelable: true })),
    });
    expect(xray().getAttribute('aria-pressed')).toBe('true');
    // 고른 것이 없으니 뷰어 전체 X-ray 그리기
    expect(fake.mode).toBe('xray');
    // 한 번 누르면 단추와 X-ray가 함께 꺼진다
    xray().click();
    expect(xray().getAttribute('aria-pressed')).toBe('false');
    expect(fake.mode).toBe('shadedEdges');
  });
});

describe('section box typed in numbers (10차)', () => {
  const dialog = (): HTMLDialogElement | null => document.querySelector<HTMLDialogElement>('dialog.box-dlg');
  const inputs = (): HTMLInputElement[] => [...dialog()!.querySelectorAll<HTMLInputElement>('input')];
  const enter = (el: HTMLElement): void => void el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  const dlgButton = (label: string): HTMLButtonElement => [...dialog()!.querySelectorAll<HTMLButtonElement>('.dlg-foot button')].find((b) => b.textContent === label)!;
  const m = { name: 'METRE', toMetre: 1 };

  it('writes a face in model coordinates of the model length unit and reads it back (pure)', () => {
    expect(faceInputText(1.23456, 0, m, [0, 0, 0])).toBe('1.235');
    expect(faceInputText(-0.0001, 2, m, [0, 0, 0])).toBe('0');
    // 장면 = 모형(m) − shift: 보일 때 shift를 더한다(1879.9999… → 1880)
    expect(faceInputText(-0.12, 1, mm, [0, 2, 0])).toBe('1880');
    expect(faceFromInput('1880', 1, mm, [0, 2, 0])).toBeCloseTo(-0.12);
    // 속성 칸과 같은 수 읽기(26차부터 쉼표는 화면 언어를 따른다 — 한국어는 천 단위, 독일어는 소수점)
    expect(faceFromInput(' 1,500 ', 0, mm, [0, 0, 0])).toBe(1.5);
    expect(faceFromInput('1,5', 0, m, [0, 0, 0])).toBeNull();
    setScreenLanguage('de');
    expect(faceFromInput('1,5', 0, m, [0, 0, 0])).toBe(1.5);
    setScreenLanguage('ko');
    expect(faceFromInput('', 0, m, [0, 0, 0])).toBeNull();
    expect(faceFromInput('3 m', 0, m, [0, 0, 0])).toBeNull();
  });

  it('shows the six faces in model coordinates and moves only the faces typed in', async () => {
    const { fake, status, menu, barButton } = await opened({ shift: [1, 2, 0] });
    menu('섹션 박스(고른 것 둘레)');
    barButton('범위 입력').click();
    expect(dialog()!.querySelector('h2')!.textContent).toBe('섹션 박스 범위');
    // 칸 이름은 줄(X·Y·Z)과 칸(최소·최대) 머리 글
    const names = inputs().map((i) => i.getAttribute('aria-labelledby')!.split(' ').map((id) => document.getElementById(id)!.textContent).join(' '));
    expect(names).toEqual(['X 최소', 'X 최대', 'Y 최소', 'Y 최대', 'Z 최소', 'Z 최대']);
    // 장면 상자 [−0.12, −0.12, −0.12, 6.12, 6.12, 1.12](m)에 shift (1, 2, 0)을 더한 모형 좌표(mm)
    expect(inputs().map((i) => i.value)).toEqual(['880', '7120', '1880', '8120', '-120', '1120']);
    expect(dialog()!.textContent).toContain('여섯 면의 자리를 모형 좌표(mm)로 넣습니다.');
    expect(document.activeElement).toBe(inputs()[0]);
    // X 최대만 8000 mm(장면 7 m)로 — Enter. 다른 다섯 면은 옮기지 않는다
    // 쉼표를 어떻게 읽는지 적용하기 전에 보인다(26차)
    const said = (): HTMLElement => dialog()!.querySelector<HTMLElement>('.note')!;
    expect(said().hidden).toBe(true);
    inputs()[1]!.value = '8,000';
    inputs()[1]!.dispatchEvent(new Event('input', { bubbles: true }));
    expect([said().textContent, said().hidden]).toEqual(['쉼표를 천 단위로 읽음: 8000', false]);
    enter(inputs()[1]!);
    expect(dialog()).toBeNull();
    expect(fake.moves).toEqual([[0, 7]]);
    expect(fake.box()).toEqual([-0.12, -0.12, -0.12, 7, 6.12, 1.12]);
    expect(status().textContent).toBe('섹션 박스 X 7120.0 mm · Y 6240.0 mm · Z 1240.0 mm');
    // 다시 열면 옮긴 자리. 「적용」 단추. 한국어에서 소수점으로 쓴 쉼표는 넘겨짚지 않는다
    barButton('범위 입력').click();
    expect(inputs()[1]!.value).toBe('8000');
    inputs()[4]!.value = '-50,5';
    dlgButton('적용').click();
    expect(dialog()!.querySelector('.form-error')!.textContent).toBe('쉼표는 천 단위에만 쓰고 소수점은 마침표로 넣어 주세요(예: 1,200.5)');
    inputs()[4]!.value = '-50.5';
    dlgButton('적용').click();
    expect(dialog()).toBeNull();
    expect(fake.moves.slice(1).map(([i]) => i)).toEqual([5]);
    expect(fake.box()[2]).toBeCloseTo(-0.0505);
    // 처음 크기로는 만든 상자로
    barButton('처음 크기로').click();
    expect(fake.box()).toEqual([-0.12, -0.12, -0.12, 6.12, 6.12, 1.12]);
  });

  it('keeps the dialog open with the reason on a wrong number and closes without a change on Esc or Cancel', async () => {
    const { fake, menu, barButton } = await opened();
    menu('섹션 박스(고른 것 둘레)');
    barButton('범위 입력').click();
    const msg = (): HTMLElement => dialog()!.querySelector<HTMLElement>('.form-error')!;
    inputs()[2]!.value = '큰 값';
    dlgButton('적용').click();
    expect(dialog()).not.toBeNull();
    expect(msg().textContent).toBe('수를 넣어 주세요');
    expect(msg().getAttribute('role')).toBe('alert');
    expect(inputs()[2]!.getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(inputs()[2]);
    // 고쳐 쓰면 까닭을 걷는다
    inputs()[2]!.value = '0';
    inputs()[2]!.dispatchEvent(new Event('input', { bubbles: true }));
    expect(msg().textContent).toBe('');
    expect(inputs()[2]!.hasAttribute('aria-invalid')).toBe(false);
    // 최대가 최소보다 1 cm 넘게 크지 않으면(Z 최소 1115 mm · 최대 1120 mm) 두고 알린다
    inputs()[4]!.value = '1115';
    enter(inputs()[4]!);
    expect(msg().textContent).toBe('최대가 최소보다 1 cm 이상 커야 합니다');
    expect([4, 5].map((k) => inputs()[k]!.getAttribute('aria-invalid'))).toEqual(['true', 'true']);
    expect(document.activeElement).toBe(inputs()[4]);
    expect(fake.moves).toEqual([]);
    // Esc(대화 상자 cancel): 바꾸지 않고 닫는다
    dialog()!.dispatchEvent(new Event('cancel', { cancelable: true }));
    expect(dialog()).toBeNull();
    // 「취소」도
    barButton('범위 입력').click();
    expect(inputs().map((i) => i.value)).toEqual(['-120', '6120', '-120', '6120', '-120', '1120']);
    inputs()[0]!.value = '0';
    dlgButton('취소').click();
    expect(dialog()).toBeNull();
    expect(fake.moves).toEqual([]);
    // 맞은편과 정확히 1 cm는 받는다
    barButton('범위 입력').click();
    inputs()[4]!.value = '1110';
    enter(inputs()[4]!);
    expect(dialog()).toBeNull();
    expect(fake.box()[2]).toBeCloseTo(1.11);
  });
});

describe('storey plan chip is pressed only while the plan is really cut (11차)', () => {
  /** 층 줄의 높이 글 */
  const storeyHeight = (root: HTMLElement, storey: string): string =>
    [...root.querySelectorAll('.plist.storeys .plist-row')].find((r) => r.querySelector('.plist-name .ftext')?.textContent === storey)!.querySelector('.plist-name .sub')!.textContent ?? '';

  for (const viewer of ['fail', 'none'] as const)
    it(`does not press 「평면」 and tells why without a 3D view (${viewer === 'fail' ? 'WebGL2 could not start' : 'no 3D view'})`, async () => {
      const { root } = await opened({ viewer });
      storeyChip(root, '2층', '평면').click();
      // 전에는 칩이 눌리고 그 층만 격리됐지만 자르는 것은 없었다
      expect.soft(storeyChip(root, '2층', '평면').getAttribute('aria-pressed'), '평면 칩').toBe('false');
      expect.soft(storeyChip(root, '2층', '이 층만 보기').getAttribute('aria-pressed'), '층만 칩').toBe('false');
      expect.soft(root.querySelector<HTMLElement>('.st.iso')!.hidden, '격리 글').toBe(true);
      expect.soft(toasts(root), '알림').toContain('3D 보기가 없어 층 평면으로 자를 수 없습니다(WebGL2가 필요합니다).');
    });

  it('keeps the plan cut and the top view when the first geometry arrives after 「평면」 was pressed', async () => {
    const { root, fake, sendGeometry } = await opened({ holdGeometry: true });
    storeyChip(root, '2층', '평면').click();
    expect(fake.planes).toEqual([{ normal: [0, 0, 1], offset: 4.2, id: 'plan' }]);
    // 첫 형상 묶음은 새 장면이라 코어가 단면을 걷는다 — 앱이 층 평면을 다시 건다
    await sendGeometry();
    expect.soft(fake.planes, '첫 형상 뒤 평면').toEqual([{ normal: [0, 0, 1], offset: 4.2, id: 'plan' }]);
    expect.soft(storeyChip(root, '2층', '평면').getAttribute('aria-pressed'), '평면 칩').toBe('true');
    expect.soft(root.querySelector<HTMLButtonElement>('[aria-label="단면"]')!.classList.contains('on'), '단면 단추').toBe(true);
  });

  it('does not cut at an unknown storey height and shows no 「NaN」 height', async () => {
    const { root, fake } = await opened({
      storeys: [
        { node: 3, id: 4, name: '1층', elevation: 0 },
        { node: 7, id: 5, name: '2층', elevation: NaN },
      ],
    });
    expect.soft(storeyHeight(root, '1층'), '1층 높이 글').toBe('0 mm');
    expect.soft(storeyHeight(root, '2층'), '2층 높이 글').toBe('');
    storeyChip(root, '2층', '평면').click();
    expect.soft(fake.planes, '평면').toEqual([]);
    expect.soft(storeyChip(root, '2층', '평면').getAttribute('aria-pressed'), '평면 칩').toBe('false');
    expect.soft(toasts(root), '알림').toContain('이 층의 바닥 높이를 알 수 없어 층 평면으로 자를 수 없습니다.');
  });
});

describe('section menu and measuring tell why without a 3D view (12차)', () => {
  // 13차: 전체 보기·표준 뷰도 같은 글로 알린다
  const NO_VIEW = '3D 보기가 없어 전체 보기·표준 뷰·단면·측정을 쓸 수 없습니다(WebGL2가 필요합니다).';
  const measureButton = (root: HTMLElement): HTMLButtonElement => root.querySelector<HTMLButtonElement>('[aria-label="측정"]')!;
  const measureStatus = (root: HTMLElement): HTMLElement => root.querySelector<HTMLElement>('.st.measure')!;
  const measureMenu = (root: HTMLElement, label: string): void => {
    measureButton(root).click();
    [...document.querySelectorAll<HTMLButtonElement>('.menu .menu-item')].find((b) => b.querySelector('.menu-label')!.textContent === label)!.click();
  };
  const pressM = (): void => void document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'm', bubbles: true, cancelable: true }));
  /** 알림을 모두 닫는다(알림은 넷까지만 쌓인다) */
  const clearToasts = (root: HTMLElement): void => root.querySelectorAll('.toast').forEach((t) => t.remove());

  for (const viewer of ['fail', 'none'] as const)
    it(`tells why for the section menu and the measures (${viewer === 'fail' ? 'WebGL2 could not start' : 'no 3D view'})`, async () => {
      const { root, menu, key } = await opened({ viewer });
      // 전에는 단면 메뉴가 아무 알림 없이 닫혔다
      for (const item of ['단면 X', '단면 Y', '단면 Z(수평)', '섹션 박스(고른 것 둘레)']) {
        clearToasts(root);
        menu(item);
        expect.soft(toasts(root), item).toEqual([NO_VIEW]);
        expect.soft(root.querySelector<HTMLElement>('.section-bar')!.hidden, `${item} 단면 막대`).toBe(true);
        expect.soft(root.querySelector('[aria-label="단면"]')!.classList.contains('on'), `${item} 단면 단추`).toBe(false);
      }
      // 전에는 측정 단추가 눌리고 상태 막대에 「두 점을 누르세요」가 떴지만 누를 3D 보기가 없었다
      for (const [how, pick] of [
        ['M', () => key('m')],
        ['A', () => key('a')],
        ['R', () => key('r')],
        ['메뉴 거리 측정', () => measureMenu(root, '거리 측정')],
        ['메뉴 면적 측정', () => measureMenu(root, '면적 측정')],
      ] as [string, () => void][]) {
        clearToasts(root);
        pick();
        expect.soft(toasts(root), how).toEqual([NO_VIEW]);
        expect.soft(measureButton(root).classList.contains('on'), `${how} 측정 단추`).toBe(false);
        expect.soft(measureStatus(root).hidden, `${how} 측정 안내`).toBe(true);
      }
    });

  for (const viewer of ['fail', 'none'] as const)
    it(`tells why for 「전체 보기」 (button and F) and every standard view (${viewer === 'fail' ? 'WebGL2 could not start' : 'no 3D view'}) (13차)`, async () => {
      const { root, key } = await opened({ viewer });
      const viewsMenu = (label: string): void => {
        root.querySelector<HTMLButtonElement>('[aria-label="표준 뷰"]')!.click();
        [...document.querySelectorAll<HTMLButtonElement>('.menu .menu-item')].find((b) => b.querySelector('.menu-label')!.textContent === label)!.click();
      };
      // 전에는 전체 보기·표준 뷰가 아무 알림 없이 돌아왔다(메뉴만 닫힘)
      for (const [how, run] of [
        ['F', () => key('f')],
        ['전체 보기 단추', () => root.querySelector<HTMLButtonElement>('[aria-label="전체 보기"]')!.click()],
        ...['남동 등각', '위', '앞', '뒤', '왼쪽', '오른쪽', '아래'].map((label): [string, () => void] => [`표준 뷰 ${label}`, () => viewsMenu(label)]),
      ] as [string, () => void][]) {
        clearToasts(root);
        run();
        expect.soft(toasts(root), how).toEqual([NO_VIEW]);
      }
    });

  it('drops a measure picked while the 3D view was starting when it could not start, and tells why', async () => {
    const { root } = await opened({ viewer: 'fail', whileStarting: pressM });
    // 전에는 시작하지 못한 뒤에도 측정 단추가 눌리고 「두 점을 누르세요」가 남았다
    expect.soft(measureButton(root).classList.contains('on'), '측정 단추').toBe(false);
    expect.soft(measureStatus(root).hidden, '측정 안내').toBe(true);
    expect.soft(toasts(root), '알림').toContain(NO_VIEW);
  });

  it('still keeps a measure picked while the 3D view was starting and turns it on once the view is up', async () => {
    const { root, fake } = await opened({ whileStarting: pressM });
    expect.soft(fake.measureMode, '측정 모드').toBe(true);
    expect.soft(measureButton(root).classList.contains('on'), '측정 단추').toBe(true);
    expect.soft(measureStatus(root).textContent, '측정 안내').toBe('두 점을 누르세요');
    expect.soft(toasts(root), '알림').not.toContain(NO_VIEW);
  });
});
