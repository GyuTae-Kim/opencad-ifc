/**
 * 날마다의 비계를 켜 보는 막대(132차): 3D 보기의 밑에 달고, 고른 날에 서 있는 비계를 모형에 얹는다. 비계의 물량과 자리의 창(scafdlg.ts)이 부른다.
 *
 * - 서 있는 것은 파랑, 그날 세우는 것은 주황, 그날까지만 서 있는 것은 빨강이고, 저마다의 넓이를 막대의 글로도 적는다. 안쪽 비계는 둘레를 세운 면으로 보인다
 * - 부재는 숨기지 않는다: 그날 어느 부재가 섰는지는 공정표의 날짜 막대(102차)에서 본다
 * - 막대를 닫으면 얹은 것을 걷는다
 */
import type { Mesh3d } from 'opencad-viewer3d';
import { data, h } from './dom';
import { dayName } from './plancal';
import { dayText, weekOf, type Day } from './plandays';
import type { PlanStage } from './planbar';
import type { ScafBoard } from './scafsheet';
import { cubic } from './scafdaysheet';
import { baysTo } from './scafjobs';
import type { ScafDays, Span } from './scafdays';
import { uiText } from './screen';
import './planbar.css';

type Color = readonly [number, number, number, number];
const STAND: Color = [0.2, 0.47, 0.8, 0.75];
const NEW: Color = [0.96, 0.55, 0.08, 0.85];
const LAST: Color = [0.82, 0.12, 0.12, 0.85];
type Kind = 'stand' | 'new' | 'last';
/** 그날 어떤 것인지. 서 있지 않으면 없다 */
const kindOn = (spans: readonly Span[], d: Day): Kind | undefined => ((s) => (!s ? undefined : s[0] === d ? 'new' : s[1] === d ? 'last' : 'stand'))(spans.find(([a, b]) => a <= d && d <= b));

/** 그날 서 있는 비계의 바깥 줄을 세운 면들과, 갈래마다의 넓이(바깥 비계) */
export function scafOn({ found }: ScafBoard, days: ScafDays, d: Day): { faces: Mesh3d[]; area: Record<Kind, number> } {
  const P: Record<Kind, number[]> = { stand: [], new: [], last: [] };
  const area: Record<Kind, number> = { stand: 0, new: 0, last: 0 };
  const wall = (to: number[], [ax, ay]: readonly [number, number], [bx, by]: readonly [number, number], z0: number, z1: number): void => void (z1 > z0 + 1e-6 && to.push(ax, ay, z0, bx, by, z0, bx, by, z1, ax, ay, z0, bx, by, z1, ax, ay, z1));
  const under = new Map<number, number>();
  for (const s of days.steps) {
    const low = under.get(s.face) ?? -Infinity;
    under.set(s.face, s.tier.cut);
    const kind = kindOn(s.stand, d);
    if (!kind) continue;
    area[kind] += s.sum.area;
    for (const i of found.faces[s.face]!.runs) {
      const r = found.runs[i]!;
      const [was, now] = [baysTo(found, r, low), baysTo(found, r, s.tier.cut)];
      r.frames.forEach((f, k) => {
        const next = r.frames[k + 1] ?? (r.run.round ? r.frames[0] : undefined);
        if (next && now[k]) wall(P[kind], f.outer, next.outer, Math.max(now[k]!.low, was[k]!.need), now[k]!.need);
      });
    }
  }
  for (const r of found.rooms?.rooms ?? []) {
    const kind = r.why ? undefined : kindOn(r.spans, d);
    if (kind) for (const ring of r.rings) ring.forEach((p, i) => wall(P[kind], p, ring[(i + 1) % ring.length]!, r.base, r.top));
  }
  const mesh = (kind: Kind, color: Color): Mesh3d[] => ((l) => {
    if (!l.length) return [];
    const origin: [number, number, number] = [l[0]!, l[1]!, l[2]!];
    return [{ id: `scaf ${kind}`, color: [...color], origin, positions: Float32Array.from(l, (v, i) => v - origin[i % 3]!), closed: false, indices: Uint32Array.from({ length: l.length / 3 }, (_, i) => i) }];
  })(P[kind]);
  return { faces: [...mesh('stand', STAND), ...mesh('new', NEW), ...mesh('last', LAST)], area };
}

/** 막대를 달고 가장 많이 선 날을 보인다. 걷는 것을 준다 */
export function scafBar(board: ScafBoard, days: ScafDays, stage: PlanStage, alive: () => boolean): () => void {
  stage.box.querySelector<HTMLElement>('.plan-bar')?.dispatchEvent(new Event('drop'));
  const { spells } = days;
  const [from, to] = [spells[0]!.from - 1, spells.at(-1)!.from];
  const first = (days.most.area ?? days.most.bulk ?? days.most.wall)?.spells[0]!.from ?? spells[0]!.from;
  const slide = h('input', { type: 'range', min: String(from), max: String(to), step: '1', value: String(first), 'aria-label': '날짜' });
  const pick = h('input', { type: 'date', min: dayText(from), max: dayText(to), 'aria-label': '보일 날' });
  const button = (label: string, run: () => void): HTMLButtonElement => {
    const b = h('button', { type: 'button', class: 'mini' }, label);
    b.addEventListener('click', run);
    return b;
  };
  const when = h('strong', { class: 'plan-when' });
  const told = h('p', { class: 'plan-day', role: 'status' });
  const day = (): Day => Number(slide.value);
  let frame = 0;
  const show = (): void => {
    frame = 0;
    if (!alive() || !bar.isConnected) return;
    const d = day();
    const { faces, area } = scafOn(board, days, d);
    stage.extra?.(faces);
    stage.redraw();
    const text = `${dayText(d)} (${dayName(d - weekOf(d))})`;
    slide.setAttribute('aria-valuetext', text);
    pick.value = dayText(d);
    when.replaceChildren(data(text));
    const unit = `${board.unit.long}²`;
    const all = area.stand + area.new + area.last;
    const says = (label: string, v: number): string => `${uiText(label)} ${board.area(v)} ${unit}`;
    const inner = spells.find((s) => s.from <= d && (s.to === undefined || d <= s.to))?.load;
    told.replaceChildren(data([says('서 있는 비계', all), ...(area.new ? [says('이날 세우는 것', area.new)] : []), ...(area.last ? [says('이날까지 서 있는 것', area.last)] : []), ...((m) => (m && all >= m.v * (1 - 1e-9) ? [uiText('가장 많음')] : []))(days.most.area), ...(inner?.wall ? [says('안쪽 벽을 따라 선 비계의 넓이', inner.wall)] : []), ...(inner?.bulk ? [`${uiText('안쪽을 가득 채운 비계의 부피')} ${cubic(inner.bulk, board.unit)} ${board.unit.long}³`] : [])].join(' · ')));
  };
  const soon = (): void => void (frame ||= requestAnimationFrame(show));
  const go = (d: Day): void => {
    slide.value = String(Math.min(to, Math.max(from, d)));
    soon();
  };
  const turns = spells.map((s) => s.from);
  slide.addEventListener('input', soon);
  pick.addEventListener('change', () => ((d) => Number.isFinite(d) && go(d))(pick.valueAsNumber / 86_400_000));
  const drop = (): void => {
    cancelAnimationFrame(frame);
    if (!bar.isConnected) return;
    bar.remove();
    if (!alive()) return;
    stage.extra?.([]);
    stage.redraw();
  };
  const bar = h('section', { class: 'plan-bar', 'aria-label': '날마다의 비계' },
    h('div', { class: 'plan-row plan-top' }, when, button('막대 닫기', drop)),
    h('div', { class: 'plan-row' }, button('앞서 바뀐 날', () => go(turns.filter((d) => d < day()).at(-1) ?? from)), button('다음 바뀌는 날', () => go(turns.find((d) => d > day()) ?? to)), slide, pick),
    told, h('div', { class: 'plan-row' }, h('span', { class: 'dim' }, `${uiText('파랑: 서 있는 것')} · ${uiText('주황: 이날 세우는 것')} · ${uiText('빨강: 이날까지 서 있는 것')}`)));
  bar.addEventListener('drop', drop);
  stage.box.append(bar);
  show();
  slide.focus({ preventScroll: true });
  return drop;
}
