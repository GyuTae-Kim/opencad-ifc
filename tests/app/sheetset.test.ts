/**
 * 여러 층과 단면을 PDF 한 파일로(76차 — sheetset.ts · cutjobs.ts · pdf.ts PdfBook). 저장한 파일을 읽개(pdfread.ts)로 다시 읽어, 벽의 표(mm)에서 손으로 셈한 자리와 견준다.
 * 창과 메뉴, 층마다 혼자 저장한 것과 같은지는 sheetdlg.test.ts
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sheetPicks, type CutHost, type CutView } from '../../src/app/cutjobs';
import { sectionJob, type DxfJob } from '../../src/app/dxf';
import type { Inker } from '../../src/app/glyphink';
import { drive, SheetSet, type Leaf, type SetLaid } from '../../src/app/sheetset';
import type { SheetAsk } from '../../src/app/sheet';
import { Visibility } from '../../src/app/visibility';
import { file, type Opts, type Part } from './house';
import { opened, type Opened } from './modelcheck';
import { isText, readBook, type P2, type Pdf } from './pdfread';

const walls = (g: number, [x, y, w, d]: [number, number, number, number], more: Partial<Part> = {}): Part[] => [
  { g, name: '남', at: [x, y, 0], size: [w, 200, 3000], ...more },
  { g: g + 1, name: '북', at: [x, y + d - 200, 0], size: [w, 200, 3000], ...more },
  { g: g + 2, name: '서', at: [x, y + 200, 0], size: [200, d - 400, 3000], ...more },
  { g: g + 3, name: '동', at: [x + w - 200, y + 200, 0], size: [200, d - 400, 3000], ...more },
];
/** 8 × 6 m인 1층 위에, 오른쪽으로 2 m 내민 6 × 6 m인 2층 */
const TOWER: Part[] = [...walls(1, [0, 0, 8000, 6000], { material: '콘크리트' }), ...walls(21, [4000, 0, 6000, 6000], { storey: 2, material: '나무' })];

const boxes: Inker = { ink: (s) => ({ wide: 1.25 * s.length, lines: [[[0.1, 0], [1.1, 0], [1.1, 1], [0.1, 1], [0.1, 0]]] }) };
const ask = (o: Partial<SheetAsk> = {}): SheetAsk => ({ paper: 'A3', way: '', scale: 0, sized: true, ...o });
const hostOf = (o: Opened, vis = new Visibility(o.tree)): CutHost => ({ index: o.index, tree: o.tree, builder: o.b, vis, client: o.c });
const VIEW: CutView = { planned: null, narrow: false, turn: 0, grids: () => [] };
const cutX = (o: Opened, x: number): DxfJob => sectionJob([{ normal: [1, 0, 0], offset: x - o.index.shift[0], axis: 'x' }], null, o.index.shift, o.index.lengthUnit.toMetre)!;
const leavesOf = (o: Opened, now: DxfJob | null = null, host = hostOf(o), view = VIEW): Leaf[] =>
  sheetPicks(host, view, now, false).picks.map(({ job, house, draw }) => ({ name: job.title.storey ?? '단면', ...(house === undefined ? {} : { stack: house }), draw: (stopped) => draw(false, stopped), info: () => ({ file: '집.ifc', title: job.title.storey ?? '단면', date: '2026-12-25', unit: o.index.lengthUnit }) }));
/** 놓고 적어 다시 읽는다. told는 만들거나 적는다고 알린 것들 */
const make = async (o: Opened, leaves: Leaf[], a: Partial<SheetAsk>, keep?: number): Promise<{ at: SetLaid; pages: Pdf[]; names: string[]; text: string; told: string[] }> => {
  const told: string[] = [];
  const watch = { stopped: () => false, tell: (l: Leaf, i: number, n: number) => void told.push(`${l.name} ${i + 1}/${n}`) };
  const set = new SheetSet(o.index.lengthUnit, boxes, keep);
  const drawn = await drive(set.survey(leaves, watch), watch.stopped);
  const at = (await drive(set.place(drawn, ask(a), watch), watch.stopped))!;
  const text = await (await drive(set.pdf(at, '집.ifc', watch), watch.stopped)).text();
  return { at, text, told, ...readBook(text) };
};
/** 자른 벽(굵은 선)이 차지하는 네모: 왼쪽 · 아래 · 너비 · 높이(종이 mm) */
const heavy = (p: Pdf): number[] => {
  const all = p.marks.slice(p.marks.findIndex((m) => isText(m) && / = [\d.]+ mm$/.test(m.text)) + 1).flatMap((m): P2[] => (isText(m) || m.fill || Math.abs(m.width - 0.35) > 1e-6 ? [] : m.at.flat()));
  const [x, y] = [0, 1].map((k) => all.map((q) => q[k]!)) as [number[], number[]];
  return [Math.min(...x), Math.min(...y), Math.max(...x) - Math.min(...x), Math.max(...y) - Math.min(...y)].map((v) => Math.round(v * 100) / 100);
};

describe('한 건물의 층들', () => {
  let o: Opened;
  beforeAll(async () => void (o = await opened(file(TOWER))));
  afterAll(() => o.c.dispose());

  it('모든 쪽이 같은 축척이고, 벽이 종이의 같은 자리에 놓인다', async () => {
    const { pages, names, at } = await make(o, leavesOf(o), { scale: 50 });
    const [one, two] = pages.map(heavy) as [number[], number[]];
    // 2층은 x 4 m에서 시작한다: 80 mm 오른쪽
    expect([names, at.scale, one.slice(2), two.slice(2), Math.abs(two[0]! - one[0]! - 80) < 0.011, Math.abs(two[1]! - one[1]!) < 0.011]).toEqual([['1층', '2층'], 50, [160, 120], [120, 120], true, true]);
    // 세로로 놓은 A4에서 도면의 자리는 184 × 251 mm다: 8 m는 1:50, 6 m는 1:40까지 들어도 두 층을 겹쳐 담는 10 m는 1:60이다
    const list = leavesOf(o);
    const fit = async (l: Leaf[]): Promise<number> => (await make(o, l, { paper: 'A4', way: 'tall', sized: false })).at.scale;
    expect([await fit(list.slice(0, 1)), await fit(list.slice(1)), await fit(list)]).toEqual([50, 40, 60]);
  });

  it('도면을 들고 있지 않고 다시 만들어도 파일이 바이트까지 같다. 만들 때마다 몇 번째인지 알린다', async () => {
    const list = leavesOf(o, cutX(o, 5));
    const [kept, dropped] = [await make(o, list, { scale: 100 }), await make(o, list, { scale: 100 }, 0)];
    const turns = ['1층 1/3', '2층 2/3', '단면 3/3'];
    // 들고 있지 않으면 놓을 때도 다시 만든다
    expect([dropped.text === kept.text, kept.told, dropped.told]).toEqual([true, [...turns, ...turns], [...turns, ...turns, ...turns]]);
    expect(kept.pages.map((p) => p.marks.filter(isText).map((t) => t.text).slice(2, 6))).toEqual(['1층', '2층', '단면'].map((s, i) => ['도면', s, '쪽', `${i + 1}/3`]));
  });

  it('고른 축척으로 한 층이라도 들어가지 않으면 놓지 않고, 모두 들어가는 축척과 용지를 알린다', async () => {
    const watch = { stopped: () => false, tell: () => undefined };
    const set = new SheetSet(o.index.lengthUnit, boxes);
    const drawn = await drive(set.survey(leavesOf(o), watch), watch.stopped);
    expect(await drive(set.place(drawn, ask({ scale: 20 }), watch), watch.stopped)).toBeNull();
    const { smaller, larger } = await drive(set.other(drawn, ask({ scale: 20 }), watch), watch.stopped);
    // 10 × 6 m와 치수: 1:30이면 333 × 200과 둘레의 치수가 A3의 394 × 254에, 1:20이면 500 × 300이 A2의 568 × 374에 든다
    expect([smaller!.scale, larger!.paper.name, smaller!.leaves.length]).toEqual([30, 'A2', 2]);
  });

  it('이름이 긴 단면 하나가 들어가지 않으면 다음 축척에서는 그것부터 본다: 층마다 글자를 다시 놓지 않는다(84차)', async () => {
    const watch = { stopped: () => false, tell: () => undefined };
    const dressed: string[] = [];
    // 단면의 글이 1:200까지 용지보다 넓다
    const list = leavesOf(o, cutX(o, 5)).map((l): Leaf => ({ ...l, draw: async (s) => {
      const d = (await l.draw(s))!;
      return { ...d, *dressing(...how: Parameters<typeof d.dressing>) {
        const got = yield* d.dressing(...how);
        const scale = how[1] ? how[1].size * 80 : 0;
        if (scale) dressed.push(`${l.name} ${scale}`);
        return l.name === '단면' && scale && scale < 199 ? { ...got, plan: { ...got.plan, bounds: [-1e6, 0, 1e6, 1] as [number, number, number, number] } } : got;
      } };
    } }));
    const set = new SheetSet(o.index.lengthUnit, boxes);
    const drawn = await drive(set.survey(list, watch), watch.stopped);
    const at = await drive(set.place(drawn, ask({ way: 'wide' }), watch), watch.stopped);
    const [floors, cuts] = [(s: string) => !s.startsWith('단면'), (s: string) => s.startsWith('단면')].map((f) => dressed.filter(f).length);
    // 층은 처음 본 축척과 마지막 축척에서만
    expect([at!.scale, floors, cuts! > 3, at!.counts.length]).toEqual([200, 4, true, 3]);
  });

  it('그만두면 하던 일을 그치고, 만들던 도면은 다음에 다시 만든다', async () => {
    let stop = false;
    const made: string[] = [];
    const list = leavesOf(o).map((l): Leaf => ({ ...l, draw: (s) => (made.push(l.name), l.draw(s)) }));
    const set = new SheetSet(o.index.lengthUnit, boxes);
    const watch = { stopped: () => stop, tell: (l: Leaf) => void (stop = l.name === '2층') };
    await expect((async () => drive(set.survey(list, watch), watch.stopped))()).rejects.toThrow('취소했습니다');
    const again = { stopped: () => false, tell: () => undefined };
    expect([(await drive(set.survey(list, again), again.stopped)).length, made]).toEqual([2, ['1층', '2층', '2층']]);
  });
});

describe('무엇을 그리는지', () => {
  it('따로 숨긴 것은 켜지 않은 층에서도 빼고 세며, 고른 것만 보는 중이면 다른 층도 그 안의 것만 그린다', async () => {
    const o = await opened(file(TOWER));
    const id = async (...g: number[]): Promise<number[]> => [...(await o.c.byGuid(g.map((n) => String(n).padStart(22, '0'))))];
    const count = async (vis: Visibility, narrow: boolean): Promise<unknown[]> => {
      const { picks } = sheetPicks(hostOf(o, vis), { ...VIEW, narrow }, null, false);
      return Promise.all(picks.map(async (p) => [(await p.draw(false, () => false))?.dress(false).plan.elements.length ?? 0, p.hidden]));
    };
    const vis = new Visibility(o.tree);
    vis.hide(await id(2, 21, 22));
    const state = [[...vis.hidden], vis.isolated];
    expect(await count(vis, false)).toEqual([[3, 1], [2, 2]]);
    expect([[...vis.hidden], vis.isolated]).toEqual(state);
    // 고른 것만: 1층의 벽 둘과 2층의 벽 하나
    vis.showAll();
    vis.isolate(await id(1, 3, 23), '고른 것', true);
    expect(await count(vis, true)).toEqual([[2, 0], [1, 0]]);
    // X-ray로 옅게 그린 것과 상관없이 그 층의 것 모두
    vis.showAll();
    vis.xray = true;
    vis.selected = new Set(await id(1));
    expect(await count(vis, false)).toEqual([[4, 0], [4, 0]]);
    o.c.dispose();
  });

  it('바닥 높이를 모르는 층은 빼고 세고, 낮은 층부터 놓으며 단면은 끝에 온다', async () => {
    const o = await opened(file(TOWER));
    const index = { ...o.index, storeys: [...o.index.storeys].reverse() };
    const now = cutX(o, 5);
    const names = (h: CutHost, sure: boolean): unknown[] => { const { picks, lost } = sheetPicks(h, VIEW, now, sure); return [picks.map((p) => `${p.on ? '*' : ''}${p.job.title.storey ?? p.job.title.what}`), lost]; };
    expect([names({ ...hostOf(o), index }, false), names({ ...hostOf(o), index }, true)]).toEqual([[['*1층', '*2층', '단면 X'], 0], [['1층', '2층', '*단면 X'], 0]]);
    index.storeys = index.storeys.map((s) => (s.name === '2층' ? { ...s, elevation: NaN } : s));
    expect(names({ ...hostOf(o), index }, false)).toEqual([['*1층', '단면 X'], 1]);
    o.c.dispose();
  });

  it('다른 건물의 층은 저마다 종이의 가운데에 놓는다: 멀리 떨어져 있어도 작아지지 않는다', async () => {
    const blocks: Opts['blocks'] = [{ g: 700, name: 'A동', has: [1, 2, 3, 4] }, { g: 710, name: 'B동', has: [31, 32, 33, 34], move: [200_000, 0, 0] }];
    const o = await opened(file([...walls(1, [0, 0, 8000, 6000]), ...walls(31, [0, 0, 6000, 6000])], { blocks }));
    const { pages, names } = await make(o, leavesOf(o), { scale: 50, sized: false });
    const [a, b] = pages.map(heavy) as [number[], number[]];
    // 벽의 가운데가 같은 자리다
    expect([names, a.slice(2), b.slice(2), Math.abs(a[0]! + a[2]! / 2 - b[0]! - b[2]! / 2) < 0.02]).toEqual([['A동 · A동 1층', 'B동 · B동 1층'], [160, 120], [120, 120], true]);
    o.c.dispose();
  });
});
