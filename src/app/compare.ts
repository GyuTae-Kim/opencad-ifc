/**
 * 두 판의 모델 견주기(39차) — 순수 셈(DOM 없음): GlobalId로 짝을 맞추고, 짝마다 무엇이 바뀌었는지 가른다. 화면은 compareview.ts, 요소마다의 자료는 모델 워커(src/ifc/compare.ts).
 *
 * 바뀐 것으로 세지 않는 것(README에 같은 기준을 적는다):
 * - 수: 상대 차이 1e-7 안(float32로 옮겨 적은 끝자리), 또는 한쪽이 다른 쪽을 반올림한 값(소수점 아래가 있고 유효 숫자가 4자리 이상일 때). 정수끼리는 꼭 같아야 한다.
 *   단위가 다르면 SI로 바꾼 값이 상대 1e-7 안
 * - 자리: 이동 0.1 mm · 축의 방향 1e-6 안
 * - 형상: 정의가 같거나, 정의가 달라도 만든 꼭짓점이 0.1 mm 안에서 모두 맞고 넓이·부피가 같으면 같은 형상
 * - 41차: 모형 전체가 함께 옮겨 간 이동(wholemove.ts)은 한 번만 알리고 뺀다. 좌표를 반올림해 적은 파일이면 그 어긋남까지(많아야 2 mm) 같은 자리로 본다
 * - 42차: 동(IfcBuilding)마다 다르게 옮겨졌으면 동마다 한 번씩 알리고 뺀다. 한 동으로 보는 끝은 전체 이동과 같다(동에 들지 않은 현장 부재도 한 묶음)
 */
import type { DigestValue, ElementDigest, ExpressId, GroupMembers, Measuring, ModelIndexData, Query, ShapeQuantity, ShapeSample, ShapeSamples } from '../contracts';
import { NO_MATERIAL, TREE_OPENING } from '../contracts';
import type { ModelClient } from './client';
import { diffAxes, type Axis } from './compareaxes';
import { toCsv } from './csv';
import { angleOf, carryPlace, carryPoint, commonMotion, LOOSE, NEAR, spin, spread, TURN, twist, undo, type Motion, type P3, type Seen } from './wholemove';

export type Change = 'name' | 'type' | 'storey' | 'values' | 'quantity' | 'place' | 'shape' | 'axes' | 'members';

/** 갈래와 화면 이름(목록 거르기·CSV의 차례) */
export const CHANGES: [Change, string][] = [
  ['name', '이름'],
  ['type', '형식'],
  ['storey', '층'],
  ['values', '속성'],
  ['quantity', '수량'],
  ['place', '자리'],
  ['shape', '형상'],
  ['axes', '축선'],
  ['members', '구성원'],
];

/** 바뀐 것 하나. word는 화면 낱말(사전 열쇠), name은 파일 글(「세트.속성」, word 뒤에 붙는 축 이름). before가 null이면 앞뒤가 아니라 달라진 만큼(after)이다 */
export interface Diff {
  kind: Change;
  word?: string;
  name?: string;
  before: string | null;
  after: string;
}

export interface Row {
  state: 'added' | 'removed' | 'changed';
  /** 지금 모형의 번호(빠진 것은 0) */
  id: ExpressId;
  guid: string;
  cls: string;
  name: string;
  storey: string;
  diffs: Diff[];
  /** 존·시스템·그룹(3D에는 그 구성원으로 보인다) */
  group?: true;
  /** 앞 판에서의 번호(빠진 것만 — 그 형상을 옮겨 올 때) */
  was?: ExpressId;
  /** 이 요소가 든 동이 따로 옮겨졌으면 그 이동(42차 — 자리·형상은 이것을 뺀 차이다) */
  part?: Part;
}

/** 모형 전체의 이동: 함께 옮겨 간 요소 수와 형상을 견준 요소 수 */
export interface Whole {
  motion: Motion;
  together: number;
  of: number;
}

/** 견줄 때 한 묶음으로 보는 동(IfcBuilding) 하나, 또는 동에 들지 않은 현장(IfcSite)의 것들 */
export interface Block {
  cls: 'IfcBuilding' | 'IfcSite';
  guid: string;
  name: string;
}
/** 동 하나의 이동(42차) */
export type Part = Block & Whole;

export interface Comparison {
  /** 더해진 것·바뀐 것(지금 모형의 차례), 빠진 것(앞 판의 차례) */
  rows: Row[];
  /** 짝을 맞춰 견준 수와 그 가운데 그대로인 수 */
  matched: number;
  same: number;
  /** GlobalId가 겹치거나 비어 짝을 맞추지 못한 요소 수 */
  unpaired: { now: number; old: number };
  /** 짝이 너무 적다(번호를 새로 매겨 내보냈거나 다른 모형) */
  strangers: boolean;
  /** 모형 전체가 옮겨졌거나 좌표의 반올림이 다르면(41차) — 줄의 자리·형상은 이것을 뺀 차이다 */
  whole?: Whole;
  /** 전체와 다르게(또는 저마다) 옮겨진 동들(42차 — 옮겨진 동이 없으면 이 칸도 없다) */
  parts?: Part[];
}

/** 견줄 한쪽 */
export interface Side {
  ids: ArrayLike<ExpressId>;
  guids: readonly string[];
  query<T>(q: Query): Promise<T>;
  /** 격자의 축선(모형 좌표 m) */
  grids?: ReadonlyMap<ExpressId, readonly Axis[]>;
  /** 존·시스템·그룹이 바로 담은 것의 번호와 GlobalId(ids에도 묶음의 번호가 든다) */
  groups?: ReadonlyMap<ExpressId, { ids: readonly ExpressId[]; guids: readonly string[] }>;
  /** ids마다 그것이 든 동이나 현장(없으면 빈 칸) */
  blocks?: readonly (Block | undefined)[];
}

/** 한 번에 묻는 요소 수(사이사이 화면과 다른 질의가 끼어든다)와, 한 번에 형상을 만드는 수 */
const CHUNK = 400;
const SHAPES = 20;
/** 짝이 작은 쪽 요소 수의 이만큼도 안 되면 알린다 */
const FEW = 0.1;
/** 모형 전체의 이동을 찾으려고 먼저 보는 짝의 수와, 그 가운데 형상을 만들어 보는 수 */
const LOOK = 200;
const LOOK_SHAPES = 40;
/** 전체 이동으로 보는 끝: 함께 옮겨지지 않은 요소가 이만큼까지(하나는 늘 봐준다), 그 가운데 제자리에 남은 요소는 이만큼까지 */
const APART = 0.1;
const STAYED = 0.01;
/** 형상을 견준 요소가 이만큼은 있어야 한 동의 이동으로 묶는다(몇 개뿐이면 요소마다 적는 것이 또렷하다) */
const LEAST = 5;
/** 두 형상이 맞는지 차례로 넓혀 보는 거리(m). 맞은 거리의 1.5배까지 같은 자리로 본다(0.1 mm로 적은 파일은 요소에 따라 0.1 mm를 조금 넘게 어긋난다) */
const LEVELS = [NEAR / 2, NEAR, 2.5e-4, 5e-4, 1e-3, LOOSE];
/** 꼭짓점이 모두 맞는 두 형상의 넓이·부피가 점의 반올림으로 달라졌다고 보는 끝(0.85 mm 판이 0.9 mm가 된 것은 반올림이 아니다) */
const ROUNDED = 0.01;
/** 원점에서 이보다 먼 모형은 기준점을 모형 가운데로 적는다(m) */
const FAR = 1e4;

/** 견준다. stopped()가 참이 되면 null */
export async function compareModels(now: Side, old: Side, length: (metres: number) => string, progress: (f: number) => void, stopped: () => boolean): Promise<Comparison | null> {
  const [a, b] = [unique(now.guids), unique(old.guids)];
  const pairs: [number, number][] = [];
  const added: number[] = [];
  const removed: number[] = [];
  now.guids.forEach((g, i) => {
    const j = b.at.get(g);
    if (!a.at.has(g)) return;
    if (j !== undefined) pairs.push([i, j]);
    else if (!b.twice.has(g)) added.push(i);
  });
  old.guids.forEach((g, i) => b.at.has(g) && !a.at.has(g) && !a.twice.has(g) && removed.push(i));

  const total = pairs.length + added.length + removed.length || 1;
  let done = 0;
  const step = async <T>(list: readonly T[], work: (part: readonly T[]) => Promise<void>, again = false): Promise<void> => {
    for (let i = 0; i < list.length && !stopped(); i += CHUNK) {
      const part = list.slice(i, i + CHUNK);
      await work(part);
      if (!again) progress((done += part.length) / total);
    }
  };
  const digests = (s: Side, at: readonly number[]): Promise<ElementDigest[]> => s.query({ q: 'digest', ids: Uint32Array.from(at, (i) => s.ids[i]!) });
  const row = (state: Row['state'], s: Side, i: number, d: ElementDigest, diffs: Diff[] = []): Row => ({
    state,
    id: state === 'removed' ? 0 : s.ids[i]!,
    guid: s.guids[i]!,
    cls: d.cls,
    name: d.name,
    storey: d.storey?.[1] ?? '',
    diffs,
    ...(s.groups?.has(s.ids[i]!) ? { group: true as const } : {}),
    ...(state === 'removed' ? { was: s.ids[i]! } : {}),
  });

  const samples = async (s: Side, at: readonly number[]): Promise<(Shape | null)[]> => {
    const made: ShapeSamples = await s.query({ q: 'shapes', ids: Uint32Array.from(at, (i) => s.ids[i]!) });
    return at.map((_, j) => cut(made, j));
  };

  /** 바뀐 짝: 자리·형상의 차이는 그대로 본 것(plain)과 함께 옮겨 간 이동을 뺀 것(rest) 둘 다 쥐었다가 다 세고 나서 고른다 */
  type Kept = { at: number; row: Row; plain: Diff[]; rest: Diff[] };
  /** 이동을 따른 요소·제자리에 남은 요소·견준 요소. 형상이 없는 것(층·건물·조립품)은 옮겨졌을 때만 따른 것으로 센다 */
  type Count = { along: number; stayed: number; of: number; bare: number; bareAlong: number; bareStayed: number };
  /** 두 판에 다 형상이 있는 짝(지금 모형의 차례) */
  const solid = new Set<number>();
  /** 짝들을 견준다. stood는 제자리에 남은 것을 적는 줄, again은 동 하나만 다시 볼 때(진행 막대를 움직이지 않는다) */
  const examine = async (list: readonly [number, number][], motion: Motion | null, stood: Diff, again = false): Promise<{ kept: Kept[]; count: Count }> => {
    const kept: Kept[] = [];
    const count: Count = { along: 0, stayed: 0, of: 0, bare: 0, bareAlong: 0, bareStayed: 0 };
    await step(list, async (part) => {
      const [x, y] = await Promise.all([digests(now, part.map((p) => p[0])), digests(old, part.map((p) => p[1]))]);
      const diffs = part.map((_, k) => diffValues(y[k]!, x[k]!));
      const plain: Diff[][] = part.map(() => []);
      const rest: Diff[][] = part.map(() => []);
      /** 형상을 만들어 봐야 하는 짝 */
      const look: number[] = [];
      const settle = (k: number, base: Diff[], less: Diff[] | null): void => {
        const [p, q] = [y[k]!, x[k]!];
        plain[k] = base;
        if (!motion || !less) return;
        const shifted = less.some((d) => d.kind === 'place');
        const still = !moved(p.at, q.at, length).length;
        const shapeOnly = less.filter((d) => d.kind !== 'place');
        if (!p.shape || !q.shape) {
          // 형상이 없는 것이 그 자리에 있는 것은 뜻이 없다(형상의 점만 옮겨 적은 파일)
          if (p.at && q.at) count[still ? 'bareStayed' : shifted ? 'bare' : 'bareAlong']++;
          rest[k] = still ? shapeOnly : less;
          return;
        }
        // 점을 옮겨 적은 파일에서 모양까지 바뀐 요소는 어디로 갔는지 알 수 없다(그대로인 배치는 자리를 말해 주지 않는다)
        if (motion.points && still && shapeOnly.length) return void (rest[k] = shapeOnly);
        const stay = shifted && !motion.still && !(motion.points ? base.length : base.some((d) => d.kind === 'place'));
        count.of++;
        if (!shifted) count.along++;
        else if (stay) count.stayed++;
        rest[k] = stay ? [stood, ...base] : less;
      };
      part.forEach((_, k) => {
        const [p, q] = [y[k]!, x[k]!];
        if (p.shape && q.shape) solid.add(part[k]![0]);
        const plan = (at: At, n = NEAR, t = TURN): Diff[] => moved(at, q.at, length, n, t);
        const gone: Diff[] = !p.shape === !q.shape ? [] : [{ kind: 'shape', word: q.shape ? '형상이 생김' : '형상이 없어짐', before: null, after: '' }];
        if (p.shape && q.shape && (p.shape !== q.shape || p.shape === '?')) look.push(k);
        else settle(k, [...plan(p.at), ...gone], motion && [...plan(p.at && carryPlace(motion, p.at), motion.near, motion.turn), ...gone]);
      });
      for (let i = 0; i < look.length && !stopped(); i += SHAPES) {
        const few = look.slice(i, i + SHAPES);
        const [m, n] = await Promise.all([samples(now, few.map((k) => part[k]![0])), samples(old, few.map((k) => part[k]![1]))]);
        few.forEach((k, j) => settle(k, diffShapes(n[j]!, m[j]!, y[k]!.at, x[k]!.at, length), motion && diffShapes(n[j]!, m[j]!, y[k]!.at, x[k]!.at, length, motion)));
        if (!again) progress((done + (part.length * i) / look.length) / total);
      }
      for (const [k, [i, j]] of part.entries()) {
        const [a, b] = [old.grids?.get(old.ids[j]!), now.grids?.get(now.ids[i]!)];
        if (a || b) {
          const [p, q] = [y[k]!.at, x[k]!.at];
          // 격자가 통째로 옮겨졌으면 축은 격자 안에서 견준다(자리 한 줄로 알렸다)
          const own = (d: readonly Diff[]): Motion | null => (p && q && d.some((e) => e.kind === 'place') ? between(p, q) : null);
          const axes = (m: Motion | null): Diff[] => diffAxes(a ?? [], b ?? [], (v) => (m ? carryPoint(m, ...v) : v), length, motion?.near ?? NEAR);
          const base = axes(own(plain[k]!));
          plain[k]!.push(...base);
          const less = motion ? axes(own(rest[k]!) ?? motion) : [];
          rest[k]!.push(...(less.length && !base.length ? [stood] : less));
        }
        const [g, h] = [old.groups?.get(old.ids[j]!), now.groups?.get(now.ids[i]!)];
        if (g && h) diffs[k]!.push(...(await diffMembers(g, h)));
        if (diffs[k]!.length || plain[k]!.length || rest[k]!.length) kept.push({ at: i, row: row('changed', now, i, x[k]!, diffs[k]!), plain: plain[k]!, rest: rest[k]! });
      }
    }, again);
    return { kept, count };
  };
  const motion = await findMotion(pairs);
  const { kept, count } = await examine(pairs, motion, STOOD);
  const whole = motion && follows(count) ? together(motion, count) : undefined;
  let found: [at: number, Row][] = kept.map(({ at, row: r, plain, rest }): [number, Row] => [at, { ...r, diffs: [...r.diffs, ...(whole ? rest : plain)] }]);
  const parts = await findParts();
  const changed = found.filter(([, r]) => r.diffs.length);
  await step(added, async (part) => {
    const d = await digests(now, part);
    part.forEach((i, k) => changed.push([i, row('added', now, i, d[k]!)]));
  });
  const gone: Row[] = [];
  await step(removed, async (part) => {
    const d = await digests(old, part);
    part.forEach((i, k) => {
      const own = parts.find((p) => p.guid === old.blocks?.[i]?.guid);
      gone.push({ ...row('removed', old, i, d[k]!), ...(own ? { part: own } : {}) });
    });
  });
  await sayVolumes(changed);
  if (stopped()) return null;
  // 지문의 기억을 버린다
  await now.query({ q: 'digest', ids: new Uint32Array(0) });
  const rows = changed.sort((p, q) => p[0] - q[0]).map((c) => c[1]);
  return {
    rows: [...rows, ...gone],
    matched: pairs.length,
    same: pairs.length - rows.filter((r) => r.state === 'changed').length,
    unpaired: { now: now.guids.length - pairs.length - added.length, old: old.guids.length - pairs.length - removed.length },
    strangers: pairs.filter(([i]) => !now.groups?.has(now.ids[i]!)).length < FEW * Math.min(...[now, old].map((s) => s.guids.length - (s.groups?.size ?? 0))),
    ...(whole ? { whole } : {}),
    ...(parts.length ? { parts } : {}),
  };

  /**
   * 모형 전체(거의 모든 요소)가 그 이동을 따랐는지: 따르지 않은 것이 하나이거나 10% 안이고, 제자리에 남은 것이 1% 안이고, 따른 것이 둘(층·건물까지 세어) 이상.
   * 한 동이나 몇 층만 옮기면 나머지가 제자리에 남으므로 전체 이동이 아니다. 요소 하나만 옮긴 것도 아니다
   */
  function follows(c: Count): boolean {
    const [along, of, stayed] = c.of ? [c.along, c.of, c.stayed] : [c.bareAlong, c.bare + c.bareAlong + c.bareStayed, c.bareStayed];
    return c.along + c.bareAlong >= 2 && of - along <= Math.max(1, APART * of) && stayed <= STAYED * of;
  }
  function together(m: Motion, c: Count): Whole {
    return { motion: m, together: c.along || c.bareAlong, of: c.of || c.bare + c.bareAlong + c.bareStayed };
  }

  /**
   * 저마다 옮겨진 동(42차): 두 판에서 같은 동(또는 현장)에 든 요소의 거의 모두가 자리나 형상이 달라졌다고 나온 동만, 그 동의 짝으로 이동을 다시 찾아 뺀다.
   * 모형 전체가 옮겨졌고 한 동만 다르게 옮겨졌으면 그 동만 따로 적는다. 동이 하나뿐이고 현장 부재도 없으면 전체 이동과 같은 말이라 보지 않는다
   */
  async function findParts(): Promise<Part[]> {
    const own = new Map<string, { block: Block; list: [number, number][] }>();
    for (const pair of pairs) {
      const block = now.blocks?.[pair[0]];
      if (!block?.guid || block.guid !== old.blocks?.[pair[1]]?.guid) continue;
      const one = own.get(block.guid) ?? { block, list: [] };
      own.set(block.guid, one);
      one.list.push(pair);
    }
    const off = new Set(found.filter(([, r]) => r.diffs.some((d) => d.kind === 'place' || d.kind === 'shape')).map(([at]) => at));
    const out: Part[] = [];
    if ([...own.values()].filter((o) => o.list.some(([i]) => solid.has(i))).length < 2) return out;
    for (const { block, list } of own.values()) {
      const shaped = list.filter(([i]) => solid.has(i));
      if (stopped() || shaped.length < LEAST || shaped.filter(([i]) => off.has(i)).length < (1 - APART) * shaped.length) continue;
      const m = await findMotion(list);
      if (!m) continue;
      const again = await examine(list, m, block.cls === 'IfcSite' ? STOOD_SITE : STOOD_BLOCK, true);
      if (!follows(again.count)) continue;
      const part: Part = { ...block, ...together(m, again.count) };
      out.push(part);
      swap(list, again.kept, { part });
      for (const [i] of list) off.delete(i);
    }
    // 좌표를 적은 자릿수가 다른 파일이면 어느 동에도 들지 않은 것과 요소가 몇 개뿐인 동도 그만큼은 같은 자리로 본다
    const [near, turn] = [Math.max(NEAR, ...out.map((p) => p.motion.near)), Math.max(TURN, ...out.map((p) => p.motion.turn))];
    if (!whole && near > NEAR) {
      const left = pairs.filter(([i]) => off.has(i));
      swap(left, (await examine(left, { r: [1, 0, 0, 0, 1, 0, 0, 0, 1], from: [0, 0, 0], to: [0, 0, 0], near, turn, still: true, points: false }, STOOD, true)).kept);
    }
    return out;
  }
  /** 다시 견준 짝의 줄로 바꾼다 */
  function swap(list: readonly [number, number][], again: readonly Kept[], more: Partial<Row> = {}): void {
    const mine = new Set(list.map(([i]) => i));
    found = [...found.filter(([at]) => !mine.has(at)), ...again.map(({ at, row: r, rest }): [number, Row] => [at, { ...r, ...more, diffs: [...r.diffs, ...rest] }])];
  }

  /** 짝의 일부로 함께 옮겨 간 이동을 찾는다(없으면 null — 전과 같은 길로 견준다) */
  async function findMotion(list: readonly [number, number][]): Promise<Motion | null> {
    const some = spread(list, LOOK);
    if (!some.length) return null;
    const [x, y] = await Promise.all([digests(now, some.map((p) => p[0])), digests(old, some.map((p) => p[1]))]);
    const seen: Seen[] = [];
    const odd: number[] = [];
    let stay = 0;
    const solid = some.filter((_, k) => y[k]!.shape && x[k]!.shape).length;
    some.forEach((_, k) => {
      const [p, q] = [y[k]!, x[k]!];
      if (p.shape && q.shape && (p.shape !== q.shape || p.shape === '?')) return void odd.push(k);
      if (!p.at || !q.at) return;
      const still = !moved(p.at, q.at, length).length;
      if (still && p.shape) stay++;
      // 형상이 없는 층·건물은 옮겨졌을 때만 증거다(형상의 점만 옮겨 적은 파일에서는 배치가 모두 그대로다)
      if (!still || p.shape || !solid) seen.push({ p: p.at.slice(9) as P3, q: q.at.slice(9) as P3, at: [p.at, q.at] });
    });
    // 제자리에 있는 것이 이만큼이면 더 볼 것 없다
    if (stay > Math.max(1, APART * solid)) return null;
    const shapes: [old: Shape, now: Shape][] = [];
    const few = spread(odd, LOOK_SHAPES);
    for (let i = 0; i < few.length && !stopped(); i += SHAPES) {
      const part = few.slice(i, i + SHAPES);
      const [m, n] = await Promise.all([samples(now, part.map((k) => some[k]![0])), samples(old, part.map((k) => some[k]![1]))]);
      part.forEach((_, j) => n[j] && m[j] && near(n[j]!.area, m[j]!.area, 0.05) && shapes.push([n[j]!, m[j]!]));
    }
    const middle = (s: Shape): P3 => [0, 1, 2].map((k) => s.origin[k]! + s.mid[k]!) as P3;
    seen.push(...shapes.map(([p, q]) => ({ p: middle(p), q: middle(q) })));
    const found = commonMotion(seen);
    if (found ? !found.points : shapes.length * 2 < seen.length) return found;
    // 형상의 점으로 찾은 이동은 꼭짓점까지 맞아야 한다(크기가 똑같이 바뀐 요소들도 가운데는 함께 옮겨 간다). 반올림한 파일이면 맞는 거리까지 넓혀 본다
    const m = found ?? { r: [1, 0, 0, 0, 1, 0, 0, 0, 1], from: [0, 0, 0], to: [0, 0, 0], near: NEAR, turn: TURN, still: true, points: true };
    const need = shapes.map(([p, q]) => LEVELS.find((e) => fits(p.points, q.points, relative(m, p, q), e)) ?? Infinity).sort((p, q) => p - q);
    const level = need[Math.floor(0.6 * (need.length - 1))] ?? Infinity;
    if (level === Infinity || (!found && 1.5 * level <= NEAR)) return null;
    return { ...m, near: Math.min(LOOSE, Math.max(m.near, 1.5 * level)) };
  }

  /** 부피 줄은 형상에서 셈한 수량과 같은 답으로 적는다(53차 — 전에는 겹친 입체를 두 번 세고 열린 면에서도 부피를 적었다). 한쪽이라도 정할 수 없으면 줄을 뺀다 */
  async function sayVolumes(list: readonly [at: number, Row][]): Promise<void> {
    const before = new Map(pairs);
    const ask = async (s: Side, at: readonly number[]): Promise<ShapeQuantity[] | null> => {
      for (;;) {
        const v = await s.query<ShapeQuantity[] | Measuring>({ q: 'measure', ids: Uint32Array.from(at, (i) => s.ids[i]!) });
        if (stopped()) return null;
        if (!('measured' in v)) return v;
      }
    };
    const told = list.filter(([, r]) => r.diffs.some(isVolume));
    for (let i = 0; i < told.length; i += SHAPES) {
      const few = told.slice(i, i + SHAPES);
      const [m, n] = await Promise.all([ask(now, few.map(([at]) => at)), ask(old, few.map(([at]) => before.get(at)!))]);
      if (!m || !n) return;
      few.forEach(([, r], j) => {
        const [p, q] = [n[j]!, m[j]!].map((x) => x.values.find((v) => v.key === 'volume')!);
        // 구멍 같은 빈 곳은 재료의 수량이 아니어서 셈하지 않는다 — 본 형상의 부피 그대로
        if (p!.reason === NO_MATERIAL || q!.reason === NO_MATERIAL) return;
        const k = r.diffs.findIndex(isVolume);
        const said = p!.si !== undefined && q!.si !== undefined && p!.si !== q!.si;
        const other = r.diffs.some((d, x) => x !== k && d.kind === 'shape');
        r.diffs.splice(k, 1, ...(said ? [{ ...r.diffs[k]!, before: cube(p!.si!), after: cube(q!.si!) }] : other ? [] : [ALTERED]));
      });
    }
  }

  /** 존·시스템·그룹의 구성원: 더해지고 빠진 것(적힌 차례는 보지 않는다) */
  async function diffMembers(g: { ids: readonly ExpressId[]; guids: readonly string[] }, h: { ids: readonly ExpressId[]; guids: readonly string[] }): Promise<Diff[]> {
    const only = (p: typeof g, q: typeof g): ExpressId[] => {
      const has = new Set(['', ...q.guids]);
      return p.ids.filter((_, i) => !has.has(p.guids[i]!));
    };
    const names = async (s: Side, ids: ExpressId[]): Promise<string> => {
      const d = await s.query<ElementDigest[]>({ q: 'digest', ids: Uint32Array.from(ids) });
      return d.map((x) => x.name || x.cls).join(', ');
    };
    const [out, into] = [only(g, h), only(h, g)];
    return [
      ...(out.length ? [{ kind: 'members' as const, word: '빠진 구성원', before: null, after: await names(old, out) }] : []),
      ...(into.length ? [{ kind: 'members' as const, word: '더해진 구성원', before: null, after: await names(now, into) }] : []),
    ];
  }
}

/** 모형 전체의 이동을 바뀐 칸 꼴로: 돌지 않았으면 옮긴 만큼, 돌았으면 각과 기준점(원점 — 거기서 먼 모형이면 가운데의 1 m 단위 점)이 간 곳 */
export function wholeDiffs(m: Motion, length: (metres: number) => string): Diff[] {
  const point = (p: readonly number[]): string => p.map((v, k) => `${'XYZ'[k]} ${length(Math.abs(v) < NEAR / 2 ? 0 : v)}`).join(' · ');
  if (twist(m.r, [1, 0, 0, 0, 1, 0, 0, 0, 1]) <= m.turn) return [{ kind: 'place', word: '이동', before: null, after: point(m.to.map((v, k) => v - m.from[k]!)) }];
  const { deg, upright } = angleOf(m.r);
  const at: P3 = Math.hypot(...m.from) < FAR ? [0, 0, 0] : (m.from.map(Math.round) as P3);
  return [
    { kind: 'place', word: upright ? '회전(위에서 볼 때 반시계 방향)' : '회전(기울임 포함)', before: null, after: `${Number(deg.toFixed(3))}°` },
    { kind: 'place', word: '기준점', before: point(at), after: point(carryPoint(m, ...at)) },
  ];
}

/** 모형 전체가 옮겨졌는데 이 요소만 앞 판의 자리에 있다 */
const STOOD: Diff = { kind: 'place', word: '제자리에 남음(전체와 함께 옮겨지지 않음)', before: null, after: '' };
/** 그 동(현장 부재)이 옮겨졌는데 이 요소만 앞 판의 자리에 있다(42차) */
const STOOD_BLOCK: Diff = { ...STOOD, word: '제자리에 남음(동과 함께 옮겨지지 않음)' };
const STOOD_SITE: Diff = { ...STOOD, word: '제자리에 남음(다른 현장 부재와 함께 옮겨지지 않음)' };

/** GlobalId → 차례(겹치거나 빈 것은 뺀다)와 겹친 것 */
function unique(guids: readonly string[]): { at: Map<string, number>; twice: Set<string> } {
  const at = new Map<string, number>();
  const twice = new Set<string>(['']);
  guids.forEach((g, i) => (at.has(g) ? twice.add(g) : at.set(g, i)));
  for (const g of twice) at.delete(g);
  return { at, twice };
}

// ───────────────────────── 값 ─────────────────────────

/** 한쪽이 다른 쪽을 반올림한 값인지(소수점 아래가 있고 유효 숫자 4자리 이상인 쪽만 반올림한 값으로 본다 — 「12」를 「12.3」의 반올림으로 보지 않는다) */
function rounded(short: number, long: number): boolean {
  const m = /^-?(\d+)\.(\d+)$/.exec(String(short));
  return !!m && (m[1]! + m[2]!).replace(/^0+/, '').length >= 4 && Math.abs(long - short) <= 0.5 * 10 ** -m[2]!.length * (1 + 1e-9);
}

const close = (a: number, b: number): boolean => Math.abs(a - b) <= 1e-7 * Math.max(Math.abs(a), Math.abs(b));

export function sameNumber(a: number, b: number): boolean {
  if (Object.is(a, b) || a === b) return true;
  if (Number.isInteger(a) && Number.isInteger(b)) return false;
  return close(a, b) || rounded(a, b) || rounded(b, a);
}

/** 두 값이 같은지. JSON을 지나며 빈 끝(NaN)은 null이 된다 */
export function sameValue(p: DigestValue, q: DigestValue): boolean {
  const [a, b] = [p[4], q[4]];
  if (!a || !b) return p[3] === q[3];
  const every = (x: readonly (number | null)[], y: readonly (number | null)[], same: (m: number, n: number) => boolean): boolean => x.length === y.length && x.every((v, i) => (v === null || y[i] === null ? v === y[i] : same(v, y[i]!)));
  if (p[5] === q[5]) return every(a, b, sameNumber);
  return !!p[6] && !!q[6] && every(p[6], q[6], (m, n) => m === n || close(m, n));
}

function diffValues(old: ElementDigest, now: ElementDigest): Diff[] {
  const out: Diff[] = [];
  if (old.name !== now.name) out.push({ kind: 'name', word: '이름', before: old.name, after: now.name });
  if (old.cls !== now.cls) out.push({ kind: 'type', word: '클래스', before: old.cls, after: now.cls });
  if (old.type !== now.type) out.push({ kind: 'type', word: '형식', before: old.type, after: now.type });
  // 층은 GlobalId나 이름 가운데 하나가 같으면 같은 층이다(이름을 바꾼 층은 그 층의 줄에 나온다)
  const [p, q] = [old.storey, now.storey];
  if (!p !== !q || (p && q && p[0] !== q[0] && p[1] !== q[1])) out.push({ kind: 'storey', word: '층', before: p?.[1] || p?.[0] || '', after: q?.[1] || q?.[0] || '' });
  if (old.values === now.values) return out;

  const [a, b] = [grouped(old.values), grouped(now.values)];
  for (const key of new Set([...a.keys(), ...b.keys()])) {
    const [x, y] = [a.get(key) ?? [], b.get(key) ?? []];
    const [kind, set, name] = (x[0] ?? y[0])!;
    const whole = kind === 'material' || kind === 'classification';
    if (x.length === y.length && x.every((v, i) => (!whole || v[2] === y[i]![2]) && sameValue(v, y[i]!))) continue;
    if (whole) {
      const said = (list: readonly DigestValue[]): string => list.map((v) => (kind === 'material' && v[2] !== 'Name' ? [v[2], v[3]].filter(Boolean).join(' ') : v[3])).join(', ');
      out.push({ kind: 'values', word: kind === 'material' ? '재질' : '분류', before: said(x), after: said(y) });
    } else {
      let [before, after] = [x, y].map((list) => list.map((v) => v[3]).join(', ')) as [string, string];
      // 줄여 적은 글이 같으면(1000000.1과 1000000.4) 수를 그대로 적는다
      if (before === after) [before, after] = [x, y].map((list) => list.map((v) => (v[4] ? [v[4].join(', '), v[5]].filter(Boolean).join(' ') : v[3])).join(', ')) as [string, string];
      // 값이 빈 속성과 없는 속성은 같다
      if (before || after) out.push({ kind: kind === 'qto' ? 'quantity' : 'values', name: set ? `${set}.${name}` : name, before, after });
    }
  }
  return out;
}

/** 견줄 단위로 묶는다: 속성은 「세트.속성」마다, 재질은 통째로(층의 차례가 뜻이 있다), 분류는 체계마다 */
function grouped(values: string): Map<string, DigestValue[]> {
  const out = new Map<string, DigestValue[]>();
  for (const v of JSON.parse(values) as DigestValue[]) {
    const key = v[0] === 'material' ? '' : v[0] === 'classification' ? `c ${v[1]}` : `${v[0]} ${v[1]}\n${v[2]}`.toLowerCase();
    const list = out.get(key);
    if (list) list.push(v);
    else out.set(key, [v]);
  }
  return out;
}

// ───────────────────────── 자리와 형상 ─────────────────────────

type At = readonly number[] | null;

const far = (a: readonly number[], b: readonly number[], from = 0): number => Math.hypot(a[from]! - b[from]!, a[from + 1]! - b[from + 1]!, a[from + 2]! - b[from + 2]!);

/** 배치의 차이: 원점이 옮겨 간 거리와 돌아간 각 */
function moved(old: At, now: At, length: (m: number) => string, close = NEAR, turn = TURN): Diff[] {
  if (!old || !now) return [];
  const out: Diff[] = [];
  const d = far(old, now, 9);
  if (d > close) out.push({ kind: 'place', word: '이동', before: null, after: length(d) });
  if (Math.max(far(old, now), far(old, now, 3), far(old, now, 6)) > turn) {
    let trace = 0;
    for (let i = 0; i < 9; i++) trace += old[i]! * now[i]!;
    out.push({ kind: 'place', word: '회전', before: null, after: `${Number((Math.acos(Math.max(-1, Math.min(1, (trace - 1) / 2))) * (180 / Math.PI)).toFixed(3))}°` });
  }
  return out;
}

interface Shape extends ShapeSample {
  points: ArrayLike<number> & { readonly length: number };
}

/** 앞 판의 배치 p가 지금 배치 q로 간 이동 */
const between = (p: readonly number[], q: readonly number[]): Motion => ({
  r: [0, 1, 2].flatMap((k) => [0, 1, 2].map((i) => p[k]! * q[i]! + p[k + 3]! * q[i + 3]! + p[k + 6]! * q[i + 6]!)),
  from: p.slice(9) as P3,
  to: q.slice(9) as P3,
  near: NEAR,
  turn: TURN,
  still: false,
  points: false,
});

/** 옮긴 형상(원점도 함께 옮기고, 원점에서 본 점은 돌리기만 한다) */
function carried(m: Motion, s: Shape): Shape {
  if (m.still) return s;
  const points = new Float64Array(s.points.length);
  const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (let i = 0; i < points.length; i += 3) {
    const p = spin(m.r, s.points[i]!, s.points[i + 1]!, s.points[i + 2]!);
    points.set(p, i);
    p.forEach((v, k) => ((box[k] = Math.min(box[k]!, v)), (box[k + 3] = Math.max(box[k + 3]!, v))));
  }
  return { ...s, points, box, origin: carryPoint(m, ...s.origin) };
}

/** 앞 판 형상의 점(그 원점에서 본)을 옮겨 지금 형상의 원점에서 본 점으로 */
function relative(m: Motion, p: Shape, q: Shape): (x: number, y: number, z: number) => P3 {
  const o = carryPoint(m, ...p.origin);
  return (x, y, z) => {
    const v = spin(m.r, x, y, z);
    return [v[0] + o[0] - q.origin[0], v[1] + o[1] - q.origin[1], v[2] + o[2] - q.origin[2]];
  };
}

const cut = (s: ShapeSamples, i: number): Shape | null => {
  const m = s.shapes[i];
  return m ? { ...m, points: s.points.subarray(m.from, m.to) } : null;
};

const cube = (v: number): string => `${Number(v.toPrecision(6))} m³`;
const ALTERED: Diff = { kind: 'shape', word: '모양이 다름', before: null, after: '' };
const isVolume = (d: Diff): boolean => d.kind === 'shape' && d.word === '부피';

/** 정의가 다른 두 형상(모형 좌표)의 차이. m을 주면 앞 판을 그만큼 옮긴 뒤의 차이 */
function diffShapes(was: Shape | null, now: Shape | null, wasAt: At, atNow: At, length: (m: number) => string, m?: Motion): Diff[] {
  const old = m && was ? carried(m, was) : was;
  const atOld = m && wasAt ? carryPlace(m, wasAt) : wasAt;
  const [close, turning] = [m?.near ?? NEAR, m?.turn ?? TURN];
  if (!old || !now) return [...moved(atOld, atNow, length, close, turning), { kind: 'shape', word: '정의가 다름(형상을 다 만들지 못해 견주지 못함)', before: null, after: '' }];
  // 원점의 차이만큼 옮겨 견준다
  const d = [0, 1, 2].map((k) => old.origin[k]! - now.origin[k]!) as [number, number, number];
  // 점을 반올림해 적은 파일은 넓이와 부피도 그만큼(모서리 길이 × 거리, 넓이 × 거리) 다르다. 자릿수가 다른 파일로 보이지 않으면 1%까지만
  const slack = (bound: number, of: number): number => Math.min(close * bound, close > NEAR ? Infinity : ROUNDED * of);
  const [rim, area] = [Math.max(old.rim, now.rim), Math.max(old.area, now.area)];
  const alike = near(old.area, now.area, 1e-5, slack(rim, area)) && near(old.volume, now.volume, 1e-5, slack(area, Math.max(Math.abs(old.volume), Math.abs(now.volume))));
  if (alike && fits(old.points, now.points, (x, y, z) => [x + d[0], y + d[1], z + d[2]], close)) return [];
  if (alike) {
    // 배치의 차이만큼 옮기고 돌리면 맞는지(먼저 본다 — 반 바퀴 돌린 상자는 옮기기만 해도 맞아 회전이 빠진다), 상자의 모서리만큼 옮기면 맞는지(원점은 그대로 두고 점을 옮겨 적은 파일)
    const turn = moved(atOld, atNow, length, close, turning);
    if (turn.length && fits(old.points, now.points, carry(atOld!, atNow!, old.origin, now.origin), close)) return turn;
    const t = [0, 1, 2].map((k) => now.box[k]! - old.box[k]!) as [number, number, number];
    if (fits(old.points, now.points, (x, y, z) => [x + t[0], y + t[1], z + t[2]], close)) return [{ kind: 'place', word: '이동', before: null, after: length(Math.hypot(t[0] - d[0], t[1] - d[1], t[2] - d[2])) }];
  }
  const size = (s: Shape): string => [0, 1, 2].map((k) => length(s.box[k + 3]! - s.box[k]!)).join(' × ');
  const out: Diff[] = [...moved(atOld, atNow, length, close, turning)];
  // 통째로 돌린 파일이면 두 상자가 덜 비스듬한 쪽(상자가 작은 쪽)의 축으로 크기를 적는다
  const bulk = (s: Shape): number => [0, 1, 2].reduce((v, k) => v * (s.box[k + 3]! - s.box[k]!), 1);
  const back = m && was ? carried(undo(m), now) : null;
  const [p, q] = back && bulk(was!) + bulk(back) < bulk(old) + bulk(now) ? [size(was!), size(back)] : [size(old), size(now)];
  if (p !== q) out.push({ kind: 'shape', word: '크기', before: p, after: q });
  if (old.volume && now.volume && !near(old.volume, now.volume, 1e-5)) out.push({ kind: 'shape', word: '부피', before: cube(old.volume), after: cube(now.volume) });
  if (!out.some((x) => x.kind === 'shape')) out.push(ALTERED);
  return out;
}

const near = (a: number, b: number, rel: number, more = 0): boolean => Math.abs(a - b) <= rel * Math.max(Math.abs(a), Math.abs(b)) + 1e-9 + more;

/** 앞 판의 배치에 놓인 점을 지금 배치로 옮기는 셈 */
function carry(from: readonly number[], to: readonly number[], a: readonly number[], b: readonly number[]): (x: number, y: number, z: number) => [number, number, number] {
  return (x, y, z) => {
    const p = [x + a[0]! - from[9]!, y + a[1]! - from[10]!, z + a[2]! - from[11]!];
    const l = [0, 3, 6].map((k) => p[0]! * from[k]! + p[1]! * from[k + 1]! + p[2]! * from[k + 2]!);
    return [0, 1, 2].map((k) => l[0]! * to[k]! + l[1]! * to[k + 3]! + l[2]! * to[k + 6]! + to[k + 9]! - b[k]!) as [number, number, number];
  };
}

/** 두 꼭짓점 모음이 서로 맞는지(옮긴 앞 판의 점마다 지금의 점이, 지금의 점마다 앞 판의 점이 가까이 있는지) */
function fits(old: ArrayLike<number>, now: ArrayLike<number>, move: (x: number, y: number, z: number) => [number, number, number], close: number): boolean {
  const a = new Float64Array(old.length);
  let most = 0;
  for (let i = 0; i < old.length; i += 3) {
    const p = move(old[i]!, old[i + 1]!, old[i + 2]!);
    a.set(p, i);
    most = Math.max(most, Math.abs(p[0]), Math.abs(p[1]), Math.abs(p[2]));
  }
  // 아주 큰 요소는 float32 그물의 끝자리만큼 더 봐준다
  const eps = close + most * 2 ** -21;
  return covers(a, now, eps) && covers(now, a, eps);
}

/** 한 칸에 두는 점 수(칸이 봐주는 거리보다 크지 않아 이만하면 넉넉하다 — 모형 전체가 0.1 mm보다 작은 잘못된 파일에서 느려지지 않게) */
const CELL = 24;

/** points의 점마다 축마다 eps 안에 grid의 점이 있는지(칸 크기 eps의 격자 — 이웃 칸까지 본다) */
function covers(grid: ArrayLike<number>, points: ArrayLike<number>, eps: number): boolean {
  const cells = new Map<string, number[]>();
  const cell = (v: number): number => Math.floor(v / eps);
  /** list에 (x, y, z)와 e 안에 있는 점이 있는지 */
  const has = (list: readonly number[], x: number, y: number, z: number, e: number): boolean => {
    for (let i = 0; i < list.length; i += 3) if (Math.abs(list[i]! - x) <= e && Math.abs(list[i + 1]! - y) <= e && Math.abs(list[i + 2]! - z) <= e) return true;
    return false;
  };
  for (let i = 0; i < grid.length; i += 3) {
    const [x, y, z] = [grid[i]!, grid[i + 1]!, grid[i + 2]!];
    const key = `${cell(x)},${cell(y)},${cell(z)}`;
    const list = cells.get(key);
    if (!list) cells.set(key, [x, y, z]);
    else if (list.length < CELL * 3 && !has(list, x, y, z, 0)) list.push(x, y, z);
  }
  const seen = new Set<string>();
  for (let i = 0; i < points.length; i += 3) {
    const [x, y, z] = [points[i]!, points[i + 1]!, points[i + 2]!];
    const key = `${x},${y},${z}`;
    if (seen.has(key)) continue;
    seen.add(key);
    let ok = false;
    for (let dx = -1; dx <= 1 && !ok; dx++)
      for (let dy = -1; dy <= 1 && !ok; dy++)
        for (let dz = -1; dz <= 1 && !ok; dz++) {
          const list = cells.get(`${cell(x) + dx},${cell(y) + dy},${cell(z) + dz}`);
          ok = !!list && has(list, x, y, z, eps);
        }
    if (!ok) return false;
  }
  return true;
}

// ───────────────────────── CSV ─────────────────────────

/** 한 묶음으로 옮겨진 것의 화면 이름(42차) */
export const BLOCKS: Record<Block['cls'], string> = { IfcBuilding: '동 전체', IfcSite: '현장 부재' };
export const STATES: Record<Row['state'], string> = { added: '더해진 것', removed: '빠진 것', changed: '바뀐 것' };

/** 목록 → CSV 글: 바뀐 것은 바뀐 칸마다 한 줄. text는 화면 글을 화면 언어로. 모형 전체의 이동(whole)과 동마다의 이동(parts)은 맨 앞에 */
export function comparisonCsv(rows: readonly Row[], text: (ko: string) => string, whole: readonly Diff[] = [], parts: readonly [Part, Diff[]][] = []): string {
  const words = new Map(CHANGES);
  const out: string[][] = [['상태', '클래스', '이름', 'GlobalId', '층', '갈래', '바뀐 칸', '앞 판', '지금 판'].map(text)];
  const line = (head: string[], d: Diff): string[] => [...head, text(words.get(d.kind)!), [d.word && text(d.word), d.name].filter(Boolean).join(' '), d.before ?? '', d.after];
  for (const d of whole) out.push(line([text('모형 전체'), '', '', '', ''], d));
  for (const [p, diffs] of parts) for (const d of diffs) out.push(line([text(BLOCKS[p.cls]), p.cls, p.name, p.guid, ''], d));
  for (const r of rows) {
    const head = [text(STATES[r.state]), r.cls, r.name, r.guid, r.storey];
    if (!r.diffs.length) out.push([...head, '', '', '', '']);
    for (const d of r.diffs) out.push(line(head, d));
  }
  return toCsv(out);
}

// ───────────────────────── 견줄 것 ─────────────────────────

/** 구조 자료의 마디마다 그것이 든 가장 가까운 동(IfcBuilding), 없으면 현장(IfcSite) */
function blocksOf({ tree: t, classes }: ModelIndexData): (node: number) => number {
  const code = (name: string): number => classes.find((c) => c.name === name)?.cls ?? -1;
  const [building, site] = [code('IfcBuilding'), code('IfcSite')];
  return (node) => {
    let n = node;
    while (n >= 0 && t.cls[n] !== building) n = t.parent[n]!;
    if (n >= 0) return n;
    for (n = node; n >= 0 && t.cls[n] !== site; ) n = t.parent[n]!;
    return n;
  };
}

/** 견줄 것: 공간 트리의 요소(개구부는 뚫린 요소의 형상으로 본다. 번호가 0인 마디는 「미배정」 묶음이다)와 존·시스템·그룹(41차) */
export async function sideOf(client: Pick<ModelClient, 'query' | 'guids'>, d: ModelIndexData): Promise<Side> {
  const lists = await client.query<GroupMembers[]>({ q: 'groups' });
  const ids = Uint32Array.from(new Set([...d.tree.ids.filter((id, i) => id && !(d.tree.flags[i]! & TREE_OPENING)), ...lists.map((g) => g.id)]));
  const members = Uint32Array.from(new Set(lists.flatMap((g) => Array.from(g.members))));
  const [guids, names] = await Promise.all([client.guids(ids), client.guids(members)]);
  const guid = new Map(Array.from(members, (id, i) => [id, names[i]!]));
  const { shift, tree } = d;
  const block = blocksOf(d);
  const at = new Map(Array.from(tree.ids, (id, n) => [id, block(n)]));
  const tops = [...new Set(at.values())].filter((n) => n >= 0);
  const named = await client.guids(Uint32Array.from(tops, (n) => tree.ids[n]!));
  const blocks = new Map(tops.map((n, i): [number, Block] => [n, { cls: d.classes.find((c) => c.cls === tree.cls[n])!.name as Block['cls'], guid: named[i]!, name: tree.names[n]! }]));
  return {
    ids,
    guids,
    query: (q) => client.query(q),
    grids: new Map(d.grids?.map((g) => [g.id, g.axes.map((a) => ({ tag: a.tag, points: a.points.map((v, i) => v + shift[i % 3]!) }))])),
    blocks: Array.from(ids, (id) => blocks.get(at.get(id) ?? -1)),
    groups: new Map(lists.map((g) => [g.id, { ids: Array.from(g.members), guids: Array.from(g.members, (id) => guid.get(id)!) }])),
  };
}
