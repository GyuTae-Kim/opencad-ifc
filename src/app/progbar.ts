/**
 * 모형에서 진도를 적는 막대(110차): 3D 보기 밑에 달고, 고른 부재들에 그날까지의 누계를 적는다. 「진도와 기성」 창에서 「모형에서 표시하기」를 누를 때 나눠 받는다. 적는 칸은 progpad.ts, 적고 저장하는 것은 progwork.ts.
 *
 * - 부재는 3D 보기나 트리에서 누르거나(Ctrl · ⌘로 더하기), 네모로 두르거나, 검색에서 찾은 것을 모두 고른다. 부품을 고르면 그 부재다
 * - 설비가 함께 든 모형에서는 골조와 마감만, 설비만 고르게 할 수 있다(111차): 벽을 두르면 그 속의 배관까지 고른다
 * - 네모로 두르기: 가운데가 네모에 든 부재를 모두 고른다. 앞의 것에 가려진 것도 고르고, 숨긴 것은 고르지 않는다. 누르고 있는 동안에는 3D 보기를 돌릴 수 없다
 * - 색: 지난번까지 마친 것은 파랑, 이번에 마친 것은 초록, 일부만 한 것은 노랑이고 남은 것은 제 색이다. 색만으로 가르지 않게 막대에 수와 함께 글로 적는다
 * - 색과 보이기와 층은 막대를 닫으면 앞의 것으로 돌아간다. 문서를 닫으면 막대도 없어진다
 */
import type { ExpressId, Rgba } from '../contracts';
import type { BoardApp } from './boarddlg';
import { h, setPressed } from './dom';
import { fmtCount } from './format';
import { type PlanStage, widen } from './planbar';
import { dayText } from './plandays';
import { type ProgElement, type State, STATES } from './progjobs';
import { MarkPad } from './progpad';
import { STATE_WORDS } from './progsheet';
import type { ProgWork } from './progwork';
import { uiText } from './screen';
import './planbar.css';
import './progbar.css';

const COLORS: Readonly<Record<Exclude<State, 'left'>, Rgba>> = { done: [0.2, 0.42, 0.78, 1], now: [0.08, 0.6, 0.36, 1], part: [0.96, 0.72, 0.1, 1] };
const css = ([r, g, b]: Rgba): string => `rgb(${[r, g, b].map((v) => Math.round(v * 255)).join(' ')})`;

export function progBar(own: ProgWork, { vis, builder, chosen, alive }: Pick<BoardApp, 'vis' | 'builder' | 'chosen' | 'alive'>, stage: PlanStage, names: ReadonlyMap<string, string>): () => void {
  const { site } = own;
  const was = { isolated: vis.isolated, label: vis.isolateLabel, ui: vis.isolateUi, hidden: [...vis.hidden] };
  stage.box.querySelector<HTMLElement>('.plan-bar')?.dispatchEvent(new Event('drop'));
  stage.clear();
  widen(stage);
  const button = (label: string, run: () => void): HTMLButtonElement => {
    const b = h('button', { type: 'button', class: 'mini' }, label);
    b.addEventListener('click', run);
    return b;
  };
  const sort = h('select', {}, h('option', { value: '' }, '모두'), h('option', { value: 'build' }, '골조와 마감만'), h('option', { value: 'service' }, '설비만'));
  const mixed = new Set(site.elements.map((e) => !!e.service)).size > 1;
  const wholes = (ids: Iterable<ExpressId>): ProgElement[] => [...new Set(Array.from(ids).flatMap((id) => site.of(id) ?? []))].filter((e) => !sort.value || !!e.service === (sort.value === 'service'));
  const picked = (): ProgElement[] => wholes(chosen?.().picked ?? vis.selected);
  const told = h('p', { class: 'plan-day', role: 'status' });
  const floors = site.floors.filter((f) => site.elements.some((e) => e.floor?.key === f.key));
  const floor = h('select', {}, h('option', { value: '' }, '모든 층'), ...floors.map((f) => h('option', { value: f.key, translate: 'no' }, f.name)));
  const flat = h('input', { type: 'checkbox', checked: true });
  const flatRow = h('label', { class: 'inline', hidden: true }, flat, h('span', {}, '평면으로 보기'));
  const left = h('input', { type: 'checkbox' });
  const paint = (): void => {
    const by: Record<State, ExpressId[]> = { done: [], now: [], part: [], left: [] };
    const count: Record<State, number> = { done: 0, now: 0, part: 0, left: 0 };
    for (const [e, s] of own.found.states) {
      if (floor.value && e.floor?.key !== floor.value) continue;
      count[s]++;
      for (const id of e.drawn) by[s].push(id);
    }
    vis.setColors((['done', 'now', 'part'] as const).map((s) => ({ ids: by[s], color: COLORS[s] })));
    if (left.checked) vis.isolate(new Set([...by.left, ...by.part]), '남은 부재', true);
    told.replaceChildren(...STATES.flatMap((s, i) => {
      const el = h('span', { class: s === 'left' ? '' : 'prog-key' }, `${uiText(STATE_WORDS[s])} ${fmtCount(count[s])}`);
      if (s !== 'left') el.style.setProperty('--key', css(COLORS[s]));
      return i ? [' ', el] : [el];
    }));
    stage.redraw();
  };
  sort.addEventListener('change', () => pad.show());
  const pad = new MarkPad(own, picked, names, paint, () => stage.pick?.());
  /** 숨긴 것과 격리한 것을 앞의 것으로 */
  const restore = (): void => {
    if (floor.value) return void stage.floor?.(Number(floor.value), flat.checked);
    if (was.isolated) vis.isolate(was.isolated, was.label, was.ui);
    else vis.showAll();
    vis.hide(was.hidden);
  };
  const level = (): void => {
    flatRow.hidden = !floor.value;
    if (floor.value) restore();
    else stage.floor?.(null, false), restore();
    paint();
  };
  floor.addEventListener('change', level);
  flat.addEventListener('change', level);
  left.addEventListener('change', () => {
    if (!left.checked) restore();
    paint();
  });

  // 네모로 두르기
  const veil = h('div', { class: 'prog-veil' });
  const canvas = stage.box.querySelector('canvas');
  const around = button('네모로 둘러 고르기', () => {
    const on = !veil.isConnected;
    setPressed(around, on);
    on ? stage.box.insertBefore(veil, bar) : veil.remove();
  });
  setPressed(around, false);
  let from: [number, number] | null = null;
  const lasso = h('div', { class: 'prog-lasso' });
  const spot = (e: PointerEvent): [number, number] => ((r) => [e.clientX - r.left, e.clientY - r.top])(veil.getBoundingClientRect());
  veil.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    from = spot(e);
    veil.setPointerCapture?.(e.pointerId);
    lasso.style.cssText = 'width:0;height:0';
    veil.append(lasso);
  });
  veil.addEventListener('pointermove', (e) => {
    if (!from) return;
    const [x, y] = spot(e);
    lasso.style.cssText = `left:${Math.min(x, from[0])}px;top:${Math.min(y, from[1])}px;width:${Math.abs(x - from[0])}px;height:${Math.abs(y - from[1])}px`;
  });
  const end = (e: PointerEvent, take: boolean): void => {
    if (!from) return;
    const [[x0, y0], [x1, y1]] = [from, spot(e)];
    from = null;
    lasso.remove();
    if (!take || !canvas || Math.abs(x1 - x0) < 3 || Math.abs(y1 - y0) < 3) return;
    const [a, b] = [veil.getBoundingClientRect(), canvas.getBoundingClientRect()];
    const [dx, dy] = [b.left - a.left, b.top - a.top];
    const ids: ExpressId[] = [];
    for (const el of site.elements) {
      if (sort.value && !!el.service !== (sort.value === 'service')) continue;
      const boxes = el.drawn.flatMap((id) => ((p) => (p?.bbox && vis.visible(id) ? [p.bbox] : []))(builder.products.get(id)));
      if (!boxes.length) continue;
      const mid = [0, 1, 2].map((k) => (boxes.reduce((m, o) => Math.min(m, o[k]!), Infinity) + boxes.reduce((m, o) => Math.max(m, o[k + 3]!), -Infinity)) / 2);
      const p = stage.project?.(mid);
      if (p && !p.behind && p.x + dx >= Math.min(x0, x1) && p.x + dx <= Math.max(x0, x1) && p.y + dy >= Math.min(y0, y1) && p.y + dy <= Math.max(y0, y1)) ids.push(el.id);
    }
    stage.pick?.(...ids);
  };
  veil.addEventListener('pointerup', (e) => end(e, true));
  veil.addEventListener('pointercancel', (e) => end(e, false));

  const deaf = stage.hear?.(() => pad.show());
  const drop = (): void => {
    deaf?.();
    veil.remove();
    if (!bar.isConnected) return;
    bar.remove();
    if (!alive()) return;
    vis.clearColors();
    if (floor.value) stage.floor?.(null, false);
    floor.value = '';
    restore();
    stage.redraw();
  };
  const bar = h('section', { class: 'plan-bar prog-bar', 'aria-label': '진도 표시' },
    h('div', { class: 'plan-row plan-top' }, h('strong', { class: 'plan-when' }, uiText(`${dayText(own.period.day)}까지`)), button('표시 닫기', drop)),
    told,
    h('div', { class: 'plan-row' }, ...(stage.project && canvas ? [around] : []), button('검색에서 찾은 것 고르기', () => {
      const list = wholes(Array.from(chosen?.().found ?? []));
      if (list.length) stage.pick?.(...list.map((e) => e.id));
      else pad.told.textContent = '검색에서 찾은 부재가 없습니다. 왼쪽 패널의 검색에서 먼저 찾아 주세요.';
    })),
    ...(mixed ? [h('label', { class: 'field' }, h('span', {}, '적을 것'), sort)] : []),
    pad.el,
    h('details', { class: 'groups' }, h('summary', {}, '볼 부재 고르기'), h('div', { class: 'plan-row' }, h('label', { class: 'field' }, h('span', {}, '층'), floor), flatRow, h('label', { class: 'inline' }, left, h('span', {}, '남은 부재만 보이기')))));
  bar.addEventListener('drop', drop);
  stage.box.append(bar);
  paint();
  bar.querySelector('button')?.focus({ preventScroll: true });
  return drop;
}
