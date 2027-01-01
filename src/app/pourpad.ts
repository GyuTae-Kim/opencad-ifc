/**
 * 나누는 선을 긋는 작은 평면(130차): 묶음의 둘레와 기둥과 구획과 이미 넣은 선을 보이고, 누른 점들을 잇는 선을 만든다. 콘크리트를 치는 구획의 창(pourdlg.ts)이 쓴다.
 *
 * - 건물의 가장 긴 변이 가로나 세로로 놓이게 돌려 보인다: 돌려 앉은 건물에서도 곧게 맞춘 선이 건물과 나란하다. 적는 좌표는 파일의 것이다
 * - 누른 자리는 1 cm(피트 파일은 0.05 ft)에 맞추고(돌려 앉은 건물에서는 맞추지 않는다), 앞의 점과 거의 가로나 세로(그림 너비의 1.5 % 안)면 곧게 맞춘다. 더 꼭 맞추려면 줄의 수를 고친다
 * - 글쇠: 화살표로 십자를 옮기고(Shift는 열에 하나), Enter로 점을 찍고, Backspace로 지운다. 어디에 있는지 글로 말한다
 */
import { h } from './dom';
import type { Segs } from './planarea';
import { loopsIn } from './planarea';
import type { PourUnit } from './pourbook';
import type { PourCell } from './pourplan';
import { uiText } from './screen';
import { boxOf } from './shelf';
import './pourpad.css';

type P2 = [number, number];
export interface PadScene {
  name: string;
  outline: Segs;
  posts: readonly Segs[];
  cells: readonly { name: string; cell: PourCell }[];
  seams: readonly { a: readonly [number, number]; b: readonly [number, number] }[];
}
const NS = 'http://www.w3.org/2000/svg';
const svg = (tag: string, attrs: Record<string, string | number>, text = ''): SVGElement => {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  if (text) el.textContent = text;
  return el;
};

export class PourPad {
  readonly el = h('div', { class: 'pour-pad' });
  private readonly pick = h('select', { 'aria-label': '선을 그을 묶음' });
  private readonly view = svg('svg', { class: 'pour-plan', tabindex: 0, role: 'application', focusable: 'true' }) as SVGSVGElement;
  private readonly told = h('p', { class: 'hint', role: 'status' });
  private readonly done: HTMLButtonElement;
  private readonly undo: HTMLButtonElement;
  private scenes: readonly PadScene[] = [];
  private points: P2[] = [];
  private at: P2 | null = null;
  /** shift는 장면에서 파일의 좌표로(m). put은 마친 선을 받는다 */
  constructor(private readonly unit: PourUnit, private readonly shift: readonly [number, number], private readonly put: (group: string, points: P2[]) => void) {
    const button = (label: string, run: () => void): HTMLButtonElement => {
      const b = h('button', { type: 'button', class: 'mini' }, label);
      b.addEventListener('click', run);
      return b;
    };
    this.undo = button('점 하나 지우기', () => this.back());
    this.done = button('이 선으로 나누기', () => this.finish());
    this.view.setAttribute('aria-label', uiText('구획을 나눌 선을 긋는 평면'));
    this.view.addEventListener('click', (e) => {
      const r = this.view.getBoundingClientRect();
      const b = this.box;
      if (!r.width || !r.height || !b) return;
      // 그림은 가운데에 맞춰 놓인다
      const k = Math.max((b[2] - b[0]) / r.width, (b[3] - b[1]) / r.height);
      this.add([(b[0] + b[2]) / 2 + (e.clientX - r.left - r.width / 2) * k, (b[1] + b[3]) / 2 - (e.clientY - r.top - r.height / 2) * k]);
    });
    this.view.addEventListener('keydown', (e) => this.key(e));
    this.pick.addEventListener('change', () => ((this.points = []), (this.at = null), this.aim(), this.draw()));
    this.el.append(h('label', { class: 'field' }, h('span', {}, '선을 그을 묶음'), this.pick), this.view, this.told, h('div', { class: 'acts' }, this.undo, this.done));
    this.draw();
  }
  private get scene(): PadScene | undefined {
    return this.scenes[Number(this.pick.value) || 0];
  }
  /** 그림으로 돌린 좌표와 되돌린 것. 그림의 좌표 = 장면의 좌표를 −각만큼 돌린 것 */
  private spin: readonly [cos: number, sin: number] = [1, 0];
  private turned = ([x, y]: readonly [number, number]): P2 => [x * this.spin[0] + y * this.spin[1], y * this.spin[0] - x * this.spin[1]];
  private unturned = ([x, y]: P2): P2 => [x * this.spin[0] - y * this.spin[1], x * this.spin[1] + y * this.spin[0]];
  private aim(): void {
    const l = this.scene?.outline ?? [];
    let [best, at] = [0, 0];
    for (let i = 0; i + 3 < l.length; i += 4) ((dx, dy) => ((d) => d > best * 1.001 && ((best = d), (at = Math.atan2(dy, dx))))(Math.hypot(dx, dy)))(l[i + 2]! - l[i]!, l[i + 3]! - l[i + 1]!);
    // 가장 적게 돌려 가로나 세로로
    const turn = at - Math.round(at / (Math.PI / 2)) * (Math.PI / 2);
    this.spin = Math.abs(turn) < 1e-4 ? [1, 0] : [Math.cos(turn), Math.sin(turn)];
  }
  /** 그림에 보일 네모(돌린 좌표 m) */
  private get box(): [number, number, number, number] | null {
    const s = this.scene;
    if (!s?.outline.length) return null;
    const [x0, y0, x1, y1] = boxOf(s.outline.flatMap((_, i) => (i % 2 ? [] : this.turned([s.outline[i]!, s.outline[i + 1]!]))));
    const pad = 0.06 * Math.max(x1 - x0, y1 - y0);
    return [x0 - pad, y0 - pad, x1 + pad, y1 + pad];
  }
  show(scenes: readonly PadScene[]): void {
    const was = this.scene?.name;
    this.scenes = scenes.filter((s) => s.outline.length);
    this.pick.replaceChildren(...this.scenes.map((s, i) => h('option', { value: String(i), translate: 'no' }, s.name)));
    this.pick.value = String(Math.max(0, this.scenes.findIndex((s) => s.name === was)));
    this.el.hidden = !this.scenes.length;
    this.aim();
    this.draw();
  }
  private round(p: P2): P2 {
    const step = this.unit.m === 1 ? 0.01 : 0.05 * this.unit.m;
    const near = (v: number, off: number): number => Math.round((v + off) / step) * step - off;
    // 돌려 앉은 건물에서 좌표를 맞추면 건물과 나란하던 선이 비뚤어진다
    return this.spin[1] ? p : [near(p[0], this.shift[0]), near(p[1], this.shift[1])];
  }
  private add(p: P2): void {
    const b = this.box;
    if (!b) return;
    const last = this.points.at(-1);
    const slack = 0.015 * Math.max(b[2] - b[0], b[3] - b[1]);
    const q = this.round(p);
    if (last) for (const k of [0, 1] as const) if (Math.abs(q[k] - last[k]) < slack) q[k] = last[k];
    if (last && Math.hypot(q[0] - last[0], q[1] - last[1]) < 1e-6) return;
    this.points.push(q);
    this.at = q;
    this.draw();
  }
  private back(): void {
    this.points.pop();
    this.draw();
  }
  private finish(): void {
    const s = this.scene;
    if (!s || this.points.length < 2) return;
    const list = this.points.map(this.unturned).map(([x, y]): P2 => [Number((x + this.shift[0]).toFixed(4)), Number((y + this.shift[1]).toFixed(4))]);
    this.points = [];
    this.put(s.name, list);
    this.draw();
  }
  private key(e: KeyboardEvent): void {
    const b = this.box;
    const way = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] } as Record<string, P2>)[e.key];
    if (!b || (!way && e.key !== 'Enter' && e.key !== 'Backspace')) return;
    e.preventDefault();
    const [mx, my] = this.at ?? [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
    if (way) {
      const step = (Math.max(b[2] - b[0], b[3] - b[1]) / 50) * (e.shiftKey ? 0.1 : 1);
      this.at = this.round([Math.min(b[2], Math.max(b[0], mx + way[0] * step)), Math.min(b[3], Math.max(b[1], my + way[1] * step))]);
      this.draw();
    } else if (e.key === 'Enter') this.add([mx, my]);
    else this.back();
  }
  private say(p: P2): string {
    const [x, y] = this.unturned(p);
    return `X ${((x + this.shift[0]) / this.unit.m).toFixed(2)} · Y ${((y + this.shift[1]) / this.unit.m).toFixed(2)} ${this.unit.long}`;
  }
  private draw(): void {
    const b = this.box;
    const s = this.scene;
    this.done.disabled = this.points.length < 2;
    this.undo.disabled = !this.points.length;
    if (!b || !s) return void this.view.replaceChildren();
    const [w, high] = [b[2] - b[0], b[3] - b[1]];
    const u = Math.max(w, high) / 100;
    const put = ([x, y]: readonly [number, number]): string => `${(x - b[0]).toFixed(3)} ${(b[3] - y).toFixed(3)}`;
    const at = (p: readonly [number, number]): string => put(this.turned(p));
    const ring = (loops: readonly (readonly number[])[]): string => loops.map((l) => `M${Array.from({ length: l.length / 2 }, (_, i) => at([l[i * 2]!, l[i * 2 + 1]!])).join('L')}Z`).join('');
    this.view.setAttribute('viewBox', `0 0 ${w.toFixed(3)} ${high.toFixed(3)}`);
    this.view.style.aspectRatio = `${Math.max(0.6, Math.min(2.4, w / high)).toFixed(3)}`;
    const open = (l: readonly (readonly [number, number])[], how = at): string => `M${l.map(how).join('L')}`;
    this.view.replaceChildren(
      svg('path', { d: ring(loopsIn(s.outline)), class: 'rim', 'stroke-width': 0.35 * u }),
      ...s.posts.map((p) => svg('path', { d: ring(loopsIn(p)), class: 'post' })),
      ...s.seams.map((x) => svg('path', { d: open([x.a, x.b]), class: 'seam', 'stroke-width': 0.9 * u })),
      ...s.cells.map(({ name, cell }) => ({ name, spot: this.turned(cell.spot) })).map(({ name, spot }) => svg('text', { x: (spot[0] - b[0]).toFixed(3), y: (b[3] - spot[1]).toFixed(3), 'text-anchor': 'middle', 'font-size': 3.4 * u, translate: 'no' }, name)),
      ...(this.points.length > 1 ? [svg('path', { d: open(this.points, put), class: 'new', 'stroke-width': 0.9 * u })] : []),
      ...this.points.map(([x, y]) => svg('circle', { cx: (x - b[0]).toFixed(3), cy: (b[3] - y).toFixed(3), r: 1.1 * u, class: 'new' })),
      ...(this.at ? [svg('path', { d: `${open([[this.at[0] - 2.4 * u, this.at[1]], [this.at[0] + 2.4 * u, this.at[1]]], put)}${open([[this.at[0], this.at[1] - 2.4 * u], [this.at[0], this.at[1] + 2.4 * u]], put)}`, class: 'mark', 'stroke-width': 0.35 * u })] : []),
    );
    this.told.replaceChildren(h('span', {}, this.points.length ? `점 ${this.points.length}개를 찍었습니다.` : '평면을 눌러 점을 찍으세요. 건물을 다 지나게 그으면 구획이 나뉩니다.'), ...(this.at ? [' ', h('span', { translate: 'no' }, this.say(this.at))] : []));
  }
}
