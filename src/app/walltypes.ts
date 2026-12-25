/**
 * 잰 벽을 종류로 묶어 번호를 매긴다(83차, 순수 — DOM 없음): 벽 종류표(wallsheet.ts)와 층 평면의 벽 번호(wallmarks.ts)가 같은 답을 쓴다. 재는 것은 wallgauge.ts.
 *
 * - 결정(2026-12-25): 한 종류는 타입의 이름 · 켜의 구성(재질과 두께와 차례) · 형상의 두께(0.5 mm 안)가 같은 것이다. 창호표처럼 타입 객체가 아니라 이름으로 묶는다. 이름이 같아도 두께나 켜가 다르면 다른 종류다
 * - 번호: Pset_WallCommon의 Reference가 종류마다 하나로 맞고 서로 다르고 여덟 자 안이면 그것이다(타입의 이름을 그대로 옮겨 적는 프로그램이 있어, 긴 것은 도면의 번호로 쓰지 않는다).
 *   아니면 두꺼운 것부터 WT1 · WT2 …로 매긴다. 창호표가 창에 W를 쓰므로 W로 시작하는 번호 하나로 섞이지 않게 WT다. 파일의 어느 Reference와 같은 번호는 건너뛴다
 * - 켜의 차례: 파일은 켜를 쌓는 쪽만 적고 어느 쪽이 바깥인지 말하지 않는다. 켜의 자리를 아는 벽이 건물의 바깥에 닿아 있으면(wallgauge.ts side) 바깥에서 안으로 적고, 종류 안에서 갈리면 많은 쪽을 따르고 나머지의 수를 센다.
 *   안벽에는 바깥이 없어 적힌 차례이고, 켜의 자리를 모르면 모른다고 한다
 */
import type { ExpressId, WallFact } from '../contracts';
import type { JoineryFloor } from './joinery';
import type { WallGauge, WallIn } from './wallgauge';

/** 켜의 차례를 말하는 법: 켜가 하나 이하 · 바깥에서 안으로 · 안벽이라 적힌 차례 · 어느 쪽이 바깥인지 모름 */
export type LayerOrder = 'one' | 'out' | 'inner' | 'unknown';
export interface WallItem extends WallIn {
  gauge: WallGauge | undefined;
}
export interface WallKind {
  mark: string;
  type: string;
  /** 형상의 두께와 켜의 합(m). 잴 수 없거나 켜가 적혀 있지 않으면 없다 */
  thick?: number;
  sum?: number;
  /** 켜(order가 out이면 바깥부터). materials는 켜가 아닌 재질의 이름들 */
  layers: WallFact['layers'];
  materials: readonly string[];
  order: LayerOrder;
  /** 켜가 그림과 반대로 놓인 벽과, 안벽으로 쓴 벽의 수(order가 out일 때) */
  turned: number;
  within: number;
  items: readonly WallItem[];
}
export interface WallSurvey {
  /** 번호의 차례 */
  kinds: readonly WallKind[];
  of: ReadonlyMap<ExpressId, WallKind>;
  floors: readonly JoineryFloor[];
  /** 번호를 파일의 Reference에서 얻었는지 */
  tagged: boolean;
  /** 다른 벽과 같은 자리에 적혀 세지 않은 벽들 */
  gone: ReadonlySet<ExpressId>;
}
const SAME = 5e-4;
/** 도면의 번호로 쓸 가장 긴 Reference */
const SHORT = 8;
const natural = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

function orderOf(items: readonly WallItem[], layers: WallFact['layers']): Pick<WallKind, 'order' | 'turned' | 'within'> & { flip: boolean } {
  const count = (side: WallGauge['side']): number => items.filter((i) => i.gauge?.side === side).length;
  const [first, last, within] = [count('first'), count('last'), count('inside')];
  const plain = { turned: 0, within: 0, flip: false };
  if (layers.filter((l) => l.thick > 0).length < 2) return { order: 'one', ...plain };
  // 앞뒤로 같은 켜에는 반대가 없다
  const even = layers.every((l, i) => ((o) => l.name === o.name && Math.abs(l.thick - o.thick) < 1e-6)(layers[layers.length - 1 - i]!));
  if (first + last && even) return { order: 'out', ...plain, within };
  if (first + last) return { order: 'out', turned: Math.min(first, last), within, flip: last > first };
  return { order: within && within === items.filter((i) => i.gauge).length ? 'inner' : 'unknown', ...plain };
}

export function surveyWalls(walls: readonly WallIn[], gauges: ReadonlyMap<ExpressId, WallGauge>): WallSurvey {
  const all = walls.map((w): WallItem => ({ ...w, gauge: gauges.get(w.id) }));
  const list = all.filter((w) => !w.gauge?.twin);
  const groups = new Map<string, WallItem[]>();
  for (const w of list) {
    const { type, layers, materials } = w.fact;
    const key = JSON.stringify([type, layers.map((l) => [l.name, !!l.word, Math.round(l.thick * 1e5)]), materials]);
    groups.get(key)?.push(w) ?? groups.set(key, [w]);
  }
  const kinds: WallKind[] = [];
  for (const same of groups.values()) {
    const { type, layers, materials } = same[0]!.fact;
    const sum = layers.reduce((t, l) => t + l.thick, 0);
    const sized = layers.length && Number.isFinite(sum) ? sum : undefined;
    // 두께를 재지 못한 벽은 켜의 합이 두께인 것으로 본다
    const at = (w: WallItem): number => w.gauge?.thick ?? sized ?? -1;
    const parts: WallItem[][] = [];
    let last = -Infinity;
    for (const w of [...same].sort((a, b) => at(a) - at(b))) {
      if (at(w) - last > SAME) parts.push([]);
      parts[parts.length - 1]!.push(w);
      last = at(w);
    }
    for (const items of parts) {
      const thicks = items.flatMap((w) => w.gauge?.thick ?? []);
      const { flip, ...order } = orderOf(items, layers);
      kinds.push({
        mark: '',
        type,
        // 굽은 벽의 그물은 원호를 토막으로 나눠 조금 얇다: 켜의 합과 맞으면 그 값이다
        ...(thicks.length ? { thick: ((v) => (sized !== undefined && items.every((w) => w.gauge?.bent) && Math.abs(v - sized) <= SAME ? sized : v))(thicks[thicks.length >> 1]!) } : {}),
        ...(sized === undefined ? {} : { sum: sized }),
        layers: flip ? [...layers].reverse() : layers,
        materials,
        ...order,
        items: items.sort((a, b) => a.id - b.id),
      });
    }
  }
  const mm = (k: WallKind): number => Math.round((k.thick ?? k.sum ?? 0) * 1e3);
  kinds.sort((a, b) => mm(b) - mm(a) || natural.compare(a.type, b.type) || a.items[0]!.id - b.items[0]!.id);
  const names = kinds.map((k) => new Set(k.items.map((i) => i.fact.reference)));
  const tagged = kinds.length > 0 && names.every((n) => n.size === 1 && ((t) => t.length > 0 && t.length <= SHORT)([...n][0]!)) && new Set(names.map((n) => [...n][0])).size === kinds.length;
  if (tagged) {
    kinds.forEach((k) => (k.mark = k.items[0]!.fact.reference));
    kinds.sort((a, b) => natural.compare(a.mark, b.mark));
  } else {
    const used = new Set(list.map((w) => w.fact.reference));
    let n = 0;
    for (const k of kinds) {
      do k.mark = `WT${++n}`;
      while (used.has(k.mark));
    }
  }
  const floors = new Map(list.flatMap((w) => (w.floor ? [[w.floor.key, w.floor] as const] : [])));
  return { kinds, of: new Map(kinds.flatMap((k) => k.items.map((i) => [i.id, k] as const))), floors: [...floors.values()].sort((a, b) => a.z - b.z), tagged, gone: new Set(all.flatMap((w) => (w.gauge?.twin ? [w.id] : []))) };
}
