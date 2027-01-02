/**
 * 차의 길을 평면에서 놓는 데(136차): 층의 평면에 점을 놓고, 끌어 옮기고, 빼고, 사이에 더한다. 그림과 누른 자리는 planview.ts, 길의 셈은 drivejobs.ts, 창은 drivedlg.ts
 *
 * - 빈 데를 누르면 길의 끝에 점을 더하고, 길의 줄을 누르면 그 사이에 더하고, 점을 누르면 고른다. 끌면 옮긴다
 * - 글쇠: 화살표로 십자나 고른 점을 옮기고(Shift는 열에 하나), Enter로 십자에 점을 놓고, PageUp · PageDown으로 점을 고르고, Insert로 사이에 더하고, Delete로 뺀다. Esc는 고른 것을 놓는다
 * - 누른 자리는 1 cm(피트 파일은 0.05 ft)에 맞추고(돌려 앉은 건물에서는 맞추지 않는다), 앞이나 뒤의 점과 거의 가로나 세로(화면의 8점 안)면 곧게 맞춘다. 더 꼭 맞추려면 줄의 수를 고친다
 * - 점이 하나뿐인 길은 아직 길이 아니라 여기서만 들고 있는다. 둘이 되면 적는다
 * - 옮기는 동안에도 같은 셈(drivejobs.ts)을 부른다: 앞의 셈이 끝나면 그때의 마지막 자리로 다시 셈하므로, 무거운 모형에서는 조금 늦게 따라온다
 */
import { h } from './dom';
import type { DriveLine } from './drivebook';
import { fmtCount } from './format';
import type { JoineryFloor } from './joinery';
import { type FloorPlan } from './floorplan';
import { loopsIn } from './planarea';
import { type P2, PlanView, svg } from './planview';
import type { PourUnit } from './pourbook';
import { uiText } from './screen';

export interface DrivePadHost {
  floors: readonly JoineryFloor[];
  /** 장면에서 파일의 좌표로(m) */
  shift: readonly [number, number, number];
  plan(floor: JoineryFloor): Promise<FloorPlan | null>;
  /** 그 길이 시작하는 층 */
  floorOf(l: DriveLine): JoineryFloor | null;
  /** 놓거나 뺀 뒤: 길들을 적고 셈한다 */
  put(routes: DriveLine[]): void;
  /** 옮기는 동안: 이 길 하나만 셈해 그린다 */
  follow(l: DriveLine): void;
}
const GRIP = 14;

export class DrivePad {
  readonly el = h('div', { class: 'pour-pad' });
  private readonly view = new PlanView('차가 지나갈 점을 놓는 평면');
  private readonly level = h('select', {});
  private readonly which = h('select', {});
  private readonly told = h('p', { class: 'hint', role: 'status' });
  private readonly between: HTMLButtonElement;
  private readonly drop: HTMLButtonElement;
  private routes: DriveLine[] = [];
  /** 점이 아직 둘이 안 된 길 */
  private draft: DriveLine | null = null;
  private own = '';
  private sel = -1;
  private cross: P2 | null = null;
  private drawn: FloorPlan | null = null;
  private framed: JoineryFloor | null = null;
  private readonly ground = svg('g');
  private readonly result = svg('g');
  private readonly marks = svg('g');
  constructor(private readonly unit: PourUnit, private readonly to: DrivePadHost) {
    const button = (label: string, run: () => void): HTMLButtonElement => {
      const b = h('button', { type: 'button', class: 'mini' }, label);
      b.addEventListener('click', run);
      return b;
    };
    this.between = button('사이에 점 더하기', () => this.split());
    this.drop = button('점 빼기', () => this.erase());
    this.view.el.append(this.ground, this.result, this.marks);
    this.view.onPick = (p) => this.pick(p);
    this.view.onGrab = (p) => this.grab(p);
    this.view.onDrag = (p, done) => this.drag(p, done);
    this.view.onView = () => this.mark();
    this.view.el.addEventListener('keydown', (e) => this.key(e));
    this.level.append(...to.floors.map((f, i) => h('option', { value: String(i), translate: 'no' }, f.house ? `${f.house} ${f.name}` : f.name)));
    this.level.addEventListener('change', () => {
      // 다른 층을 고르면 거기서 새 길을 시작한다
      this.start();
      void this.load();
    });
    this.which.addEventListener('change', () => this.choose(this.which.value));
    this.el.append(
      h('label', { class: 'field' }, h('span', {}, '점을 놓을 길'), this.which), h('label', { class: 'field' }, h('span', {}, '시작하는 층'), this.level),
      this.view.el, this.told, h('div', { class: 'acts' }, button('새 길 놓기', () => (this.start(), this.mark())), this.between, this.drop), this.view.tools,
    );
    this.el.hidden = !to.floors.length;
  }
  private get floor(): JoineryFloor | null {
    return this.to.floors[Number(this.level.value) || 0] ?? null;
  }
  private get line(): DriveLine | null {
    return this.draft ?? this.routes.find((r) => r.name === this.own) ?? null;
  }
  private start(): void {
    [this.draft, this.own, this.sel, this.cross] = [null, '', -1, null];
    this.which.value = '';
  }
  /** 길을 고른다: 그 층의 평면으로 간다 */
  private choose(name: string): void {
    this.start();
    this.own = name;
    this.which.value = name;
    const l = this.line;
    const at = l && this.to.floorOf(l);
    if (at) this.level.value = String(this.to.floors.indexOf(at));
    void this.load();
  }
  private async load(): Promise<void> {
    const { floor } = this;
    if (!floor) return;
    const got = await this.to.plan(floor);
    if (!got || this.floor !== floor) return;
    this.drawn = got;
    if (this.framed !== floor) {
      this.framed = floor;
      this.view.frame([...got.rim, ...got.walls], got.turn);
      const ring = (segs: readonly number[]): string => loopsIn(segs).map((p) => this.view.path(p, true)).join('');
      this.ground.replaceChildren(svg('path', { d: ring(got.rim), class: 'rim thin' }), svg('path', { d: ring(got.walls), class: 'drive-wall thin', 'fill-rule': 'evenodd' }));
    }
    this.mark();
  }
  /** 적힌 길들이 바뀌었다. 처음이면 첫 길을 고른다 */
  show(routes: readonly DriveLine[]): void {
    const first = !this.routes.length && !this.framed;
    this.routes = routes.map((r) => ({ ...r, points: r.points.map((p): P2 => [...p]) }));
    if (this.own && !this.routes.some((r) => r.name === this.own)) this.start();
    this.list();
    if (first) return this.choose(this.routes[0]?.name ?? '');
    this.sel = Math.min(this.sel, (this.line?.points.length ?? 0) - 1);
    this.mark();
  }
  private list(): void {
    this.which.replaceChildren(h('option', { value: '' }, '새 길'), ...this.routes.map((r) => h('option', { value: r.name, translate: 'no' }, r.name)));
    this.which.value = this.own;
  }
  /** 셈한 것을 그린다(장면의 좌표). 그리는 것은 drivedlg.ts가 준다 */
  paint(draw: (view: PlanView) => SVGElement[]): void {
    this.result.replaceChildren(...draw(this.view));
  }
  // ───────── 점 ─────────
  private at = (p: readonly [number, number]): P2 => [p[0] - this.to.shift[0], p[1] - this.to.shift[1]];
  /** 맞춘 자리(장면). k째 점으로 볼 때 이웃과 곧게. 글쇠로 놓는 것은 십자가 선 데 그대로다 */
  private neat(p: P2, k: number, lean = true): P2 {
    const { view } = this;
    const step = this.unit.m === 1 ? 0.01 : 0.05 * this.unit.m;
    const near = (v: number, off: number): number => Math.round((v + off) / step) * step - off;
    const q: P2 = view.turnedBy ? p : [near(p[0], this.to.shift[0]), near(p[1], this.to.shift[1])];
    const l = this.line?.points ?? [];
    return lean ? view.straight(q, [l[k + 1], l[k - 1]].map((o) => o && this.at(o))) : q;
  }
  private said = (p: P2): P2 => [Number((p[0] + this.to.shift[0]).toFixed(4)), Number((p[1] + this.to.shift[1]).toFixed(4))];
  /** 그 자리에서 가장 가까운 점이나 토막과 그 토막 위의 자리. 멀면 −1 */
  private near(p: P2): { point: number; leg: number; on?: P2 } {
    const l = (this.line?.points ?? []).map(this.at);
    const far = GRIP * this.view.px;
    const d = (a: P2): number => Math.hypot(a[0] - p[0], a[1] - p[1]);
    const point = l.reduce((m, a, i) => (d(a) < (m < 0 ? far : d(l[m]!)) ? i : m), -1);
    const on = (i: number): P2 => {
      const [a, b] = [l[i]!, l[i + 1]!];
      const [ux, uy] = [b[0] - a[0], b[1] - a[1]];
      const k = Math.min(1, Math.max(0, ((p[0] - a[0]) * ux + (p[1] - a[1]) * uy) / (ux * ux + uy * uy || 1)));
      return [a[0] + ux * k, a[1] + uy * k];
    };
    const leg = point >= 0 ? -1 : l.slice(1).reduce((m, _, i) => (d(on(i)) < (m < 0 ? (far * 2) / 3 : d(on(m))) ? i : m), -1);
    return { point, leg, ...(leg < 0 ? {} : { on: on(leg) }) };
  }
  private pick(p: P2): void {
    const { point, leg, on } = this.near(p);
    if (point >= 0) {
      this.sel = point;
      return this.mark();
    }
    // 사이에 더하는 점은 줄 위에 놓는다: 그대로면 길이 바뀌지 않고, 끌면 거기서 꺾인다
    if (on) this.add(on, leg + 1);
    else this.add(this.neat(p, this.line?.points.length ?? 0));
  }
  private grab(p: P2): boolean {
    const { point } = this.near(p);
    if (point < 0) return false;
    this.sel = point;
    this.mark();
    return true;
  }
  private drag(p: P2, done: boolean): void {
    const l = this.line;
    if (!l || this.sel < 0) return;
    // 이웃과 곧게 맞출 때 제 자리는 보지 않는다
    l.points[this.sel] = this.said(this.neat(p, this.sel));
    this.mark();
    if (done) this.send();
    else if (l.points.length > 1) this.to.follow(l);
  }
  /** 점을 더한다. at이 없으면 끝에 */
  private add(p: P2, at?: number): void {
    if (!this.line) {
      const { floor } = this;
      if (!floor) return;
      let n = this.routes.length + 1;
      while (this.routes.some((r) => r.name === uiText(`길 ${fmtCount(n)}`))) n++;
      // 이름이 없거나 같은 이름이 둘이면 높이로 적는다
      const alone = floor.name.trim() && !floor.name.includes('|') && this.to.floors.filter((f) => f.name.trim() === floor.name.trim()).length === 1 && Number.isNaN(Number(floor.name));
      const z = Number((floor.z + this.to.shift[2]).toFixed(4));
      this.draft = { name: uiText(`길 ${fmtCount(n)}`), floor: alone ? floor.name.trim() : String(z), ...(alone ? {} : { z }), points: [] };
    }
    const l = this.line!;
    const q = this.said(p);
    const k = at ?? l.points.length;
    if ([l.points[k - 1], l.points[k]].some((o) => o && Math.hypot(o[0] - q[0], o[1] - q[1]) < 1e-3)) return;
    l.points.splice(k, 0, q);
    [this.sel, this.cross] = [at === undefined ? -1 : k, p];
    this.send();
  }
  private split(): void {
    const l = this.line;
    if (!l || l.points.length < 2) return;
    const k = Math.min(this.sel < 0 ? l.points.length - 2 : this.sel, l.points.length - 2);
    const [a, b] = [this.at(l.points[k]!), this.at(l.points[k + 1]!)];
    this.add([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], k + 1);
  }
  private erase(): void {
    const l = this.line;
    if (!l?.points.length) return;
    l.points.splice(this.sel < 0 ? l.points.length - 1 : this.sel, 1);
    this.sel = Math.min(this.sel, l.points.length - 1);
    this.send();
  }
  /** 길을 적는다. 점이 둘이 안 되면 들고만 있는다 */
  private send(): void {
    const l = this.line!;
    const rest = this.routes.filter((r) => r !== l);
    if (l.points.length > 1) {
      const at = this.routes.indexOf(l);
      this.routes = at < 0 ? [...rest, l] : this.routes;
      [this.draft, this.own] = [null, l.name];
    } else {
      this.draft = l.points.length ? l : null;
      if (!this.draft) this.own = '';
      const had = rest.length !== this.routes.length;
      this.routes = rest;
      if (!had) return (this.list(), this.mark());
    }
    this.list();
    this.mark();
    this.to.put(this.routes.map((r) => ({ ...r, points: r.points.map((p): P2 => [...p]) })));
  }
  private key(e: KeyboardEvent): void {
    const l = this.line;
    const step = this.view.stepOf(e);
    const last = (l?.points.length ?? 0) - 1;
    if (e.key === 'Escape') {
      if (this.sel < 0) return;
      this.cross = this.at(l!.points[this.sel]!);
      this.sel = -1;
      e.stopPropagation();
    } else if (step) {
      const k = this.sel;
      const from = k >= 0 ? this.at(l!.points[k]!) : (this.cross ?? this.view.middle);
      const to: P2 = [from[0] + step[0], from[1] + step[1]];
      if (k >= 0) {
        l!.points[k] = this.said(to);
        e.preventDefault();
        return this.send();
      }
      this.cross = to;
    } else if (e.key === 'Enter') this.sel >= 0 ? ((this.cross = this.at(l!.points[this.sel]!)), (this.sel = -1)) : this.add(this.neat(this.cross ?? this.view.middle, last + 1, false));
    else if (e.key === 'PageDown' || e.key === 'PageUp') {
      if (last < 0) return;
      this.sel = e.key === 'PageDown' ? (this.sel + 1) % (last + 1) : this.sel <= 0 ? last : this.sel - 1;
    } else if (e.key === 'Insert') this.split();
    else if (e.key === 'Delete' || e.key === 'Backspace') this.erase();
    else return;
    e.preventDefault();
    this.mark();
  }
  private where(p: readonly [number, number]): string {
    return `X ${(p[0] / this.unit.m).toFixed(2)} · Y ${(p[1] / this.unit.m).toFixed(2)} ${this.unit.long}`;
  }
  /** 점들과 줄과 십자, 그리고 지금 어디인지의 말 */
  private mark(): void {
    const { view } = this;
    const l = this.line;
    const points = l?.points ?? [];
    this.between.disabled = points.length < 2;
    this.drop.disabled = !points.length;
    if (!this.drawn) return;
    const u = view.px;
    const at = points.map((p) => view.put(this.at(p)));
    const c = this.sel < 0 && this.cross ? view.put(this.cross) : null;
    this.marks.replaceChildren(
      ...(at.length > 1 ? [svg('path', { d: `M${at.map((p) => p.map((v) => v.toFixed(3)).join(' ')).join('L')}`, class: 'new thin dash' })] : []),
      ...at.flatMap(([x, y], i) => [
        svg('circle', { cx: x.toFixed(3), cy: y.toFixed(3), r: (GRIP * u).toFixed(4), class: 'grip' }),
        svg('circle', { cx: x.toFixed(3), cy: y.toFixed(3), r: ((i === this.sel ? 7 : 4.5) * u).toFixed(4), class: i === this.sel ? 'new knob on' : 'new knob' }),
        svg('text', { x: (x + 9 * u).toFixed(3), y: (y - 9 * u).toFixed(3), 'font-size': (11 * u).toFixed(4), translate: 'no' }, String(i + 1)),
      ]),
      ...(c ? [svg('path', { d: `M${(c[0] - 9 * u).toFixed(3)} ${c[1].toFixed(3)}H${(c[0] + 9 * u).toFixed(3)}M${c[0].toFixed(3)} ${(c[1] - 9 * u).toFixed(3)}V${(c[1] + 9 * u).toFixed(3)}`, class: 'mark thin' })] : []),
    );
    const spot = this.sel >= 0 ? points[this.sel] : this.cross && this.said(this.cross);
    const say = this.sel >= 0 ? `${fmtCount(this.sel + 1)}째 점을 골랐습니다. 끌거나 화살표로 옮깁니다.` : points.length === 1 ? '점을 하나 더 놓으면 길이 됩니다.' : points.length ? '빈 데를 누르면 끝에 점을 더하고, 줄을 누르면 사이에 더하고, 점을 끌면 옮깁니다.' : '바닥을 눌러 차가 지나갈 점을 차례로 놓으세요.';
    this.told.replaceChildren(h('span', {}, say), ...(spot ? [' ', h('span', { translate: 'no' }, this.where(spot))] : []));
  }
}
