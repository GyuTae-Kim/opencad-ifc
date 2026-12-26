/**
 * 날짜 막대(102차): 3D 보기 밑에 달고, 고른 날에 선 것 · 하는 것 · 아직인 것을 모형에 보인다. 「공정표」 창에서 「모형에서 날짜별로 보기」를 누를 때 나눠 받는다. 날마다의 상태는 planjobs.ts stateOn이다.
 *
 * - 선 것은 제 색, 하는 것은 주황, 철거하는 것은 빨강, 받치는 것 없이 떠 있는 것은 자홍이다. 아직인 것과 철거한 것은 숨기고, 고르면 옅게 보인다
 * - 어느 일에도 없는 것과 날을 모르는 것은 처음에는 숨긴다: 언제 서는지 모르므로 그날 서 있는 것처럼 보이지 않게. 켜서 볼 수 있고, 몇 개인지 늘 적는다
 * - 보이기 · 색 · X-ray는 막대를 걷으면 앞의 것으로 돌아간다. 문서를 닫으면 막대도 없어진다
 * - 결정(2026-12-26) 재생: 온 기간이 30초쯤에 지나가게 한 번에 하루나 며칠씩 간다. 하루씩은 단추나 화살표로 본다
 */
import type { Mesh3d } from 'opencad-viewer3d';
import type { ExpressId, Rgba } from '../contracts';
import { data, h } from './dom';
import { fmtCount } from './format';
import type { CutHost } from './cutjobs';
import { calendarsOf, dayName } from './plancal';
import { dayText, weekOf, type Day } from './plandays';
import { drawnOf, stateOn, type PlanFound, type State } from './planjobs';
import { fileOf } from './plancut';
import './planbar.css';

/** 앱이 주는 것: 막대를 달 데와, 바꾼 보이기 상태를 화면에 거는 것 */
export interface PlanStage {
  box: HTMLElement;
  redraw(): void;
  /** 켜 둔 색칠과 층 평면을 걷는다 */
  clear(): void;
  fit(ids: Iterable<ExpressId>): void;
  /** 고른 요소가 바뀔 때마다 부른다(103차 현장 점검). 그만 듣는 것을 준다 */
  hear?(picked: (id: ExpressId | null) => void): () => void;
  pick?(...ids: ExpressId[]): void;
  /** 장면의 점이 3D 보기의 어디에 보이는지(캔버스의 화소 — 110차 네모로 둘러 고르기) */
  project?(p: readonly number[]): { x: number; y: number; behind: boolean } | null | undefined;
  /** 양쪽 패널을 접는다. widen이 부른다 */
  fold?(): unknown;
  /** 장면에 더 얹을 면들(112차 — 땅의 그늘과 옆 건물). 빈 목록이면 걷는다 */
  extra?(faces: readonly Mesh3d[]): void;
  /** 층 하나만(plan이면 평면으로). null이면 모두 */
  floor?(id: ExpressId | null, plan: boolean): void;
}
/** 3D 보기가 좁으면(눕힌 휴대폰) 양쪽 패널을 접는다: 막대가 보기를 다 가리지 않게 */
export const widen = (stage: PlanStage): void => void (stage.box.clientWidth < 520 && stage.fold?.());
const DOING: Rgba = [0.96, 0.55, 0.08, 1];
const DOWN: Rgba = [0.82, 0.16, 0.16, 1];
const FLOAT: Rgba = [0.78, 0.1, 0.72, 1];
/** 재생: 한 걸음의 사이(ms)와 온 기간의 걸음 수 */
const TICK = 250;
const STEPS = 120;

/** 그날의 요소들: 상태마다. floating은 그 가운데 떠 있는 것 */
export function sceneOn(found: PlanFound, day: Day): { by: Record<State, ExpressId[]>; floating: ExpressId[] } {
  const by: Record<State, ExpressId[]> = { free: [], vague: [], later: [], doing: [], up: [], removing: [], gone: [] };
  for (const e of found.site.elements) by[stateOn(found.lives.get(e.id), day)].push(e.id);
  // 물량 내역서가 세지 않는 것(설비 · 가구)도 일에 이으면 함께 본다
  for (const [id, life] of found.lives) if (!found.site.at.has(id)) by[stateOn(life, day)].push(id);
  return { by, floating: found.floating.filter((f) => f.from <= day && (f.to === undefined || day <= f.to)).map((f) => f.id) };
}

/** 막대를 달고 처음 날을 보인다. 걷는 것을 준다 */
export function planBar(found: PlanFound, { tree, vis }: Pick<CutHost, 'tree' | 'vis'>, stage: PlanStage, alive: () => boolean): () => void {
  const { from, to } = found.range!;
  const calOf = calendarsOf(found.plan);
  const was = { isolated: vis.isolated, label: vis.isolateLabel, ui: vis.isolateUi, xray: vis.xray, hidden: [...vis.hidden] };
  stage.box.querySelector<HTMLElement>('.plan-bar')?.dispatchEvent(new Event('drop'));
  stage.clear();
  // 요소마다 화면에 그리는 것들. 한 번만 찾는다
  const drawn = new Map<ExpressId, readonly ExpressId[]>();
  const shapes = (ids: Iterable<ExpressId>): ExpressId[] => {
    const out: ExpressId[] = [];
    for (const id of ids) {
      let own = drawn.get(id);
      if (!own) drawn.set(id, (own = drawnOf(tree, id)));
      for (const x of own) out.push(x);
    }
    return out;
  };
  /** 부재가 아닌 것(설비 · 가구 · 대지): 일에 없는 것과 함께 켜고 끈다 */
  const known = new Set(shapes([...found.site.at.keys(), ...found.lives.keys()]));
  const others = Array.from(tree.t.ids).filter((id) => id && !known.has(id));

  const slide = h('input', { type: 'range', min: String(from - 1), max: String(to + 1), step: '1', value: String(from), 'aria-label': '날짜' });
  const pick = h('input', { type: 'date', min: dayText(from - 1), max: dayText(to + 1), 'aria-label': '보일 날' });
  const button = (label: string, run: () => void): HTMLButtonElement => {
    const b = h('button', { type: 'button', class: 'mini' }, label);
    b.addEventListener('click', run);
    return b;
  };
  const day = (): Day => Number(slide.value);
  const ghost = h('input', { type: 'checkbox' });
  const more = h('input', { type: 'checkbox' });
  const when = h('strong', { class: 'plan-when' });
  const told = h('p', { class: 'plan-day', role: 'status' });
  const jobs = h('p', { class: 'plan-jobs' });
  let timer: ReturnType<typeof setTimeout> | undefined;
  let frame = 0;
  const show = (): void => {
    frame = 0;
    if (!alive() || !bar.isConnected) return;
    const d = day();
    const { by, floating } = sceneOn(found, d);
    const loose = [...by.free, ...by.vague];
    vis.isolate(shapes([...by.up, ...by.doing, ...by.removing, ...(more.checked ? loose : [])]), dayText(d), false);
    if (more.checked) for (const id of others) vis.isolated!.add(id);
    vis.xray = ghost.checked;
    vis.setColors([{ ids: shapes(by.doing), color: DOING }, { ids: shapes(by.removing), color: DOWN }, { ids: shapes(floating), color: FLOAT }]);
    stage.redraw();
    const text = `${dayText(d)} (${dayName(d - weekOf(d))})`;
    slide.setAttribute('aria-valuetext', text);
    pick.value = dayText(d);
    const n = fmtCount;
    const whole = found.site.elements.length;
    when.replaceChildren(data(text));
    told.replaceChildren(h('span', {}, `선 부재 ${n(by.up.length)}개 / 모두 ${n(whole)}개`), ...(by.doing.length ? [' ', h('span', { class: 'doing' }, `세우는 것 ${n(by.doing.length)}개`)] : []), ...(by.removing.length ? [' ', h('span', { class: 'down' }, `철거하는 것 ${n(by.removing.length)}개`)] : []), ...(floating.length ? [' ', h('span', { class: 'float' }, `떠 있는 것 ${n(floating.length)}개`)] : []), ...(loose.length ? [' ', h('span', { class: 'dim' }, `언제 서는지 모르는 것 ${n(loose.length)}개`)] : []));
    const now = found.plan.tasks.filter((t) => t.start !== undefined && t.end !== undefined && t.start <= d && d <= t.end);
    // 달력이 일마다 다르면(104차) 그날 쉬는 일을 따로 말한다. 모두 쉬면 쉬는 날이다
    const off = now.filter((t) => calOf(t)?.rests(d));
    const on = off.length && off.length < now.length ? now.filter((t) => !off.includes(t)) : now;
    jobs.replaceChildren(now.length ? h('span', {}, '하는 일:') : h('span', { class: 'dim' }, d < from ? '시작하기 전입니다.' : d > to ? '모든 일이 끝났습니다.' : '하는 일이 없습니다.'), ...(now.length ? [' ', data(on.map((t) => t.name).join(' · '))] : []), ...(on !== now ? [' ', h('span', { class: 'dim' }, '쉬는 일:'), ' ', data(off.map((t) => t.name).join(' · '))] : (now.length ? off.length : calOf({})?.rests(d)) ? [' ', h('span', { class: 'dim' }, '쉬는 날입니다.')] : []));
  };
  const soon = (): void => void (frame ||= requestAnimationFrame(show));
  const go = (d: Day): void => {
    slide.value = String(Math.min(to + 1, Math.max(from - 1, d)));
    soon();
  };
  const stop = (): void => {
    clearTimeout(timer);
    timer = undefined;
    play.textContent = '재생';
  };
  const next = (): void => {
    if (!alive() || !bar.isConnected) return stop();
    const by = Math.max(1, Math.round((to - from) / STEPS));
    if (day() > to) return stop();
    go(day() + by);
    timer = setTimeout(next, TICK);
  };
  const play = button('재생', () => {
    if (timer) return stop();
    if (day() > to) go(from - 1);
    play.textContent = '멈춤';
    timer = setTimeout(next, TICK);
  });
  slide.addEventListener('input', () => (stop(), soon()));
  pick.addEventListener('change', () => {
    const d = pick.valueAsNumber / 86_400_000;
    if (Number.isFinite(d)) stop(), go(d);
  });
  for (const el of [ghost, more]) el.addEventListener('change', soon);
  const drop = (): void => {
    stop();
    cancelAnimationFrame(frame);
    if (!bar.isConnected) return;
    bar.remove();
    if (!alive()) return;
    vis.clearColors();
    if (was.isolated) vis.isolate(was.isolated, was.label, was.ui);
    else vis.showAll();
    vis.hide(was.hidden);
    vis.xray = was.xray;
    stage.redraw();
  };
  const far = [...found.lives.keys()].some((id) => fileOf(id));
  const bar = h('section', { class: 'plan-bar', 'aria-label': '날짜별 공정' },
    h('div', { class: 'plan-row plan-top' }, when, button('막대 닫기', drop)),
    h('div', { class: 'plan-row' }, button('하루 앞', () => (stop(), go(day() - 1))), play, button('하루 뒤', () => (stop(), go(day() + 1))), slide, pick),
    told, jobs,
    h('div', { class: 'plan-row' }, h('label', { class: 'inline' }, ghost, h('span', {}, '아직 서지 않은 것을 옅게')), h('label', { class: 'inline' }, more, h('span', {}, '언제 서는지 모르는 것도 보이기')), ...(far ? [h('span', { class: 'dim' }, '겹친 파일의 부재는 날짜에 따라 숨기지 않습니다.')] : [])));
  bar.addEventListener('drop', drop);
  stage.box.append(bar);
  show();
  stage.fit(shapes(found.lives.keys()));
  slide.focus({ preventScroll: true });
  return drop;
}
