/**
 * 앞 판과 달라진 곳(90차 — revision.ts · clouds.ts · tablediff.ts · viewdiff.ts · changesheet.ts)과, 방의 글이 가구와 파선을 비키는 것(roomtext.ts). 두 층 집을 표(mm)에서 짓고 정해 둔 대로 고쳐, 도면마다 구름에 들어야 할 것을 손으로 적은 답과 견준다.
 * 창에서 앞 판을 고르는 길은 planmore.test.ts
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { changesCsv } from '../../src/app/changesheet';
import { blobsOf, cloudsOver, scallop } from '../../src/app/clouds';
import { Counted, sheetPicks, type CutHost, type CutView } from '../../src/app/cutjobs';
import { DrawSet, numbersOf, printOf, withSides, type SetAsk, type SetPlaced } from '../../src/app/drawset';
import { CHANGE_LAYERS } from '../../src/app/dxf';
import type { Inker } from '../../src/app/glyphink';
import { compareTable } from '../../src/app/revise';
import { howOf, openRevision, pastSet, Strangers, type Revision } from '../../src/app/revision';
import { northOf } from '../../src/app/sheetdlg';
import { PLAIN } from '../../src/app/roomtext';
import { papersOf } from '../../src/app/sheet';
import { drive, SheetSet, type Leaf } from '../../src/app/sheetset';
import { kindDiff, remarked } from '../../src/app/tablediff';
import { Visibility } from '../../src/app/visibility';
import { client, file, utf8, type Opts, type Part } from './house';
import { opened, type Opened } from './modelcheck';
import { isText, readBook, type Pdf } from './pdfread';

const boxes: Inker = { ink: (s) => ({ wide: 1.25 * s.length, lines: [[[0.1, 0], [1.1, 0], [1.1, 1], [0.1, 1], [0.1, 0]]] }) };
const watch = { stopped: () => false, tell: () => undefined };
/** 층마다: 9 × 6 m, 남쪽에 문 하나와 창 하나, 가운데에 칸막이, 방 둘, 식탁 */
interface Spec { px: [number, number]; ph: number; window: number | null; north: boolean; swing: 'LEFT' | 'RIGHT'; name: string; table: number | null; fire: boolean; rise: number }
const SAME: Spec = { px: [4000, 5000], ph: 2700, window: 1500, north: false, swing: 'LEFT', name: '거실', table: 1000, fire: false, rise: 3000 };
const house = (o: Spec, more: Opts = {}, guid?: (g: number) => string): string => {
  const rels: [string, string][] = [];
  const list = ([1, 2] as const).flatMap((s): Part[] => {
    const g = s * 100;
    const wide = s === 1 ? o.window : 1500;
    const cuts = [{ g: g + 50, at: [800, 0, 0] as [number, number, number], size: [900, 200, 2100] as [number, number, number] }, ...(wide ? [{ g: g + 51, at: [2200, 0, 900] as [number, number, number], size: [wide, 200, 1200] as [number, number, number] }] : [])];
    rels.push(['IFCRELFILLSELEMENT', `@${g + 50},@${g + 10}`], ...(wide ? [['IFCRELFILLSELEMENT', `@${g + 51},@${g + 11}`] as [string, string]] : []), ...(s === 2 && o.north ? [['IFCRELFILLSELEMENT', '@252,@212'] as [string, string]] : []));
    const px = o.px[s - 1]!;
    return [
      { g: g + 1, name: `남쪽 ${s}`, storey: s, size: [9000, 200, 2800], cuts, ...(s === 1 && o.fire ? { props: [['FireRating', "IFCLABEL('REI 60')"]] as [string, string][] } : {}) },
      { g: g + 2, name: `북쪽 ${s}`, storey: s, at: [0, 5800, 0], size: [9000, 200, 2800], ...(s === 2 && o.north ? { cuts: [{ g: 252, at: [1000, 0, 900], size: [600, 200, 1000] }] } : {}) },
      { g: g + 3, name: `서쪽 ${s}`, storey: s, at: [0, 200, 0], size: [200, 5600, 2800] },
      { g: g + 4, name: `동쪽 ${s}`, storey: s, at: [8800, 200, 0], size: [200, 5600, 2800] },
      { g: g + 5, name: `칸막이 ${s}`, storey: s, at: [px, 200, 0], size: [100, 5600, s === 1 ? o.ph : 2700] },
      { g: g + 10, name: `문 ${s}`, storey: s, cls: 'IFCDOOR', object: '현관문', at: [800, 60, 0], size: [900, 80, 2100], tail: `$,2100.,900.,$,.SINGLE_SWING_${s === 1 ? o.swing : 'LEFT'}.,$` },
      ...(wide ? [{ g: g + 11, name: `창 ${s}`, storey: s, cls: 'IFCWINDOW', object: `창 ${wide}`, at: [2200, 60, 900], size: [wide, 80, 1200], tail: `$,1200.,${wide}.,$,$,$` } satisfies Part] : []),
      ...(s === 2 && o.north ? [{ g: 212, name: '새 창', storey: 2, cls: 'IFCWINDOW', object: '가는 창', at: [1000, 5860, 900], size: [600, 80, 1000], tail: '$,1000.,600.,$,$,$' } satisfies Part] : []),
      { g: g + 20, name: `${s}01`, storey: s, cls: 'IFCSPACE', at: [200, 200, 0], size: [px - 200, 5600, 2600], tail: `'${s === 1 ? o.name : '서재'}',.ELEMENT.,.INTERNAL.,$` },
      { g: g + 21, name: `${s}02`, storey: s, cls: 'IFCSPACE', at: [px + 100, 200, 0], size: [8700 - px, 5600, 2600], tail: `'침실',.ELEMENT.,.INTERNAL.,$` },
      ...(s === 1 && o.table !== null ? [{ g: 130, name: '식탁', storey: 1, cls: 'IFCFURNISHINGELEMENT', at: [o.table, 3600, 0], size: [1400, 800, 750], tail: '$' } satisfies Part] : []),
    ];
  });
  const roof: Part = { g: 300, name: '지붕', storey: 2, cls: 'IFCROOF', at: [-500, -500, 2800], size: [10000, 7000, 200] };
  return file([...list, roof].map((p) => (guid ? { ...p, guid: guid(p.g) } : p)), { storeyZ: o.rise, rels, ...more });
};
const VIEWS = ['1층', '2층', '앞', '오른쪽', '뒤', '왼쪽'] as const;
interface Pair { o: Opened; host: CutHost; rev: Revision; counted: Counted; close: () => void }
const VIEW: CutView = { planned: null, narrow: false, turn: 0, grids: () => [] };
/** 두 판을 열어 견준다 */
async function pair(now: string, was: string): Promise<Pair> {
  const o = await opened(now);
  const host: CutHost = { index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c };
  const rev = await openRevision({ ...host, client: o.c }, { name: '앞 판.ifc', bytes: async () => utf8(was), client }, false, () => undefined, () => false).catch((e: unknown) => (o.c.dispose(), Promise.reject(e)));
  return { o, host, rev: rev!, counted: new Counted(host), close: () => (rev!.dispose(), o.c.dispose()) };
}
const picksOf = ({ host, o, counted }: Pair) => withSides(sheetPicks(host, VIEW, null, false, counted).picks, host, { turn: 0, narrow: false, index: o.index }, counted)[0];
/** 도면마다 구름에 든 것의 이름들 */
async function clouded(p: Pair): Promise<Record<string, string[]>> {
  const picks = picksOf(p);
  const past = pastSet(p.rev, p.host, VIEW, picks);
  const out: Record<string, string[]> = {};
  for (const [i, pick] of picks.entries()) {
    const d = (await past.lay(i, (await pick.draw(false, () => false))!, false, () => false))!;
    const names = [...new Set((d.dress(false).counts.clouds ?? []).flatMap((c) => c.rows).map((r) => p.rev.rows[r]!.name))].sort();
    if (names.length || d.changed) out[VIEWS[i]!] = names;
  }
  return out;
}

describe('고친 집', () => {
  let p: Pair;
  /** 1층: 칸막이 +500, 창 1500 → 1800, 문 여는 쪽, 방 이름, 식탁 없앰, 남쪽 벽의 속성. 2층: 북쪽에 새 창 */
  beforeAll(async () => void (p = await pair(house({ ...SAME, px: [4500, 5000], window: 1800, north: true, swing: 'RIGHT', name: '가족실', table: null, fire: true }, { from: 500, by: 3 }), house(SAME))));
  afterAll(() => p.close());

  it('도면마다 거기서 달라져 보이는 것만 구름에 든다', async () => {
    expect(await clouded(p)).toEqual({ '1층': ['101', '102', '남쪽 1', '문 1', '식탁', '창 1', '칸막이 1'], '2층': ['북쪽 2', '새 창'], 앞: ['남쪽 1', '창 1'], 뒤: ['북쪽 2', '새 창'] });
  });
  it('설계 점검표는 새로 넘은 것과 풀린 것을 먼저, 달라진 값을 뒤에 적는다(97차)', async () => {
    // 칸막이가 500 옮겨져 101은 넓어지고 102는 좁아졌다
    p.counted.checkSet = { rules: [{ kind: 'wide', names: '101', limit: 4 }, { kind: 'wide', names: '102', limit: 4.5 }] };
    const { changes } = (await compareTable('checks', p.host, p.counted, p.rev, p.o.index.lengthUnit, () => false))!;
    p.counted.checkSet = undefined;
    const [one, two, ...rest] = changes[0]!.how.split(' · ');
    expect([changes.map((c) => c.key), [one, two], rest.length > 0 && rest.every((s) => !/넘음|풀림/.test(s))]).toEqual([['1층', '2층'], ['102 침실 방의 폭(가장 좁은 데): 4700 → 4200 (새로 넘음)', '101 가족실 방의 폭(가장 좁은 데): 3800 → 4300 (풀림)'], true]);
  });
  it('묶음에는 쪽마다의 번호가 이어지고, 목록과 표와 전개도와 도면층이 그것을 따른다', async () => {
    const picks = picksOf(p);
    const past = pastSet(p.rev, p.host, VIEW, picks);
    const nos = numbersOf(picks);
    const set = new SheetSet(p.o.index.lengthUnit, boxes);
    const leaves = picks.map((pick, i): Leaf => ({ name: VIEWS[i]!, no: nos[i]!, ...(pick.house === undefined ? {} : { stack: pick.house }), draw: async (s) => past.lay(i, (await pick.draw(false, s, false, true))!, false, s), info: () => ({ file: '집.ifc', title: VIEWS[i]!, no: nos[i]!, date: '2026-12-25', unit: p.o.index.lengthUnit }) }));
    const all = await drive(set.survey(leaves, watch), watch.stopped);
    // 달라진 도면만
    const drawn = all.filter((l) => set.changed(l));
    expect(drawn.map((l) => l.no)).toEqual(['A-101', 'A-102', 'A-201', 'A-203']);
    const laid = (await drive(set.place(drawn, { paper: 'A3', way: 'wide', scale: 0, sized: true }, watch), watch.stopped))!;
    const binder = new DrawSet(p.host, p.counted, '집.ifc', p.o.index.lengthUnit);
    const pack = (await drive(binder.place({ laid, titles: drawn.map((l) => l.name), nos: drawn.map((l) => l.no!), tables: ['interiors', 'joinery', 'rooms', 'walls', 'walks'], marks: true, walls: false, frames: false, decks: false, counts: laid.counts[0]!, missing: [], past: { rev: p.rev, only: true } }, set, watch), watch.stopped)) as SetPlaced;
    const { items, unseen, clouds } = pack.past!;
    // 번호는 쪽의 차례로 하나씩 이어진다
    expect(items.flatMap((i) => i.no ?? [])).toEqual(Array.from({ length: clouds }, (_, i) => i + 1));
    const says = (sheet: string): string[] => items.filter((i) => i.sheet === sheet).map((i) => `${i.what} | ${i.how}`);
    expect(says('A-203')).toEqual([expect.stringContaining('IfcWall 북쪽 2 | 부피'), 'IfcWindow 새 창 | 더해진 것']);
    // 전개도: 칸막이가 옮겨진 두 방의 앞뒤 벽, 넓어진 창, 새 창
    expect(new Set(says('A-401').map((s) => s.split(' | ')[0]))).toEqual(new Set(['IfcSpace 101', 'IfcSpace 102', 'IfcWindow 창 1', 'IfcWindow 새 창']));
    // 전개도의 구름과 번호와 앞 판의 파선은 제 칸을 나가지 않는다(92차)
    const faces = pack.tables.find((t) => t.no === 'A-401')!.placed.pages;
    const within = ({ points: p }: { points: readonly number[] }, [x0, y0, x1, y1]: readonly number[]): boolean => p.every((v, i) => (i % 2 ? v >= y0! - 0.01 && v <= y1! + 0.01 : v >= x0! - 0.01 && v <= x1! + 0.01));
    expect(faces.flatMap((p) => [...(p.clouds ?? []).map((c) => c.lines), ...(p.lost ?? []).map((l) => [l])].map((l) => p.cells!.some((c) => l.every((x) => within(x, c.box)))))).toEqual(expect.not.arrayContaining([false]));
    // 창호표: 2층에 그대로 있는 창은 하나가 줄었고, 넓어진 창과 새 창은 새 종류다. 여는 쪽만 다른 문은 그대로 한 종류다
    expect(says('A-601')).toEqual([expect.stringMatching(/^W\d 창 1800 \| 더해진 것/), expect.stringMatching(/^W\d 창 1500 \| 개수: 2 → 1/), expect.stringMatching(/^W\d 가는 창 \| 더해진 것/)]);
    expect(says('A-602').map((s) => s.split(' | ')[0])).toEqual(['101 가족실', '102 침실', '201 서재']);
    expect(says('A-602')[0]).toContain('방 이름: 거실 → 가족실');
    // 나가는 길(96차): 칸막이가 밀려 멀어진 방 하나. 먼 귀에서 문의 가운데(1250, 200)까지와 벽의 반(100)이고, 0.01 m까지 올린다. 문이 없는 옆방과 2층은 그대로다
    const far = (x: number): string => (Math.ceil((Math.hypot(x - 1250, 5600) + 100) / 10 - 1e-6) / 100).toFixed(2);
    expect(says('A-609')).toEqual([`1층 | 101 가족실: ${far(4000)} m 나감 1 (D1 1층) → ${far(4500)} m 나감 1 (D1 1층)`]);
    expect(unseen).toEqual([]);
    const { pages, names, heads } = readBook(await (await drive(binder.pdf(pack, set, '2026-12-25', watch), watch.stopped)).text());
    const words = (q: Pdf): string[] => q.marks.filter(isText).map((t) => t.text);
    expect([pages.length, names.slice(0, 2)]).toEqual([pack.total, ['A-001 도면 목록', 'A-002 바뀐 곳의 목록']]);
    // 도면 목록의 수는 그 쪽들의 구름의 수다
    const firsts = pack.past!.firsts;
    expect(words(pages[0]!)).toContain('바뀐 곳');
    expect(firsts).toEqual(laid.counts.map((_, i) => 1 + laid.counts.slice(0, i).reduce((n, c) => n + c.clouds!.length, 0)));
    expect(words(pages[heads[names.indexOf('A-203 뒤')]!]!)).toContain(String(firsts[3]));
    // DXF: 구름과 번호와 빠진 것이 저마다의 도면층에
    const dxf = await (await drive(binder.dxf(pack, set, '2026-12-25', watch), watch.stopped)).text();
    const on = (layer: string): number => dxf.split(`\r\n  8\r\n${layer}\r\n`).length - 1;
    expect([on(CHANGE_LAYERS.number[0]), on(CHANGE_LAYERS.cloud[0]) >= clouds, on(CHANGE_LAYERS.lost[0]) > 0]).toEqual([clouds * 2, true, true]);
    expect(changesCsv(items, [{ sheet: '', what: '벽', how: '속성' }]).slice(-1)).toEqual([['', '(도면에 보이지 않음)', '벽', '속성']]);
  });
  it('달라진 칸이 있는 쪽을 빼도(95차) 달라진 것은 번호 없이 목록에 남고, 옮긴 차례와 바꾼 번호는 목록과 표제란이 함께 따른다', async () => {
    const set = new SheetSet(p.o.index.lengthUnit, boxes);
    const binder = new DrawSet(p.host, p.counted, '집.ifc', p.o.index.lengthUnit);
    const ask: SetAsk = { laid: DrawSet.bare(papersOf({ paper: 'A4', way: 'wide' })[0]!), titles: [], nos: [], tables: ['interiors', 'joinery'], marks: false, walls: false, frames: false, decks: false, missing: [], past: { rev: p.rev, only: true }, seq: ['joinery', 'interiors'], number: (l) => l.map((_, i) => `S${i + 1}`) };
    const put = async (more: Partial<SetAsk> = {}): Promise<SetPlaced> => (await drive(binder.place({ ...ask, ...more }, set, watch), watch.stopped)) as SetPlaced;
    /** 목록에 적힌 달라진 것들: 번호를 단 줄과, 어느 쪽에도 보이지 않는다고 적은 줄 */
    const says = ({ past }: SetPlaced): string[] => [...new Set([...past!.items, ...past!.unseen].map((i) => i.what.replace(' (앞 판의 자리)', '')))].sort();
    const whole = await put();
    const pages = whole.tables.find((t) => t.which === 'interiors')!.placed.pages;
    const at = pages.findIndex((x) => x.clouds?.length);
    // 지문은 쪽에 적힌 글의 것이라 구름을 둘러도 같다
    const less = await put({ drop: new Map([['interiors', new Set([printOf(pages[at]!)])]]) });
    expect([pages.length > 1, says(less), whole.total - less.total, less.past!.clouds < whole.past!.clouds]).toEqual([true, says(whole), 1, true]);
    const lead = less.total - (pages.length - 1);
    const { names, pages: made } = readBook(await (await drive(binder.pdf(less, set, '2026-12-25', watch), watch.stopped)).text());
    expect([names, made.map((q) => q.marks.filter(isText).map((t) => t.text)).map((l) => l[l.indexOf('도면 번호') + 1])]).toEqual([['S1 도면 목록', 'S2 바뀐 곳의 목록', 'S3 창호표', 'S4 전개도'], made.map((_, i) => (i ? (i === lead - 1 ? 'S3' : i < lead ? 'S2' : 'S4') : 'S1'))]);
  });
});

describe('구름이 없어야 하는 것', () => {
  it.each([
    ['높이만 낮춘 칸막이와 속성', { ...SAME, ph: 2400, fire: true }, {}, undefined, {}, ['남쪽 1', '칸막이 1']],
    ['다시 내보내 GlobalId가 모두 바뀐 파일', SAME, { from: 700, by: 2 }, (g: number) => String(g).padStart(22, '1'), {}, []],
    ['GlobalId가 바뀌고 식탁만 옮긴 파일', { ...SAME, table: 1600 }, {}, (g: number) => String(g).padStart(22, '1'), { '1층': ['식탁'] }, ['식탁']],
    ['통째로 옮기고 돌린 모형', SAME, { move: [30000, -8000, 500] as [number, number, number], spin: 90 }, undefined, {}, []],
  ] as const)('%s', async (_, spec, more, guid, seen, rows) => {
    const p = await pair(house(spec as Spec, more, guid), house(SAME));
    try {
      expect([await clouded(p), p.rev.rows.map((r) => r.name).sort()]).toEqual([seen, rows]);
    } finally {
      p.close();
    }
  });
  it('층의 높이만 달라지면 평면은 그대로이고 입면도의 위층만 두른다. 짝이 되는 요소가 없는 파일은 견주지 않는다', async () => {
    const p = await pair(house({ ...SAME, rise: 3300 }), house(SAME));
    try {
      const got = await clouded(p);
      expect([Object.keys(got), Object.values(got).flat().filter((n) => / 1$|^1\d\d$|식탁/.test(n))]).toEqual([['앞', '오른쪽', '뒤', '왼쪽'], []]);
      expect(howOf(p.rev.rows.find((r) => r.name === '지붕')!)).toContain('300 mm');
    } finally {
      p.close();
    }
    await expect(pair(house(SAME), file(Array.from({ length: 4 }, (_, i): Part => ({ g: 9001 + i, cls: 'IFCBEAM', name: `다른 것 ${i}`, at: [i * 900, 0, 0], size: [100 + i, 100, 100] }))))).rejects.toBeInstanceOf(Strangers);
  });
});

it('방의 글은 식탁의 선을 비켜 놓이고, 비킬 자리가 없으면 종이에서 비운다고 표시한다. 선이 지나지 않는 방은 그대로다', async () => {
  const room = (n: number, x: number): Part => ({ g: n, name: `10${n}`, cls: 'IFCSPACE', at: [x, 200, 0], size: [4800, 3800, 2600], tail: `'방',.ELEMENT.,.INTERNAL.,$` });
  const thing = (g: number, cls: string, x: number, y: number, w: number, d: number, z: number, h: number): Part => ({ g, cls, at: [x, y, z], size: [w, d, h], tail: '$' });
  const grid = Array.from({ length: 18 }, (_, i) => (i < 10 ? thing(50 + i, 'IFCBEAM', 15400 + i * 500, 200, 100, 3800, 2300, 200) : thing(50 + i, 'IFCBEAM', 15200, 200 + (i - 9) * 450, 4800, 80, 2300, 200)));
  const o = await opened(file([{ g: 9, size: [20200, 200, 2800] }, room(1, 200), room(2, 5200), room(3, 10200), room(4, 15200), thing(20, 'IFCFURNISHINGELEMENT', 2200, 1900, 1000, 700, 0, 750), thing(21, 'IFCBEAM', 5200, 2000, 4800, 200, 2300, 300), ...grid]));
  try {
    const d = (await sheetPicks({ index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c }, VIEW, null, false).picks[0]!.draw(false, () => false))!;
    for (const least of [undefined, 0.64]) {
      const { plan } = d.dress(false, { size: 1, wide: (s) => s.length * 0.7, ...(least ? { least } : {}) });
      const at = plan.rooms!.map((r) => ({ y: (r.lines[0]!.y + r.lines.at(-1)!.y) / 2, x: r.lines[0]!.x, over: !!r.over, size: r.lines[0]!.height }));
      // 식탁이 가운데인 방은 식탁의 밖으로, 보가 지나는 방은 보의 위나 아래로, 빈 방은 가운데 그대로
      const clear = (i: number, [x0, y0, x1, y1]: readonly number[]): boolean => plan.rooms![i]!.lines.every((l) => l.x + l.width / 2 <= x0! || l.x - l.width / 2 >= x1! || l.y + l.height / 2 <= y0! || l.y - l.height / 2 >= y1!);
      expect([clear(0, [2200, 1900, 3200, 2600]), clear(1, [5200, 2000, 10000, 2200]), at.map((a) => a.over)]).toEqual([true, true, [false, false, false, true]]);
      expect([Math.round(at[2]!.x), at[0]!.size, at[1]!.size]).toEqual([12600, 200, 200]);
    }
    expect(northOf({ lengthUnit: o.index.lengthUnit, north: 0 }, { ...d.cut })).toEqual([-0, 1]);
    const turned = (await sheetPicks({ index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c }, { ...VIEW, turn: 90 }, null, false).picks[0]!.draw(false, () => false))!;
    // 90° 돌린 도면에서 북쪽은 오른쪽이다
    expect(northOf({ lengthUnit: o.index.lengthUnit, north: 0 }, turned.cut)!.map((v) => Math.round(v * 1e6) / 1e6)).toEqual([1, 0]);
  } finally {
    o.c.dispose();
  }
});

it('가까운 토막은 한 덩어리로 묶고 먼 것은 가르며, 둘러선 것은 속을 비운다. 구름의 호는 밖으로 부푼다', () => {
  const box = (x: number, y: number, w: number, h: number, row: number) => ([[x, y, x + w, y], [x + w, y, x + w, y + h], [x + w, y + h, x, y + h], [x, y + h, x, y]] as const).map((seg) => ({ seg, row }));
  const near = blobsOf([...box(0, 0, 1, 1, 0), ...box(1.3, 0, 1, 1, 1), ...box(9, 0, 1, 1, 2)], 1);
  expect(near.map((b) => [b.rows, b.loops.length])).toEqual([[[0, 1], 1], [[2], 1]]);
  const ring = blobsOf(box(0, 0, 12, 9, 0), 1);
  expect(ring.map((b) => b.loops.length)).toEqual([2]);
  const { points } = scallop(near[1]!.loops[0]!, 1);
  const outside = points.filter((v, i) => (i % 2 ? v < 0 || v > 1 : v < 9 || v > 10)).length;
  expect([points.length > 60, outside > 0, Math.min(...points.filter((_, i) => i % 2)) < -0.16]).toEqual([true, true, true]);
});

it('구름의 둘레는 글을 지나지 않는다: 길게 지나면 글까지 안고, 짧게 지나거나 다른 구름에 붙으면 글의 자리를 비운다. 속이 빈 고리는 안쪽을 두르지 않는다', () => {
  type Box = [number, number, number, number];
  const box = (x: number, y: number, w: number, h: number, row: number) => ([[x, y, x + w, y], [x + w, y, x + w, y + h], [x + w, y + h, x, y + h], [x, y + h, x, y]] as const).map((seg) => ({ seg, row }));
  const drawn = (traces: Parameters<typeof blobsOf>[0], texts: Box[], lines: number[] = []) => cloudsOver(blobsOf(traces, 1, texts), PLAIN, 1, texts, lines).map((c) => c.lines.slice(0, -1));
  /** 호의 점들이 글의 속에 드는 수 */
  const inside = (all: ReturnType<typeof drawn>, texts: readonly Box[]): number => all.flat().flatMap(({ points: p }) => p.flatMap((_, i) => (i % 2 ? [] : texts.filter((b) => p[i]! > b[0] && p[i]! < b[2] && p[i + 1]! > b[1] && p[i + 1]! < b[3])))).length;
  // 둘러선 것의 안쪽 고리를 따라 누운 치수: 고리가 그 글을 안고 닫힌다
  const along: Box = [5, 8.55, 6.4, 8.8];
  const held = [6, 4, 7, 4];
  const grown = drawn(box(0, 0, 12, 9, 0), [along], held);
  expect([grown.map((l) => l.map((x) => x.closed)), inside(grown, [along])]).toEqual([[[true, true]], 0]);
  // 고리를 가로지르는 글과, 두 구름 사이에 낀 글: 둘레를 비운다
  const across: Box = [11.5, 4, 11.8, 4.3];
  const wedge: Box = [1.05, 0.2, 2.15, 0.5];
  for (const [traces, text] of [[box(0, 0, 12, 9, 0), across], [[...box(0, 0, 1, 1, 0), ...box(2.2, 0, 1, 1, 1)], wedge]] as const) {
    const cut = drawn(traces, [text], held);
    expect([cut.flat().some((l) => !l.closed), inside(cut, [text])]).toEqual([true, 0]);
  }
  expect([drawn(box(0, 0, 12, 9, 0), []), drawn(box(0, 0, 12, 9, 0), [], held)].map((l) => l[0]!.length)).toEqual([1, 2]);
});

it('종류의 짝은 번호가 아니라 요소로 맞춘다: 번호만 밀린 종류는 달라진 것이 아니다', () => {
  const head = ['번호', '타입의 이름', '개수'];
  const [was, now] = [{ of: new Map([[1, 'W1'], [2, 'W2'], [3, 'W2']]), csv: [head, ['W1', '가', 1], ['W2', '나', 2]], col: 0 }, { of: new Map([[11, 'W1'], [14, 'W2'], [12, 'W3'], [13, 'W3']]), csv: [head, ['W1', '가', 1], ['W2', '다', 1], ['W3', '나', 2]], col: 0 }];
  const pairs = new Map([[11, 1], [12, 2], [13, 3]]);
  expect(kindDiff(now, was, new Map([[14, 0]]), pairs)).toEqual({ changes: [{ key: 'W2', what: 'W2 다', how: '더해진 것' }], renamed: [['W2', 'W3']] });
  const less = { ...now, of: new Map([[11, 'W1'], [14, 'W2'], [12, 'W3']]), csv: [...now.csv.slice(0, 3), ['W3', '나', 1]] };
  expect(kindDiff(less, was, new Map([[14, 0]]), pairs).changes[1]).toEqual({ key: 'W3', what: 'W3 나', how: '개수: 2 → 1 · 번호: W2 → W3' });
  expect(remarked('W2 ×2 · D1', new Map([['W2', 'W3']]))).toBe('W3 ×2 · D1');
});
