/**
 * 공간 트리: IfcProject → IfcSite → IfcBuilding(IFC4X3 IfcFacility) → IfcBuildingStorey(IfcFacilityPart) → IfcSpace → 요소.
 *
 * 부모를 정하는 관계와 우선순위(한 제품은 트리에 한 번만 나온다):
 *   1. IfcRelAggregates(분해 — 공간 구조와 요소 부품)
 *   2. IfcRelContainedInSpatialStructure(층·실에 담긴 요소)
 *   3. IfcRelNests(IFC4 — 요소에 끼운 요소. 포트는 뺀다)
 *   4. IfcRelVoidsElement(벽 → 개구부, TREE_OPENING)
 *   5. IfcRelFillsElement(어디에도 담기지 않은 문·창은 개구부를 뚫은 요소 밑에 둔다)
 * 프로젝트에 닿지 않는 제품은 가짜 묶음 「미배정」(id 0) 밑에 모으고 진단에 알린다.
 */
import type { EntityStore, ExpressId, ModelIndexData, StoreyHeight } from '../../contracts';
import { TREE_HAS_GEOMETRY, TREE_OPENING, TREE_SPACE, TREE_SPATIAL } from '../../contracts';
import { cacheOf } from './context';
import { modelUnits } from './units';
import { attr, codeOf, idsOf, isA, nameOf, naturalCompare, numOf, ref, refs, className } from './util';

/** 가짜 「미배정」 묶음의 클래스 번호(Uint16 cls 칸) */
export const UNASSIGNED_CLS = 0xffff;
/** 화면 사전 열쇠(한국어 원문) */
export const UNASSIGNED_NAME = '미배정';

export interface SpatialTree {
  tree: ModelIndexData['tree'];
  storeys: ModelIndexData['storeys'];
  /** 제품 id → 노드 번호 */
  nodeOf: Map<ExpressId, number>;
  /** 「미배정」 노드 번호(없으면 -1) */
  unassigned: number;
  /** 「미배정」 밑에 들어간 제품(개구부 제외) */
  unassignedIds: ExpressId[];
  /** 모든 제품 id(트리에 넣은 것), 오름차순 */
  products: Uint32Array;
}

export interface SpatialOptions {
  /** 제품의 세계 좌표 이동(m). 층 바닥 높이(층 목록·층 평면 — 11차)를 층·건물 배치와 견주어 정한다 */
  placement?: (id: ExpressId) => readonly [number, number, number] | null;
}

/** 층 배치가 건물 높이와 이만큼(m) 넘게 다르면 배치가 층 높이를 싣는다고 본다 */
export const SAME_HEIGHT = 1e-6;

/** 공간 구조 요소(층 목록·트리 플래그용). IFC2X3에는 IfcSpatialElement가 없다 */
export function isSpatial(store: EntityStore, id: ExpressId): boolean {
  return isA(store, id, 'IfcSpatialElement') || isA(store, id, 'IfcSpatialStructureElement') || isA(store, id, 'IfcProject');
}

/** 층에 해당하는 것: IfcBuildingStorey, IFC4X3 IfcFacilityPart */
export function isStorey(store: EntityStore, id: ExpressId): boolean {
  return isA(store, id, 'IfcBuildingStorey') || isA(store, id, 'IfcFacilityPart');
}

/** 트리에 넣지 않는 제품: 포트·구조 해석 모형 항목(관계로 공간에 담기지 않는 것이 정상) */
export function skipProduct(store: EntityStore, id: ExpressId): boolean {
  return isA(store, id, 'IfcPort') || isA(store, id, 'IfcStructuralItem') || isA(store, id, 'IfcStructuralActivity');
}

/**
 * 저장소마다 처음 받은 배치 콜백(13차). 편집 뒤 캐시를 버리면(invalidateModel) 질의(일람표·검색·색칠)가 옵션 없이 트리를 다시 만들어
 * 층 높이·차례가 Elevation 기준으로 돌아갔다(건물을 올리고 Elevation을 다른 기준으로 적은 파일: 색인 [L1 100, L2 103] → [L2 0, L1 9] — 12차가 셈).
 * 일람표의 층 줄 차례가 층 높이를 쓰므로 같은 콜백으로 다시 만들어 색인의 층 목록과 같은 높이·차례를 지킨다. 편집은 배치를 바꾸지 않는다
 */
const placements = new WeakMap<EntityStore, NonNullable<SpatialOptions['placement']>>();

export function spatialTree(store: EntityStore, opts: SpatialOptions = {}): SpatialTree {
  if (opts.placement) placements.set(store, opts.placement);
  const c = cacheOf(store);
  if (c.tree) return c.tree;
  const placement = opts.placement ?? placements.get(store);
  return (c.tree = buildSpatialTree(store, placement ? { ...opts, placement } : opts));
}

/**
 * 층 바닥의 모형 z(m — 장면 = 모형 − shift인 모형 좌표, 형상·섹션 박스 「범위 입력」과 같은 기준. 11차). 층 목록 높이(storeys[].elevation)와
 * 층 평면 절단(app section.ts planCutZ)이 이 값을 쓴다. 근거(IFC2X3 IfcBuildingStorey 명세 글): Elevation은 「건물의 0,00 내부 기준 높이에 대한
 * 이 층 바닥의 높이」이고, 배치(IfcLocalPlacement)는 「모든 형상 표현이 참조하는 국소 좌표계」로 건물(또는 층)에 대해 놓인다 — 명세는 둘을 잇지 않는다.
 * 결정(2026-12-21 — 원칙: 자르는 높이는 그려진 형상과 같은 좌표에서): 층 요소는 층 배치에 대해 놓이므로, 건물의 어느 층 배치든 건물 높이와 다르면
 * (층 배치가 층 높이를 싣는 파일) 그 건물 층들은 층 배치의 세계 z를 바닥으로 본다 — 건물을 들어 올린 파일, Elevation을 다른 기준(해발 등)으로 적은
 * 파일도 형상과 맞는다. 건물의 층 배치가 모두 건물 높이 그대로면(층 높이를 요소 배치가 싣는 파일) 명세대로 건물 높이 + Elevation,
 * 층 배치를 모르면 건물 높이(모르면 0) + Elevation, 둘 다 없으면 NaN(모름). 10차까지는 Elevation만 보아(없을 때만 배치) 건물을 올린 파일·
 * Elevation 기준이 다른 파일에서 층 평면이 형상과 다른 높이를 잘랐고 층 목록 높이도 섹션 박스 좌표와 기준이 달랐다.
 * 겹친 파일을 합치며 같은 층을 묶을 때(60차 — write/storeys.ts)도 이 셈을 쓴다. heightOf는 배치의 모형 z(없으면 undefined), ground는 배치가 없는 건물의 높이다.
 * z는 층 바닥, said는 적힌 높이(건물 + Elevation. Elevation이 없으면 NaN), base는 건물 높이, placed는 그 건물의 층 배치가 높이를 싣는지, house는 든 건물(없으면 0)
 */
export function storeyLevels(store: EntityStore, parentOf: ReadonlyMap<ExpressId, ExpressId>, heightOf: (id: ExpressId) => number | undefined, ground = 0): (id: ExpressId) => { z: number; said: number; base: number; placed: boolean; house: ExpressId } {
  const metre = modelUnits(store).toMetre;
  // 층이 든 건물(IFC4X3 시설) — Elevation의 기준(건물의 0,00). 없으면 0
  const buildingOf = (id: ExpressId): ExpressId => {
    let p = parentOf.get(id);
    for (let guard = 0; p !== undefined && guard < 10_000; guard++, p = parentOf.get(p)) if (isA(store, p, 'IfcBuilding') || isA(store, p, 'IfcFacility')) return p;
    return 0;
  };
  // 층 배치가 층 높이를 싣는 건물
  const carries = new Set<ExpressId>();
  for (const name of ['IfcBuildingStorey', 'IfcFacilityPart'])
    for (const st of idsOf(store, name)) {
      const b = buildingOf(st);
      const own = heightOf(st);
      if (own !== undefined && Math.abs(own - (heightOf(b) ?? ground)) > SAME_HEIGHT) carries.add(b);
    }
  return (id) => {
    const b = buildingOf(id);
    const own = heightOf(id);
    const base = heightOf(b) ?? ground;
    const said = base + numOf(attr(store, id, 'Elevation')) * metre;
    const placed = carries.has(b);
    return { said, z: own !== undefined && (placed || !Number.isFinite(said)) ? own : said, base, placed, house: b };
  };
}

/** 배치 콜백에서 모형 z만(없거나 풀지 못하면 undefined) */
const heightBy =
  (placement: SpatialOptions['placement']) =>
  (id: ExpressId): number | undefined => {
    const z = id ? placement?.(id)?.[2] : undefined;
    return z !== undefined && Number.isFinite(z) ? z : undefined;
  };

/** 층 ids에 적힌 높이와 든 건물(73차 — 단면 DXF의 층 높이). 층 목록과 같은 셈이고, 고친 이름과 Elevation을 따른다 */
export function storeyHeights(store: EntityStore, ids: Iterable<ExpressId>): StoreyHeight[] {
  const { tree, storeys } = spatialTree(store);
  const parentOf = new Map<ExpressId, ExpressId>();
  for (const s of storeys) for (let n = s.node, p = tree.parent[n]!; p >= 0; n = p, p = tree.parent[n]!) parentOf.set(tree.ids[n]!, tree.ids[p]!);
  const levels = storeyLevels(store, parentOf, heightBy(placements.get(store)));
  return Array.from(ids, (id) => {
    const { house, ...at } = levels(id);
    return { id, name: nameOf(store, id), ...at, house, hall: house ? nameOf(store, house) : '' };
  });
}

export function buildSpatialTree(store: EntityStore, opts: SpatialOptions = {}): SpatialTree {
  const parentOf = new Map<ExpressId, ExpressId>();
  const children = new Map<ExpressId, ExpressId[]>();
  const openings = new Set<ExpressId>();
  const voidHost = new Map<ExpressId, ExpressId>();

  const wouldCycle = (child: ExpressId, parent: ExpressId): boolean => {
    let p: ExpressId | undefined = parent;
    for (let guard = 0; p !== undefined && guard < 10_000; guard++) {
      if (p === child) return true;
      p = parentOf.get(p);
    }
    return false;
  };
  const link = (parent: ExpressId, child: ExpressId): void => {
    if (!parent || !child || parent === child || parentOf.has(child)) return;
    if (!store.has(child) || !store.has(parent) || wouldCycle(child, parent)) return;
    parentOf.set(child, parent);
    let l = children.get(parent);
    if (!l) children.set(parent, (l = []));
    l.push(child);
  };
  const isProduct = (id: ExpressId): boolean => isA(store, id, 'IfcProduct') || isA(store, id, 'IfcProject');

  // 1. 분해
  for (const rel of idsOf(store, 'IfcRelAggregates')) {
    const parent = ref(attr(store, rel, 'RelatingObject'));
    for (const ch of refs(attr(store, rel, 'RelatedObjects'))) if (isProduct(ch) && isProduct(parent)) link(parent, ch);
  }
  // 2. 공간 담기
  for (const rel of idsOf(store, 'IfcRelContainedInSpatialStructure')) {
    const parent = ref(attr(store, rel, 'RelatingStructure'));
    for (const ch of refs(attr(store, rel, 'RelatedElements'))) if (isProduct(ch)) link(parent, ch);
  }
  // 3. 끼움(IFC4). IFC2X3 IfcRelNests는 대개 공정·포트용이라 제품끼리만 잇는다
  for (const rel of idsOf(store, 'IfcRelNests')) {
    const parent = ref(attr(store, rel, 'RelatingObject'));
    if (!isA(store, parent, 'IfcProduct')) continue;
    for (const ch of refs(attr(store, rel, 'RelatedObjects'))) if (isA(store, ch, 'IfcProduct') && !skipProduct(store, ch)) link(parent, ch);
  }
  // 4. 개구부
  for (const rel of idsOf(store, 'IfcRelVoidsElement')) {
    const host = ref(attr(store, rel, 'RelatingBuildingElement'));
    const op = ref(attr(store, rel, 'RelatedOpeningElement'));
    if (!op) continue;
    voidHost.set(op, host);
    link(host, op);
  }
  // 5. 채움: 담기지 않은 채움 요소만 개구부의 주인 밑으로
  for (const rel of idsOf(store, 'IfcRelFillsElement')) {
    const op = ref(attr(store, rel, 'RelatingOpeningElement'));
    const fill = ref(attr(store, rel, 'RelatedBuildingElement'));
    const host = voidHost.get(op);
    if (host && fill) link(host, fill);
  }
  for (const op of idsOf(store, 'IfcFeatureElementSubtraction')) openings.add(op);

  // 노드 만들기: 프로젝트부터 깊이 우선(앞 순서)
  const ids: number[] = [];
  const parent: number[] = [];
  const cls: number[] = [];
  const flags: number[] = [];
  const names: string[] = [];
  const nodeOf = new Map<ExpressId, number>();
  const storeyRows: { node: number; id: ExpressId; name: string; elevation: number }[] = [];

  // 층 바닥의 모형 z(m — storeyLevels)
  const levels = storeyLevels(store, parentOf, heightBy(opts.placement));
  const elevationOf = (id: ExpressId): number => levels(id).z;
  const sortKey = new Map<ExpressId, number>();
  const orderChildren = (list: ExpressId[]): ExpressId[] => {
    // 공간 구조를 먼저, 그다음 요소는 클래스·이름 순. 공간 구조는 층(높이순) → 높이를 모르는 층 → 층이 아닌 것(건물에 바로 든 실 등)이고
    // 같은 무리 안에서는 파일 차례(안정 정렬). 12차: 전에는 층이 아닌 것을 어느 층과도 같다(0)고 견주어 비교가 앞뒤가 맞지 않았다 —
    // 건물 분해에 층 사이로 실이 끼면(6 m 층, 실, 0 m 층) 정렬이 그대로 두어 트리에서 층이 높이 차례가 아니었다
    const spatial: ExpressId[] = [];
    const other: ExpressId[] = [];
    for (const ch of list) (isSpatial(store, ch) ? spatial : other).push(ch);
    for (const s of spatial) if (isStorey(store, s)) sortKey.set(s, elevationOf(s));
    const rank = (id: ExpressId): number => {
      const e = sortKey.get(id);
      return e === undefined ? 2 : Number.isNaN(e) ? 1 : 0;
    };
    spatial.sort((a, b) => rank(a) - rank(b) || (rank(a) === 0 ? sortKey.get(a)! - sortKey.get(b)! : 0));
    // 정렬 열쇠를 미리 한 번 읽는다(비교마다 속성을 풀지 않게). 대조기는 제어 문자를 무시하므로 클래스·이름을 따로 비교한다
    const key = new Map<ExpressId, [string, string]>();
    for (const o of other) key.set(o, [className(store, store.type(o)), nameOf(store, o)]);
    other.sort((a, b) => {
      const ka = key.get(a)!;
      const kb = key.get(b)!;
      return (ka[0] === kb[0] ? 0 : naturalCompare(ka[0], kb[0])) || naturalCompare(ka[1], kb[1]) || a - b;
    });
    return spatial.concat(other);
  };

  const addNode = (id: ExpressId, parentNode: number, nodeCls: number, f: number, name: string): number => {
    const n = ids.length;
    ids.push(id);
    parent.push(parentNode);
    cls.push(nodeCls);
    flags.push(f);
    names.push(name);
    if (id) nodeOf.set(id, n);
    return n;
  };
  const flagsOf = (id: ExpressId): number => {
    let f = 0;
    if (isSpatial(store, id)) f |= TREE_SPATIAL;
    if (isA(store, id, 'IfcSpace')) f |= TREE_SPACE;
    if (openings.has(id)) f |= TREE_OPENING;
    const rep = attr(store, id, 'Representation');
    if (rep !== undefined && rep !== null) f |= TREE_HAS_GEOMETRY;
    return f;
  };
  const visit = (root: ExpressId, parentNode: number): void => {
    // 깊은 트리에서도 쌓기 넘침이 없게 명시적 쌓기로
    const stack: [ExpressId, number][] = [[root, parentNode]];
    while (stack.length) {
      const [id, pn] = stack.pop()!;
      if (nodeOf.has(id)) continue;
      const t = store.type(id);
      const n = addNode(id, pn, t < 0 ? UNASSIGNED_CLS : t, flagsOf(id), nameOf(store, id));
      if (isStorey(store, id)) storeyRows.push({ node: n, id, name: names[n]!, elevation: sortKey.get(id) ?? elevationOf(id) });
      const ch = children.get(id);
      if (ch) {
        const ordered = orderChildren(ch);
        for (let i = ordered.length - 1; i >= 0; i--) stack.push([ordered[i]!, n]);
      }
    }
  };

  const projects = idsOf(store, 'IfcProject');
  for (const p of projects) if (!parentOf.has(p)) visit(p, -1);

  // 프로젝트에 닿지 않은 제품 → 「미배정」
  const allProducts = idsOf(store, 'IfcProduct');
  const orphans: ExpressId[] = [];
  const orphanSet = new Set<ExpressId>();
  for (const id of allProducts) {
    if (nodeOf.has(id) || skipProduct(store, id)) continue;
    // 맨 위 조상(관계는 있지만 프로젝트에 닿지 않는 덩어리)만 묶음에 건다
    let top = id;
    for (let guard = 0; guard < 10_000; guard++) {
      const p = parentOf.get(top);
      if (p === undefined || nodeOf.has(p)) break;
      top = p;
    }
    if (!nodeOf.has(top) && !orphanSet.has(top)) {
      orphanSet.add(top);
      orphans.push(top);
    }
  }
  let unassigned = -1;
  const unassignedIds: ExpressId[] = [];
  if (orphans.length) {
    const rootNode = projects.length && nodeOf.has(projects[0]!) ? nodeOf.get(projects[0]!)! : -1;
    unassigned = addNode(0, rootNode, UNASSIGNED_CLS, TREE_SPATIAL, UNASSIGNED_NAME);
    const before = ids.length;
    for (const o of orderChildren(orphans)) visit(o, unassigned);
    for (let n = before; n < ids.length; n++) if (!openings.has(ids[n]!)) unassignedIds.push(ids[n]!);
  }

  // 자식 연결 목록(first/next)
  const count = ids.length;
  const first = new Int32Array(count).fill(-1);
  const next = new Int32Array(count).fill(-1);
  const last = new Int32Array(count).fill(-1);
  for (let n = 0; n < count; n++) {
    const p = parent[n]!;
    if (p < 0) continue;
    if (first[p] === -1) first[p] = n;
    else next[last[p]!] = n;
    last[p] = n;
  }
  // 「미배정」은 노드 번호가 맨 뒤라 프로젝트 자식 목록의 끝에 붙는다

  storeyRows.sort((a, b) => {
    if (Number.isNaN(a.elevation) || Number.isNaN(b.elevation)) return Number.isNaN(a.elevation) ? (Number.isNaN(b.elevation) ? 0 : 1) : -1;
    return a.elevation - b.elevation;
  });

  const products: number[] = [];
  for (const id of ids) if (id) products.push(id);
  const prodArr = Uint32Array.from(products).sort();

  return {
    tree: {
      ids: Uint32Array.from(ids),
      parent: Int32Array.from(parent),
      first,
      next,
      cls: Uint16Array.from(cls),
      flags: Uint8Array.from(flags),
      names,
    },
    storeys: storeyRows,
    nodeOf,
    unassigned,
    unassignedIds,
    products: prodArr,
  };
}

/**
 * 층 표시 글(paths.ts pathValue — 이름, 없으면 「#번호」) → 층 목록(spatialTree storeys) 차례. 층 목록은 층 바닥의 모형 z 순(11·12차 — 낮은 층부터,
 * 높이를 모르는 층은 그 뒤)이다. 이름이 같은 층(건물 여럿의 「1F」)은 한 무리로 묶이므로 앞선 층의 차례를 쓴다.
 * 일람표의 층 줄·층 칸(13·14차)과 층으로 색칠한 범례(14차)가 함께 쓴다
 */
export function storeyRanks(store: EntityStore): Map<string, number> {
  const ranks = new Map<string, number>();
  spatialTree(store).storeys.forEach((s, i) => {
    const label = s.name || `#${s.id}`;
    if (!ranks.has(label)) ranks.set(label, i);
  });
  return ranks;
}

/**
 * 층 칸 견주기: 아는 층은 층 목록 차례, 모르는 글(묶은 줄에서 여러 층을 이은 칸)은 그 뒤에 글자순, 빈칸은 맨 뒤.
 * 13차: 전에는 층 이름 글자순이라 층으로 묶은 일람표가 1F · 2F · B1 · Roof 차례였다(층 목록·트리는 B1 · 1F · 2F · Roof)
 */
export function compareStorey(a: string | number | null, b: string | number | null, ranks: Map<string, number>): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  const ra = ranks.get(String(a));
  const rb = ranks.get(String(b));
  if (ra !== undefined && rb !== undefined) return ra - rb;
  if (ra !== undefined || rb !== undefined) return ra !== undefined ? -1 : 1;
  return naturalCompare(String(a), String(b));
}

/** 제품의 층(조상 중 첫 IfcBuildingStorey/IfcFacilityPart). 없으면 0 */
export function storeyOf(store: EntityStore, id: ExpressId): ExpressId {
  const t = spatialTree(store);
  let n = t.nodeOf.get(id);
  while (n !== undefined && n >= 0) {
    const nid = t.tree.ids[n]!;
    if (nid && nid !== id && isStorey(store, nid)) return nid;
    n = t.tree.parent[n]!;
    if (n < 0) break;
  }
  return 0;
}

/** 노드 밑의 모든 제품 id(자기 자신 제외) */
export function descendants(t: SpatialTree, node: number): ExpressId[] {
  const out: ExpressId[] = [];
  const stack: number[] = [];
  for (let c = t.tree.first[node]!; c >= 0; c = t.tree.next[c]!) stack.push(c);
  while (stack.length) {
    const n = stack.pop()!;
    const id = t.tree.ids[n]!;
    if (id) out.push(id);
    for (let c = t.tree.first[n]!; c >= 0; c = t.tree.next[c]!) stack.push(c);
  }
  return out;
}

/**
 * 요소를 담은 공간 구조(층·실). 담기 관계가 없으면 분해 부모(부품 → 전체)의 것, 개구부는 주인의 것.
 * 공간 구조 요소 자신은 분해 부모(층 → 건물)를 돌려준다
 */
export function containerOf(store: EntityStore, id: ExpressId): ExpressId {
  let cur = id;
  for (let guard = 0; guard < 64; guard++) {
    for (const rel of store.relationsOf(cur, 'IfcRelContainedInSpatialStructure')) {
      if (refs(attr(store, rel, 'RelatedElements')).includes(cur)) return ref(attr(store, rel, 'RelatingStructure'));
    }
    let up = 0;
    for (const rel of store.relationsOf(cur, 'IfcRelAggregates')) {
      if (refs(attr(store, rel, 'RelatedObjects')).includes(cur)) {
        up = ref(attr(store, rel, 'RelatingObject'));
        break;
      }
    }
    if (up && isSpatial(store, up)) return up;
    if (!up && codeOf(store, 'IfcRelVoidsElement') >= 0) {
      for (const rel of store.relationsOf(cur, 'IfcRelVoidsElement')) {
        if (ref(attr(store, rel, 'RelatedOpeningElement')) === cur) {
          up = ref(attr(store, rel, 'RelatingBuildingElement'));
          break;
        }
      }
    }
    if (!up) return 0;
    cur = up;
  }
  return 0;
}

/** 요소를 부품으로 품은 전체들을 가까운 것부터 주는 함수(IfcRelAggregates — 공간 구조는 뺀다). 관계를 한 번만 훑는다(53차) */
export function wholeOf(store: EntityStore): (id: ExpressId) => ExpressId[] {
  const up = new Map<ExpressId, ExpressId>();
  for (const rel of idsOf(store, 'IfcRelAggregates')) {
    const whole = ref(attr(store, rel, 'RelatingObject'));
    if (whole && !isSpatial(store, whole)) for (const part of refs(attr(store, rel, 'RelatedObjects'))) up.set(part, whole);
  }
  return (id) => {
    const out: ExpressId[] = [];
    for (let w = up.get(id); w && w !== id && !out.includes(w); w = up.get(w)) out.push(w);
    return out;
  };
}
