/**
 * 구획을 치는 차례로 켜 보는 막대(130차): 3D 보기의 밑에 달고, 이미 친 구획과 지금 치는 구획과 거기 대는 막음판을 모형에 얹는다. 콘크리트를 치는 구획의 창(pourdlg.ts)이 부른다. 막대의 꼴은 날짜 막대(planbar.css)와 같다.
 *
 * - 이미 친 것은 파랑, 지금 치는 것은 주황, 막음판은 빨강이고(아직 치지 않은 것은 부재의 제 색), 무엇인지는 막대의 글로도 적는다
 * - 막대를 닫으면 얹은 것을 걷고 보이기를 앞의 것으로 돌린다
 */
import type { CutHost } from './cutjobs';
import { data, h } from './dom';
import { fmtCount } from './format';
import type { Pour } from './pourjobs';
import type { PourBoard } from './poursheet';
import type { PlanStage } from './planbar';
import { uiText } from './screen';
import './planbar.css';

const NOW = [0.96, 0.55, 0.08, 1] as const;
const DONE = [0.2, 0.47, 0.8, 1] as const;
const STOP = [0.82, 0.12, 0.12, 1] as const;

/** 막대를 달고 from부터 보인다. 걷는 것을 준다 */
export function pourBar(board: PourBoard, from: Pour, { vis }: Pick<CutHost, 'vis'>, stage: PlanStage, alive: () => boolean): () => void {
  const was = { isolated: vis.isolated, label: vis.isolateLabel, ui: vis.isolateUi, xray: vis.xray, hidden: [...vis.hidden] };
  stage.box.querySelector<HTMLElement>('.plan-bar')?.dispatchEvent(new Event('drop'));
  stage.clear();
  const list = board.pours;
  let at = Math.max(0, list.indexOf(from));
  const when = h('strong', { class: 'plan-when' });
  const told = h('p', { class: 'plan-day', role: 'status' });
  const button = (label: string, run: () => void): HTMLButtonElement => {
    const b = h('button', { type: 'button', class: 'mini' }, label);
    b.addEventListener('click', run);
    return b;
  };
  const show = (fit = false): void => {
    if (!alive()) return;
    const now = list[at]!;
    const own = list.filter((p) => p.group === now.group);
    // 앞서 친 묶음까지의 부재와 이 묶음의 것
    const ids = [...new Set(list.filter((p, i) => i <= at || p.group === now.group).flatMap((p) => board.ids(p)))];
    vis.isolate(ids, now.name, false);
    stage.extra?.([...own.filter((p) => p.turn < now.turn).flatMap((p) => board.faces(p, DONE, DONE)), ...board.faces(now, NOW, STOP)]);
    stage.redraw();
    when.replaceChildren(h('span', { translate: 'no' }, `${fmtCount(at + 1)} / ${fmtCount(list.length)} · `), data(now.name));
    told.replaceChildren(data(board.told(now)), ...(own.length > 1 ? [' ', h('span', { class: 'dim' }, `이 묶음에서 이미 친 구획 ${fmtCount(now.turn - 1)}개`)] : []));
    [back.disabled, next.disabled] = [at === 0, at === list.length - 1];
    if (fit) stage.fit(ids);
  };
  const go = (by: number): void => {
    const was_ = list[at]!.group;
    at = Math.min(list.length - 1, Math.max(0, at + by));
    show(list[at]!.group !== was_);
  };
  const back = button('앞 구획', () => go(-1));
  const next = button('다음 구획', () => go(1));
  const drop = (): void => {
    if (!bar.isConnected) return;
    bar.remove();
    if (!alive()) return;
    stage.extra?.([]);
    if (was.isolated) vis.isolate(was.isolated, was.label, was.ui);
    else vis.showAll();
    vis.hide(was.hidden);
    vis.xray = was.xray;
    stage.redraw();
  };
  const bar = h('section', { class: 'plan-bar', 'aria-label': '구획마다 치는 차례' },
    h('div', { class: 'plan-row plan-top' }, when, button('차례 보기 닫기', drop)), h('div', { class: 'plan-row' }, back, next, h('span', { class: 'dim' }, `${uiText('주황: 지금 치는 구획')} · ${uiText('파랑: 이미 친 구획')} · ${uiText('빨강: 막음판')}`)), told);
  bar.addEventListener('drop', drop);
  stage.box.append(bar);
  show(true);
  (next.disabled ? back : next).focus({ preventScroll: true });
  return drop;
}
