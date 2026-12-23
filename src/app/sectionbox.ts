/**
 * 섹션 박스 손잡이(9차 — README 「아직 안 되는 것」 첫 줄 「손잡이로 크기를 바꾸지 못합니다」).
 * 섹션 박스는 코어 단면 평면 여섯(setSections — section.ts boxPlanes 차례 +x −x +y −y +z −z)이고, 이 도구는 상자 여섯 면의 가운데에
 * 손잡이(3D 보기 위의 DOM 점)를 두어 마우스·펜·손가락으로 끌면 그 면만 법선 방향으로 옮긴다(setSectionPosition world — 다른 다섯 면은 그대로).
 * - 손잡이 자리: 면 가운데를 코어 project로 화면에 옮긴다(카메라·단면이 바뀔 때마다 place). 눈 뒤·화면 밖이면 숨기고, 눈에 가까운 면의 손잡이가 위.
 *   코어 sectionHandle(평면 번호)은 장면 가운데를 평면에 내린 점이라 고른 요소 둘레의 작은 상자에서는 면 밖에 놓이므로 쓰지 않는다.
 * - 끌기: 화면 끌기를 면 가운데에서 잰 법선의 화면 방향 성분으로 세계 거리로 바꾼다(faceDragDistance — 코어 sectionDragDistance와 같은 규칙:
 *   법선이 눈 쪽을 거의 바로 향하면 세로 끌기, 위로 끌면 눈 쪽). 맞은편 면과는 MIN_BOX_SIZE를 남겨 면끼리 넘어가지 않는다.
 * - 상자를 두는 동안 상태 막대에 상자 크기(X·Y·Z — 모형 길이 단위, 거리 측정 글과 같은 꼴 fmtMeasureLength)를 보이고 끄는 동안 맞춘다.
 *   Esc(cancelDrag)는 끌던 면을 누르기 전 자리로, reset은 처음 만든 크기로 돌린다.
 * - 수치 입력(10차 — README 「아직 안 되는 것」 「키보드·수치 입력 없음」): 단면 막대 「범위 입력」이 여섯 면의 자리를 모형 좌표(모형 길이 단위)로 넣는
 *   대화 상자를 연다(boxRangeDialog). 결정(2026-12-21 — 원칙: 이 앱의 다른 대화 상자·키보드 규칙과 같게): 손잡이에 초점을 주고 화살표로 옮기는 대신
 *   「주소로 열기」(openurl.ts addressDialog)와 같은 꼴 — Enter·「적용」은 확인 뒤 닫고, 틀린 칸은 까닭을 상자 안(role=alert)에 보이며 그 칸에 초점·aria-invalid,
 *   Esc·「취소」는 바꾸지 않고 닫는다. 손잡이는 눈 뒤·화면 밖이면 숨어 초점을 잃고, 화면에서 옮기는 쪽이 카메라마다 달라 화살표의 뜻이 서지 않는다.
 *   대화 상자는 여섯 면 모두에 키보드만으로 닿고 값도 정확히 넣는다.
 * - 돌린 상자(55차): 상자는 Z 둘레로 turn만큼 돌린 틀(sectionturn.ts)의 Box6이다. 손잡이와 끌기는 틀의 점을 장면으로 돌려 화면에 옮긴 것이고, 범위 입력의 X·Y는
 *   모형 원점에서 돌린 축을 따라 잰 값이다(단면 DXF의 도면 좌표와 같다). 단면을 켜고 끄고 돌리는 것은 sectiontool.ts.
 * 3D 보기와 함께 나눠 받는다(viewerkit.ts — 첫 화면 JS 밖). 상태 막대 글은 한국어 원문으로 넘기고 앱이 화면 언어로 옮긴다.
 */
import type { ProjectedPoint, Viewer3d } from 'opencad-viewer3d';
import { dialogFrame, h, openDialog } from './dom';
import { lengthDecimals, readNumber, unitSymbol } from './format';
import { fmtMeasureLength, type LengthUnit } from './measure';
import { BOX_IDS, isBoxSections, type Box6 } from './section';
import { degText, fromTurn, intoTurn } from './sectionturn';

/** 도구가 쓰는 뷰어 기능(Viewer3d의 일부 — 시험은 가짜로) */
export type SectionBoxViewer = Pick<Viewer3d, 'project' | 'setSectionPosition' | 'sections'>;

export interface SectionBoxHost {
  /** 상태 막대 글(한국어 원문). null이면 감춘다 */
  status(text: string | null): void;
  /** 모형 길이 단위(contracts ModelIndexData.lengthUnit) */
  unit(): LengthUnit;
  /** 장면 좌표 = 모형 좌표(m) − shift(contracts ModelIndexData.shift). 수치 입력(10차)은 모형 좌표로 보인다 */
  shift(): Shift;
}

type Shift = readonly number[];

type P3 = [number, number, number];
type Project = (p: readonly number[]) => Pick<ProjectedPoint, 'x' | 'y' | 'depth' | 'behind'> | null;

/** 면끼리 이만큼(장면 m — 1 cm)은 떨어져 있게 한다: 넘어가면 모든 것이 잘려 상자를 다시 찾기 어렵다 */
export const MIN_BOX_SIZE = 0.01;

/** 면 i(boxPlanes 차례)의 축(0 x · 1 y · 2 z) */
export const faceAxis = (i: number): number => i >> 1;
/** 면 i의 바깥 법선 쪽(+1 최대 쪽 · −1 최소 쪽) */
export const faceSign = (i: number): 1 | -1 => (i % 2 === 0 ? 1 : -1);
/** 면 i의 좌표가 든 Box6 칸(최대 쪽 축 + 3, 최소 쪽 축) */
export const faceSlot = (i: number): number => faceAxis(i) + (i % 2 === 0 ? 3 : 0);

/** 면 i의 가운데(장면 좌표) */
export function faceCenter(b: Box6, i: number): P3 {
  const c: P3 = [(b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2];
  c[faceAxis(i)] = b[faceSlot(i)];
  return c;
}

/** 면 i를 좌표 value로 옮긴 상자(맞은편 면과 MIN_BOX_SIZE를 남긴다) */
export function moveFace(b: Box6, i: number, value: number): Box6 {
  const out = [...b] as Box6;
  const k = faceAxis(i);
  out[faceSlot(i)] = faceSign(i) > 0 ? Math.max(value, b[k] + MIN_BOX_SIZE) : Math.min(value, b[k + 3] - MIN_BOX_SIZE);
  return out;
}

/**
 * 화면 끌기(dx, dy — CSS 화소) → 면을 바깥 법선(축 axis, 쪽 sign) 방향으로 옮길 세계 거리. c = 면 가운데, step = 화면 방향을 잴 짧은 세계 길이.
 * 법선이 화면에 드러나면 그 화면 방향 성분을, 법선의 화면 길이가 다른 축의 1/5보다 짧으면(눈 쪽을 거의 바로 향함) 세로 끌기를 쓴다(위로 끌면 눈 쪽) —
 * 코어 단면 손잡이(sectionDragDistance)와 같은 규칙. 셈할 수 없으면(면 가운데가 눈 뒤 등) 0
 */
export function faceDragDistance(project: Project, c: readonly number[], axis: number, sign: 1 | -1, dx: number, dy: number, step: number): number {
  const along = (k: number, t: number): ReturnType<Project> => {
    const p = [c[0]!, c[1]!, c[2]!];
    p[k] = p[k]! + t;
    return project(p);
  };
  const a = project(c);
  const b = along(axis, sign * step);
  if (!a || a.behind || !b || b.behind || !(step > 0)) return 0;
  const ex = b.x - a.x, ey = b.y - a.y;
  const len = Math.hypot(ex, ey);
  let side = 0;
  for (let k = 0; k < 3; k++) {
    if (k === axis) continue;
    const q = along(k, step);
    if (q && !q.behind) side = Math.max(side, Math.hypot(q.x - a.x, q.y - a.y));
  }
  if (len > 1e-9 && len >= side * 0.2) return ((dx * ex + dy * ey) / len) * (step / len);
  if (!(side > 1e-9)) return 0;
  return ((-dy * step) / side) * (b.depth < a.depth ? 1 : -1);
}

/** 상태 막대의 상자 크기 글(한국어 원문 — 「섹션 박스 X 6240.0 mm · Y … · Z …」, 돌렸으면 앞에 「17.3° 돌린 」) */
export function boxSizeText(b: Box6, unit: LengthUnit, turn = 0): string {
  const [x, y, z] = [0, 1, 2].map((k) => fmtMeasureLength(b[k + 3]! - b[k]!, unit));
  return turn ? `${degText(turn)}° 돌린 섹션 박스 X ${x} · Y ${y} · Z ${z}` : `섹션 박스 X ${x} · Y ${y} · Z ${z}`;
}

/**
 * 수치 입력 칸 글(10차): 장면 좌표(축 axis)에 shift를 더한 모형 좌표를 모형 길이 단위로, 소수 자리는 층 높이 글(format.ts fmtLength)처럼
 * 단위에 맞춰 줄이고(mm 1자리 · m 3자리 — 1879.9999…가 1880) 끝의 0은 뗀다
 */
export function faceInputText(scene: number, axis: number, unit: LengthUnit, shift: Shift): string {
  const k = unit.toMetre > 0 ? unit.toMetre : 1;
  return String(Number(((scene + (shift[axis] ?? 0)) / k).toFixed(lengthDecimals(k))));
}

/** 수치 입력 칸 글 → 장면 좌표(축 axis). 수가 아니면 null — 속성 칸과 같은 읽기(format.ts readNumber) */
export function faceFromInput(text: string, axis: number, unit: LengthUnit, shift: Shift): number | null {
  const { v } = readNumber(text);
  if (v === undefined) return null;
  return v * (unit.toMetre > 0 ? unit.toMetre : 1) - (shift[axis] ?? 0);
}

/** 수치 입력 칸 차례(X 최소·최대, Y 최소·최대, Z 최소·최대)의 Box6 칸 */
const INPUT_SLOTS = [0, 3, 1, 4, 2, 5] as const;

/**
 * 섹션 박스 범위 대화 상자(10차): 여섯 면의 자리를 모형 좌표로 보이고 받는다. 칸 이름은 줄 머리(X·Y·Z)와 칸 머리(최소·최대)를 잇는다(aria-labelledby).
 * 보인 글 그대로인 칸은 그 면을 옮기지 않는다(보인 글의 반올림으로 면이 움직이지 않게). 맞은편 면과 MIN_BOX_SIZE(1 cm)는 남겨야 한다(손잡이 끌기와 같은 규칙).
 * apply는 바꾼 Box6 칸 → 장면 좌표만 받는다. turn만큼 돌린 상자면 b와 바꾼 값은 틀의 좌표이고, shift도 틀로 돌려 모형 원점에서 잰 값을 보인다(55차)
 */
export function boxRangeDialog(b: Box6, unit: LengthUnit, shift: Shift, apply: (changes: Map<number, number>) => void, turn = 0): HTMLDialogElement {
  if (turn) shift = intoTurn(shift, turn);
  const { dlg, body, foot, close } = dialogFrame('섹션 박스 범위', 'box-dlg');
  const shown = INPUT_SLOTS.map((s) => faceInputText(b[s], s % 3, unit, shift));
  const inputs = INPUT_SLOTS.map((s, n) => {
    const input = h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', spellcheck: 'false', 'aria-labelledby': `bx-${'xyz'[s % 3]} bx-${n % 2 ? 'max' : 'min'}` });
    input.value = shown[n]!;
    return input;
  });
  const grid = h('div', { class: 'box-grid' }, h('span'), h('span', { id: 'bx-min', class: 'bx-head' }, '최소'), h('span', { id: 'bx-max', class: 'bx-head' }, '최대'));
  for (let k = 0; k < 3; k++) grid.append(h('span', { id: `bx-${'xyz'[k]}`, class: 'bx-axis', translate: 'no' }, 'XYZ'[k]!), inputs[2 * k]!, inputs[2 * k + 1]!);
  const msg = h('p', { class: 'form-error', role: 'alert' });
  // 쉼표가 든 수 등을 어떻게 읽는지 적용하기 전에 보인다(26차 — 속성 칸과 같은 글)
  const said = h('p', { class: 'note', role: 'status', hidden: true });
  body.append(h('p', { class: 'hint' }, `여섯 면의 자리를 모형 좌표(${unitSymbol(unit.name)})로 넣습니다.`), ...(turn ? [h('p', { class: 'hint' }, `X와 Y는 모형 원점에서 ${degText(turn)}° 돌린 축을 따라 잰 자리입니다.`)] : []), grid, said, msg);
  const fail = (text: string, bad: HTMLInputElement[], at: HTMLInputElement): void => {
    msg.textContent = text;
    for (const input of bad) input.setAttribute('aria-invalid', 'true');
    at.focus();
  };
  const submit = (): void => {
    const next = [...b] as Box6;
    const changes = new Map<number, number>();
    for (let n = 0; n < 6; n++) {
      const input = inputs[n]!;
      if (input.value === shown[n]) continue;
      const s = INPUT_SLOTS[n]!;
      const v = faceFromInput(input.value, s % 3, unit, shift);
      if (v === null) return fail(readNumber(input.value).note!, [input], input);
      next[s] = v;
      changes.set(s, v);
    }
    for (let k = 0; k < 3; k++) {
      // 부동소수 꼬리(1.12 − 1.11 = 0.0100000…09)만큼은 받는다
      if (next[k + 3]! - next[k]! >= MIN_BOX_SIZE - 1e-9) continue;
      const pair = [inputs[2 * k]!, inputs[2 * k + 1]!];
      return fail('최대가 최소보다 1 cm 이상 커야 합니다', pair, changes.has(k) ? pair[0]! : pair[1]!);
    }
    close();
    if (changes.size) apply(changes);
  };
  for (const input of inputs) {
    input.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing) return;
      e.preventDefault();
      submit();
    });
    input.addEventListener('input', () => {
      const r = readNumber(input.value);
      said.textContent = r.v === undefined ? '' : (r.note ?? '');
      said.hidden = !said.textContent;
      if (!msg.textContent) return;
      msg.textContent = '';
      for (const x of inputs) x.removeAttribute('aria-invalid');
    });
  }
  const no = h('button', { type: 'button' }, '취소');
  const ok = h('button', { type: 'button', class: 'primary' }, '적용');
  no.addEventListener('click', close);
  ok.addEventListener('click', submit);
  foot.append(no, ok);
  openDialog(dlg);
  inputs[0]!.focus();
  inputs[0]!.select();
  return dlg;
}

export class SectionBoxTool {
  /** 지금 상자(장면 좌표 — null이면 섹션 박스가 없다) */
  private box: Box6 | null = null;
  /** 처음 만든 상자(reset) */
  private first: Box6 | null = null;
  /** 상자를 Z 둘레로 돌린 각(°). box·first는 이만큼 돌린 틀의 좌표 */
  private turn = 0;
  /** 끄는 중인 손잡이: 포인터, 면, 앞 자리, 맞은편에 막히기 전 좌표(되돌아오는 끌기가 막힌 자리부터 움직이게), 누르기 전 상자(Esc) */
  private drag: { pointer: number; face: number; x: number; y: number; want: number; before: Box6 } | null = null;
  private readonly handles: HTMLElement[];

  constructor(
    private readonly v: SectionBoxViewer,
    private readonly layer: HTMLElement,
    private readonly host: SectionBoxHost,
  ) {
    this.handles = BOX_IDS.map((_, i) => {
      const el = h('div', { class: `bh bh-${'xyz'[faceAxis(i)]}`, title: '끌어서 섹션 박스 면 옮기기', hidden: true });
      el.addEventListener('pointerdown', (e) => this.down(e, i));
      el.addEventListener('pointermove', (e) => this.move(e));
      el.addEventListener('pointerup', (e) => this.up(e));
      el.addEventListener('pointercancel', (e) => this.up(e));
      return el;
    });
    layer.append(...this.handles);
    layer.hidden = true;
  }

  /** 지금 상자(사본, 없으면 null) */
  get current(): Box6 | null {
    return this.box ? ([...this.box] as Box6) : null;
  }

  /** 처음 만든 크기 */
  get original(): Box6 | null {
    return this.first ? ([...this.first] as Box6) : null;
  }

  /** 새 섹션 박스(같은 상자로 setSections를 둔 뒤): 손잡이를 놓고 크기를 보인다. first는 「처음 크기로」가 돌아갈 상자 */
  set(b: Box6, turn = 0, first = b): void {
    this.endDrag();
    this.box = [...b] as Box6;
    this.first = [...first] as Box6;
    this.turn = turn;
    this.layer.hidden = false;
    this.place();
    this.showSize();
  }

  /** 섹션 박스를 끝낸다(손잡이와 크기 글을 걷는다) */
  off(): void {
    this.endDrag();
    this.box = this.first = null;
    this.layer.hidden = true;
    for (const el of this.handles) el.hidden = true;
    this.host.status(null);
  }

  /** 처음 만든 크기로 */
  reset(): void {
    if (!this.first) return;
    this.endDrag();
    this.apply(this.first);
  }

  /** 수치 입력(10차): 지금 상자로 범위 대화 상자를 연다. 적용하면 바꾼 면만 옮긴다(그 사이 섹션 박스를 껐으면 하지 않는다) */
  openRange(): HTMLDialogElement | null {
    const b = this.box;
    if (!b) return null;
    this.endDrag();
    return boxRangeDialog(b, this.host.unit(), this.host.shift(), (changes) => {
      if (!this.box) return;
      const next = [...this.box] as Box6;
      for (const [s, v] of changes) next[s] = v;
      this.apply(next);
    }, this.turn);
  }

  /** Esc: 끄는 중이면 그 면을 누르기 전 자리로 돌리고 true */
  cancelDrag(): boolean {
    const d = this.drag;
    if (!d) return false;
    this.endDrag();
    this.apply(d.before);
    return true;
  }

  /** 코어 단면이 바뀜(모든 평면): 섹션 박스가 아니게 되었으면(다른 단면·끔·층 평면) 끝내고, 아니면 손잡이 자리를 맞춘다 */
  sync(all: readonly { id?: string }[]): void {
    if (!this.box) return;
    if (!isBoxSections(all)) return this.off();
    this.place();
  }

  /** 손잡이를 면 가운데의 화면 자리에 놓는다(카메라·단면이 바뀔 때). 눈 뒤·화면 밖이면 숨기고, 눈에 가까운 면이 위 */
  place(): void {
    const b = this.box;
    if (!b) return;
    const shown: [number, number][] = [];
    this.handles.forEach((el, i) => {
      const p = this.at(faceCenter(b, i));
      el.hidden = !p || p.behind || !p.onScreen;
      if (el.hidden || !p) return;
      // 화소 0.01까지(끈 거리의 부동소수 꼬리 「456.00000000000017px」를 걷는다)
      el.style.transform = `translate(${Math.round(p.x * 100) / 100}px, ${Math.round(p.y * 100) / 100}px)`;
      shown.push([i, p.depth]);
    });
    shown.sort((a, c) => c[1] - a[1]).forEach(([i], rank) => (this.handles[i]!.style.zIndex = String(rank + 1)));
  }

  private showSize(): void {
    if (this.box) this.host.status(boxSizeText(this.box, this.host.unit(), this.turn));
  }

  /** 틀의 점이 놓인 화면 자리 */
  private at(p: readonly number[]): ProjectedPoint | null {
    return this.v.project(this.turn ? fromTurn(p, this.turn) : [p[0]!, p[1]!, p[2]!]);
  }

  /**
   * 면 i를 틀의 좌표 value에 둘 때 코어에 줄 위치(setSectionPosition world). 코어는 법선이 ±축인 평면이면 그 축의 +쪽으로, 비스듬하면 법선 쪽으로 잰다 —
   * 돌린 상자의 최소 쪽 면은 부호가 반대다
   */
  private seat(i: number, value: number): number {
    if (!this.turn) return value;
    const offset = faceSign(i) * value;
    return this.v.sections[i]!.normal.some((n) => n === -1) ? -offset : offset;
  }

  /** 상자를 b로: 바뀐 면만 코어 평면을 옮긴다(평면 번호 = 면 번호) */
  private apply(b: Box6): void {
    const prev = this.box;
    if (!prev) return;
    this.box = [...b] as Box6;
    for (let i = 0; i < 6; i++) {
      const s = faceSlot(i);
      if (b[s] !== prev[s]) this.v.setSectionPosition(this.seat(i, b[s]), { world: true, index: i });
    }
    this.place();
    this.showSize();
  }

  private down(e: PointerEvent, i: number): void {
    if (!this.box || this.drag || e.button > 0) return;
    // 앱이 단면을 바꾼 뒤 알림이 늦었으면(다른 단면) 끝낸다
    if (!isBoxSections(this.v.sections)) return this.off();
    e.preventDefault();
    e.stopPropagation();
    const el = this.handles[i]!;
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      /* 합성 사건·포인터를 잡지 못하는 브라우저 — 손잡이 위 이동만 받는다 */
    }
    el.classList.add('on');
    this.drag = { pointer: e.pointerId, face: i, x: e.clientX, y: e.clientY, want: this.box[faceSlot(i)], before: [...this.box] as Box6 };
  }

  private move(e: PointerEvent): void {
    const d = this.drag;
    const b = this.box;
    if (!d || !b || e.pointerId !== d.pointer) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    d.x = e.clientX;
    d.y = e.clientY;
    const i = d.face;
    const step = Math.max(1e-6, 0.01 * Math.max(b[3] - b[0], b[4] - b[1], b[5] - b[2]));
    const dist = faceDragDistance((p) => this.at(p), faceCenter(b, i), faceAxis(i), faceSign(i), dx, dy, step);
    if (!dist) return;
    d.want += faceSign(i) * dist;
    this.apply(moveFace(b, i, d.want));
  }

  private up(e: PointerEvent): void {
    if (this.drag && e.pointerId === this.drag.pointer) this.endDrag();
  }

  private endDrag(): void {
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    const el = this.handles[d.face]!;
    el.classList.remove('on');
    try {
      if (el.hasPointerCapture?.(d.pointer)) el.releasePointerCapture(d.pointer);
    } catch {
      /* 이미 놓았다 */
    }
  }
}
