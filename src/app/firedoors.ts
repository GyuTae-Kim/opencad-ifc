/**
 * 방화구획의 문(110차, 순수 — DOM 없음): 양쪽의 방이 서로 다른 방화구획인 문. 나가는 길 점검(walksheet.ts)이 길마다 몇을 지나는지 센다. 구획과 문의 양쪽은 방화구획도의 셈(firegauge.ts doors)이고, 거기 넣은 등급과 붙인 이름을 그대로 쓴다.
 *
 * - 등급이나 방화구획이 하나도 적히지 않았고 방에 붙인 구획의 이름도 없는 파일에서는 구획을 짓지 않는다: 층마다 한 구획뿐이라 셀 문이 없고, 구획을 짓는 셈은 설비가 지나는 자리까지 모아 오래 걸린다
 */
import type { ExpressId, FireFacts } from '../contracts';
import type { Counted, CutHost } from './cutjobs';
import type { BreachWhy } from './firegauge';
import { safeLocalStorage } from './theme';

/** 문마다: 등급이 없거나 낮거나 읽지 못했으면 그 까닭 */
export type FireDoors = ReadonlyMap<ExpressId, BreachWhy | undefined>;
/** 구획을 지을 것이 있으면 짓고 그 문들을. 구획이 둘이 안 되면 undefined, 짓지 못했으면 null */
export async function fireDoorsIn({ client, over }: Pick<CutHost, 'client' | 'over'>, counted: Pick<Counted, 'fires' | 'fireNames'>, stopped: () => boolean): Promise<FireDoors | null | undefined> {
  const facts = await client.query<FireFacts>({ q: 'fire' }).catch(() => null);
  if (stopped()) return undefined;
  const said = !!facts && (facts.zones.length > 0 || facts.said.some((x) => x.rating || x.line));
  const named = !!counted.fireNames?.length || (safeLocalStorage()?.getItem('opencad-ifc.firerooms') ?? '').length > 2;
  if (!said && !named && !over?.names.length) return undefined;
  const found = await counted.fires(stopped).catch((e: unknown) => (stopped() ? null : Promise.reject(e)));
  if (stopped()) return undefined;
  return !found ? null : found.solved.parts.length < 2 ? undefined : new Map(found.solved.doors.map((d) => [d.id, d.why]));
}
