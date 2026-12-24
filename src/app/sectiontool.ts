/**
 * 단면을 켜고 돌리고 끄는 도구(55차 — 앱에 있던 축 단면·섹션 박스·이슈 시점의 단면과 단면 막대를 옮기고, 방향을 더함). 3D 보기와 함께 나눠 받는다(viewerkit.ts — 첫 화면 JS 밖).
 *
 * 방향을 어디에서 얻고 무엇에 쓰는가:
 * - 모형 축: 단면과 층 평면은 여기에서 시작한다.
 * - 형상(sectionturn.ts wayOf): 섹션 박스는 감쌀 것의 방향이 하나로 모이면 그 방향으로 감싼다. 모이지 않으면 모형 축에 맞추고 그렇게 알린다.
 * - 고른 면·고른 요소·격자 축선·각도: 단면 막대 「돌리기」에서 고른다. 섹션 박스와 단면, 층 평면이 함께 쓰고 문서를 닫을 때까지 남는다.
 *   고른 요소를 새로 감쌀 때는 그 요소의 방향이 앞서 고른 방향보다 먼저다.
 * - 고른 면에 나란한 단면: 면의 법선 그대로라 기운 지붕면도 된다. 면에서 1 cm 안쪽에서 시작해, 누른 요소의 속이 바로 보인다.
 * - 층 평면(69차): 고른 방향이 화면과 DXF의 오른쪽이 된다. Z 단면은 3D 보기를 돌리지 않고 DXF만 돌린다(X·Y 단면처럼 보는 쪽은 사람이 정한다).
 *   결정(2026-12-25 — 원칙: 묻지 않고 좌표를 바꾸지 않음): 저절로 돌리지 않는다. 섹션 박스는 자르는 범위만 달라지지만 층 평면은 DXF의 좌표가 달라져, 앞서 저장한 도면이나 모형 좌표로 맞춘 도면과 어긋난다.
 *   층마다 벽의 방향이 다르면 층끼리도 겹치지 않는다.
 * 섹션 박스는 Z 둘레로만 돌린다. 단면의 평면은 모두 코어의 setSections 하나로 걸고, 비스듬한 평면은 id로 종류를 안다(section.ts sectionKind).
 */
import { type SectionState, Viewer3d } from 'opencad-viewer3d';
import { fitCamera } from 'opencad-viewer3d/camera';
import type { GridLines } from '../contracts';
import { data, dialogFrame, h, openDialog, type ToastKind } from './dom';
import { readNumber } from './format';
import type { CutMesh } from './plancut';
import { boxMargin, sectionKind, type Box6, type PlaneSpec } from './section';
import { SectionBoxTool, type SectionBoxHost } from './sectionbox';
import { boundsIn, boxFrom, degText, faceWay, foldDeg, fromTurn, gridWays, intoTurn, settle, squareNormal, turnedPlanes, wayOf, wrapDeg, type P3 } from './sectionturn';
import './sectiontool.css';

/** 섹션 박스가 감쌀 것: 고른 것(없으면 보이는 것 전체)의 둘레와 그물 id들 */
export interface Around {
  box: Box6;
  ids: readonly string[];
  picked: boolean;
}

export interface SectionHost extends SectionBoxHost {
  around(): Around | null;
  /** 그 id들의 그물(겹친 파일까지) */
  meshes(ids: ReadonlySet<string>): readonly CutMesh[];
  grids(): readonly GridLines[];
  /** 마지막에 누른 면(고르기가 바뀌면 null) */
  face(): { point: readonly number[]; normal: readonly number[] } | null;
  notify(kind: ToastKind, text: string): void;
  /** 켜진 층 평면: 자를 평면과 화면에 맞출 보이는 그물 id들(형상이 없으면 격자). 꺼져 있으면 null */
  plan(): { cut: PlaneSpec; ids: readonly string[] } | null;
  /** 층 평면의 방향이 바뀌었다 */
  turned(): void;
  /** 단면을 끈다(층 평면까지) */
  clear(): void;
}

type Side = 'x' | 'y';
type Cut = Pick<PlaneSpec, 'normal' | 'offset'>;

/** 고른 면에 나란한 단면이 시작하는 깊이(m) */
const INSIDE = 0.01;

const dot = (a: readonly number[], b: readonly number[]): number => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;

/** 돌린 X·Y 단면의 앞 */
const ahead = (axis: Side, turn: number): P3 => fromTurn(axis === 'x' ? [1, 0, 0] : [0, 1, 0], turn).map((v) => v + 0) as P3;

/**
 * 앱의 3D 보기. 표준 뷰 「위」(메뉴, 5번 키, 뷰 큐브의 윗면 — 코어에서는 모두 setViewDir로 온다)를 overhead에 먼저 묻는다(70차).
 * 돌린 층 평면을 보다가 「위」를 누르면 화면만 모형 축으로 돌아가, 단면 막대의 각도와 DXF는 돌린 채인데 보이는 것은 비스듬했다
 */
export class PlanViewer extends Viewer3d {
  /** 「위」에서 볼 다른 자리로 간다. 없으면 null(모형 축) */
  overhead: ((animate?: boolean) => Promise<boolean> | null) | null = null;
  override setViewDir(dir: readonly number[], animate?: boolean): Promise<boolean> {
    const top = !!dir && !dir[0] && !dir[1] && dir[2]! > 0;
    return (top && this.overhead?.(animate)) || super.setViewDir(dir, animate);
  }
}

export class SectionTool {
  readonly box: SectionBoxTool;
  /** 「돌리기」에서 고른 각(고르지 않았으면 null) */
  private way: number | null = null;
  /** 지금 단면이나 섹션 박스, 층 평면의 각 */
  private turn = 0;
  /** 섹션 박스로 감싼 것(시점에서 온 상자면 null) */
  private wrapped: Around | null = null;

  constructor(
    private readonly v: Viewer3d & Partial<Pick<PlanViewer, 'overhead'>>,
    private readonly bar: HTMLElement,
    layer: HTMLElement,
    private readonly host: SectionHost,
  ) {
    this.box = new SectionBoxTool(v, layer, host);
    v.overhead = (animate) => {
      const p = this.turn && sectionKind(v.sections) === 'plan' ? this.host.plan() : null;
      return p && this.lookDown(p.ids, this.turn, animate);
    };
  }

  /** 문서를 닫는다: 고른 각을 잊는다 */
  forget(): void {
    this.way = null;
    this.wrapped = null;
  }

  /** 위에서 본 도면(층 평면·단면 Z)을 돌릴 각 */
  get turned(): number {
    return this.turn;
  }

  // ───────────────────────── 켜기 ─────────────────────────

  /** 고른 각. 돌려 봐야 모형이 0.1 mm도 움직이지 않으면 0(위에서 본 도면은 그대로다) */
  private level(): number {
    if (!this.way) return 0;
    const { min, max } = this.v.fitBounds;
    return settle(this.way, Math.hypot(max[0] - min[0], max[1] - min[1]));
  }

  /** 층 평면: 위를 잘라 위에서 평행 투영으로 본다. 돌렸으면 고른 방향이 화면의 오른쪽이 된다 */
  plan(): void {
    const p = this.host.plan();
    if (!p) return;
    const v = this.v;
    v.setSections([p.cut]);
    v.setProjection('orthographic');
    const turn = (this.turn = this.level());
    this.fill(h('span', {}, '층 평면'), this.turnButton(turn), this.button('단면 끄기', () => this.host.clear()));
    this.host.turned();
    void (this.lookDown(p.ids, turn) ?? v.setView('top'));
  }

  /** 보이는 것 전체의 둘레 상자를 turn만큼 돌린 틀에서 다 담는 상자 */
  private whole(turn: number): Box6 {
    const { min, max } = this.v.fitBounds;
    const [w, d] = [(max[0] - min[0]) / 2, (max[1] - min[1]) / 2];
    const [x, y] = intoTurn([(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, 0], turn);
    const r = Math.hypot(w, d);
    return turn ? [x - r, y - r, min[2], x + r, y + r, max[2]] : [x - w, y - d, min[2], x + w, y + d, max[2]];
  }
  /** 그 그물들(없으면 보이는 것 전체)을 위에서, 단면 막대 아래의 남은 자리에 꽉 차게 본다. 볼 것이 없으면 null */
  private lookDown(ids: readonly string[], turn: number, animate?: boolean): Promise<boolean> | null {
    const v = this.v;
    const box = boundsIn(this.host.meshes(new Set(ids)), turn) ?? this.whole(turn);
    if (!box.every(Number.isFinite)) return null;
    const view = v.canvas.getBoundingClientRect();
    const under = Math.max(0, this.bar.getBoundingClientRect().bottom - view.top);
    // 막대가 반을 넘게 덮는 작은 화면에서는 따지지 않는다
    const top = under < view.height / 2 ? under : 0;
    const free = view.height - top;
    const { fovY } = v.getCamera();
    // 틀의 좌표에서 맞춘 자리를 장면으로. 화면 높이만큼 물러나고, 막대 높이의 반만큼 위를 본다
    const c = fitCamera({ target: [0, 0, 0], distance: 1, yaw: 0, pitch: Math.PI / 2, projection: 'orthographic', fovY }, { min: [box[0]!, box[1]!, box[2]!], max: [box[3]!, box[4]!, box[5]!] }, view.width / free || 1);
    const distance = c.distance * (view.height / free || 1);
    const up = (top * distance * Math.tan(fovY / 2)) / (view.height || 1);
    return v.flyTo({ ...c, distance, yaw: (turn * Math.PI) / 180, target: fromTurn([c.target[0], c.target[1] + up, c.target[2]], turn) }, animate);
  }

  axis(axis: Side | 'z'): void {
    const turn = axis === 'z' ? this.level() : (this.way ?? 0);
    if (turn && axis !== 'z') this.cutTurned(axis, turn, 0.5, false);
    else this.v.setSectionAxis(axis, 0.5);
    this.axisBar(axis, turn);
  }

  /** 고른 면에 나란한 단면 */
  face(): void {
    const f = this.host.face();
    if (!f) return;
    this.plane(squareNormal(f.normal), f.point, INSIDE, 'face');
  }

  /** 섹션 박스: 고른 것(없으면 보이는 것 전체) 둘레 상자 밖을 잘라 낸다(9차) */
  wrap(): void {
    const a = this.host.around();
    if (!a) return this.host.notify('info', '상자를 만들 형상이 없습니다.');
    const own = wayOf(this.host.meshes(new Set(a.ids)));
    if (own === null && this.way === null)
      this.host.notify(
        'info',
        a.picked
          ? '고른 것의 방향이 하나로 모이지 않아 섹션 박스를 모형 축에 맞췄습니다. 단면 막대의 「돌리기」로 바꿀 수 있습니다.'
          : '보이는 것의 방향이 하나로 모이지 않아 섹션 박스를 모형 축에 맞췄습니다. 단면 막대의 「돌리기」로 바꿀 수 있습니다.',
      );
    const turn = (a.picked ? (own ?? this.way) : (this.way ?? own)) ?? 0;
    this.wrapped = a;
    this.useBox(...this.around(a, turn));
    void this.v.fitItems([...a.ids]);
  }

  /** 감싼 것 둘레의, turn만큼 돌린 상자(여유까지) */
  private around(a: Around, turn: number): [Box6, number] {
    turn = settle(turn, Math.hypot(a.box[3] - a.box[0], a.box[4] - a.box[1]));
    const b = (turn && boundsIn(this.host.meshes(new Set(a.ids)), turn)) || a.box;
    const m = boxMargin(b);
    return [[b[0] - m, b[1] - m, b[2] - m, b[3] + m, b[4] + m, b[5] + m], turn];
  }

  /** 이슈 시점의 단면을 건다(38차). 상자면 섹션 박스로, 평면 하나면 옮기고 뒤집고 DXF로 저장할 수 있는 단면으로 */
  planes(list: readonly Cut[]): void {
    if (!list.length) return;
    const found = boxFrom(list);
    if (found) {
      this.wrapped = null;
      return this.useBox(found.box, found.turn);
    }
    if (list.length === 1) {
      const n = list[0]!.normal;
      return this.plane(squareNormal(n), n.map((x) => (x * list[0]!.offset) / dot(n, n)), 0, 'view');
    }
    this.v.setSections(list);
    this.fill(h('span', {}, '시점의 단면'), this.button('단면 끄기', () => this.host.clear()));
  }

  /** 점 at에서 앞쪽으로 inside만큼 물러난 평면 하나. 축에 맞으면 축 단면, 세로면 돌린 X·Y(모형 축에 가까운 쪽), 기울었으면 kind */
  private plane(normal: P3, at: readonly number[], inside: number, kind: 'face' | 'view'): void {
    const offset = dot(normal, at) - inside;
    const flat = normal[2] === 0 && !normal.some((x) => Math.abs(x) === 1);
    const deg = (Math.atan2(normal[1], normal[0]) * 180) / Math.PI;
    const turn = foldDeg(deg);
    const axis: Side = Math.round((deg - turn) / 90) % 2 ? 'y' : 'x';
    const id = flat ? `cut${axis}` : normal.some((x) => Math.abs(x) === 1) ? undefined : kind;
    this.v.setSections([{ normal, offset, ...(id ? { id } : {}) }]);
    if (flat) return this.axisBar(axis, turn);
    const own = this.v.section?.axis;
    if (own) return this.axisBar(own, own === 'z' ? this.level() : 0);
    this.fill(h('span', {}, kind === 'face' ? '고른 면' : '시점의 단면'), this.slider(), this.button('방향 뒤집기', () => this.v.flipSection()), this.button('단면 끄기', () => this.host.clear()));
  }

  /** 돌린 X·Y 단면. t는 앞쪽으로 잰 범위 안 자리, back은 뒤집었는지 */
  private cutTurned(axis: Side, turn: number, t: number, back: boolean): void {
    this.v.setSections([{ normal: ahead(axis, turn), offset: 0, id: `cut${axis}` }]);
    // 90°의 배수면 코어가 +축으로 재므로 앞이 거꾸로일 수 있다
    this.v.setSectionPosition(this.v.section?.flip ? 1 - t : t);
    if (back) this.v.flipSection();
  }

  private useBox(b: Box6, turn: number, first = b): void {
    this.turn = turn;
    this.v.setSections(turnedPlanes(b, turn));
    this.fill(
      h('span', {}, '섹션 박스'),
      this.turnButton(turn),
      this.button('범위 입력', () => this.box.openRange()),
      this.button('처음 크기로', () => this.box.reset()),
      this.button('섹션 박스 끄기', () => this.host.clear()),
    );
    this.box.set(b, turn, first);
  }

  // ───────────────────────── 돌리기 ─────────────────────────

  /** 지금 단면을 각 deg로. 손대지 않은 상자는 그 방향으로 다시 감싸고, 면을 옮긴 상자는 가운데를 두고 크기 그대로 돌린다. X·Y 단면은 장면에서 차지하는 자리(t)와 뒤집은 것을 지킨다. 층 평면은 다시 맞춰 본다 */
  private turnTo(deg: number): void {
    this.way = deg;
    const kind = sectionKind(this.v.sections);
    if (kind === 'plan') return this.plan();
    if (kind === 'z') return this.axisBar('z', this.level());
    const b = this.box.current;
    if (kind === 'box' && b) {
      const first = this.box.original!;
      const a = this.wrapped;
      const spin = (x: Box6): Box6 => {
        const mid = intoTurn(fromTurn([(x[0] + x[3]) / 2, (x[1] + x[4]) / 2, 0], this.turn), deg);
        const [w, d] = [(x[3] - x[0]) / 2, (x[4] - x[1]) / 2];
        return [mid[0] - w, mid[1] - d, x[2], mid[0] + w, mid[1] + d, x[5]];
      };
      const again = a ? this.around(a, deg) : null;
      if (again && b.every((x, i) => x === first[i])) this.useBox(...again);
      else this.useBox(spin(b), deg, again && again[1] === deg ? again[0] : spin(first));
      return;
    }
    const s = this.v.section;
    if (!s || (kind !== 'x' && kind !== 'y')) return;
    const was = ahead(kind, this.turn);
    const t = dot(was, s.dir) < 0 ? 1 - s.t : s.t;
    const back = dot(was, s.normal) < 0;
    if (deg) this.cutTurned(kind, deg, t, back);
    else this.v.setSectionAxis(kind, t, { flip: back });
    this.axisBar(kind, deg);
  }

  private openTurn(): void {
    const a = this.host.around();
    const face = this.host.face();
    const own = a && wayOf(this.host.meshes(new Set(a.ids)));
    const by = face && faceWay(face.normal);
    const lines = gridWays(this.host.grids());
    turnDialog(
      this.turn,
      [
        { label: '모형 축', deg: 0 },
        { label: '고른 면', deg: by, why: face ? '수평인 면이라 방향이 없습니다' : '3D 보기에서 면을 누르지 않았습니다' },
        { label: a && !a.picked ? '보이는 요소' : '고른 요소', deg: own, why: a ? '방향이 하나로 모이지 않습니다' : '형상이 없습니다' },
        ...lines.slice(0, MOST_GRIDS).map((deg) => ({ label: '격자 축선', deg })),
      ],
      lines.length - MOST_GRIDS,
      // 층 평면은 같은 각을 다시 골라도 듣는다: 둘러보다가 그 방향으로 돌아가는 길이다(표준 뷰 「위」도 같다 — 70차)
      (deg) => {
        if (deg === this.turn && sectionKind(this.v.sections) !== 'plan') return;
        this.turnTo(deg);
        // 막대를 새로 채워 창을 연 단추가 없어졌다: 키보드 초점은 새 단추로
        if (document.activeElement === document.body) this.bar.querySelector('button')?.focus({ preventScroll: true });
      },
    );
  }

  // ───────────────────────── 단면 막대 ─────────────────────────

  private axisBar(axis: Side | 'z', turn: number): void {
    this.turn = turn;
    const v = this.v;
    this.fill(
      h('span', { class: 'sb-axis', translate: 'no' }, axis.toUpperCase()),
      this.turnButton(turn),
      this.slider(),
      this.button('방향 뒤집기', () => (turn && axis !== 'z' ? v.flipSection() : v.setSectionAxis(axis, v.section?.t ?? 0.5, { flip: !v.section?.flip }))),
      this.button('단면 끄기', () => this.host.clear()),
    );
  }

  private slider(): HTMLElement {
    const slider = h('input', { type: 'range', min: 0, max: 1000, value: Math.round((this.v.section?.t ?? 0.5) * 1000), 'aria-label': '단면 위치' });
    slider.addEventListener('input', () => this.v.setSectionPosition(Number(slider.value) / 1000));
    return slider;
  }

  private button(label: string, run: () => void): HTMLButtonElement {
    const b = h('button', { type: 'button', class: 'mini' }, label);
    b.addEventListener('click', run);
    return b;
  }

  private turnButton(turn: number): HTMLButtonElement {
    const b = this.button(turn ? `돌리기 ${degText(turn)}°` : '돌리기', () => this.openTurn());
    b.title = '단면과 섹션 박스, 층 평면을 돌려 앉힌 건물의 방향에 맞춥니다';
    return b;
  }

  private fill(...items: HTMLElement[]): void {
    this.bar.replaceChildren(...items);
    this.bar.hidden = false;
  }

  /** 코어 단면이 바뀜: 섹션 박스가 아니게 되면(축 단면·층 평면·끔·새 장면) 손잡이를 걷고, 아니면 손잡이와 슬라이더의 자리를 맞춘다 */
  sync(s: SectionState | null, all: readonly SectionState[]): void {
    this.box.sync(all);
    if (!s) this.bar.hidden = true;
    const slider = this.bar.querySelector<HTMLInputElement>('input[type="range"]');
    if (s && slider && document.activeElement !== slider) slider.value = String(Math.round(s.t * 1000));
  }

  off(): void {
    this.v.setSections(null);
    this.box.off();
    this.bar.hidden = true;
  }
}

/** 창에 늘어놓는 격자의 방향 수(나머지는 각도로 넣는다) */
const MOST_GRIDS = 6;

interface Choice {
  label: string;
  /** 없으면 고를 수 없고 까닭을 보인다 */
  deg: number | null;
  why?: string;
}

/** 「단면 돌리기」 창: 방향을 하나 고르거나 각도를 넣는다. more는 다 보이지 못한 격자의 방향 수. 지금 각 그대로여도 apply를 부른다 */
export function turnDialog(now: number, choices: readonly Choice[], more: number, apply: (deg: number) => void): void {
  const { dlg, body, foot, close } = dialogFrame('단면 돌리기', 'turn-dlg');
  const radio = (on: boolean, disabled = false): HTMLInputElement => {
    const r = h('input', { type: 'radio', name: 'turn-way', disabled });
    r.checked = on;
    return r;
  };
  const same = choices.findIndex((c) => c.deg !== null && Math.abs(wrapDeg(c.deg - now)) < 1e-9);
  const radios = choices.map((c, i) => radio(i === same, c.deg === null));
  const typed = radio(same < 0);
  const shown = degText(now);
  const input = h('input', { type: 'text', inputmode: 'text', autocomplete: 'off', spellcheck: 'false', 'aria-label': '각도(°)' });
  input.value = shown;
  const msg = h('p', { class: 'form-error', role: 'alert' });
  body.append(
    h('p', { class: 'hint' }, '위에서 보아 모형 X축에서 시계 반대 방향으로 잰 각도입니다. 섹션 박스와 단면, 층 평면이 함께 씁니다. 층 평면과 단면 Z의 도면에서는 이 방향이 오른쪽이 됩니다.'),
    h(
      'div',
      { class: 'checks' },
      ...choices.map((c, i) => h('label', { class: 'inline' }, radios[i]!, h('span', {}, c.label), c.deg === null ? h('span', { class: 'note' }, c.why!) : data(`${degText(c.deg)}°`))),
      h('label', { class: 'inline' }, typed, h('span', {}, '각도 입력'), input, data('°')),
    ),
    ...(more > 0 ? [h('p', { class: 'hint' }, `격자의 다른 방향 ${more}개는 각도로 넣으세요.`)] : []),
    msg,
  );
  const submit = (): void => {
    const i = radios.findIndex((r) => r.checked);
    let deg = i < 0 ? now : choices[i]!.deg!;
    if (i < 0 && input.value !== shown) {
      const r = readNumber(input.value);
      if (r.v === undefined) {
        msg.textContent = r.note!;
        input.setAttribute('aria-invalid', 'true');
        return input.focus();
      }
      deg = wrapDeg(r.v);
    }
    close();
    apply(deg);
  };
  const clean = (): void => {
    msg.textContent = '';
    input.removeAttribute('aria-invalid');
  };
  input.addEventListener('input', () => {
    typed.checked = true;
    clean();
  });
  for (const r of radios) r.addEventListener('change', clean);
  body.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing) return;
    e.preventDefault();
    submit();
  });
  const no = h('button', { type: 'button' }, '취소');
  const ok = h('button', { type: 'button', class: 'primary' }, '적용');
  no.addEventListener('click', close);
  ok.addEventListener('click', submit);
  foot.append(no, ok);
  openDialog(dlg);
  (radios[same] ?? input).focus();
}
