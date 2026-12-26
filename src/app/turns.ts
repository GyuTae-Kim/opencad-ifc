/**
 * 같은 차례의 요소끼리 겹쳤을 때 누가 먼저인지(103차, 순수 — DOM 없음). 벽 종류표(wallgauge.ts)와 물량 내역서(billjobs.ts)와 두 번 적은 것을 찾는 셈(twins.ts)이 함께 쓴다.
 *
 * - 결정(2026-12-26): 처음 연 파일의 것이 먼저이고, 한 파일 안에서는 GlobalId의 글자 차례다. 파일에 적힌 번호(#n)로 가르면 고친 것이 없어도 파일을 다시 내보낼 때마다 재료마다의 양이 달라져 앞 판과 견준 표에 구름이 둘러진다
 * - GlobalId가 비었거나 겹치면 전처럼 먼저 적힌 것이다
 */
import type { ExpressId } from '../contracts';
import type { CutHost } from './cutjobs';
import { drawnId, fileOf, ownId } from './plancut';

/** 음수면 a가 먼저 */
export type Turn = (a: ExpressId, b: ExpressId) => number;
export const byNumber: Turn = (a, b) => a - b;

/** 요소들의 차례. 해석이 멈춰 GlobalId를 묻지 못하면 적힌 차례다. 일의 양: 요소의 수를 늘어놓는 것 */
export async function turnOf({ client, over }: Pick<CutHost, 'client' | 'over'>, ids: readonly ExpressId[]): Promise<Turn> {
  const files = new Map<number, ExpressId[]>();
  for (const id of new Set(ids)) files.get(fileOf(id))?.push(ownId(id)) ?? files.set(fileOf(id), [ownId(id)]);
  const at = new Map<ExpressId, number>();
  for (const [file, own] of files) {
    const ask = Uint32Array.from(own);
    const guids = await (async () => (file ? over!.guids(ask, file) : client.query<string[]>({ q: 'guids', ids: ask })))().catch((): string[] => []);
    own.map((id, i): [string, ExpressId] => [guids[i] ?? '', drawnId(file, id)]).sort(([g, a], [h, b]) => (g === h ? a - b : g < h ? -1 : 1)).forEach(([, id], i) => at.set(id, i));
  }
  return (a, b) => fileOf(a) - fileOf(b) || at.get(a)! - at.get(b)! || a - b;
}
