/**
 * 관통 자리와 구멍 요청을 몇 주에 걸쳐 이어 견주기(49차 — passpast.ts): 한 모형을 주마다 고쳐(관을 옮김·지움·더함·굵게 함·돌림·짧게 함, 벽을 두껍게 함·지움·개구부를 냄·넓힘, 요청을 옮김·지움·더함·다른 벽으로 옮김,
 * GlobalId를 바꿔 다시 내보냄) 저장한 CSV → 견줌 → 견준 결과의 CSV → 다시 견줌. 어느 줄이 어느 갈래인지는 모형을 고친 쪽에서 안다. 떨어진 두 장인 벽(한 관이 두 번 지난다)과 GlobalId를 함께 쓰는 두 관이 섞여 있다.
 * CSV는 주마다 다섯 언어 가운데 하나로 적는다
 */
import { describe, expect, it, vi } from 'vitest';
import { inTurns, withTerms } from '../../src/app/clash';
import { finish } from '../../src/app/clashgeom';
import { askSheet, passSheet, runPasses, type AskRow, type PassResult, type PassRow } from '../../src/app/pass';
import { comparePass, PASS_GROUPS, passTurnsCsv, type PassDiff, type PassPast, type What } from '../../src/app/passpast';
import { readPast } from '../../src/app/pasts';
import { passTerms } from '../../src/app/terms';
import de from '../../site/locales/de.json';
import en from '../../site/locales/en.json';
import ja from '../../site/locales/ja.json';
import zh from '../../site/locales/zh-CN.json';
import { sources } from './clashes';
import { file, G, type Part } from './house';

vi.mock('../../src/ifc/geom/jobs', async (load) => (await import('./roomy')).roomy(await load()));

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
const LANGS = [{}, en, de, ja, zh] as Record<string, string>[];

/** 벽은 y로 3 m마다, 그 안의 칸은 x로 1 m마다 */
interface Wall { guid: string; on: boolean; t: number; twin: boolean }
interface Pipe { guid: string; on: boolean; file: 0 | 1; round: boolean; wide: number; turn: number; dx: number; reach: 'all' | 'first' | 'stub' }
interface Ask { guid: string; on: boolean; wall: number; cell: number; dx: number; wide: number; deep: number }
interface Model { walls: Wall[]; pipes: Pipe[][]; cuts: number[][]; asks: Ask[] }
const [WALLS, CELLS] = [5, 6];
const Y = (k: number): number => k * 3000;
const X = (c: number): number => 1000 + c * 1000;

function textsOf(m: Model): { arch: string; meps: string[]; asks: string } {
  const rels: [string, string][] = [];
  const arch = m.walls.flatMap((w, k): Part[] => {
    if (!w.on) return [];
    const cuts = (n: number): Part['cuts'] => m.cuts[k]!.flatMap((wide, c) => (wide ? [{ g: 500 + k * 20 + c + n * 200, at: [X(c) - wide / 2, -400, 1000 - wide / 2] as [number, number, number], size: [wide, 1200, wide] as [number, number, number] }] : []));
    if (!w.twin) return [{ g: 20 + k, guid: w.guid, name: `벽${k}`, at: [0, Y(k), 0], size: [8000, w.t, 3000], cuts: cuts(0) }];
    rels.push(['IFCRELAGGREGATES', `@${20 + k},(@${40 + k},@${60 + k})`]);
    return [
      { g: 20 + k, guid: w.guid, name: `벽${k}`, bare: true },
      ...[[0, 200], [300, w.t]].map(([y, t], n): Part => ({ g: 40 + n * 20 + k, name: `켜${k}-${n}`, cls: 'IFCBUILDINGELEMENTPART', storey: 0, at: [0, Y(k) + y!, 0], size: [8000, t!, 3000], cuts: cuts(n + 1) })),
    ];
  });
  const mep = (f: number): Part[] =>
    m.pipes.flatMap((row, k) =>
      row.flatMap((p, c): Part[] => {
        if (!p.on || p.file !== f) return [];
        const len = { all: 1600, first: 650, stub: 450 }[p.reach];
        const base = { g: 1000 + k * 20 + c, guid: p.guid, name: `관${k}-${c}`, cls: p.round ? 'IFCPIPESEGMENT' : 'IFCDUCTSEGMENT' };
        if (p.round) return [{ ...base, at: [X(c) + p.dx, Y(k) - 400, 1000], turn: 90, round: p.wide / 2, size: [len, 1, 1] }];
        // 덕트의 x축은 벽을 지나는 쪽, z축은 단면에서 돌아간 쪽
        const a = (p.turn * Math.PI) / 180;
        const [ly, lz] = [[-Math.cos(a), 0, Math.sin(a)], [Math.sin(a), 0, Math.cos(a)]] as const;
        const [w, h] = [p.wide * 2, 150];
        return [{ ...base, at: [0, 1, 2].map((q) => [X(c) + p.dx, Y(k) - 400, 1000][q]! - (ly[q]! * w) / 2 - (lz[q]! * h) / 2) as [number, number, number], size: [len, w, h], axes: [[0, 1, 0], lz as [number, number, number]] }];
      }),
    );
  const asks = m.asks.flatMap((a, i): Part[] => (a.on ? [{ g: 2000 + i, guid: a.guid, name: `요청${i}`, cls: 'IFCBUILDINGELEMENTPROXY', tail: '$,.PROVISIONFORVOID.', at: [X(a.cell) + a.dx - a.wide / 2, Y(a.wall) - (a.deep - 200) / 4, 800], size: [a.wide, a.deep, 400] }] : []));
  return { arch: file(arch, { rels }), meps: [file(mep(0)), file(mep(1))], asks: file(asks) };
}

type Row = PassRow | AskRow;
/** 한 줄에 대해 모형에서 아는 것 */
interface Fact {
  id: string;
  guids: string[];
  files: string[];
  /** 옮긴 만큼과 크기·돌아간 각·두께(모형에서) */
  dx: number;
  wide: string;
  /** 덕트를 45°가 넘게 돌려 폭과 높이가 바뀌었는지. 꼭 45°면 가릴 수 없다 */
  over?: boolean | null;
  turn: number;
  t: number;
  deep: number;
  row: Pick<Row, 'state' | 'gap' | 'at'> & { fit: string | null; runs: boolean | null; t: number };
}

async function weeks(seed: number, find: 'pass' | 'ask'): Promise<{ n: number; bad: string[]; seen: Set<string> }> {
  const roll = dice(seed);
  let made = 7000;
  const fresh = (): string => G(++made);
  const m: Model = {
    walls: Array.from({ length: WALLS }, (_, k) => ({ guid: fresh(), on: true, t: 200, twin: k % 3 === 1 })),
    pipes: Array.from({ length: WALLS }, () => Array.from({ length: CELLS }, () => ({ guid: fresh(), on: roll(5) > 0, file: roll(3) ? 0 : 1, round: roll(3) > 0, wide: 110, turn: 0, dx: 0, reach: roll(6) ? 'all' : 'stub' }) as Pipe)),
    cuts: Array.from({ length: WALLS }, () => Array.from({ length: CELLS }, () => (roll(4) ? 0 : 520))),
    asks: [],
  };
  for (let k = 0; k < WALLS; k++) for (let c = 0; c < CELLS; c++) if (!m.walls[k]!.twin && roll(2)) m.asks.push({ guid: fresh(), on: roll(6) > 0, wall: k, cell: c, dx: 0, wide: 400, deep: roll(2) ? 200 : 400 });
  // 같은 벽을 지나는 두 관이 GlobalId를 함께 쓴다
  for (const k of [0, 1]) Object.assign(m.pipes[k]![1]!, { guid: m.pipes[k]![4]!.guid, file: m.pipes[k]![4]!.file });

  /** 요청이 놓인 적이 있는 자리. GlobalId까지 바뀐 채 남이 있던 자리로 옮기면 모형을 고친 쪽도 무엇이라 할지 정할 수 없다 */
  const spots = new Set(m.asks.map((a) => `${a.wall}:${a.cell}`));
  const known = new Map<string, Fact>();
  let last: { files: string[]; only: string | null } | null = null;
  let csv = '';
  const out = { n: 0, bad: [] as string[], seen: new Set<string>() };
  for (let week = 0; week < 4; week++) {
    if (week) {
      for (const [k, w] of m.walls.entries()) {
        const what = roll(9);
        if (what === 0) w.guid = fresh();
        else if (what === 1) w.t = w.t === 200 ? 260 : 200;
        else if (what === 2 && k) w.on = !w.on;
      }
      for (const row of m.pipes)
        for (const p of row) {
          const what = roll(14);
          if (what === 0) p.on = !p.on;
          else if (what === 1) p.dx = p.dx ? 0 : 170;
          else if (what === 2) p.wide = p.wide === 110 ? 130 : 110;
          else if (what === 3) p.turn = roll(19) * 5;
          else if (what === 4) p.reach = (['all', 'first', 'stub'] as const)[roll(3)]!;
          else if (what === 5) p.guid = fresh();
          // 좌표를 다시 적으며 생기는 어긋남은 달라진 것이 아니다
          else if (what === 6) p.dx += p.dx % 10 ? -1 : 1;
        }
      for (const row of m.cuts) for (let c = 0; c < CELLS; c++) if (!roll(10)) row[c] = [0, 520, 760][roll(3)]!;
      for (const a of m.asks) {
        const what = roll(10);
        if (what === 0) a.on = !a.on;
        else if (what === 1) a.dx = a.dx ? 0 : 170;
        else if (what === 2) a.wide = a.wide === 400 ? 430 : 400;
        else if (what === 3) a.guid = fresh();
        else if (what === 4) {
          const to = [0, 2, 3].filter((k) => !spots.has(`${k}:${a.cell}`));
          if (to.length) a.wall = to[roll(to.length)]!;
          spots.add(`${a.wall}:${a.cell}`);
        }
      }
    }
    const texts = textsOf(m);
    const open = [true, !week || roll(4) > 0, !week || roll(4) > 0, find === 'ask' ? !week || roll(5) > 0 : roll(4) > 0];
    const names = ['건축.ifc', '설비_가.ifc', '설비_나.ifc', '요청.ifc'].filter((_, i) => open[i]);
    const files = (await sources(...[texts.arch, ...texts.meps, texts.asks].filter((_, i) => open[i]))).map((f, i) => ({ ...f, name: names[i]! }));
    const shift = files[0]!.place!().index.shift;
    const r: PassResult = (await runPasses(files, { files: 'across', classes: ['', ''] }, () => undefined, () => false))!;
    /** 자리에서 벽·칸·장의 번호 */
    const cellOf = (at: readonly number[]): string => {
      const k = Math.floor((at[1]! * 1000 + 1000) / 3000);
      return `${k}:${Math.round((at[0]! * 1000 - 1000 - 60) / 1000)}:${m.walls[k]!.twin && at[1]! * 1000 - Y(k) > 250 ? 1 : 0}`;
    };
    const askId = new Map(m.asks.map((a, i) => [a.guid, i]));
    const facts = new Map<string, Fact>();
    const list: readonly Row[] = find === 'ask' ? r.asks : r.list;
    const guids = new Map<number, string>();
    for (const x of list) for (const e of [x.part, 'run' in x ? x.run : -1, x.ask]) if (e >= 0) guids.set(e, (await r.files[r.file[e]!]!.client.guids(Uint32Array.of(r.id[e]!)))[0]!);
    const world = (x: Row): number[] => x.at.map((v, i) => v + shift[i]!);
    const idOf = (x: Row): string => (find === 'ask' ? `요청${askId.get(guids.get(x.ask)!)}` : cellOf(world(x)));
    for (const x of list) {
      const id = idOf(x);
      const base = { id, row: { state: x.state, gap: x.gap, at: world(x) as [number, number, number], fit: 'fit' in x ? x.fit : null, runs: find === 'ask' && r.mep ? !!(x as AskRow).runs : null, t: x.t } };
      if (find === 'ask') {
        const a = m.asks[Number(id.slice(2))]!;
        facts.set(id, { ...base, guids: [a.guid, ...(x.part < 0 ? [] : [m.walls[a.wall]!.guid])], files: ['요청.ifc', ...(x.part < 0 ? [] : ['건축.ifc'])], dx: a.dx, wide: String(a.wide), turn: 0, t: x.t ? m.walls[a.wall]!.t : 0, deep: a.deep });
      } else {
        const [k, c, n] = id.split(':').map(Number) as [number, number, number];
        const p = m.pipes[k]![c]!;
        facts.set(id, { ...base, guids: [m.walls[k]!.guid, p.guid], files: ['건축.ifc', ['설비_가.ifc', '설비_나.ifc'][p.file]!], dx: p.dx, wide: `${p.round} ${p.wide}`, over: p.round || p.turn === 45 ? null : p.turn > 45, turn: p.round ? 0 : Math.min(p.turn, 90 - p.turn), t: m.walls[k]!.twin && !n ? 200 : m.walls[k]!.t, deep: 0 });
      }
    }
    // 답을 아는 모형에서 두 번 센 줄이 없는지
    if (facts.size !== list.length) out.bad.push(`${seed}/${week} 줄 ${list.length}개를 ${facts.size}개로 셈`);

    const text = (ko: string): string => LANGS[(seed + week) % 5]![ko] ?? ko;
    if (week) {
      const past = finish(readPast('앞.csv', new TextEncoder().encode(csv).buffer as ArrayBuffer)) as PassPast;
      const d: PassDiff = (await inTurns(comparePass(r, past, shift, 0), () => undefined, () => false))!;
      const alive = new Map<string, Set<string>>();
      const lives = (f: string, g: string, on: boolean): void => void (on && (alive.get(f) ?? alive.set(f, new Set()).get(f)!).add(g));
      m.walls.forEach((w) => lives('건축.ifc', w.guid, w.on));
      m.pipes.flat().forEach((p) => lives(['설비_가.ifc', '설비_나.ifc'][p.file]!, p.guid, p.on));
      m.asks.forEach((a) => lives('요청.ifc', a.guid, a.on));
      const want = new Map<string, string>();
      const lost = (f: Fact): string => {
        if (f.files.some((x, i) => names.includes(x) && !alive.get(x)?.has(f.guids[i]!))) return 'removed';
        return f.files.some((x) => !names.includes(x)) ? 'closed' : 'gone';
      };
      const listed = (f: Fact): boolean => !last!.only || last!.only === f.row.state;
      for (const id of new Set([...known.keys(), ...facts.keys()])) {
        const [was, now] = [known.get(id), facts.get(id)];
        const far = was && now ? Math.hypot(...was.row.at.map((v, i) => v - now.row.at[i]!)) * 1000 : 0;
        const sameIds = !!was && !!now && String(was.guids) === String(now.guids);
        // 요청은 제 GlobalId가 같으면 걸친 벽이 바뀌어도 같은 요청이다
        const same = sameIds || (!!was && !!now && ((far < 3 && was.guids.length === now.guids.length) || (find === 'ask' && was.guids[0] === now.guids[0])));
        const added = !now ? '' : now.files.some((x) => !last!.files.includes(x)) || !listed(now) ? 'unsure' : 'new';
        if (!was) want.set(id, added);
        else if (!now) want.set(id, lost(was));
        else if (!same) want.set(id, [added, lost(was)].sort().join('+'));
        else {
          const host = !sameIds && !(far < 3 && was.guids.length === now.guids.length);
          const what: What[] = [];
          const [p, q] = [was.row, now.row];
          if (p.state !== q.state) what.push('state');
          if (was.wide !== now.wide || (typeof was.over === 'boolean' && typeof now.over === 'boolean' && was.over !== now.over)) what.push('size');
          if (Math.abs(was.dx - now.dx) > 2 && !host) what.push('place');
          if (!host && p.t && q.t && was.t !== now.t) what.push('t');
          if (was.turn !== now.turn) what.push('turn');
          if (!host && p.gap !== null && q.gap !== null && Math.abs(Math.min(1, p.gap) - Math.min(1, q.gap)) > 0.003) what.push('gap');
          if (p.fit && q.fit && p.fit !== q.fit) what.push('fit');
          if (host) what.push('host');
          if (p.runs !== null && q.runs !== null && p.runs !== q.runs) what.push('runs');
          want.set(id, `${what.length ? `moved ${what.sort()}` : 'same'}${host || sameIds ? '' : ' (다른 GlobalId)'}`);
        }
      }
      const got = new Map<string, string>();
      const pastId = (j: number): string => {
        const p = past.rows[j]!;
        return [...known.values()].find((f) => Math.hypot(...f.row.at.map((v, i) => v - [p.x!, p.y!, p.z!][i]!)) < 0.0015 && f.guids[0] === p.sides[0]!.guid && f.guids[1] === p.sides[1]?.guid)?.id ?? `모르는 줄 ${j}`;
      };
      for (const g of PASS_GROUPS)
        for (const i of d.groups[g]) {
          const id = i < 0 ? pastId(~i) : idOf(list[i]!);
          // 다른 줄끼리 맞춘 것이 드러나게
          const other = i >= 0 && d.was[i]! >= 0 && pastId(d.was[i]!) !== id ? ` ≠ ${pastId(d.was[i]!)}` : '';
          const what = i < 0 ? [] : (d.what.get(i) ?? []).filter((k) => k !== 'depth' && !(k === 'place' && d.what.get(i)!.includes('host'))).sort();
          const say = `${g}${what.length ? ` ${what}` : ''}${i >= 0 && d.now[i] === 12 ? ' (다른 GlobalId)' : ''}${other}`;
          got.set(id, got.has(id) ? [got.get(id)!, say].sort().join('+') : say);
        }
      for (const id of new Set([...want.keys(), ...got.keys()])) {
        out.n++;
        for (const part of (want.get(id) ?? '').split('+')) out.seen.add(part.replace(/ \(.*/, ''));
        // 깊이만 달라진 것은 여기서 셈하지 않았다
        const depth = got.get(id) === 'moved';
        if (want.get(id) !== got.get(id) && !(depth && want.get(id)?.startsWith('same'))) out.bad.push(`${seed}/${week} ${id}: ${want.get(id)} ≠ ${got.get(id)}`);
      }
      if (Object.values(d.groups).flat().length !== list.length + past.rows.length - [...d.was].filter((j) => j >= 0).length) out.bad.push(`${seed}/${week} 빠진 줄`);
      csv = await passTurnsCsv(d, r, 0, shift, text);
      // 다음 주에 이어 가는 것: 지금 있는 줄과, 보지 못한 줄의 마지막 값
      for (const [id, f] of [...known]) if (facts.has(id) || lost(f) !== 'closed') known.delete(id);
      last = { files: names, only: null };
    } else {
      // 첫 주는 앱이 저장한 것: 거른 목록이거나 모두
      const only = roll(3) ? null : 'none';
      const kept = list.filter((x) => !only || x.state === only);
      const [head, ...rows] = find === 'ask' ? await askSheet(r, kept as AskRow[], shift, text) : await passSheet(r, kept as PassRow[], 0, shift, text);
      csv = withTerms(head as string[], rows, text, passTerms(r, find, only && `${only}/`, 0));
      for (const [id, f] of [...facts]) if (only && f.row.state !== only) facts.delete(id);
      last = { files: names, only };
    }
    for (const [id, f] of facts) known.set(id, f);
  }
  return out;
}

describe('두 판의 모형을 견주고 이어 견주기', () => {
  // 50차에 씨를 40개에서 줄였다: 여기 남긴 열둘이 그 40개에서 나온 갈래 69가지 가운데 60가지를 덮는다
  it.each([['관통 자리', 'pass', [1, 2, 3, 6, 7, 8]], ['구멍 요청', 'ask', [1, 12, 17, 24, 26, 28]]] as const)('%s: 넷째 주까지 갈래와 달라진 것이 모형을 고친 것과 같다', async (_, find, seeds) => {
    const all = { n: 0, bad: [] as string[], seen: new Set<string>() };
    for (const seed of seeds) {
      const got = await weeks(seed * 7 + (find === 'ask' ? 1000 : 0), find);
      all.n += got.n;
      all.bad.push(...got.bad);
      for (const s of got.seen) all.seen.add(s);
    }
    expect(all.bad.slice(0, 20)).toEqual([]);
    expect(all.n).toBeGreaterThan(find === 'pass' ? 400 : 120);
    const want = find === 'pass' ? ['new', 'gone', 'removed', 'closed', 'unsure', 'same', 'moved state', 'moved size', 'moved place', 'moved t', 'moved turn', 'moved fit'] : ['new', 'removed', 'closed', 'same', 'moved state', 'moved size', 'moved place', 'moved t', 'moved host', 'moved runs'];
    expect(want.filter((x) => !all.seen.has(x))).toEqual([]);
  });
});
