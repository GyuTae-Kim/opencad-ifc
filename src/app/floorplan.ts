/**
 * 점이나 칸을 놓을 때 밑에 깔 층의 평면(136차, 순수 — DOM 없음): 그 층의 바닥에 선 것들을 바닥에서 1 m에서 자른 둘레와, 바닥의 윗면의 둘레. 보이는 것은 planview.ts
 *
 * - 1 m에 닿지 않는 낮은 것(연석 · 바퀴막이 · 밑동)은 제 꼭대기 바로 밑에서 자른다. 1.5 m보다 높이 떠 있는 것(보 · 관)은 넣지 않는다
 * - 한 층의 것은 한 번만 만들어 두고 다시 쓴다
 * - 일의 양: 그 높이에 걸친 요소마다 한 번
 */
import { bodyAt } from './areajobs';
import { regionSegs } from './areagauge';
import type { DriveSite } from './drivejobs';
import { pacer } from './dxf';
import type { Segs } from './planarea';
import type { Paced } from './plancut';
import { squareTo } from './planview';

export interface FloorPlan {
  walls: Segs;
  rim: Segs;
  /** 건물을 가로세로로 보일 각 */
  turn: number;
}
const LOW = 0.02;
const AT = 1;
const HANGS = 1.5;
/** 층의 높이와 이만큼까지 다른 윗면은 그 층의 바닥이다(m) */
const NEAR = 0.6;

/** 처음부터 만든다 */
export function* planned({ around, wheel }: Pick<DriveSite, 'around' | 'wheel'>, z: number): Paced<FloorPlan> {
  const walls: Segs = [];
  for (const t of around.things) {
    if (t.role === 'floor' || t.box[5]! < z + LOW || t.box[2]! > z + HANGS) continue;
    yield;
    for (const r of bodyAt(t.el, Math.min(t.box[5]! - 1e-3, Math.max(t.box[2]! + 1e-3, z + AT))).regions) regionSegs(r, walls);
  }
  const rim: Segs = [];
  for (const t of wheel.world.tops) if (!t.ramp && t.bare.length && Math.abs(t.at([t.bare[0]!, t.bare[1]!]) - z) < NEAR) for (const v of t.bare) rim.push(v);
  return { walls, rim, turn: squareTo(rim.length ? rim : walls) };
}
const known = new WeakMap<object, Map<number, FloorPlan>>();
/** 그 높이의 층의 평면. 그만두었으면 null */
export async function floorPlan(site: Pick<DriveSite, 'around' | 'wheel'>, z: number, stopped: () => boolean): Promise<FloorPlan | null> {
  const own = known.get(site.around) ?? known.set(site.around, new Map()).get(site.around)!;
  const was = own.get(z);
  if (was) return was;
  const got = await pacer(() => !stopped())(planned(site, z));
  if (got) own.set(z, got);
  return got;
}
