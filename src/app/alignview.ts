/**
 * 겹친 파일의 자리 맞추기(44차)의 화면: 수로 넣는 대화 상자와, 두 파일에서 같은 점을 찍는 도구. 셈은 align.ts, 얹는 일은 overlay.ts.
 *
 * - 칸의 수는 「파일에 적힌 자리에서 얼마나」다. 바꾸지 않은 칸은 보인 글(반올림)이 아니라 쥐고 있던 값을 그대로 쓴다(점이나 지도로 맞춘 값이 대화 상자를 여닫는 것만으로 깎이지 않는다)
 * - 점 찍기는 코어의 측정 모드(점 붙잡기)를 빌려 쓴다. 어느 파일의 점인지는 찍은 뒤에 알 수 없으므로, 찍을 차례인 쪽만 제대로 그리고 나머지는 옅게 두어 고르기에서 뺀다(overlay.ts dress).
 *   붙지 않은 점(면이나 모서리 위의 아무 자리)은 두 파일에서 같은 점일 수 없으므로 받지 않는다. 한 파일의 점을 다 찍은 뒤 다른 쪽으로 넘어가 화면을 한 번만 옮긴다
 */
import type { Viewer3d } from 'opencad-viewer3d';
import type { P3, Pose } from './align';
import { data, dialogFrame, h, openDialog } from './dom';
import { lengthDecimals, readNumber, unitSymbol } from './format';
import type { LengthUnit } from './measure';

/** 칸에 보일 수: 옮김(m)은 그 단위로, 측량 좌표만큼 옮겨도 정수 자리를 줄이지 않는다. 각은 소수 넷째 자리까지 */
const move = (m: number, k: number): number => Number((m / k).toFixed(lengthDecimals(k))) || 0;
const angle = (deg: number): number => Number(deg.toFixed(4)) || 0;
const scaleOf = (u: LengthUnit): number => (u.toMetre > 0 ? u.toMetre : 1);

/** 자세의 화면 글(한국어 원문) */
export function poseText(p: Pose, unit: LengthUnit): string {
  const [x, y, z] = p.move.map((v) => `${move(v, scaleOf(unit))} ${unitSymbol(unit.name)}`);
  if (!p.turn) return `옮김: X ${x} · Y ${y} · Z ${z}`;
  const deg = `${angle(p.turn)}°`;
  return p.origin ? `원점 둘레로 돌리고 옮김: ${deg} · X ${x} · Y ${y} · Z ${z}` : `돌리고 옮김: ${deg} · X ${x} · Y ${y} · Z ${z}`;
}

export interface AlignForm {
  name: string;
  unit: LengthUnit;
  pose: Pose | null;
  /** 지도 좌표로 맞출 수 있으면 그 일, 맞출 수 없는 까닭이 있으면 그 글(한국어 원문) */
  map: (() => void) | string | null;
  /** 앞에 맞춘 자리로 옮기는 일(51차 — 그때와 다른 것이 있어 옮기지 않은 때만) */
  past: (() => void) | null;
  apply(p: Pose | null): void;
  pick(points: 1 | 2): void;
}

export function alignDialog(o: AlignForm): void {
  const { dlg, body, foot, close } = dialogFrame('자리 맞추기', 'align-dlg');
  const k = scaleOf(o.unit);
  const now: Pose = o.pose ?? { move: [0, 0, 0], turn: 0, origin: false };
  const held = [...now.move, now.turn];
  const shown = held.map((v, i) => String(i < 3 ? move(v, k) : angle(v)));
  const units = [...[0, 1, 2].map(() => unitSymbol(o.unit.name)), '°'];
  const inputs = shown.map((value, i) => h('input', { id: `al-${i}`, type: 'text', inputmode: 'decimal', autocomplete: 'off', spellcheck: 'false', value, ...(i === 3 ? { 'aria-describedby': 'al-turn' } : {}) }));
  const about = h('select', { id: 'al-about' }, h('option', { value: '' }, '이 파일의 가운데'), h('option', { value: '1' }, '모형의 원점 (0, 0, 0)'));
  about.value = now.origin ? '1' : '';
  const grid = h('div', { class: 'align-grid' });
  inputs.forEach((input, i) => grid.append(h('label', { for: input.id, translate: i < 3 ? 'no' : null }, ['X', 'Y', 'Z', '돌릴 각'][i]!), input, h('span', { class: 'dim', translate: 'no' }, units[i]!)));
  grid.append(h('label', { for: about.id }, '도는 중심'), about);
  const said = h('p', { class: 'note', role: 'status', hidden: true });
  const msg = h('p', { class: 'form-error', role: 'alert' });
  const act = (label: string, run: () => void, title = ''): HTMLButtonElement => {
    const b = h('button', { type: 'button', class: 'mini', title: title || null }, label);
    b.addEventListener('click', () => {
      close();
      run();
    });
    return b;
  };
  const byMap = typeof o.map === 'function' ? act('지도 좌표로 맞추기', o.map, '두 파일의 지도 좌표 변환으로 같은 지도 좌표가 겹치게 합니다') : null;
  body.append(
    h('p', { class: 'note' }, data(o.name)),
    h('p', { class: 'hint' }, '이 파일을 파일에 적힌 자리에서 얼마나 옮기고 돌릴지 넣습니다. 보기에서만 옮기며 파일은 바뀌지 않습니다. 맞춘 자리는 이 기기의 이 브라우저에만 저장하고, 같은 두 파일을 다시 겹치면 되살립니다. 다른 기기로는 겹친 파일 목록의 「자리 저장」으로 옮깁니다.'),
    grid,
    h('p', { id: 'al-turn', class: 'hint' }, '각은 위에서 보아 시계 반대 방향이 양수입니다.'),
    said,
    msg,
    h('div', { class: 'align-acts', role: 'group', 'aria-label': '다른 방법으로 맞추기' }, act('한 점으로 맞추기', () => o.pick(1), '두 파일에서 같은 점을 하나씩 찍습니다. 옮기기만 하고 돌리지 않습니다'), act('두 점으로 맞추기', () => o.pick(2), '두 파일에서 같은 점을 둘씩 찍습니다. 옮기고 수직축으로 돌립니다'), byMap, o.past && act('앞에 맞춘 자리로', o.past, '앞에 이 두 프로젝트를 겹쳐 맞춘 자리로 옮깁니다')),
    ...(typeof o.map === 'string' ? [h('p', { class: 'note' }, o.map)] : []),
  );
  const submit = (): void => {
    const v = [...held];
    for (const [i, input] of inputs.entries()) {
      if (input.value === shown[i]) continue;
      const r = readNumber(input.value, units[i]);
      if (r.v === undefined) {
        msg.textContent = r.note!;
        input.setAttribute('aria-invalid', 'true');
        return input.focus();
      }
      v[i] = i < 3 ? r.v * k : r.v;
    }
    close();
    const p: Pose = { move: [v[0]!, v[1]!, v[2]!], turn: v[3]! % 360, origin: !!about.value };
    o.apply(p.turn || p.move.some(Boolean) ? p : null);
  };
  for (const [i, input] of inputs.entries()) {
    input.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing) return;
      e.preventDefault();
      submit();
    });
    input.addEventListener('input', () => {
      const r = readNumber(input.value, units[i]);
      said.textContent = r.v === undefined ? '' : (r.note ?? '');
      said.hidden = !said.textContent;
      msg.textContent = '';
      input.removeAttribute('aria-invalid');
    });
  }
  const back = h('button', { type: 'button', disabled: !o.pose }, '파일에 적힌 자리로');
  back.addEventListener('click', () => {
    close();
    o.apply(null);
  });
  const ok = h('button', { type: 'button', class: 'primary' }, '적용');
  ok.addEventListener('click', submit);
  foot.append(back, ok);
  openDialog(dlg);
  inputs[0]!.focus();
  inputs[0]!.select();
}

/** 찍을 점의 안내(한국어 원문): 점의 수와 차례마다 */
const STEPS: Record<1 | 2, readonly string[]> = {
  1: ['옮길 파일의 꼭짓점을 찍어 주세요.', '그 점이 놓일 자리를 다른 파일에서 찍어 주세요.'],
  2: ['옮길 파일의 첫째 꼭짓점을 찍어 주세요.', '옮길 파일의 둘째 꼭짓점을 찍어 주세요. 첫째에서 멀수록 각이 정확합니다.', '첫째 점이 놓일 자리를 다른 파일에서 찍어 주세요.', '둘째 점이 놓일 자리를 다른 파일에서 찍어 주세요.'],
};

/** 두 파일에서 같은 점을 찍는 도구 하나(찍고 나면 버린다) */
export class PointPicker {
  private readonly points: P3[] = [];
  private readonly step = h('p', { class: 'over-step', role: 'status' });
  private readonly hint = h('p', { class: 'hint' }, '꼭짓점이나 모서리 가운데에 붙은 점만 받습니다. 옅게 보이는 파일의 점은 찍히지 않습니다.');
  private readonly wrong = h('p', { class: 'form-error', role: 'alert' });
  private readonly home: HTMLButtonElement | null;
  readonly el: HTMLElement;
  private readonly take = (): void => this.taken();
  private readonly key = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape' || document.querySelector('dialog[open]')) return;
    // 앱의 Esc(고른 것 풀기 등)와 코어의 Esc(찍은 점 지우기)보다 먼저 받는다
    e.preventDefault();
    e.stopPropagation();
    this.off();
  };

  constructor(
    private readonly v: Viewer3d,
    name: string,
    private readonly need: 1 | 2,
    /** 옮길 파일의 점을 다 찍었을 때와, 모두 찍었을 때 */
    private readonly turn: () => void,
    private readonly done: (own: P3[], to: P3[]) => void,
    /** 그만둘 때 */
    private readonly off: () => void,
    /** 옮길 파일이 멀리 있으면, 그 파일로 가는 일(보기 방향 단추는 첫 모형으로 간다) */
    go: (() => void) | null,
  ) {
    this.home = go && h('button', { type: 'button', class: 'mini' }, '그 파일로 가기');
    this.home?.addEventListener('click', go!);
    const cancel = h('button', { type: 'button', class: 'mini', 'data-key': 'pick' }, '취소');
    cancel.addEventListener('click', () => this.off());
    this.el = h('section', { class: 'legend over', 'aria-label': '점으로 맞추기' }, h('div', { class: 'legend-head' }, h('strong', {}, '점으로 맞추기'), data(name, 'legend-path'), this.home, cancel), this.step, this.wrong, this.hint);
    this.say();
    v.setMeasureSnap({ midpoints: true, edges: true });
    v.setMeasureMode(true);
    v.canvas.addEventListener('pointerup', this.take);
    window.addEventListener('keydown', this.key, true);
  }

  /** 옮길 파일에서 찍는 차례인지 */
  get own(): boolean {
    return this.points.length < this.need;
  }

  /** 찍은 점의 표시를 다시 건다(장면을 다시 세우면 코어가 지운다) */
  mark(): void {
    this.v.setAnnotations(this.points.map((a, i) => ({ kind: 'point', a, label: this.need > 1 ? String((i % this.need) + 1) : '' })));
  }

  private say(): void {
    this.step.textContent = STEPS[this.need][this.points.length] ?? '';
    // 좁은 화면에서 찍을 곳을 덜 가리게 도움말은 첫 점까지만
    this.hint.hidden = this.points.length > 0;
    if (this.home) this.home.hidden = !this.own;
  }

  /** 코어가 떼기를 처리해 찍은 점을 가져오고, 코어의 두 점 측정이 되지 않게 비운다 */
  private taken(): void {
    const p = this.v.measurePoints[0];
    if (!p) return;
    this.v.clearMeasure();
    const last = this.points.length % this.need ? this.points.at(-1) : null;
    this.wrong.textContent = !p.snap ? '꼭짓점에 붙지 않았습니다. 꼭짓점 가까이를 눌러 주세요.' : last && Math.hypot(...last.map((v, k) => v - p.point[k]!)) < 1e-6 ? '첫째와 같은 점입니다. 다른 점을 찍어 주세요.' : '';
    if (this.wrong.textContent) return;
    this.points.push([p.point[0], p.point[1], p.point[2]]);
    if (this.points.length === 2 * this.need) return this.done(this.points.slice(0, this.need), this.points.slice(this.need));
    this.say();
    this.mark();
    if (this.points.length === this.need) this.turn();
  }

  /** 측정 모드와 표시를 걷는다 */
  stop(): void {
    this.v.canvas.removeEventListener('pointerup', this.take);
    window.removeEventListener('keydown', this.key, true);
    this.v.setAnnotations(null);
    this.v.setMeasureMode(false);
  }
}
