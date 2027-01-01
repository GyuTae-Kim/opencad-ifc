/**
 * 시간 한도에 걸린 요소를 다 연 뒤에 마저 만든다(113차). 여는 동안에는 제품 하나에 50 ms만 쓰므로(ifc/geom/jobs.ts) 끝까지 지나지 않는 홈이 많은 벽 등은
 * 구멍이 덜 뚫린 채 보이고, 컴퓨터가 바쁘면 더 많은 벽이 그렇다. 다 그린 뒤 워커에 다른 물음이 없을 때 하나씩, 수량을 셀 때와 같은 시간(제품당 500 ms)으로
 * 다시 만들어 그 자리에서 바꾼다.
 *
 * - 형상은 워커가 만들어 화면은 멈추지 않는다. 그 사이 누른 것의 답은 만들던 요소 하나가 끝나면 온다
 * - 그 시간에도 못 만든 것은 덜 만든 채 두고 전처럼 진단에 남긴다. 다시 해 보지 않는다
 * - 두 판을 견주는 쪽(revision.ts)은 settled로 다 바꾸기를 기다린다: 한쪽만 구멍이 뚫리면 바뀌지 않은 벽에 구름을 두른다
 */
import type { ExpressId, GeometryBatch } from '../contracts';
import type { Mesh3d } from 'opencad-viewer3d';
import type { ModelClient } from './client';
import { fmtCount } from './format';
import type { SceneBuilder } from './scene';

/** 다른 물음이 있는지 다시 볼 때까지(ms) */
const LOOK_AGAIN = 150;

const running = new WeakMap<SceneBuilder, { done: Promise<number>; hurry: boolean }>();

export interface MendWatch {
  stopped: () => boolean;
  /** 요소 하나를 바꾼 뒤마다. gone은 없어진 그물 */
  show?: (fresh: Mesh3d[], gone: string[], done: number, of: number) => void;
}

/** 덜 만든 요소들을 마저 만든다. 다시 만든 요소의 수 */
export function mend(client: Pick<ModelClient, 'query' | 'busy'>, b: SceneBuilder, watch: MendWatch): Promise<number> {
  const old = running.get(b);
  if (old) return old.done;
  const state = { hurry: false, done: Promise.resolve(0) };
  running.set(b, state);
  state.done = run().catch(() => 0);
  return state.done;

  async function run(): Promise<number> {
    const list = [...b.late];
    let n = 0;
    for (const id of list) {
      while (client.busy && !state.hurry && !watch.stopped()) await new Promise((r) => setTimeout(r, LOOK_AGAIN));
      if (watch.stopped()) return n;
      const batch = await client.query<GeometryBatch>({ q: 'mend', id });
      if (watch.stopped()) return n;
      const { fresh, gone } = b.swap(batch);
      b.late.delete(id);
      n++;
      watch.show?.(fresh, gone, n, list.length);
    }
    return n;
  }
}

/** 구멍이 덜 뚫리거나 덜 잘린 채인 요소: 아직 마저 만들지 않은 것과, 마저 만드는 시간에도 못 만든 것(131차) */
export const unfinished = (b: Pick<SceneBuilder, 'late' | 'warnings'>): Set<ExpressId> => new Set([...b.late, ...b.warnings.flatMap((w) => (w.code === 'time-budget' ? [w.id] : []))]);

/** 마저 만들기 전에 도면과 표를 저장할 때의 알림 */
export const lateText = (b: SceneBuilder): string => `구멍이 덜 뚫린 요소 ${fmtCount(b.late.size)}개를 마저 만드는 중입니다. 지금 저장하면 그 요소는 덜 뚫린 모양으로 나옵니다.`;

/** b의 덜 만든 요소를 바꾸는 중이면 다 바꿀 때까지. 기다리는 이가 있으면 다른 물음을 기다리지 않고 잇는다 */
export function settled(b: SceneBuilder): Promise<unknown> {
  const state = running.get(b);
  if (state) state.hurry = true;
  return state?.done ?? Promise.resolve();
}
