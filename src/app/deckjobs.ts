/**
 * 바닥 · 지붕 · 천장 종류표와 평면의 번호에 쓸 것들을 모은다(88차, 순수 — DOM 없음): 처음 연 파일과 보이는 겹친 파일의 것에 든 층을 짝지어 묶는다. 앱은 그것을 고를 때만 받는다. 재는 것은 모델 워커(deckgauge.ts), 묶는 것은 decktypes.ts.
 *
 * - 꼭 같은 자리에 두 번 적은 것(건축 파일과 구조 파일에 함께 든 바닥판. 작은 개구부가 한쪽에만 있거나 면만 적었어도 — 93차)은 앞의 것 하나만 센다. 일부만 겹친 데는 빼지 않고, 두 번 더해진 부피를 셈해 말한다(twins.ts — 기둥 · 보 일람표와 같다)
 * - 구조 바닥판과 그 위에 따로 그린 마감은 맞닿을 뿐 겹치지 않는다. 저마다 제 종류로 센다
 */
import type { DeckList, ExpressId } from '../contracts';
import { floorsBy, type CutHost } from './cutjobs';
import { surveyDecks, type DeckIn, type DeckSurvey } from './decktypes';
import { pacer } from './dxf';
import { drawnId, fileOf } from './plancut';
import { turnOf } from './turns';
import { laps } from './twins';

/** 모든 바닥과 지붕과 천장. owner는 부품에서 그 판으로(제 것도), twins는 같은 자리에 적혀 세지 않은 것의 수, lap은 서로 겹쳐 두 번 더해진 부피(m³), roofs는 적힌 넓이가 지붕판들의 합과 다른 지붕의 수, stairs와 others는 넣지 않은 것의 수, mute는 해석이 멈춘 겹친 파일의 이름들 */
export interface DecksFound {
  survey: DeckSurvey;
  owner: ReadonlyMap<ExpressId, ExpressId>;
  /** 판마다 적힌 물매(라디안, 115차) */
  pitched: ReadonlyMap<ExpressId, number>;
  twins: number;
  lap: number;
  roofs: number;
  stairs: number;
  others: number;
  area: DeckList['areaUnit'];
  volume: DeckList['volumeUnit'];
  mute: readonly string[];
}
/** 넓이가 다르다고 보는 가장 작은 차이(m²)와 그 몫(벽 종류표와 같다) */
export const AREA = 5e-3;
export const SHARE = 2e-3;

/** 지붕(IfcRoof)에 적힌 넓이가 그것을 이루는 지붕판들의 합과 다른 것의 수 */
function strayRoofs({ roofs, decks }: DeckList): number {
  const by = new Map(decks.map((d) => [d.id, d.shape]));
  return roofs.filter(({ said, parts }) =>
    (['gross', 'net', 'plan'] as const).some((key) => {
      const list = parts.map((id) => by.get(id)?.[key]);
      const [is, was] = [list.reduce<number>((s, v) => s + (v ?? 0), 0), said[key]];
      return was !== undefined && list.every((v) => v !== undefined) && Math.abs(was - is) > Math.max(AREA, SHARE * is);
    }),
  ).length;
}

/** 처음 연 파일과 보이는 겹친 파일의 바닥과 지붕과 천장을 모두 묶는다. 벽 종류표처럼 숨기기 · 격리와 상관없다. 그만두었거나 처음 연 파일의 해석이 멈췄으면 null */
export async function decksIn(host: CutHost, stopped: () => boolean): Promise<DecksFound | null> {
  const { client, tree } = host;
  const over = host.over?.names.length ? host.over : undefined;
  const watch = { stopped };
  const [own, more] = await Promise.all([client.decks(watch).catch(() => null), over ? over.decks(watch) : []]);
  if (!own || stopped()) return null;
  const lists: (DeckList | null)[] = [own, ...more];
  const floorOf = floorsBy(host, over);
  const all = lists.flatMap((l, f) => (l?.decks ?? []).map(({ shape, ...fact }): DeckIn => ((id) => ({ id, fact, shape, floor: floorOf(id) }))(drawnId(f, fact.id))));
  const met = await pacer(() => !stopped())(laps(all.map(({ id, shape }) => ({ id, shape, ...(shape.volume === undefined ? { open: true } : shape.thick && shape.gross && !shape.hollow ? { full: shape.thick * shape.gross } : {}) })), await turnOf(host, all.map((d) => d.id))));
  if (!met) return null;
  const owner = new Map<ExpressId, ExpressId>();
  for (const { id } of all) {
    const n = fileOf(id) ? -1 : tree.nodeOf(id);
    for (const p of fileOf(id) ? over!.partsOf(id) : n >= 0 ? tree.subtreeIds(n) : [id]) owner.set(p, id);
  }
  const count = (of: (l: DeckList) => number): number => lists.reduce((n, l) => n + (l ? of(l) : 0), 0);
  return {
    survey: surveyDecks(all.filter((d) => !met.gone.has(d.id))),
    owner,
    pitched: new Map(all.flatMap(({ id, fact }) => (fact.pitch === undefined || met.gone.has(id) ? [] : [[id, fact.pitch] as const]))),
    twins: met.gone.size,
    lap: met.lap,
    roofs: count(strayRoofs),
    stairs: count((l) => l.stairs),
    others: count((l) => l.others),
    area: own.areaUnit,
    volume: own.volumeUnit,
    mute: over ? over.names.filter((_, i) => !more[i]) : [],
  };
}
