/**
 * 3D 보기에서 시각마다의 그늘을 보는 막대(112차). 「해와 그늘」 창에서 「3D에서 시각마다 보기」를 누를 때 나눠 받는다. 셈은 sunjobs.ts · sungauge.ts, 막대의 꼴은 planbar.css.
 *
 * - 땅에 지는 그늘을 땅의 높이에 옅은 회청색 면으로 얹고, 해가 드는 창은 노랑, 들지 않는 창은 파랑으로 칠한다. 색만으로 가르지 않게 막대에 수를 적는다. 건물의 면에 지는 그늘은 그리지 않고 그렇다고 적는다
 * - 넣은 옆 건물은 옅은 회색 네모로 선다
 * - 슬라이더를 끄는 동안에는 마지막 시각만 셈한다. 창에서 넣은 날과 세는 법을 쓰고, 여기서 고른 시각은 「그늘을 그릴 시각」으로 남는다
 * - 색과 얹은 것은 막대를 닫으면 걷는다. 문서를 닫으면 막대도 없어진다
 */
import type { Mesh3d } from 'opencad-viewer3d';
import type { ExpressId, Rgba } from '../contracts';
import { triangulateRegion } from '../ifc/geom/mesh';
import { patchesOf } from './areagauge';
import type { BoardApp } from './boarddlg';
import { data, h } from './dom';
import { pacer } from './dxf';
import { fmtCount } from './format';
import { loopsIn } from './planarea';
import { dayText } from './plandays';
import { type PlanStage, widen } from './planbar';
import { uiText } from './screen';
import { clock, dayOfSet, type SunSet } from './sunbook';
import { groundShade, lit, Shade } from './sungauge';
import { blockOf, frameOf, intoPlan, LOW, type SunAnswer, type SunSite } from './sunjobs';
import { anglesOf, sunWay } from './sunpath';
import { wayText } from './sunsheet';
import './planbar.css';

/** 밝은 바탕에서도 어두운 바탕에서도 바탕과 갈리는 회청색 */
const SHADOW: Rgba = [0.28, 0.33, 0.48, 0.62];
const BESIDE: Rgba = [0.62, 0.64, 0.68, 0.55];
const LIT: Rgba = [0.98, 0.78, 0.12, 1];
const DIM: Rgba = [0.24, 0.36, 0.62, 1];
/** 땅의 면과 겹쳐 깜빡이지 않게 띄우는 높이(m) */
const LIFT = 0.03;

const mesh = (id: string, color: Rgba, P: readonly number[]): Mesh3d => {
  const origin = [0, 1, 2].map((k) => Math.round(P[k] ?? 0)) as [number, number, number];
  return { id, color, origin, positions: Float32Array.from(P, (v, i) => v - origin[i % 3]!), triangleEdges: false, fit: false };
};
/** 그늘의 둘레를 땅의 면으로 */
export function shadowFace(segs: readonly number[], z: number): number[] {
  const out: number[] = [];
  for (const { loops } of patchesOf(loopsIn(segs))) {
    const ring = (l: readonly number[]): [number, number][] => l.flatMap((_, i) => (i % 2 ? [] : [[l[i]!, l[i + 1]!] as [number, number]]));
    const [outer, ...holes] = loops.map(ring);
    const pts = [outer!, ...holes].flat();
    for (const i of triangulateRegion({ outer: outer!, holes })) out.push(pts[i]![0], pts[i]![1], z);
  }
  return out;
}

export async function sunBar(site: SunSite, set: SunSet, sun: SunAnswer, { vis, alive, builder }: Pick<BoardApp, 'vis' | 'alive' | 'builder'>, stage: PlanStage, keep: () => void): Promise<void> {
  stage.box.querySelector<HTMLElement>('.plan-bar')?.dispatchEvent(new Event('drop'));
  stage.clear();
  widen(stage);
  const { spot, north, ground, boxes } = sun;
  const day = dayOfSet(set, spot);
  const blocks = boxes.map((b, i) => blockOf(b, ground, ground + set.boxes[i]!.high));
  const live = pacer(() => alive());
  const beside = blocks.length ? await live(Shade.grow(Float64Array.from(blocks.flat()), new Int32Array(blocks.length * 12).fill(-2))) : null;
  if (!alive()) return;
  const shades = [site.shade, ...(beside ? [beside] : [])];
  const bodies = [...site.bodies, ...blocks];
  const frame = frameOf(site, ground, boxes, set.boxes.map((b) => b.high));
  const [from, to] = sun.light ?? [0, 24];

  const slide = h('input', { type: 'range', min: String(Math.ceil(from * 12) * 5), max: String(Math.floor(to * 12) * 5), step: '5', value: String(Math.round(set.at * 60)), 'aria-label': '시각' });
  const when = h('strong', { class: 'plan-when' });
  const told = h('p', { class: 'plan-day', role: 'status' });
  const button = (label: string, run: () => void): HTMLButtonElement => {
    const b = h('button', { type: 'button', class: 'mini' }, label);
    b.addEventListener('click', run);
    return b;
  };
  let turn = 0;
  const show = async (): Promise<void> => {
    const mine = ++turn;
    const hour = Number(slide.value) / 60;
    const way = sunWay(spot, day, hour);
    const { high, way: side } = anglesOf(way);
    const d = intoPlan(way, north);
    const text = `${dayText(day)} ${clock(hour)}`;
    when.replaceChildren(data(text));
    slide.setAttribute('aria-valuetext', text);
    const on: ExpressId[] = [];
    const off: ExpressId[] = [];
    let [bright, dim, blind] = [0, 0, 0];
    for (const { of } of sun.rows) {
      if (of.buried) blind++;
      else {
        const good = lit(of.pane, d, shades, set.part);
        good ? bright++ : dim++;
        for (const id of of.plates ?? [of.id]) (good ? on : off).push(id);
      }
    }
    vis.setColors([{ ids: on, color: LIT }, { ids: off, color: DIM }]);
    const segs = high < LOW ? [] : await pacer(() => alive() && mine === turn)(groundShade(bodies, d, ground, frame));
    if (mine !== turn || !alive() || !bar.isConnected) return;
    const face = shadowFace(segs ?? [], ground + LIFT);
    stage.extra!([...(face.length ? [mesh('sun shadow', SHADOW, face)] : []), ...blocks.map((b, i) => mesh(`sun beside ${i}`, BESIDE, b))]);
    stage.redraw();
    told.replaceChildren(h('span', {}, uiText(`해가 드는 창 ${fmtCount(bright)}개`)), ' ', h('span', {}, uiText(`들지 않는 창 ${fmtCount(dim)}개`)), ...(blind ? [' ', h('span', {}, uiText(`모르는 창 ${fmtCount(blind)}개`))] : []), ' ', h('span', {}, `${uiText('해의 높이')} ${Math.round(high)}°`), ' ', h('span', {}, `${uiText('해의 방위')} ${wayText(side)}`), ...(high < LOW ? [' ', h('span', { class: 'dim' }, '해가 낮아 그늘이 너무 길어 그리지 않았습니다.')] : segs === null ? [' ', h('span', { class: 'dim' }, '그늘의 둘레를 잇지 못해 그리지 않았습니다.')] : []));
  };
  const go = (by: number): void => {
    slide.value = String(Number(slide.value) + by);
    void show();
  };
  slide.addEventListener('input', () => void show());
  slide.addEventListener('change', () => {
    set.at = Number(slide.value) / 60;
    keep();
  });
  const drop = (): void => {
    turn++;
    if (!bar.isConnected) return;
    bar.remove();
    if (!alive()) return;
    vis.clearColors();
    stage.extra!([]);
    stage.redraw();
  };
  const bar = h('section', { class: 'plan-bar', 'aria-label': '시각마다의 그늘' },
    h('div', { class: 'plan-row plan-top' }, when, button('닫기', drop)),
    h('div', { class: 'plan-row' }, button('한 시간 앞', () => go(-60)), button('한 시간 뒤', () => go(60)), slide),
    told, h('p', { class: 'hint' }, '노란 창은 해가 드는 창, 파란 창은 들지 않는 창입니다. 땅에 지는 그늘만 그리고 건물의 면에 지는 그늘은 그리지 않습니다.'));
  bar.addEventListener('drop', drop);
  stage.box.append(bar);
  stage.fit(builder.products.keys());
  await show();
  slide.focus({ preventScroll: true });
}
