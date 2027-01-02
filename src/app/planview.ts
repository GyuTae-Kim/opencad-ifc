/**
 * 창 안의 평면 하나(136차): 돌려 앉은 건물을 가로세로로 보이고, 크게 보고 밀고, 누른 자리를 장면의 좌표로 준다. 점을 놓는 것은 drivepad.ts, 주차 칸을 누르는 것은 baydlg.ts
 *
 * - 그림의 좌표는 장면의 좌표를 −각만큼 돌리고 온 그림의 왼쪽 위를 0으로 둔 것(m)이다. 크게 볼 때는 viewBox만 바뀌므로 둘레의 그림은 한 번만 만든다
 * - 크게 보기는 단추와, Ctrl(⌘)을 누르고 굴리기와, 손가락 둘로 벌리기다. 크게 본 동안에만 바탕을 끌어 민다: 그 밖에는 손가락이 창을 굴린다
 */
import { h } from './dom';
import type { Segs } from './planarea';
import { uiText } from './screen';
import { type Box, boxOf } from './shelf';
import './pourpad.css';

export type P2 = [number, number];
export const svg = (tag: string, attrs: Readonly<Record<string, string | number>> = {}, text = ''): SVGElement => {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  if (text) el.textContent = text;
  return el;
};
/** 가장 긴 토막이 가로나 세로가 되게 가장 적게 돌리는 각 */
export function squareTo(segs: Segs): number {
  let [best, at] = [0, 0];
  for (let i = 0; i + 3 < segs.length; i += 4) ((dx, dy) => ((d) => d > best * 1.001 && ((best = d), (at = Math.atan2(dy, dx))))(Math.hypot(dx, dy)))(segs[i + 2]! - segs[i]!, segs[i + 3]! - segs[i + 1]!);
  const turn = at - Math.round(at / (Math.PI / 2)) * (Math.PI / 2);
  return Math.abs(turn) < 1e-4 ? 0 : turn;
}
/** 그림에 적는 수. 반올림으로 생긴 −0은 0으로 */
export const num = (v: number): string => (Math.abs(v) < 5e-4 ? 0 : v).toFixed(3);
const MOST = 40;
/** 끌기로 보는 움직임(화면의 점) */
const SLIP = 5;
const SNAP = 8;

export class PlanView {
  readonly el = svg('svg', { class: 'pour-plan plan-view', tabindex: 0, role: 'application', focusable: 'true' }) as SVGSVGElement;
  readonly tools: HTMLElement;
  /** 온 그림(돌린 좌표 m)과 지금 보이는 데 */
  private whole: Box = [0, 0, 1, 1];
  private win: Box = [0, 0, 1, 1];
  private spin: readonly [cos: number, sin: number] = [1, 0];
  private readonly fingers = new Map<number, P2>();
  private from: { at: P2; win: Box; moved: boolean; wide: number } | null = null;
  /** 누른 자리(장면). 끌었으면 부르지 않는다 */
  onPick: (p: P2) => void = () => {};
  /** 끌 것을 집었으면 true: 그 뒤의 움직임은 onDrag로 간다 */
  onGrab: (p: P2) => boolean = () => false;
  onDrag: (p: P2, done: boolean) => void = () => {};
  /** 보이는 데가 바뀌었다 */
  onView: () => void = () => {};
  private held = false;
  constructor(label: string) {
    this.el.setAttribute('aria-label', uiText(label));
    const button = (text: string, run: () => void): HTMLButtonElement => {
      const b = h('button', { type: 'button', class: 'mini' }, text);
      b.addEventListener('click', run);
      return b;
    };
    this.tools = h('div', { class: 'acts' }, button('크게 보기', () => this.zoom(1.6)), button('작게 보기', () => this.zoom(1 / 1.6)), button('모두 보기', () => this.fit()));
    this.el.addEventListener('pointerdown', (e) => this.down(e));
    this.el.addEventListener('pointermove', (e) => this.move(e));
    this.el.addEventListener('pointerup', (e) => this.up(e, false));
    this.el.addEventListener('pointercancel', (e) => this.up(e, true));
    this.el.addEventListener('wheel', (e) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      this.zoom(Math.exp(0 - e.deltaY / 300), this.on(e));
    }, { passive: false });
  }
  get turnedBy(): boolean {
    return this.spin[1] !== 0;
  }
  turned = ([x, y]: readonly [number, number]): P2 => [x * this.spin[0] + y * this.spin[1], y * this.spin[0] - x * this.spin[1]];
  unturned = ([x, y]: readonly [number, number]): P2 => [x * this.spin[0] - y * this.spin[1], x * this.spin[1] + y * this.spin[0]];
  /** 보일 것을 정한다: 토막들(장면)을 다 담는 네모와 돌리는 각 */
  frame(segs: Segs, turn: number): void {
    this.spin = turn ? [Math.cos(turn), Math.sin(turn)] : [1, 0];
    const [x0, y0, x1, y1] = segs.length ? boxOf(segs.flatMap((_, i) => (i % 2 ? [] : this.turned([segs[i]!, segs[i + 1]!])))) : [-1, -1, 1, 1];
    const pad = Math.max(0.04 * Math.max(x1 - x0, y1 - y0), 0.5);
    this.whole = [x0 - pad, y0 - pad, x1 + pad, y1 + pad];
    this.el.style.aspectRatio = `${Math.max(0.6, Math.min(2.4, (this.whole[2] - this.whole[0]) / (this.whole[3] - this.whole[1]))).toFixed(3)}`;
    this.fit();
  }
  fit(): void {
    this.show([...this.whole]);
  }
  /** 이 네모(장면의 점들)를 가운데에 크게 */
  aim(points: readonly P2[], pad: number): void {
    const l = points.map(this.turned);
    const [x0, y0, x1, y1] = boxOf(l.flat());
    this.show([x0 - pad, y0 - pad, x1 + pad, y1 + pad]);
  }
  private show(win: Box): void {
    const w = this.whole;
    const k = Math.min(1, Math.max((win[2] - win[0]) / (w[2] - w[0]), (win[3] - win[1]) / (w[3] - w[1]), 1 / MOST));
    const [hx, hy] = [((w[2] - w[0]) * k) / 2, ((w[3] - w[1]) * k) / 2];
    const mid = (i: 0 | 1, half: number): number => Math.min(w[i + 2]! - half, Math.max(w[i]! + half, (win[i]! + win[i + 2]!) / 2));
    const [cx, cy] = [mid(0, hx), mid(1, hy)];
    this.win = [cx - hx, cy - hy, cx + hx, cy + hy];
    this.el.setAttribute('viewBox', [cx - hx - w[0], w[3] - cy - hy, 2 * hx, 2 * hy].map(num).join(' '));
    this.el.classList.toggle('near', k < 1);
    this.onView();
  }
  /** k배 크게. at이 없으면 가운데를 */
  zoom(k: number, at?: P2): void {
    const [x0, y0, x1, y1] = this.win;
    const [cx, cy] = at ? this.turned(at) : [(x0 + x1) / 2, (y0 + y1) / 2];
    this.show([cx - (cx - x0) / k, cy - (cy - y0) / k, cx + (x1 - cx) / k, cy + (y1 - cy) / k]);
  }
  /** 화면의 점 하나가 몇 m인지. 그림이 아직 놓이지 않았으면 너비의 500분의 1 */
  get px(): number {
    const r = this.el.getBoundingClientRect();
    const [w, t] = [this.win[2] - this.win[0], this.win[3] - this.win[1]];
    return r.width && r.height ? Math.max(w / r.width, t / r.height) : w / 500;
  }
  /** 누른 데의 장면 좌표. 그림은 가운데에 맞춰 놓인다 */
  on(e: { clientX: number; clientY: number }): P2 {
    const r = this.el.getBoundingClientRect();
    const k = this.px;
    return this.unturned([(this.win[0] + this.win[2]) / 2 + (e.clientX - r.left - r.width / 2) * k, (this.win[1] + this.win[3]) / 2 - (e.clientY - r.top - r.height / 2) * k]);
  }
  /** 그림의 좌표로 */
  put(p: readonly [number, number]): P2 {
    const [x, y] = this.turned(p);
    return [x - this.whole[0], this.whole[3] - y];
  }
  /** 점들(장면, x y 차례)의 길 */
  path(points: readonly number[], close = false): string {
    let out = '';
    for (let i = 0; i + 1 < points.length; i += 2) ((p) => (out += `${i ? 'L' : 'M'}${num(p[0])} ${num(p[1])}`))(this.put([points[i]!, points[i + 1]!]));
    return out && close ? `${out}Z` : out;
  }
  /** 보이는 네모의 가운데(장면)와 긴 변(m) */
  get middle(): P2 {
    return this.unturned([(this.win[0] + this.win[2]) / 2, (this.win[1] + this.win[3]) / 2]);
  }
  get span(): number {
    return Math.max(this.win[2] - this.win[0], this.win[3] - this.win[1]);
  }
  /** 곁의 점들(장면)과 거의 가로나 세로(화면의 8점 안)면 곧게 맞춘 자리. 앞의 것이 먼저다 */
  straight(p: P2, mates: readonly (P2 | undefined)[]): P2 {
    const q = this.turned(p);
    for (const o of mates) if (o) ((t) => ([0, 1] as const).forEach((i) => Math.abs(q[i] - t[i]) < SNAP * this.px && (q[i] = t[i])))(this.turned(o));
    return this.unturned(q);
  }
  /** 글쇠로 옮기는 걸음(장면의 방향): 화살표가 아니면 null */
  stepOf(e: KeyboardEvent): P2 | null {
    const way = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] } as Record<string, P2>)[e.key];
    const step = (this.span / 50) * (e.shiftKey ? 0.1 : 1);
    return way ? this.unturned([way[0] * step, way[1] * step]) : null;
  }
  private down(e: PointerEvent): void {
    if (e.button) return;
    const at: P2 = [e.clientX, e.clientY];
    this.fingers.set(e.pointerId, at);
    const wide = this.apart();
    if (this.fingers.size > 1 && this.held) {
      this.held = false;
      this.onDrag(this.on(e), true);
    }
    this.from = { at: this.centre(), win: [...this.win], moved: this.fingers.size > 1, wide };
    if (this.fingers.size === 1) this.held = this.onGrab(this.on(e));
    try {
      this.el.setPointerCapture?.(e.pointerId);
    } catch {
      // 지어낸 사건에는 잡을 손가락이 없다
    }
  }
  private centre(): P2 {
    const l = [...this.fingers.values()];
    return [l.reduce((s, p) => s + p[0], 0) / l.length, l.reduce((s, p) => s + p[1], 0) / l.length];
  }
  private apart(): number {
    const [a, b] = [...this.fingers.values()];
    return a && b ? Math.hypot(a[0] - b[0], a[1] - b[1]) : 0;
  }
  private move(e: PointerEvent): void {
    const { from } = this;
    if (!from || !this.fingers.has(e.pointerId)) return;
    this.fingers.set(e.pointerId, [e.clientX, e.clientY]);
    const at = this.centre();
    const [dx, dy] = [at[0] - from.at[0], at[1] - from.at[1]];
    if (!from.moved && Math.hypot(dx, dy) < SLIP) return;
    from.moved = true;
    if (this.held) return this.onDrag(this.on(e), false);
    const k = this.fingers.size > 1 && from.wide > 0 ? Math.max(0.05, this.apart() / from.wide) : 1;
    if (k === 1 && !this.el.classList.contains('near')) return;
    // 처음 집은 데가 손가락 밑에 남게
    const [x0, y0, x1, y1] = from.win;
    const r = this.el.getBoundingClientRect();
    const px = r.width && r.height ? Math.max((x1 - x0) / r.width, (y1 - y0) / r.height) : 0;
    const [gx, gy] = [(x0 + x1) / 2 + (from.at[0] - r.left - r.width / 2) * px, (y0 + y1) / 2 - (from.at[1] - r.top - r.height / 2) * px];
    const [sx, sy] = [(0 - dx * px) / k, (dy * px) / k];
    this.show([gx - (gx - x0) / k + sx, gy - (gy - y0) / k + sy, gx + (x1 - gx) / k + sx, gy + (y1 - gy) / k + sy]);
  }
  private up(e: PointerEvent, lost: boolean): void {
    // 손가락을 뗀 사건의 자리는 믿지 않는다(0, 0으로 오기도 한다): 마지막으로 움직인 자리다
    const last = this.fingers.get(e.pointerId);
    if (!last) return;
    this.fingers.delete(e.pointerId);
    const { from, held } = this;
    const at = this.on({ clientX: last[0], clientY: last[1] });
    if (this.fingers.size) return void (this.from = { at: this.centre(), win: [...this.win], moved: true, wide: this.apart() });
    [this.from, this.held] = [null, false];
    if (held && from?.moved) return this.onDrag(at, true);
    if (!lost && from && !from.moved) this.onPick(at);
  }
}
