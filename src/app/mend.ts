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
import type { Counted, CutHost } from './cutjobs';
import { fmtCount } from './format';
import type { Made } from './joinerydlg';
import type { Which } from './revise';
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
export const unfinished = (b: { late: ReadonlySet<ExpressId>; warnings: SceneBuilder['warnings'] }): Set<ExpressId> => new Set([...b.late, ...b.warnings.flatMap((w) => (w.code === 'time-budget' ? [w.id] : []))]);

/** 마저 만들기 전에 도면과 표를 저장할 때의 알림 */
export const lateText = (b: SceneBuilder): string => `구멍이 덜 뚫린 요소 ${fmtCount(b.late.size)}개를 마저 만드는 중입니다. 지금 저장하면 그 요소는 덜 뚫린 모양으로 나옵니다.`;

/** 도면을 저장할 때의 알림(132차): 마저 만드는 중인 것이 있으면 그것을, 없으면 끝내 못 만든 것을 */
export const leftText = (b: SceneBuilder): string | null => (b.late.size ? lateText(b) : ((n) => (n ? `형상을 끝까지 만들지 못한 요소 ${fmtCount(n)}개는 구멍이 덜 뚫리거나 덜 잘린 모양으로 나옵니다.` : null))(unfinished(b).size));
/**
 * 화면에 만들어 둔 그물로 셈하거나 그리는 표들(132차): 구멍이 덜 뚫린 벽이나 바닥판이 있으면 답이나 그림이 달라진다. 집 하나의 구멍을 모두 막은 것과 견줘 가렸다.
 * 나머지 표는 워커가 수량을 셀 때의 시간으로 다시 만든 형상이나 파일에 적힌 것으로 셈한다. 비계는 문과 창의 자리로 메우고 제 말이 따로 있다(131차)
 */
export const BY_MESH: ReadonlySet<Which> = new Set<Which>(['holes', 'stairs', 'areas', 'walks', 'checks', 'fires', 'ceilings', 'sun', 'dews', 'rains', 'falls', 'wheels', 'drains', 'spaces', 'reaches', 'moves', 'drives', 'bays', 'flows', 'lights', 'hangs', 'lifts', 'inspect', 'progress']);
/** 그 표를 재기 바로 앞에 부른다: 그때 덜 만든 것이 있으면 표와 종이에 적을 말(사전 열쇠). 앞의 표가 잰 것을 나눠 쓰므로 그 사이 다 만들었어도 남는다 */
export function roughNote(which: Which, { builder, over }: CutHost, { rough }: Counted): string[] {
  if (!BY_MESH.has(which)) return [];
  for (const id of [...unfinished(builder), ...(over?.rough ?? [])]) rough.add(id);
  return rough.size ? [`형상을 끝까지 만들지 못한 요소 ${fmtCount(rough.size)}개는 구멍이 덜 뚫리거나 덜 잘린 모양입니다. 거기의 문과 창과 뚫린 데에 기댄 답은 빠지거나 다를 수 있습니다.`] : [];
}
/** 그 말을 창과 종이에 함께 적는 표 */
export const telling = <T extends Made>(made: T, told: readonly string[]): T => (!told.length ? made : {
  ...made, notes: [...made.notes, ...told],
  *place(type, ask) {
    type.told = told;
    try {
      return yield* made.place(type, ask);
    } finally {
      type.told = [];
    }
  },
});

/** b의 덜 만든 요소를 바꾸는 중이면 다 바꿀 때까지. 기다리는 이가 있으면 다른 물음을 기다리지 않고 잇는다 */
export function settled(b: SceneBuilder): Promise<unknown> {
  const state = running.get(b);
  if (state) state.hurry = true;
  return state?.done ?? Promise.resolve();
}
