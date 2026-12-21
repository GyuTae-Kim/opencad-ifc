/**
 * 각도·면적 측정(7차 — README 「아직 안 되는 것」 첫 줄). 거리 측정(M)은 뷰어 코어의 내장 측정 그대로이고, 이 모듈은 그 곁의 두 모드를 맡는다.
 *
 * - 각도(A): 세 점(첫 점 · 꼭짓점 · 끝점 — 가운데 점이 꼭짓점)의 사잇각. 점 찍기와 붙잡기(꼭짓점·모서리·가운데 점)는 코어 측정 모드에 맡기고,
 *   캔버스를 뗀 뒤(코어가 누르기를 처리한 다음) 코어가 찍은 점을 가져와 코어 측정을 비운다 — 코어의 두 점 거리 글은 그리지 않는다.
 *   찍은 팔·각과 마우스·펜 미리 보기(onMeasureHoverChange)는 코어 측정 덧그림(setAnnotations의 angle·distance·point)으로 그린다.
 * - 면적(R): 누른 면(고르기 Pick3d의 그물 삼각형)과 같은 평면에서 변을 맞대고 이어진 삼각형 무리의 넓이. 면 셈은 코어 고르기 미리 강조와 같은
 *   planarFace라 강조한 면(setPickPreview)과 잰 면이 같다. 삼각형 수 한도 없이 면 전체를 센다(크기로 자르지 않는다).
 * 값은 장면 좌표(m)에서 셈해 모형 길이 단위로 보인다(각도는 도 — format.ts fmtAngle·fmtArea). 3D 보기와 함께 나눠 받는다(viewerkit.ts — 첫 화면 JS 밖).
 * 상태 막대 글은 한국어 원문으로 넘기고(null = 그 모드의 첫 안내) 앱이 화면 언어로 옮긴다.
 */
import { angleAt, type Annotation3d, type MeasureHoverSnap, type Mesh3d, type Pick3d, type Viewer3d } from 'opencad-viewer3d';
import { planarFace } from 'opencad-viewer3d/pickpreview';
import { fmtAngle, fmtArea } from './format';

export type MeasureKind = 'distance' | 'angle' | 'area';

type P3 = [number, number, number];

/** 측정 도구가 쓰는 뷰어 기능(Viewer3d의 일부 — 시험은 가짜로) */
export type MeasureViewer = Pick<Viewer3d, 'measurePoints' | 'clearMeasure' | 'setAnnotations' | 'setPickPreview' | 'onMeasureHoverChange'>;

export interface MeasureHost {
  /** 상태 막대 글(한국어 원문). null이면 그 모드의 첫 안내 */
  status(text: string | null): void;
  /** 모형 길이 단위 */
  unit(): { name: string; toMetre: number };
  /** 그물 id → 장면에 넣은 그물(없으면 undefined) */
  mesh(id: string): Mesh3d | undefined;
}

/** 같은 자리(장면 m — 1 nm 안)인지: 같은 점을 두 번 찍으면 팔 길이가 0이라 각을 정할 수 없다 */
const same = (p: readonly number[], q: readonly number[]): boolean => Math.hypot(p[0]! - q[0]!, p[1]! - q[1]!, p[2]! - q[2]!) <= 1e-9;

/** 꼭짓점 v에서 p·q로 가는 두 팔의 각 덧그림(글은 「90°」 꼴) */
function angleNote(v: P3, p: P3, q: readonly number[]): Annotation3d {
  return { kind: 'angle', a: v, b: p, c: q, label: fmtAngle(angleAt(v, p, q)) };
}

/**
 * 삼각형들의 넓이 합(순수). matrix(열 우선 4×4, Mesh3d.matrix)가 있으면 그 선형 부분으로 변을 옮겨 셈한다 — 사상 항목(IfcMappedItem)의 배율이 넓이에 든다.
 * 그물 원점(origin)은 옮김뿐이라 넓이와 상관없다
 */
export function trianglesArea(positions: ArrayLike<number>, indices: ArrayLike<number> | undefined, tris: Iterable<number>, matrix?: ArrayLike<number>): number {
  const at = (t: number, k: number): number => (indices ? indices[t * 3 + k]! : t * 3 + k);
  const m = matrix;
  let sum = 0;
  for (const t of tris) {
    const a = at(t, 0) * 3, b = at(t, 1) * 3, c = at(t, 2) * 3;
    let ux = positions[b]! - positions[a]!, uy = positions[b + 1]! - positions[a + 1]!, uz = positions[b + 2]! - positions[a + 2]!;
    let vx = positions[c]! - positions[a]!, vy = positions[c + 1]! - positions[a + 1]!, vz = positions[c + 2]! - positions[a + 2]!;
    if (m) {
      [ux, uy, uz] = [m[0]! * ux + m[4]! * uy + m[8]! * uz, m[1]! * ux + m[5]! * uy + m[9]! * uz, m[2]! * ux + m[6]! * uy + m[10]! * uz];
      [vx, vy, vz] = [m[0]! * vx + m[4]! * vy + m[8]! * vz, m[1]! * vx + m[5]! * vy + m[9]! * vz, m[2]! * vx + m[6]! * vy + m[10]! * vz];
    }
    sum += Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
  }
  return sum;
}

export class MeasureTool {
  private kind: MeasureKind | null = null;
  /** 각도: 찍은 점(첫 점 · 꼭짓점 · 끝점) */
  private pts: P3[] = [];
  /** 면적: 잰 면을 보이는 중 */
  private shown = false;
  private hoverOff: (() => void) | null = null;

  constructor(
    private readonly v: MeasureViewer,
    private readonly host: MeasureHost,
  ) {}

  /** 측정 종류를 바꾼다(null이면 끈다). 그리던 것은 지운다. 코어 측정 모드 켜기·끄기는 앱 몫(거리·각도는 켜고 면적은 끈다) */
  setKind(kind: MeasureKind | null): void {
    this.reset();
    this.kind = kind;
    if (kind === 'angle') this.hoverOff ??= this.v.onMeasureHoverChange((s) => this.hover(s));
    else {
      this.hoverOff?.();
      this.hoverOff = null;
    }
  }

  /** Esc: 그리던 측정(찍은 점·잰 면)을 지운다. 지운 것이 있으면 true — 없으면 앱이 측정을 끝낸다 */
  cancel(): boolean {
    const had = this.pts.length > 0 || this.shown;
    if (had) this.reset();
    return had;
  }

  /** 캔버스를 뗀 뒤(코어가 누르기를 처리한 다음): 각도 모드면 코어가 붙잡아 찍은 점을 가져오고 코어 측정을 비운다 */
  afterPointer(): void {
    if (this.kind !== 'angle') return;
    const got = this.v.measurePoints;
    const last = got[got.length - 1];
    if (!last) return;
    this.v.clearMeasure();
    this.addPoint([last.point[0], last.point[1], last.point[2]]);
  }

  /** 각도 점 하나를 더한다(세 점이 다 찼으면 새 각을 시작한다). 앞 점과 같은 자리면 버린다 */
  addPoint(p: P3): void {
    if (this.kind !== 'angle') return;
    if (this.pts.length >= 3) this.pts = [];
    const prev = this.pts[this.pts.length - 1];
    if (prev && same(prev, p)) return;
    this.pts.push(p);
    this.draw(null);
    const [a, v, c] = this.pts;
    this.host.status(!v ? '꼭짓점을 누르세요' : !c ? '끝점을 누르세요' : `각도 ${fmtAngle(angleAt(v, a!, c))}`);
  }

  /** 면적 모드의 고르기: 누른 면을 재거나(그물 면) 지운다(빈 곳·선·단면의 잘린 면) */
  pickFace(p: Pick3d | null): void {
    if (this.kind !== 'area') return;
    this.reset();
    if (p?.section) return this.host.status('단면의 잘린 면은 잴 수 없습니다. 형상의 면을 누르세요');
    const m = p?.kind === 'mesh' ? this.host.mesh(p.id) : undefined;
    const face = p && m ? planarFace(m.positions, m.indices, p.index, Infinity) : null;
    if (!p || !m || !face) return this.host.status(null);
    const text = fmtArea(trianglesArea(m.positions, m.indices, face.tris, m.matrix), this.host.unit());
    this.v.setPickPreview(p);
    this.v.setAnnotations([{ kind: 'point', a: p.point, label: text }]);
    this.shown = true;
    this.host.status(`면적 ${text}`);
  }

  private hover(s: MeasureHoverSnap | null): void {
    if (this.kind !== 'angle' || !this.pts.length || this.pts.length >= 3) return;
    this.draw(s ? s.point : null);
  }

  /** 찍은 점과 미리 보기 점(마우스·펜 커서 아래 붙잡은 점)을 덧그림으로 */
  private draw(hover: readonly number[] | null): void {
    const [a, v, c] = this.pts;
    let note: Annotation3d | null = null;
    if (a && v && c) note = angleNote(v, a, c);
    else if (a && v) note = hover && !same(hover, v) ? angleNote(v, a, hover) : { kind: 'distance', a, b: v, label: '' };
    else if (a) note = hover && !same(hover, a) ? { kind: 'distance', a, b: hover, label: '' } : { kind: 'point', a, label: '' };
    this.v.setAnnotations(note ? [note] : null);
  }

  private reset(): void {
    this.pts = [];
    this.shown = false;
    this.v.setAnnotations(null);
    this.v.setPickPreview(null);
  }
}
