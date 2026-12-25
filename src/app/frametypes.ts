/**
 * 잰 기둥과 보를 종류로 묶어 번호를 매긴다(86차, 순수 — DOM 없음): 기둥 · 보 일람표(framesheet.ts)와 층 평면의 번호(framemarks.ts)가 같은 답을 쓴다. 재는 것은 framegauge.ts, 모으는 것은 framejobs.ts.
 *
 * - 결정(2026-12-25): 한 종류는 기둥인지 보인지, 타입의 이름, 재질, 단면(폭과 높이 0.5 mm 안, 넓이와 2차 모멘트까지)이 같은 것이다. 이름이 같아도 단면이 다르면 다른 종류고, 길이는 가르지 않는다.
 *   기둥의 단면은 돌려 세웠어도 같은 것이고(400×600과 600×400), 보는 폭과 높이가 바뀌면 다른 것이다
 * - 번호: 벽 종류표(83차)와 같은 규칙이다. 기둥이면 Pset_ColumnCommon, 보면 Pset_BeamCommon의 Reference가 종류마다 하나로 맞고 서로 다르고 여덟 자 안이면 그것이고, 아니면 단면이 큰 것부터 C1 · C2 …와 B1 · B2 …다.
 *   기둥과 보를 따로 본다. 파일의 어느 Reference와 같은 번호는 건너뛴다
 * - 일의 양: 부재의 수 × (타입의 이름과 재질이 같은 것들의 단면의 수)
 */
import type { ExpressId, FrameFact, FrameSection, FrameShape } from '../contracts';
import { nameSection, type FrameName } from './framesection';
import type { JoineryFloor } from './joinery';

export interface FrameIn {
  /** 도면의 번호(plancut.ts drawnId) */
  id: ExpressId;
  fact: FrameFact;
  shape: FrameShape;
  floor: JoineryFloor | null;
}
export interface FrameKind {
  mark: string;
  beam: boolean;
  type: string;
  /** 파일에 적힌 단면의 이름들 */
  profiles: readonly string[];
  materials: readonly string[];
  /** 축을 정할 수 없는 종류면 없다 */
  section?: FrameSection;
  name?: FrameName;
  /** 단면이 길이를 따라 달라지면 가장 작은 데의 폭과 높이(m) */
  varies?: FrameShape['varies'];
  items: readonly FrameIn[];
}
export interface FrameSurvey {
  /** 번호의 차례: 기둥이 먼저 */
  kinds: readonly FrameKind[];
  of: ReadonlyMap<ExpressId, FrameKind>;
  floors: readonly JoineryFloor[];
  /** 번호를 파일의 Reference에서 얻었는지(기둥 · 보. 그런 부재가 없으면 null) */
  tagged: readonly [boolean | null, boolean | null];
}
const SAME = 5e-4;
/** 넓이와 2차 모멘트를 같은 것으로 보는 몫 */
const ALIKE = 5e-3;
/** 도면의 번호로 쓸 가장 긴 Reference */
const SHORT = 8;
const natural = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

/** 견줄 단면의 치수들. 기둥은 2차 모멘트의 큰 쪽을 먼저(폭과 높이가 거의 같으면 어느 쪽이 위인지가 재는 데 따라 바뀐다) */
const sizesOf = ({ w, h, area, ix, iy }: FrameSection, beam: boolean): [lengths: number[], shares: number[]] => [[w, h], [area, ...(beam ? [ix, iy] : [Math.max(ix, iy), Math.min(ix, iy)])]];
function sameSection(a: FrameSection | undefined, b: FrameSection | undefined, beam: boolean): boolean {
  if (!a || !b) return a === b;
  const [[p, r], [q, s]] = [sizesOf(a, beam), sizesOf(b, beam)];
  return p.every((v, i) => Math.abs(v - q[i]!) <= SAME) && r.every((v, i) => Math.abs(v - s[i]!) <= ALIKE * Math.max(v, s[i]!));
}

export function surveyFrames(list: readonly FrameIn[]): FrameSurvey {
  const groups = new Map<string, FrameIn[][]>();
  for (const f of list) {
    const { beam, type, materials } = f.fact;
    const key = JSON.stringify([beam, type, materials, !!f.shape.varies]);
    const parts = groups.get(key) ?? [];
    groups.set(key, parts);
    const own = parts.find(([o]) => sameSection(o!.shape.section, f.shape.section, beam) && (o!.shape.varies ?? []).every((v, i) => Math.abs(v - f.shape.varies![i]!) <= SAME));
    if (own) own.push(f);
    else parts.push([f]);
  }
  const kinds = [...groups.values()].flat().map((items): FrameKind => {
    const { fact, shape } = items[0]!;
    // 굽은 부재의 단면은 원호를 나눈 그물에서 잘라 조금 작다: 곧은 것이 있으면 그것을 보인다
    const { section } = (items.find((i) => i.shape.section && !i.shape.bent && !i.shape.cut) ?? items.find((i) => i.shape.section && !i.shape.bent))?.shape ?? shape;
    return { mark: '', beam: fact.beam, type: fact.type, profiles: [...new Set(items.flatMap((i) => i.shape.profile ?? []))], materials: fact.materials, ...(section ? { section, name: nameSection(section) } : {}), ...(shape.varies ? { varies: shape.varies } : {}), items: items.sort((a, b) => a.id - b.id) };
  });
  const area = (k: FrameKind): number => Math.round((k.section?.area ?? 0) * 1e6);
  kinds.sort((a, b) => Number(a.beam) - Number(b.beam) || area(b) - area(a) || natural.compare(a.type, b.type) || a.items[0]!.id - b.items[0]!.id);
  const used = new Set(list.map((f) => f.fact.reference));
  const tagged = [false, true].map((beam): boolean | null => {
    const own = kinds.filter((k) => k.beam === beam);
    if (!own.length) return null;
    const names = own.map((k) => new Set(k.items.map((i) => i.fact.reference)));
    const good = names.every((n) => n.size === 1 && ((t) => t.length > 0 && t.length <= SHORT)([...n][0]!)) && new Set(names.map((n) => [...n][0])).size === own.length;
    if (good) own.forEach((k) => (k.mark = k.items[0]!.fact.reference));
    else {
      let n = 0;
      for (const k of own) {
        do k.mark = `${beam ? 'B' : 'C'}${++n}`;
        while (used.has(k.mark));
      }
    }
    return good;
  }) as [boolean | null, boolean | null];
  kinds.sort((a, b) => Number(a.beam) - Number(b.beam) || (tagged[Number(a.beam)] ? natural.compare(a.mark, b.mark) : 0));
  const floors = new Map(list.flatMap((f) => (f.floor ? [[f.floor.key, f.floor] as const] : [])));
  return { kinds, of: new Map(kinds.flatMap((k) => k.items.map((i) => [i.id, k] as const))), floors: [...floors.values()].sort((a, b) => a.z - b.z), tagged };
}
