/**
 * 간섭 결과를 몇 주에 걸쳐 이어 견주기(46차 — clashpast.ts): 저장한 CSV → 견줌 → 견준 결과의 CSV → 다시 견줌.
 * 파일과 요소와 짝의 거리를 무작위로 정해 답을 아는 결과(ClashResult)를 만들고, 갈래마다의 짝을 따로 셈한 것과 견준다. 같은 GlobalId를 지닌 세 판(설비_1 ~ 3)이 함께 겹치고 빠지고 바뀐다
 */
import { describe, expect, it } from 'vitest';
import { clashCsv, inTurns, type ClashResult, type ClashRow } from '../../src/app/clash';
import { finish } from '../../src/app/clashgeom';
import { comparePast, GROUPS, turnsCsv, type Diff, type Group, type Past } from '../../src/app/clashpast';
import { readPast } from '../../src/app/pasts';
import { termsOf } from '../../src/app/terms';
import { pairKey } from '../../src/app/clashseen';

const G = (n: number): string => String(n).padStart(22, '0');
const ko = (s: string): string => s;
const NONE = { at: () => undefined, keyOf: () => null };

interface Src {
  name: string;
  guids: string[];
}
/** 찾은 짝: [파일 차례, GlobalId] 둘과 떨어진 거리(mm — 음수면 겹쳤다) */
type Pair = [f: number, g: string, f2: number, g2: string, apart: number];

/** 짝의 거리를 아는 결과. 앞의 파일이 앞 쪽이고, 겹친 것은 깊은 것부터·떨어진 것은 가까운 것부터 */
function resultOf(files: Src[], pairs: Pair[], gap: number | null, least = 3): ClashResult {
  const start = files.map((_, i) => files.slice(0, i).reduce((n, f) => n + f.guids.length, 0));
  const at = (f: number, g: string): number => start[f]! + files[f]!.guids.indexOf(g);
  const row = ([f, g, f2, g2, s]: Pair): ClashRow => ({ a: at(f, g), b: at(f2, g2), depth: -s / 1000, at: [0, 0, 0], ...(gap ? { to: [0, 0, 0] as [number, number, number] } : {}), kind: gap ? 'gap' : 'cross', why: 0 });
  const found = pairs.filter(([, , , , s]) => (gap ? s > 0 && s < gap : -s >= least)).sort((x, y) => x[4] - y[4] || 0);
  const laps = gap ? pairs.filter((x) => x[4] < 0).flatMap((x) => [row(x).a, row(x).b]) : [];
  const rules = [{ classes: ['', ''] as const, gap: (gap ?? 0) / 1000 }];
  const total = files.reduce((n, f) => n + f.guids.length, 0);
  return {
    ask: { files: 'across', classes: ['', ''], least: least / 1000, ...(gap ? { gap: gap / 1000 } : {}) },
    files: files.map((f, k) => ({
      k,
      name: f.name,
      client: { byGuid: async (ask: string[]) => Uint32Array.from(ask, (g) => f.guids.indexOf(g) + 1), guids: async (ids: Uint32Array) => [...ids].map((id) => f.guids[id - 1]!) },
      tree: { nodeOf: (id: number) => id - 1, className: () => 'IfcWall', t: { names: f.guids.map((g) => `요소 ${Number(g)}`) } },
    })) as unknown as ClashResult['files'],
    file: Uint16Array.from(files.flatMap((f, i) => f.guids.map(() => i))),
    id: Uint32Array.from(files.flatMap((f) => f.guids.map((_, i) => i + 1))),
    kind: new Uint16Array(total),
    boxes: new Float64Array(total * 6),
    rules,
    rule: () => 0,
    count: found.length,
    row: (i) => row(found[i]!),
    elements: total,
    tested: 0,
    open: [],
    failed: [],
    rough: 0,
    over: 0,
    laps: Uint32Array.from(laps),
    slim: new Uint8Array(laps.length / 2),
    blind: [],
    unmade: 0,
    half: 0,
    cut: false,
    // 고치기 전 소스로도 돌려 본다
    ...({ side: new Uint8Array(total).fill(3) } as object),
  };
}
const guidOf = (r: ClashResult, e: number): string => (r.files[r.file[e]!]!.tree.t.names as unknown as string[])[r.id[e]! - 1]!.replace(/^요소 (\d+)$/, (_, n: string) => G(Number(n)));
async function compare(r: ClashResult, past: Past): Promise<Diff> {
  const guids = new Map<number, string>();
  for (let i = 0; i < r.count; i++) for (const e of [r.row(i).a, r.row(i).b]) guids.set(e, guidOf(r, e));
  return (await inTurns(comparePast(r, past, guids, new Set(), () => 'cross', () => false), () => undefined, () => false))!;
}
const read = (csv: string): Past => finish(readPast('앞.csv', new TextEncoder().encode(csv).buffer as ArrayBuffer)) as Past;
/** 갈래마다의 짝: 「파일:GlobalId」 둘을 차례 없이 */
const sideKey = (x: [string, string], y: [string, string]): string => [x, y].map(([f, g]) => `${f}:${Number(g)}`).sort().join(' ');
function groupsOf(r: ClashResult, d: Diff): Map<string, Group> {
  const out = new Map<string, Group>();
  for (const g of GROUPS)
    for (const i of d.groups[g]) {
      const ends = i < 0 ? d.past.rows[~i]!.sides.map((s): [string, string] => [s.file, s.guid]) : [r.row(i).a, r.row(i).b].map((e): [string, string] => [r.files[r.file[e]!]!.name, guidOf(r, e)]);
      out.set(sideKey(ends[0]!, ends[1]!), g);
    }
  return out;
}

/** 씨가 정해진 무작위(mulberry32) */
function dice(seed: number): (n: number) => number {
  let a = seed;
  return (n) => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * n);
  };
}

const MEP = ['설비_1.ifc', '설비_2.ifc', '설비_3.ifc'];
interface Known {
  mm: number;
  ends: [[string, string], [string, string]];
}

/** 한 모형의 네 주. 견준 짝의 수를 준다 */
async function weeks(seed: number, gap: boolean): Promise<{ n: number; bad: string[]; seen: Set<Group> }> {
  const roll = dice(seed);
  const pick = <T>(list: readonly T[]): T => list[roll(list.length)]!;
  const walls = [1, 2, 3, 4].map(G);
  const pipes = Array.from({ length: 6 }, (_, i) => G(20 + i));
  const apart = (): number => (roll(3) ? pick([5, 12, 24, 38, 45, 90]) : -pick([4, 7, 15, 40]));
  // 요소마다 판이 다르면 자리도 다르다. 첫 짝(벽 1 ↔ 관 20)은 늘 있어, 판이 바뀐 것과 두 판인 것을 가릴 근거가 된다
  const state = new Map<string, number>();
  const has = new Map<string, boolean>();
  let known = new Map<string, Known>();
  let terms: { files: string[]; limit: number } | null = null;
  let gone = new Set<string>();
  let csv = '';
  const out = { n: 0, bad: [] as string[], seen: new Set<Group>() };
  for (let week = 0; week < 4; week++) {
    const open = ['건축.ifc', ...MEP.filter(() => roll(5) > 1)].sort(() => roll(3) - 1);
    const files: Src[] = open.map((name) => ({ name, guids: name === '건축.ifc' ? walls.filter((_, i) => !i || roll(12) > 0) : pipes.filter((g, i) => !i || (has.get(`${name}${g}`) ?? has.set(`${name}${g}`, roll(6) > 0).get(`${name}${g}`)!)) }));
    for (const name of MEP) for (const g of pipes) if (!roll(10)) has.set(`${name}${g}`, !has.get(`${name}${g}`));
    const pairs: Pair[] = [];
    const add = (f: number, g: string, f2: number, g2: string): void => {
      const key = sideKey([files[f]!.name, g], [files[f2]!.name, g2]);
      const anchor = g === walls[0] && g2 === pipes[0];
      if (!state.has(key) || !roll(3)) state.set(key, roll(2) || anchor ? apart() : 200);
      if (anchor) state.set(key, gap ? 6 : -45);
      pairs.push([f, g, f2, g2, state.get(key)!]);
    };
    files.forEach((x, f) => files.forEach((y, f2) => {
      if (f >= f2) return;
      if (MEP.includes(x.name) && MEP.includes(y.name)) for (const g of x.guids.filter((q) => y.guids.includes(q)).slice(0, 3)) add(f, g, f2, g);
      else if (x.name === '건축.ifc') for (const g of x.guids) for (const g2 of y.guids) add(f, g, f2, g2);
      // 파일의 차례가 바뀌면 두 쪽도 바뀐다
      else for (const g of x.guids) for (const g2 of y.guids) {
        add(f2, g2, f, g);
        const p = pairs.pop()!;
        pairs.push([f, g, f2, g2, p[4]]);
      }
    }));
    const limit = gap ? pick([50, 50, 30]) : pick([3, 3, 10]);
    const r = resultOf(files, pairs, gap ? limit : null, gap ? 3 : limit);
    const within = (mm: number, by: number): boolean => (gap ? mm < by : mm >= by);
    const nameOf = (f: number): string => files[f]!.name;
    const found = new Map(pairs.filter(([, , , , s]) => (gap ? s > 0 && s < limit : -s >= limit)).map(([f, g, f2, g2, s]): [string, Known] => [sideKey([nameOf(f), g], [nameOf(f2), g2]), { mm: Math.abs(s), ends: [[nameOf(f), g], [nameOf(f2), g2]] }]));
    const lapped = new Set(gap ? pairs.filter((x) => x[4] < 0).map(([f, g, f2, g2]) => sideKey([nameOf(f), g], [nameOf(f2), g2])) : []);
    if (terms) {
      // 이름이 바뀐 파일: 앞에만 있는 이름과 지금만 있는 이름. 하나씩이 아니면 어느 것이 어느 것인지 정해지지 않으므로 이 모형은 여기까지
      const before = new Set([...terms.files, ...[...known.values()].flatMap((k) => k.ends.map(([f]) => f))]);
      const [left, came] = [[...before].filter((f) => !open.includes(f)), open.filter((f) => !before.has(f))];
      if (came.length && (came.length > 1 || left.length > 1)) return out;
      const now = (f: string): string => (came.length && f === left[0] ? came[0]! : f);
      const d = await compare(r, read(csv));
      const want = new Map<string, Group>();
      const next = new Map<string, Known>();
      const dropped = new Set<string>();
      for (const [key, k] of known) {
        const ends = k.ends.map(([f, g]): [string, string] => [now(f), g]) as Known['ends'];
        const at = sideKey(...ends);
        const hit = found.get(at);
        if (hit) {
          want.set(at, Math.abs(hit.mm - k.mm) >= 1 ? 'moved' : 'same');
          next.set(at, hit);
          continue;
        }
        const shut = ends.some(([f]) => !open.includes(f));
        const lacks = ends.some(([f, g]) => open.includes(f) && !files.find((x) => x.name === f)!.guids.includes(g));
        const g: Group = lacks ? 'removed' : shut ? 'closed' : lapped.has(at) ? 'lapped' : !within(k.mm, limit) ? 'unsure' : 'solved';
        want.set(key, g);
        if (g === 'removed' || g === 'solved') dropped.add(pairKey(ends[0][1], ends[1][1])!);
        else next.set(at, { ends, mm: g === 'lapped' ? 0 : k.mm });
      }
      for (const [key, k] of found) {
        if (want.has(key)) continue;
        const then = k.ends.every(([f]) => terms!.files.includes(f) || (came[0] === f && terms!.files.includes(left[0]!)));
        want.set(key, then && within(k.mm, terms.limit) ? 'new' : 'unsure');
        next.set(key, k);
      }
      const got = groupsOf(r, d);
      for (const key of new Set([...want.keys(), ...got.keys()])) {
        out.n++;
        if (want.get(key)) out.seen.add(want.get(key)!);
        if (want.get(key) !== got.get(key)) out.bad.push(`${seed}/${week} ${key}: ${got.get(key)} (답 ${want.get(key)})`);
      }
      // 풀렸거나 지워졌던 짝이 다시 나오면 그렇다고 적는다
      for (const i of d.groups.new) {
        const x = r.row(i);
        const key = pairKey(guidOf(r, x.a), guidOf(r, x.b))!;
        if ((d.now[i] === 10) !== gone.has(key)) out.bad.push(`${seed}/${week} ${key}: 다시 생김`);
      }
      // 앞의 값도 맞는지
      for (const g of ['moved', 'same'] as const)
        for (const i of d.groups[g]) {
          const x = r.row(i);
          const key = sideKey([r.files[r.file[x.a]!]!.name, guidOf(r, x.a)], [r.files[r.file[x.b]!]!.name, guidOf(r, x.b)]);
          const old = [...known.values()].find((k) => sideKey(...(k.ends.map(([f, q]) => [now(f), q]) as Known['ends'])) === key);
          if (old && old.mm !== d.past.rows[d.was[i]!]!.mm) out.bad.push(`${seed}/${week} ${key}: 앞의 값 ${d.past.rows[d.was[i]!]!.mm} (답 ${old.mm})`);
        }
      [known, gone] = [next, dropped];
      csv = await turnsCsv(d, r, [0, 0, 0], ko, NONE);
    } else {
      known = found;
      csv = await clashCsv(r, Array.from({ length: r.count }, (_, i) => i), [0, 0, 0], ko, termsOf(r, { only: null, usual: false, unseen: false }));
    }
    terms = { files: open, limit };
  }
  return out;
}

describe('몇 주를 이어 견준 결과', () => {
  it.each([['겹친 곳', false], ['가까운 곳', true]] as const)('%s: 무작위로 겹치고 빠지고 바뀐 판에서 갈래가 따로 셈한 답과 같다', async (_, gap) => {
    let n = 0;
    const bad: string[] = [];
    const seen = new Set<Group>();
    for (let seed = 1; seed <= 240; seed++) {
      const w = await weeks(seed, gap);
      n += w.n;
      for (const b of w.bad) bad.push(b);
      for (const g of w.seen) seen.add(g);
    }
    expect(bad.slice(0, 8)).toEqual([]);
    expect(n).toBeGreaterThan(6000);
    expect([...seen].sort()).toEqual(GROUPS.filter((g) => gap || g !== 'lapped').sort());
  });

  const [W, W2, P, P2, Q] = [1, 2, 20, 21, 30].map(G) as [string, string, string, string, string];
  const src = (name: string, ...guids: string[]): Src => ({ name, guids });
  const first = async (r: ClashResult): Promise<Past> => read(await clashCsv(r, Array.from({ length: r.count }, (_, i) => i), [0, 0, 0], ko, termsOf(r, { only: null, usual: false, unseen: false })));
  const told = (r: ClashResult, d: Diff): Record<string, Group> => Object.fromEntries([...groupsOf(r, d)].sort());

  it('두 판을 함께 겹친 결과에서 한 파일의 이름만 바뀌고 줄의 차례가 뒤집혀도 바뀌지 않은 짝은 제 판의 짝과 맞는다', async () => {
    const files = [src('건축.ifc', W), src('건축2.ifc', W), src('설비.ifc', P)];
    const then = resultOf(files, [[0, W, 2, P, -20], [1, W, 2, P, -45]], null);
    const now = resultOf([...files.slice(0, 2), src('설비_최종.ifc', P)], [[0, W, 2, P, -20], [1, W, 2, P, -10]], null);
    expect(told(now, await compare(now, await first(then)))).toEqual({ '건축.ifc:1 설비_최종.ifc:20': 'same', '건축2.ifc:1 설비_최종.ifc:20': 'moved' });
  });

  it('두 판을 견준 결과를 한 판만 열고 견주면 다른 판의 짝은 풀린 것이 아니라 열지 않은 파일이다', async () => {
    const [a, v1, v2] = [src('건축.ifc', W, W2), src('설비_1.ifc', P, P2), src('설비_2.ifc', P, P2)];
    const then = resultOf([a, v1, v2], [[0, W, 1, P, -20], [0, W, 2, P, -30], [0, W2, 2, P2, -40]], null);
    const now = resultOf([a, v1], [[0, W, 1, P, -20]], null);
    expect(told(now, await compare(now, await first(then)))).toEqual({ '건축.ifc:1 설비_1.ifc:20': 'same', '건축.ifc:1 설비_2.ifc:20': 'closed', '건축.ifc:2 설비_2.ifc:21': 'closed' });
  });

  it('두 판 대신 이름이 새로운 파일 하나를 열면 값까지 같은 판과만 맞추고 다른 판은 열지 않은 파일이다', async () => {
    const a = src('건축.ifc', W, W2);
    const then = resultOf([a, src('설비_1.ifc', P, P2), src('설비_2.ifc', P, P2)], [[0, W, 1, P, -20], [0, W2, 1, P2, -25], [0, W, 2, P, -30], [0, W2, 2, P2, -40]], null);
    const now = resultOf([a, src('설비_최종.ifc', P, P2)], [[0, W, 1, P, -30]], null);
    expect(told(now, await compare(now, await first(then)))).toEqual({ '건축.ifc:1 설비_1.ifc:20': 'closed', '건축.ifc:2 설비_1.ifc:21': 'closed', '건축.ifc:1 설비_최종.ifc:20': 'same', '건축.ifc:2 설비_2.ifc:21': 'solved' });
  });

  it('두 판의 같은 요소끼리 부딪힌 짝도 판의 차례와 상관없이 맞고, 새 판에만 생긴 짝은 새로 생김이다', async () => {
    const [v1, v2] = [src('설비_1.ifc', P, P2), src('설비_2.ifc', P, P2)];
    const then = resultOf([v1, v2], [[0, P, 1, P, -20]], null);
    const now = resultOf([v2, v1], [[0, P, 1, P, -20], [0, P2, 1, P2, -9]], null);
    expect(told(now, await compare(now, await first(then)))).toEqual({ '설비_1.ifc:20 설비_2.ifc:20': 'same', '설비_1.ifc:21 설비_2.ifc:21': 'new' });
  });

  it('두 파일을 하나로 합쳐도 이어진다: 같은 GlobalId를 함께 지니지 않은 파일은 한 파일로 모일 수 있다', async () => {
    const then = resultOf([src('건축.ifc', W), src('배관.ifc', P), src('덕트.ifc', Q)], [[0, W, 1, P, -20], [0, W, 2, Q, -30]], null);
    const now = resultOf([src('건축.ifc', W), src('설비.ifc', P, Q)], [[0, W, 1, P, -20]], null);
    expect(told(now, await compare(now, await first(then)))).toEqual({ '건축.ifc:1 설비.ifc:20': 'same', '건축.ifc:1 덕트.ifc:30': 'solved' });
  });
});
