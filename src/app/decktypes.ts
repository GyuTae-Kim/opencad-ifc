/**
 * 잰 바닥과 지붕과 천장을 종류로 묶어 번호를 매긴다(88차, 순수 — DOM 없음): 바닥 · 지붕 · 천장 종류표(decksheet.ts)와 층 평면의 번호(deckmarks.ts)가 같은 답을 쓴다. 재는 것은 deckgauge.ts, 모으는 것은 deckjobs.ts.
 *
 * - 결정(2026-12-25): 한 종류는 갈래(바닥 · 지붕 · 천장), 판인지 마감인지, 타입의 이름, 켜의 구성(재질과 두께와 차례), 형상의 두께(0.5 mm 안)가 같은 것이다. 벽 종류표(83차)와 같은 규칙이다. 기울기와 넓이는 가르지 않는다.
 *   두께가 고르지 않은 것(물매를 준 바닥)은 저마다 두께가 달라도 이름과 켜가 같으면 한 종류고, 가장 얇은 데와 두꺼운 데를 적는다. 두께를 재지 못한 것은 켜의 합이 두께인 것으로 본다
 * - 번호: 벽 · 기둥 · 보와 같은 규칙이다. 갈래마다 파일의 Reference가 종류마다 하나로 맞고 서로 다르고 여덟 자 안이면 그것이고(앞 갈래와도 겹치지 않아야 한다), 아니면 두꺼운 것부터 F1 · F2 …, R1 …, CL1 …이다. 파일의 어느 Reference와 같은 번호는 건너뛴다
 * - 켜의 차례: 쌓는 쪽이 적혀 있으면(contracts DeckShape top) 위에서 아래로 적고, 종류 안에서 갈리면 많은 쪽을 따르고 나머지의 수를 센다. 적혀 있지 않으면 모른다고 하고 파일에 적힌 차례로 둔다
 */
import type { DeckFact, DeckShape, ExpressId } from '../contracts';
import type { JoineryFloor } from './joinery';

export interface DeckIn {
  /** 도면의 번호(plancut.ts drawnId) */
  id: ExpressId;
  fact: DeckFact;
  shape: DeckShape;
  floor: JoineryFloor | null;
}
export type DeckRole = DeckFact['role'];
export const ROLES = ['floor', 'roof', 'ceiling'] as const;
export interface DeckKind {
  mark: string;
  role: DeckRole;
  /** 마감(IfcCovering)인지 */
  skin: boolean;
  type: string;
  /** 켜(order가 down이면 위에서부터). materials는 켜가 아닌 재질의 이름들 */
  layers: DeckFact['layers'];
  materials: readonly string[];
  /** 켜가 하나 이하 · 위에서 아래로 · 어느 쪽이 위인지 모름 */
  order: 'one' | 'down' | 'unknown';
  /** 켜가 그림과 반대로 놓인 것의 수 */
  turned: number;
  /** 형상의 두께(m)나, 고르지 않으면 가장 얇은 데와 두꺼운 데. sum은 켜의 합 */
  thick?: number;
  range?: [number, number];
  sum?: number;
  items: readonly DeckIn[];
}
export interface DeckSurvey {
  /** 번호의 차례: 바닥 · 지붕 · 천장 */
  kinds: readonly DeckKind[];
  of: ReadonlyMap<ExpressId, DeckKind>;
  floors: readonly JoineryFloor[];
  /** 갈래마다 번호를 파일의 Reference에서 얻었는지(그런 것이 없으면 null) */
  tagged: Readonly<Record<DeckRole, boolean | null>>;
}
const MARKS: Readonly<Record<DeckRole, string>> = { floor: 'F', roof: 'R', ceiling: 'CL' };
const SAME = 5e-4;
/** 도면의 번호로 쓸 가장 긴 Reference */
const SHORT = 8;
const natural = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

function orderOf(items: readonly DeckIn[], layers: DeckFact['layers']): Pick<DeckKind, 'order' | 'turned'> & { flip: boolean } {
  const [first, last] = (['first', 'last'] as const).map((top) => items.filter((i) => i.shape.top === top).length) as [number, number];
  if (layers.filter((l) => l.thick > 0).length < 2) return { order: 'one', turned: 0, flip: false };
  if (!first && !last) return { order: 'unknown', turned: 0, flip: false };
  // 위아래로 같은 켜에는 반대가 없다
  const even = layers.every((l, i) => ((o) => l.name === o.name && Math.abs(l.thick - o.thick) < 1e-6)(layers[layers.length - 1 - i]!));
  return { order: 'down', turned: even ? 0 : Math.min(first, last), flip: last > first };
}

export function surveyDecks(list: readonly DeckIn[]): DeckSurvey {
  const groups = new Map<string, DeckIn[]>();
  for (const d of list) {
    const { role, cls, type, layers, materials } = d.fact;
    const key = JSON.stringify([role, cls === 'IfcCovering', type, layers.map((l) => [l.name, !!l.word, Math.round(l.thick * 1e5)]), materials, !!d.shape.range]);
    groups.get(key)?.push(d) ?? groups.set(key, [d]);
  }
  const kinds: DeckKind[] = [];
  for (const same of groups.values()) {
    const { role, cls, type, layers, materials } = same[0]!.fact;
    const total = layers.reduce((s, l) => s + l.thick, 0);
    const sum = layers.length && Number.isFinite(total) ? total : undefined;
    const uneven = !!same[0]!.shape.range;
    const at = (d: DeckIn): number => (uneven ? 0 : (d.shape.thick ?? sum ?? -1));
    const parts: DeckIn[][] = [];
    let last = -Infinity;
    for (const d of [...same].sort((a, b) => at(a) - at(b))) {
      if (at(d) - last > SAME) parts.push([]);
      parts[parts.length - 1]!.push(d);
      last = at(d);
    }
    for (const items of parts) {
      const thicks = items.flatMap((d) => d.shape.thick ?? []);
      const { flip, ...order } = orderOf(items, layers);
      kinds.push({
        mark: '',
        role,
        skin: cls === 'IfcCovering',
        type,
        ...(thicks.length ? { thick: thicks[thicks.length >> 1]! } : {}),
        ...(uneven ? { range: items.reduce<[number, number]>(([a, b], { shape: { range } }) => [Math.min(a, range![0]), Math.max(b, range![1])], [Infinity, 0]) } : {}),
        ...(sum === undefined ? {} : { sum }),
        layers: flip ? [...layers].reverse() : layers,
        materials,
        ...order,
        items: items.sort((a, b) => a.id - b.id),
      });
    }
  }
  const mm = (k: DeckKind): number => Math.round((k.thick ?? k.range?.[1] ?? k.sum ?? 0) * 1e3);
  const rank = (k: DeckKind): number => ROLES.indexOf(k.role) * 2 + Number(k.skin);
  kinds.sort((a, b) => rank(a) - rank(b) || mm(b) - mm(a) || natural.compare(a.type, b.type) || a.items[0]!.id - b.items[0]!.id);
  const used = new Set(list.map((d) => d.fact.reference));
  const taken = new Set<string>();
  const tagged = Object.fromEntries(ROLES.map((role): [DeckRole, boolean | null] => {
    const own = kinds.filter((k) => k.role === role);
    if (!own.length) return [role, null];
    const names = own.map((k) => new Set(k.items.map((i) => i.fact.reference)));
    const good = names.every((n) => n.size === 1 && ((t) => t.length > 0 && t.length <= SHORT && !taken.has(t))([...n][0]!)) && new Set(names.map((n) => [...n][0])).size === own.length;
    let n = 0;
    for (const k of own) {
      if (good) k.mark = k.items[0]!.fact.reference;
      else
        do k.mark = `${MARKS[role]}${++n}`;
        while (used.has(k.mark));
      taken.add(k.mark);
    }
    return [role, good];
  })) as DeckSurvey['tagged'];
  kinds.sort((a, b) => ROLES.indexOf(a.role) - ROLES.indexOf(b.role) || (tagged[a.role] ? natural.compare(a.mark, b.mark) : 0));
  const floors = new Map(list.flatMap((d) => (d.floor ? [[d.floor.key, d.floor] as const] : [])));
  return { kinds, of: new Map(kinds.flatMap((k) => k.items.map((i) => [i.id, k] as const))), floors: [...floors.values()].sort((a, b) => a.z - b.z), tagged };
}
