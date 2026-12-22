/**
 * 각도·면적 측정(7차 — README 「아직 안 되는 것」 첫 줄). 거리 측정(M)은 뷰어 코어의 내장 측정 그대로이고, 이 모듈은 그 곁의 두 모드와
 * 세 측정의 수 꼴(거리 글 distanceLines도 — 8차)을 맡는다.
 *
 * - 각도(A): 세 점(첫 점 · 꼭짓점 · 끝점 — 가운데 점이 꼭짓점)의 사잇각. 점 찍기와 붙잡기(꼭짓점·모서리·가운데 점)는 코어 측정 모드에 맡기고,
 *   캔버스를 뗀 뒤(코어가 누르기를 처리한 다음) 코어가 찍은 점을 가져와 코어 측정을 비운다 — 코어의 두 점 거리 글은 그리지 않는다.
 *   찍은 팔·각과 마우스·펜 미리 보기(onMeasureHoverChange)는 코어 측정 덧그림(setAnnotations의 angle·distance·point)으로 그린다.
 * - 면적(R): 누른 면(고르기 Pick3d의 그물 삼각형)과 같은 평면에서 변을 맞대고 이어진 삼각형 무리의 넓이. 면 셈은 코어 고르기 미리 강조와 같은
 *   planarFace라 강조한 면(setPickPreview)과 잰 면이 같다. 삼각형 수 한도 없이 면 전체를 센다(크기로 자르지 않는다).
 *   8차: Shift·Ctrl·⌘를 누른 채 누르면 면을 합계에 더하고 이미 든 면이면 뺀다(앱 고르기의 더하기 규칙과 같다). 잰 면마다 그 넓이 글과 테두리 강조
 *   (setHighlightSegments)를 두고 상태 막대는 합계를 보인다. 마우스·펜 아래 면은 미리 강조한다(watchHover → hoverFace).
 * 값은 장면 좌표(m)에서 셈해 거리는 모형 길이 단위, 각도는 도, 면적은 모형 넓이 단위(8차 — AREAUNIT)로 보이고, float32 그물의 끝자리 잡음은 유효 숫자로 걷는다(8차).
 * 3D 보기와 함께 나눠 받는다(viewerkit.ts — 첫 화면 JS 밖: 수 꼴과 포인터 미리 강조도 그래서 여기 둔다).
 * 상태 막대 글은 한국어 원문으로 넘기고(null = 그 모드의 첫 안내) 앱이 화면 언어로 옮긴다.
 */
import { angleAt, type Annotation3d, type MeasureHoverSnap, type Mesh3d, type Pick3d, type Viewer3d } from 'opencad-viewer3d';
import { planarFace } from 'opencad-viewer3d/pickpreview';
import { lengthDecimals, unitSymbol } from './format';

export type MeasureKind = 'distance' | 'angle' | 'area';

type P3 = [number, number, number];

/** 측정 도구가 쓰는 뷰어 기능(Viewer3d의 일부 — 시험은 가짜로) */
export type MeasureViewer = Pick<
  Viewer3d,
  'measurePoints' | 'clearMeasure' | 'setAnnotations' | 'setPickPreview' | 'setHighlightSegments' | 'onMeasureHoverChange' | 'pick' | 'canvas'
>;

/** 길이 단위(contracts ModelIndexData.lengthUnit — 이름은 기호나 MILLIMETRE 같은 이름) */
export interface LengthUnit {
  name: string;
  toMetre: number;
}

/** 넓이 단위: 화면 기호(m²·ft²)와 m² 배율(contracts ModelIndexData.areaUnit과 같은 꼴) */
export interface AreaUnit {
  name: string;
  toSquareMetre: number;
}

export interface MeasureHost {
  /** 상태 막대 글(한국어 원문). null이면 그 모드의 첫 안내 */
  status(text: string | null): void;
  /** 모형 단위: 길이(거리 글)와 넓이(면적 글 — 8차 AREAUNIT, 없으면 길이 단위의 제곱: measureAreaUnit) */
  units(): { length: LengthUnit; area?: AreaUnit | null };
  /** 그물 id → 장면에 넣은 그물(없으면 undefined) */
  mesh(id: string): Mesh3d | undefined;
  /** 층 평면 보기인지(27차 — 거리·각도를 평면에서 잰다) */
  plan?(): boolean;
}

/**
 * 측정 값(그물에서 셈한 거리·각도·면적)의 유효 숫자. 8차: 장면 그물은 float32(유효 숫자 7자리 남짓)라 셈한 값의 끝자리는 잡음이다 —
 * 정수 자리를 지키는 fmtNum(속성 칸의 파일 값)으로 쓰면 면적이 「15360001 mm²」처럼 보였다. 한 자리를 덜어 6자리로 줄인다
 */
const MEASURE_DIGITS = 6;

/**
 * 측정 수(유효 숫자 MEASURE_DIGITS — 정수 자리도 줄이고 소수 끝 0은 지움, 지수 꼴 「1e-9」로 쓰지 않음).
 * maxDec: 소수 자리 한도(각도는 4자리 — 0°·180° 가까이의 잡음은 상대 자리로 걷히지 않는다). 「-0」은 「0」
 */
export function fmtMeasured(v: number, maxDec = 20): string {
  if (!Number.isFinite(v)) return String(v);
  const r = Number(v.toPrecision(MEASURE_DIGITS));
  if (r === 0) return '0';
  const int = Math.floor(Math.log10(Math.abs(r))) + 1;
  const s = r.toFixed(Math.min(maxDec, Math.max(0, MEASURE_DIGITS - int)));
  const t = s.includes('.') ? s.replace(/\.?0+$/, '') : s;
  return t === '-0' ? '0' : t;
}

/**
 * 측정 길이(장면 m) → 모형 단위 글. 소수 자리는 층 높이 글(format.ts fmtLength — mm 1자리, m 3자리)과 같되 유효 숫자(MEASURE_DIGITS)를 넘지 않는다 —
 * 원점에서 먼 점 사이처럼 float32 잡음이 소수 자리에 들면 걷는다(8차). 잡음으로 생긴 「-0.0」은 「0.0」
 */
export function fmtMeasureLength(metres: number, unit: LengthUnit): string {
  const k = unit.toMetre > 0 ? unit.toMetre : 1;
  const v = Number((metres / k).toPrecision(MEASURE_DIGITS));
  if (!Number.isFinite(v)) return `${v} ${unitSymbol(unit.name)}`;
  const int = v === 0 ? 1 : Math.floor(Math.log10(Math.abs(v))) + 1;
  const s = v.toFixed(Math.max(0, Math.min(lengthDecimals(k), MEASURE_DIGITS - int)));
  return `${/^-0(\.0*)?$/.test(s) ? s.slice(1) : s} ${unitSymbol(unit.name)}`;
}

/** 각(라디안) → 도 글(「90°」 — 측정 수 꼴, 소수 4자리까지, 기호는 붙여 씀). 7차 각도 측정 */
export function fmtAngle(rad: number): string {
  return `${fmtMeasured((rad * 180) / Math.PI, 4)}°`;
}

/**
 * 면적 측정 단위(8차): 색인의 넓이 단위(ModelIndexData.areaUnit — IfcUnitAssignment AREAUNIT, 속성 칸 Qto 넓이와 같은 읽기).
 * 그 칸이 없거나(옛 워커·시험 대역) 배율이 깨졌으면 길이 단위의 제곱(7차 그대로)
 */
export function measureAreaUnit(length: LengthUnit, area?: AreaUnit | null): AreaUnit {
  if (area && area.name && area.toSquareMetre > 0 && Number.isFinite(area.toSquareMetre)) return area;
  const k = length.toMetre > 0 ? length.toMetre : 1;
  return { name: `${unitSymbol(length.name)}²`, toSquareMetre: k * k };
}

/** 장면 넓이(m²) → 넓이 단위 글(「15.36 m²」 — 측정 수 꼴). 7차 면적 측정, 8차 모형 넓이 단위·유효 숫자 */
export function fmtArea(m2: number, unit: AreaUnit): string {
  const k = unit.toSquareMetre > 0 ? unit.toSquareMetre : 1;
  return `${fmtMeasured(m2 / k)} ${unit.name}`;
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

/** 면적 합계에 든 면 하나 */
interface MeasuredFace {
  /** 그물 id와 면 삼각형(더하기로 그 면을 다시 누르면 뺀다) */
  id: string;
  tris: readonly number[];
  /** 넓이(장면 m²) */
  m2: number;
  /** 누른 고르기(면 미리 강조·넓이 글 자리) */
  pick: Pick3d;
  /** 테두리 변(장면 좌표 xyz,xyz…) */
  edges: number[];
}

/** 그물 좌표의 점들(xyz…) → 장면 좌표(Mesh3d: 장면 = origin + position, matrix가 있으면 matrix · (origin + position)) */
export function meshToScene(m: Pick<Mesh3d, 'origin' | 'matrix'>, pts: ArrayLike<number>): number[] {
  const o = m.origin, t = m.matrix;
  const out: number[] = new Array(pts.length);
  for (let i = 0; i + 2 < pts.length; i += 3) {
    let x = pts[i]! + (o?.[0] ?? 0), y = pts[i + 1]! + (o?.[1] ?? 0), z = pts[i + 2]! + (o?.[2] ?? 0);
    if (t) [x, y, z] = [t[0]! * x + t[4]! * y + t[8]! * z + t[12]!, t[1]! * x + t[5]! * y + t[9]! * z + t[13]!, t[2]! * x + t[6]! * y + t[10]! * z + t[14]!];
    out[i] = x;
    out[i + 1] = y;
    out[i + 2] = z;
  }
  return out;
}

export class MeasureTool {
  private kind: MeasureKind | null = null;
  /** 각도: 찍은 점(첫 점 · 꼭짓점 · 끝점) */
  private pts: P3[] = [];
  /** 면적: 잰 면(합계에 든 차례) */
  private faces: MeasuredFace[] = [];
  /** 면적: 지금 미리 강조한 고르기의 열쇠(마우스를 옮길 때 같은 삼각형이면 다시 그리지 않는다) */
  private previewKey = '';
  private hoverOff: (() => void) | null = null;

  constructor(
    private readonly v: MeasureViewer,
    private readonly host: MeasureHost,
  ) {}

  /**
   * 거리 측정 글 두 줄(코어 setMeasureFormat — 첫 줄은 한국어 원문 「거리 …」라 앱이 옮긴다, 둘째 줄은 ΔX·ΔY·ΔZ). 8차: 유효 숫자로 줄인 측정 길이.
   * 층 평면 보기에서는 위에서 본 수평 거리(27차): 붙잡은 두 점의 높이가 바닥·창턱·절단면으로 서로 달라도 화면에는 보이지 않아,
   * 전에는 너비 36 in 창이 「39.917 in」였다. 층 평면 DXF에서 같은 두 점을 잰 값과 같다
   */
  distanceLines(m: { distance: number; dx: number; dy: number; dz: number }): [string, string] {
    const u = this.host.units().length;
    if (this.host.plan?.()) return [`평면 거리 ${fmtMeasureLength(Math.hypot(m.dx, m.dy), u)}`, `ΔX ${fmtMeasureLength(m.dx, u)}  ΔY ${fmtMeasureLength(m.dy, u)}`];
    return [`거리 ${fmtMeasureLength(m.distance, u)}`, `ΔX ${fmtMeasureLength(m.dx, u)}  ΔY ${fmtMeasureLength(m.dy, u)}  ΔZ ${fmtMeasureLength(m.dz, u)}`];
  }

  /**
   * 면적 모드에서 el(캔버스를 품은 칸) 위 포인터 아래를 프레임마다 한 번 골라 그 면을 미리 강조한다(hoverFace — 8차).
   * 누른 채 끌기(화면 돌리기)와 터치는 보지 않고, 포인터가 칸을 떠나면 잰 면의 강조로 돌린다
   */
  watchHover(el: HTMLElement): void {
    let at: { x: number; y: number; type: string } | null = null;
    let frame = 0;
    el.addEventListener('pointermove', (e) => {
      if (this.kind !== 'area' || e.buttons || e.pointerType === 'touch') return;
      at = { x: e.clientX, y: e.clientY, type: e.pointerType || 'mouse' };
      frame ||= requestAnimationFrame(() => {
        frame = 0;
        if (this.kind !== 'area' || !at) return;
        const r = this.v.canvas.getBoundingClientRect();
        this.hoverFace(this.v.pick(at.x - r.left, at.y - r.top, at.type));
      });
    });
    el.addEventListener('pointerleave', () => this.hoverFace(null));
  }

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
    const had = this.pts.length > 0 || this.faces.length > 0;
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

  /** 층 평면 보기에서는 각의 점들을 첫 점 높이로 모은다(27차 — 붙잡은 점의 높이가 달라도 위에서 본 각) */
  private level(p: readonly number[]): P3 {
    return [p[0]!, p[1]!, this.pts[0] && this.host.plan?.() ? this.pts[0][2] : p[2]!];
  }

  /** 각도 점 하나를 더한다(세 점이 다 찼으면 새 각을 시작한다). 앞 점과 같은 자리면 버린다 */
  addPoint(at: P3): void {
    if (this.kind !== 'angle') return;
    if (this.pts.length >= 3) this.pts = [];
    const p = this.level(at);
    const prev = this.pts[this.pts.length - 1];
    if (prev && same(prev, p)) return;
    this.pts.push(p);
    this.draw(null);
    const [a, v, c] = this.pts;
    if (!v || !c) return this.host.status(v ? '끝점을 누르세요' : '꼭짓점을 누르세요');
    const deg = fmtAngle(angleAt(v, a!, c));
    this.host.status(this.host.plan?.() ? `평면 각도 ${deg}` : `각도 ${deg}`);
  }

  /**
   * 면적 모드의 고르기: 누른 면을 재거나(그물 면) 지운다(빈 곳·선·단면의 잘린 면).
   * add(Shift·Ctrl·⌘ — 앱 고르기의 더하기와 같은 키)면 그 면을 합계에 더하고, 이미 든 면이면 빼며, 빈 곳·선은 잰 면을 그대로 둔다(8차)
   */
  pickFace(p: Pick3d | null, add = false): void {
    if (this.kind !== 'area') return;
    if (p?.section) {
      if (!add) this.reset();
      return this.host.status('단면의 잘린 면은 잴 수 없습니다. 형상의 면을 누르세요');
    }
    const m = p?.kind === 'mesh' ? this.host.mesh(p.id) : undefined;
    const face = p && m ? planarFace(m.positions, m.indices, p.index, Infinity) : null;
    if (!p || !m || !face) {
      if (add && this.faces.length) return;
      this.reset();
      return this.host.status(null);
    }
    const at = add ? this.faces.findIndex((f) => f.id === p.id && f.tris.includes(p.index)) : -1;
    if (at >= 0) this.faces.splice(at, 1);
    else {
      const f: MeasuredFace = { id: p.id, tris: face.tris, m2: trianglesArea(m.positions, m.indices, face.tris, m.matrix), pick: { ...p, point: [p.point[0], p.point[1], p.point[2]] }, edges: meshToScene(m, face.edges) };
      this.faces = add ? [...this.faces, f] : [f];
    }
    this.show();
  }

  /**
   * 면적 모드에서 마우스·펜 아래의 고르기(watchHover가 프레임마다 고른 것 — null이면 커서가 떠났거나 빈 곳): 그물 면이면 그 면을 미리 강조하고,
   * 아니면 마지막으로 잰 면의 강조로 돌린다(8차). 고르기·잰 면은 바꾸지 않는다
   */
  hoverFace(p: Pick3d | null): void {
    if (this.kind !== 'area') return;
    const face = p && p.kind === 'mesh' && !p.section && this.host.mesh(p.id) ? p : null;
    this.preview(face ?? this.faces[this.faces.length - 1]?.pick ?? null);
  }

  /** 잰 면들을 그린다: 마지막 면 미리 강조, 면마다 넓이 글, 모든 면 테두리, 상태 막대에 넓이(둘 이상이면 합계와 면 수) */
  private show(): void {
    const faces = this.faces;
    const last = faces[faces.length - 1];
    if (!last) {
      this.reset();
      return this.host.status(null);
    }
    const u = this.host.units();
    const unit = measureAreaUnit(u.length, u.area);
    this.preview(last.pick);
    this.v.setAnnotations(faces.map((f): Annotation3d => ({ kind: 'point', a: f.pick.point, label: fmtArea(f.m2, unit) })));
    // 테두리: 첫 점을 원점으로 둔 상대 좌표(float32 정밀도 — 코어 SegmentHighlightOptions.origin)
    const all = faces.flatMap((f) => f.edges);
    const base: P3 = [all[0] ?? 0, all[1] ?? 0, all[2] ?? 0];
    const rel = new Float32Array(all.length);
    for (let i = 0; i < all.length; i++) rel[i] = all[i]! - base[i % 3]!;
    this.v.setHighlightSegments(rel.length >= 6 ? rel : null, { origin: base });
    const sum = faces.reduce((s, f) => s + f.m2, 0);
    this.host.status(faces.length > 1 ? `면적 합계 ${fmtArea(sum, unit)}(면 ${faces.length}개)` : `면적 ${fmtArea(sum, unit)}`);
  }

  /** 면 미리 강조(같은 그물·삼각형이면 다시 그리지 않는다) */
  private preview(p: Pick3d | null): void {
    const key = p ? `${p.id}#${p.index}` : '';
    if (key === this.previewKey) return;
    this.previewKey = key;
    this.v.setPickPreview(p);
  }

  private hover(s: MeasureHoverSnap | null): void {
    if (this.kind !== 'angle' || !this.pts.length || this.pts.length >= 3) return;
    this.draw(s ? this.level(s.point) : null);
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
    this.faces = [];
    this.previewKey = '';
    this.v.setAnnotations(null);
    this.v.setPickPreview(null);
    this.v.setHighlightSegments(null);
  }
}
