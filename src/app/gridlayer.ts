/**
 * 3D 보기의 격자 축선과 축 이름(37차 — IfcGrid). 축선은 뷰어 장면의 점선 묶음(격자마다 하나 — 고르기·측정·전체 보기 범위에 들지 않음), 이름은 축의 양 끝에 얹는 글상자다.
 * 결정(2026-12-23): 이름을 뷰어 덧그림(setAnnotations)에 넣지 않는다 — 덧그림 목록은 측정 도구가 통째로 갈아 끼운다. 그래서 「그림 저장」에는 축선만 담긴다.
 */
import type { LineSet3d, Viewer3d } from 'opencad-viewer3d';
import type { ExpressId, GridLines, ModelIndexData, Rgba } from '../contracts';
import { data, h } from './dom';
import type { TreeModel } from './tree';
import type { Visibility } from './visibility';

type P3 = [number, number, number];

/** 축선 색: 밝은·어두운 바탕 모두에서 모서리 선과 구별되는 파랑 */
const COLOR: Rgba = [0.29, 0.5, 0.85, 1];

/** 뷰어 장면에서 격자 묶음의 id(제품 그물의 id와 겹치지 않는 꼴) */
const gridSetId = (id: ExpressId): string => `grid:${id}`;

interface Tag {
  el: HTMLElement;
  grid: ExpressId;
  at: P3;
  /** 축선에서 그 끝의 다음 점(끝이 화면 밖일 때 이름을 당길 쪽) */
  next: P3;
}

/** 화면 밖의 점 a를 b 쪽으로 당겨 화면(w × h) 가장자리에 놓은 자리. 두 점 사이가 화면을 지나지 않으면 null */
export function slide(a: { x: number; y: number }, b: { x: number; y: number }, w: number, h: number): [number, number] | null {
  let lo = 0;
  let hi = 1;
  for (const [from, to, size] of [[a.x, b.x, w], [a.y, b.y, h]] as const) {
    if (from === to) {
      if (from < 0 || from > size) return null;
      continue;
    }
    const [s, t] = [-from / (to - from), (size - from) / (to - from)];
    lo = Math.max(lo, Math.min(s, t));
    hi = Math.min(hi, Math.max(s, t));
  }
  return lo <= hi ? [a.x + (b.x - a.x) * lo, a.y + (b.y - a.y) * lo] : null;
}

export class GridLayer {
  private grids: readonly GridLines[] = [];
  private tags: Tag[] = [];
  /** 보일 격자와 옮길 높이(show가 정한다) */
  private rise = new Map<ExpressId, number>();

  constructor(
    private readonly v: Viewer3d,
    private readonly layer: HTMLElement,
  ) {}

  /** 격자들을 장면의 선 묶음으로 바꾸고 이름 글상자를 만든다. fit: 화면 맞춤 범위에 넣는지(형상이 하나도 없는 파일만) */
  load(grids: readonly GridLines[], fit: boolean): LineSet3d[] {
    this.clear();
    this.grids = grids;
    return grids.map((g) => {
      // 먼 좌표에서도 float32가 자리를 잃지 않게 격자마다 원점을 둔다
      const origin = g.axes[0]!.points.slice(0, 3) as P3;
      const seg: number[] = [];
      for (const { tag, points: p } of g.axes) {
        const last = p.length - 3;
        for (let i = 0; i < last; i += 3) for (let k = 0; k < 6; k++) seg.push(p[i + k]! - origin[k % 3]!);
        if (!tag) continue;
        const closed = last > 3 && [0, 1, 2].every((k) => Math.abs(p[k]! - p[last + k]!) < 1e-6);
        for (const at of closed ? [0] : [0, last]) {
          const el = h('span', { class: 'grid-tag', hidden: true }, data(tag));
          const next = at ? at - 3 : 3;
          this.tags.push({ el, grid: g.id, at: p.slice(at, at + 3) as P3, next: p.slice(next, next + 3) as P3 });
          this.layer.append(el);
        }
      }
      return { id: gridSetId(g.id), positions: Float32Array.from(seg), color: COLOR, dashed: true, origin, ...(fit ? {} : { fit: false }) };
    });
  }

  /**
   * 보일 격자를 정한다. z를 주면(층 평면) 그 장면 높이로 옮겨 그린다 — 축선은 대개 바닥 높이에 있어 바닥 슬래브에 가린다.
   * 장면을 새로 세우면 뷰어가 겉모습을 풀므로 그때도 다시 부른다
   */
  show(on: (id: ExpressId) => boolean, z?: number): void {
    this.rise.clear();
    const looks: [string, { pickable: false; matrix: number[] | null }][] = [];
    for (const g of this.grids) {
      const seen = on(g.id);
      const dz = z === undefined ? 0 : z - g.axes[0]!.points[2]!;
      if (seen) this.rise.set(g.id, dz);
      this.v.setItemVisible(gridSetId(g.id), seen);
      looks.push([gridSetId(g.id), { pickable: false, matrix: dz ? [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, dz, 1] : null }]);
    }
    if (looks.length) this.v.setItemLooks(looks);
    this.place();
  }

  /** 이름을 축 끝의 화면 자리에 놓는다(카메라가 바뀐 그림마다). 끝이 화면 밖이면 축선을 따라 화면 가장자리로 당기고(층 평면은 형상에 맞추므로 낮은 화면에서는 축 끝이 밖에 난다), 단면이 잘라 낸 끝이나 앞에 놓은 이름과 겹치면 숨긴다 */
  place(): void {
    const placed: [number, number, number][] = [];
    const { clientWidth: width, clientHeight: height } = this.layer;
    const cuts = this.v.sections;
    for (const t of this.tags) {
      const dz = this.rise.get(t.grid);
      const to = (q: P3) => this.v.project([q[0], q[1], q[2] + dz!]);
      const cut = dz !== undefined && cuts.some((s) => s.normal[0] * t.at[0] + s.normal[1] * t.at[1] + s.normal[2] * (t.at[2] + dz) > s.offset);
      const p = dz === undefined || cut ? null : to(t.at);
      const n = p && !p.behind && !p.onScreen ? to(t.next) : null;
      const at = !p || p.behind ? null : n ? !n.behind && slide(p, n, width, height) : ([p.x, p.y] as const);
      t.el.hidden = !at;
      if (!at) continue;
      // 이름표는 반지름 11 px 반원 둘 사이에 곧은 토막(글자가 늘면 길어진다)이 있는 꼴
      const flat = 4 * (t.el.textContent!.length - 1);
      const inside = (v: number, r: number, size: number): number => (size > 2 * r ? Math.min(Math.max(v, r), size - r) : v);
      const [x, y] = [inside(at[0], flat + 11, width), inside(at[1], 11, height)];
      t.el.hidden = placed.some(([a, b, f]) => Math.hypot(Math.max(0, Math.abs(a - x) - f - flat), b - y) < 22);
      if (t.el.hidden) continue;
      placed.push([x, y, flat]);
      t.el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px) translate(-50%, -50%)`;
    }
  }

  /**
   * 층 s의 평면에 그릴 격자: 그 층에 든 것, 없으면 어느 층에도 들지 않은 것, 그것도 없으면 같은 건물에서 바닥 높이가 가장 가까운 층의 것(격자를 한 층에만 적은 파일).
   * 숨긴 격자·클래스는 뺀다. 평면 안에서 고른 것·검색 결과만 보는 중(whole이 거짓)이면 보이는 것만
   */
  forPlan(storeys: ModelIndexData['storeys'], s: ModelIndexData['storeys'][number], t: TreeModel, vis: Visibility, whole: boolean): GridLines[] {
    if (!whole) return this.grids.filter((g) => vis.visible(g.id) && !vis.ghosted(g.id));
    const all = this.grids.filter((g) => !vis.hidden.has(g.id) && !vis.classHidden(g.id));
    const nodes = new Set(storeys.map((x) => x.node));
    const storeyOf = (id: ExpressId): number => {
      let n = t.nodeOf(id);
      while (n >= 0 && !nodes.has(n)) n = t.t.parent[n]!;
      return n;
    };
    const on = (n: number): GridLines[] => all.filter((g) => storeyOf(g.id) === n);
    const own = [s.node, -1].map(on).find((l) => l.length);
    if (own) return own;
    const far = (x: { elevation: number }): number => Math.abs(x.elevation - s.elevation);
    const near = storeys.filter((x) => t.t.parent[x.node] === t.t.parent[s.node] && Number.isFinite(far(x)) && on(x.node).length).sort((a, b) => far(a) - far(b))[0];
    return near ? on(near.node) : [];
  }

  clear(): void {
    this.grids = [];
    this.tags = [];
    this.rise.clear();
    this.layer.replaceChildren();
  }
}
