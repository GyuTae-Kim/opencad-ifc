// @vitest-environment jsdom
/** 떨어진 거리 찾기(45차 — clash.ts의 ask.gap과 clashview.ts의 「가까운 곳」). 거리의 셈 자체는 clashgeom.test.ts에서 본다 */
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '../../site/i18n.mjs';
import { clashCsv, KINDS, named, sizeText, WHYS, type ClashAsk, type ClashResult } from '../../src/app/clash';
import { aim, eyeOf } from '../../src/app/clashaim';
import { finish, trianglesOf } from '../../src/app/clashgeom';
import { SeenPairs } from '../../src/app/clashseen';
import { until } from './fakes';
import { beam, button, find, names, notes, panel, PIPE, rows, sources, start } from './clashes';
import { file, G, type Opts, type Part } from './house';

vi.mock('../../src/ifc/geom/jobs', async (load) => (await import('./roomy')).roomy(await load()));

afterEach(() => {
  document.body.innerHTML = '';
  localStorage.clear();
});

const line = (r: ClashResult, i: number): string => {
  const x = r.row(i);
  return [`${named(r, x.a).name}↔${named(r, x.b).name}`, sizeText(x), KINDS[x.kind], ...(x.why ? [WHYS[x.why]] : [])].join(' ');
};
const said = (r: ClashResult): string[] => Array.from({ length: r.count }, (_, i) => line(r, i));
const near = async (texts: string[], ask: Partial<ClashAsk> = {}): Promise<ClashResult> => find(await sources(...texts), { gap: 0.05, ...ask });
const within = async (parts: Part[], o: Opts = {}, ask?: Partial<ClashAsk>): Promise<string[]> => said(await near([file(parts, o)], ask));
const duct = (g: number, name: string, at: [number, number, number], size: [number, number, number]): Part => ({ g, name, cls: 'IFCDUCTSEGMENT', at, size });

describe('가까운 짝', () => {
  it('정한 거리보다 가까운 것만 가까운 것부터. 겹친 짝은 넣지 않고 세며, 맞닿은 것은 당연하다', async () => {
    const parts = [
      beam(20, '보', [0, 0, 0], [1000, 200, 200]),
      beam(21, '옆 보', [100, 240, 0], [500, 200, 200]),
      // 모서리끼리: √(30² + 16²) = 34
      beam(22, '윗 보', [700, 216, 230], [200, 200, 200]),
      beam(23, '먼 보', [0, -250, 0], [1000, 200, 200]),
      beam(24, '겹친 보', [900, 50, 50], [500, 50, 50]),
      beam(25, '이은 보', [-500, 0, 0], [500, 200, 200]),
    ];
    const r = await near([file(parts)]);
    expect(said(r)).toEqual(['보↔이은 보 0 mm 맞닿음 맞닿은 것', '보↔윗 보 34 mm 떨어짐', '보↔옆 보 40 mm 떨어짐']);
    // 정한 거리(50 mm)와 같은 먼 보는 넣지 않는다
    expect([r.over, r.elements, r.row(1).depth]).toEqual([1, 6, expect.closeTo(-0.034, 6)]);
    expect((await within(parts, {}, { gap: 0.0501 })).at(-1)).toBe('보↔먼 보 50 mm 떨어짐');
    // 두 점의 사이가 그 거리다
    const x = r.row(1);
    expect([x.at, x.to!].map((p) => p.map((v) => Math.round(v * 1000)).slice(1))).toEqual([[200, 200], [216, 230]]);
  });
  it('벽 구멍을 지나는 관은 구멍 벽까지, 벽 위의 관은 벽까지. 파일을 돌리고 반올림해도 1 mm 안이다', async () => {
    const parts: Part[] = [
      { g: 20, name: '벽', at: [0, 0, 0], size: [6000, 200, 3000], hole: 1000 },
      // 구멍은 x 1000~1900: 왼쪽 벽까지 40
      duct(21, '구멍의 덕트', [1040, -500, 500], [300, 1200, 200]),
      duct(22, '벽 옆 덕트', [3000, 225, 500], [2000, 300, 300]),
    ];
    expect(await within(parts)).toEqual(['벽↔벽 옆 덕트 25 mm 떨어짐', '벽↔구멍의 덕트 40 mm 떨어짐']);
    const spun: Opts = { unit: 'm', digits: 3, spin: 23.7, move: [12345.6, -7654.3, 0] };
    expect(await within(parts, spun)).toEqual(['벽↔벽 옆 덕트 25 mm 떨어짐', '벽↔구멍의 덕트 40 mm 떨어짐']);
    // 돌린 점을 하나하나 반올림한 파일(구멍 없이)
    for (const digits of [3, 5]) {
      const got = await within([{ ...parts[0]!, hole: undefined }, parts[2]!], { ...spun, digits, inPoints: true });
      expect(got.map((t) => t.replace(/ [\d.]+ mm/, ''))).toEqual(['벽↔벽 옆 덕트 떨어짐']);
      expect(Math.abs(Number(/([\d.]+) mm/.exec(got[0]!)![1]) - 25)).toBeLessThan(1.5);
    }
  });
  it('단위와 원점이 다른 두 파일, 큰 측량 좌표에서도 같은 거리다', async () => {
    const walls: Part[] = [{ g: 20, name: '벽', at: [0, 0, 0], size: [6000, 200, 3000], hole: 1000 }];
    const pipes = [duct(30, '덕트', [3000, 232, 500], [2000, 400, 300]), duct(31, '든 덕트', [100, 190, 500], [800, 400, 300])];
    for (const o of [{}, { move: [312345678.25, 4123456789.5, 45678.125] }] as Opts[]) {
      const r = await near([file(walls, o), file(pipes, { ...o, unit: 'm' })]);
      expect([said(r), r.over]).toEqual([['벽↔덕트 32 mm 떨어짐'], 1]);
    }
  });
  it('관·덕트가 벽·보에 닿은 것은 여유가 없는 것이라 빼지 않고, 설비끼리나 부재끼리 닿은 것은 뺀다', async () => {
    const parts: Part[] = [
      { g: 20, name: '벽', at: [0, 0, 0], size: [3000, 200, 3000] },
      duct(21, '붙은 덕트', [500, 200, 500], [1000, 300, 300]),
      duct(22, '이은 덕트', [1500, 200, 500], [1000, 300, 300]),
      { g: 23, name: '벽등', cls: 'IFCLIGHTFIXTURE', at: [100, 200, 2000], size: [200, 50, 200] },
      { g: 24, name: '문', cls: 'IFCDOOR', at: [2700, 220, 0], size: [200, 40, 2000], tail: '$,$,$,$,$,$' },
    ];
    expect((await within(parts, { rels: [['IFCRELCONNECTSELEMENTS', '$,@20,@24']] })).sort()).toEqual([
      '벽↔문 20 mm 떨어짐 이어 놓은 요소',
      '벽↔벽등 0 mm 맞닿음 맞닿은 것',
      '벽↔붙은 덕트 0 mm 맞닿음',
      '벽↔이은 덕트 0 mm 맞닿음',
      '붙은 덕트↔이은 덕트 0 mm 맞닿음 맞닿은 것',
    ]);
  });
});

describe('이음쇠를 사이에 둔 설비', () => {
  const run = (g: number, name: string, at: [number, number, number], len: number, turn = 0, round = 50): Part => ({ g, name, cls: 'IFCPIPESEGMENT', at, round, size: [len, 0, 0], ...(turn ? { turn } : {}) });
  const fit = (g: number, name: string, at: [number, number, number], size: [number, number, number], cls = 'IFCPIPEFITTING'): Part => ({ g, name, cls, at, size });
  /** 짝마다 포트 둘을 달아 잇는다 */
  const tied = (...pairs: [number, number][]): { parts: Part[]; rels: [string, string][] } => ({
    parts: pairs.flatMap((_, i) => [0, 1].map((k): Part => ({ g: 40 + i * 2 + k, cls: 'IFCDISTRIBUTIONPORT', bare: true, storey: 0, tail: '.SOURCEANDSINK.,.PIPE.,$' }))),
    rels: pairs.flatMap(([a, b], i): [string, string][] => [['IFCRELNESTS', `@${a},(@${40 + i * 2})`], ['IFCRELNESTS', `@${b},(@${41 + i * 2})`], ['IFCRELCONNECTSPORTS', `@${40 + i * 2},@${41 + i * 2},$`]]),
  });
  /** 관끼리만 견준다: 고르지 않은 이음쇠로 이어졌는지 본다 */
  const runs = { classes: ['IfcPipeSegment', 'IfcPipeSegment'] } as const;
  const JOIN = '이음쇠를 사이에 두고 이어진 설비';

  it('엘보의 두 관은 포트가 없어도 이어진 것이고, 엘보가 없거나 닿지 않으면 가까운 것이다', async () => {
    const two = [run(20, '관1', [-2000, 0, 0], 2000), run(21, '관2', [80, 50, 0], 2000, 90)];
    const elbow = fit(22, '엘보', [0, -50, -50], [130, 100, 100]);
    const r = await near([file([...two, elbow])], runs);
    expect([said(r), r.elements]).toEqual([[`관1↔관2 30 mm 떨어짐 ${JOIN}`], 2]);
    expect(await within(two, {}, runs)).toEqual(['관1↔관2 30 mm 떨어짐']);
    expect(await within([...two, { ...elbow, at: [0, -50, 60] }], {}, runs)).toEqual(['관1↔관2 30 mm 떨어짐']);
    // 밸브를 끼운 관도 같다. 다른 파일의 이음쇠로는 알 수 없다
    const valve = [run(20, '관1', [-2000, 0, 0], 2000), run(21, '관2', [45, 0, 0], 2000)];
    expect(await within([...valve, fit(22, '밸브', [0, -60, -60], [45, 120, 120], 'IFCVALVE')], {}, runs)).toEqual([`관1↔관2 45 mm 떨어짐 ${JOIN}`]);
    expect(said(await near([file(valve.slice(0, 1)), file(valve.slice(1))], runs))).toEqual(['관1↔관2 45 mm 떨어짐']);
  });
  it('엘보 – 짧은 관 – 엘보로 돌아간 두 관은 포트로 안다', async () => {
    const parts = [run(20, '관1', [-1000, 0, 0], 1000, 0, 20), fit(21, '엘보1', [0, -20, -20], [40, 40, 40]), run(22, '짧은 관', [20, 20, 0], 10, 90, 15), fit(23, '엘보2', [0, 30, -20], [40, 40, 40]), run(24, '관2', [40, 50, 0], 1000, 0, 20)];
    const t = tied([20, 21], [21, 22], [22, 23], [23, 24]);
    const pick = async (p: Part[], o: Opts = {}): Promise<string[]> => (await within(p, o, runs)).filter((x) => x.startsWith('관1↔관2'));
    expect(await pick([...parts, ...t.parts], { rels: t.rels })).toEqual([`관1↔관2 41.2 mm 떨어짐 ${JOIN}`]);
    expect(await pick(parts)).toEqual(['관1↔관2 41.2 mm 떨어짐']);
  });
  it('이어졌어도 나란히 가며 가까운 관은 빼지 않는다: 한 헤더에서 나온 두 관, 유턴한 두 관, 덕트를 사이에 둔 위아래 관', async () => {
    const pair = [run(20, '관1', [0, 0, 0], 3000), run(21, '관2', [0, 140, 0], 2000)];
    const head = fit(22, '헤더', [-200, -100, -100], [200, 400, 200]);
    const t = tied([20, 22], [21, 22]);
    expect(await within([...pair, head], {}, runs)).toEqual(['관1↔관2 40 mm 떨어짐']);
    expect(await within([...pair, head, ...t.parts], { rels: t.rels }, runs)).toEqual(['관1↔관2 40 mm 떨어짐']);
    const bend = [fit(23, '엘보1', [-80, -50, -50], [80, 100, 100]), run(24, '짧은 관', [-40, 50, 0], 40, 90, 30), fit(25, '엘보2', [-80, 90, -50], [80, 100, 100])];
    const u = tied([20, 23], [23, 24], [24, 25], [25, 21]);
    expect((await within([...pair, ...bend, ...u.parts], { rels: u.rels }, runs)).filter((x) => x.startsWith('관1↔관2'))).toEqual(['관1↔관2 40 mm 떨어짐']);
    const deck = [run(20, '관1', [0, 0, 90], 3000), run(21, '관2', [0, 0, -50], 3000), duct(22, '덕트', [0, -200, 0], [3000, 400, 40])];
    expect(await within(deck, {}, runs)).toEqual(['관1↔관2 40 mm 떨어짐']);
  });
});

// ───────────────────────── 화면 ─────────────────────────

const ARCH = file([{ g: 20, name: '벽', at: [0, 0, 0], size: [6000, 200, 3000] }, { g: 21, name: '이은 벽', at: [6000, 0, 0], size: [500, 200, 3000] }]);
const PIPES: Part[] = [{ g: 30, name: '뚫은 관', ...PIPE, at: [4000, -500, 1500], round: 50, size: [1200, 0, 0] }, duct(31, '덕트', [3000, 240, 500], [500, 400, 300]), duct(32, '붙은 덕트', [1000, 200, 500], [500, 400, 300])];
const MEP = file(PIPES);
const field = (): HTMLInputElement => panel().querySelector<HTMLInputElement>('.clash-least input')!;
const badges = (i: number): string[] => [...rows()[i]!.querySelectorAll<HTMLElement>('.badge')].filter((b) => !b.hidden).map((b) => b.textContent!);

/** 틈의 가운데 p에서 나간 반직선이 벽(y 0~0.2)과 덕트(x 3~3.5 · y 0.24~0.64 · z 0.5~0.8)를 지나지 않는지: 1 cm마다 본다 */
const sees = (e: readonly number[], p: readonly number[]): boolean =>
  Array.from({ length: 600 }, (_, i) => p.map((v, k) => v + (e[k]! * i) / 100) as [number, number, number]).every(([x, y, z]) => !(y > 0 && y < 0.2 && z < 3 && x > 0 && x < 6) && !(x > 3 && x < 3.5 && y > 0.24 && y < 0.64 && z > 0.5 && z < 0.8));

describe('볼 방향', () => {
  const slab = (z: number, h: number): Float64Array => finish(trianglesOf({ id: 's', color: [1, 1, 1, 1], positions: new Float32Array([-2, -2, z, 2, -2, z, 2, 2, z, -2, 2, z, -2, -2, z + h, 2, -2, z + h, 2, 2, z + h, -2, 2, z + h]), indices: new Uint32Array([0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 2, 3, 7, 2, 7, 6, 1, 2, 6, 1, 6, 5, 3, 0, 4, 3, 4, 7]) }));
  it('나란한 두 판 사이는 틈에 곧은 쪽에서, 아무 데서도 안 보이면 선이 보이는 쪽에서 본다', () => {
    const pair = [slab(0, 0.2), slab(0.24, 0.2)];
    const at = aim(pair, [0, 0, 0.2], [0, 0, 0.24], { yaw: 0.6, pitch: 0.5 });
    expect(Math.abs(at.pitch)).toBeLessThan(1e-6);
    // 옆이 막힌 틈
    const wall = slab(-1, 3).map((v, i) => (i % 3 === 2 ? v : v * 1.5));
    const shut = aim([...pair, wall], [0, 0, 0.2], [0, 0, 0.24], { yaw: 0.6, pitch: 1.4 });
    expect(Math.abs(eyeOf(shut)[2])).toBeLessThan(0.81);
    // 맞닿은 점: 트인 쪽이면 보던 방향 그대로, 넓이 없는 삼각형은 가리지 않는다
    const now = { yaw: 0.6, pitch: 0.5 };
    expect(aim([slab(0, 0.2), new Float64Array(9)], [2, 0, 0.2], [2, 0, 0.2], now)).toEqual({ yaw: expect.closeTo(0.6, 9), pitch: expect.closeTo(0.5, 9) });
  });
});

describe('「가까운 곳」', () => {
  it('고르면 칸이 거리로 바뀌고, 찾은 짝을 누르면 두 요소를 가르고 두 점을 잇는 치수선을 그린다. 끄면 걷는다', async () => {
    const { view, search } = await start(ARCH, MEP);
    expect([button('겹친 곳').getAttribute('aria-pressed'), panel().querySelector('.clash-least')!.textContent, field().value]).toEqual(['true', '최소 깊이mm', '3']);
    button('가까운 곳').click();
    expect([button('겹친 곳').getAttribute('aria-pressed'), button('가까운 곳').getAttribute('aria-pressed'), panel().querySelector('.clash-least')!.textContent, field().value]).toEqual(['false', 'true', '떨어진 거리mm', '50']);
    await search();
    expect(notes()).toEqual(['요소 5개에서 50 mm보다 가까운 짝 2개', '겹친 짝 1개는 넣지 않았습니다. 겹친 곳 찾기']);
    expect(rows().map((r, i) => [...names(r), ...badges(i)])).toEqual([['벽', '붙은 덕트', '0 mm', '맞닿음'], ['벽', '덕트', '40 mm', '떨어짐']]);
    expect([button('떨어짐 1개').disabled, button('맞닿음 1개').disabled]).toEqual([false, false]);
    rows()[1]!.click();
    expect([...view.looks.values()].filter((l) => l?.color).length).toBe(2);
    const [n] = view.notes as { kind: string; a: number[]; b: number[]; label: string }[];
    expect([view.notes.length, n!.kind, n!.label, n!.a[1], n!.b[1]]).toEqual([1, 'distance', '40 mm', expect.closeTo(0.2, 6), expect.closeTo(0.24, 6)]);
    // 두 점의 가운데로 간다
    expect(view.camera.target![1]).toBeCloseTo(0.22, 6);
    expect(document.querySelector('.clash-legend')!.textContent).toContain('떨어진 거리40 mm');
    const text = panel().querySelector('.compare-detail')!.textContent!;
    expect(text).toMatch(/가장 가까운 두 점[\d.]+, 0\.200, [\d.]+ m[\d.]+, 0\.240, [\d.]+ m/);
    button('강조 끄기').click();
    expect(view.notes).toEqual([]);
    // 닿은 짝은 점 하나다
    rows()[0]!.click();
    expect(view.notes.map((x) => [x.kind, x.label])).toEqual([['point', '0 mm']]);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(view.notes).toEqual([]);
  });
  it('벽에 가린 틈은 두 요소 사이가 보이는 쪽으로 돌아서 보이고, 잘 보이는 쪽이면 보던 방향을 지킨다', async () => {
    const { view, search } = await start(ARCH, MEP);
    button('가까운 곳').click();
    await search();
    // 덕트는 벽 안쪽(+y)에 있다: 바깥(−y)에서 보면 벽이 가린다
    view.camera = { yaw: 0, pitch: 0.4, fovY: 0.8 };
    rows()[1]!.click();
    const e = eyeOf(view.camera);
    expect([Math.abs(e[1]) < 0.8, sees(e, view.camera.target!)]).toEqual([true, true]);
    button('강조 끄기').click();
    // 덕트의 끝을 안쪽에서 비스듬히
    view.camera = { yaw: Math.atan2(0.9, -0.25), pitch: 0.4, fovY: 0.8 };
    const own = { ...view.camera };
    button('다시 보기').click();
    expect([view.camera.yaw, view.camera.pitch]).toEqual([expect.closeTo(own.yaw, 9), expect.closeTo(own.pitch, 9)]);
  });
  it('휴대폰에서는 짝을 보는 동안만 겹친 파일의 목록을 감춘다(눕힌 것 45차, 세운 것 48차). 옮긴 파일이 있으면 그 수를 적은 머리는 남긴다(51차)', async () => {
    // jsdom은 화면 크기로 가르지 않으므로, 스타일의 고름이 실제 화면에 맞는지를 본다
    const [, rule, rest] = /@media \(max-width: 759px\), \(max-height: 500px\) \{\s*([^{}]+?)\s*\{\s*display: none;\s*\}\s*([^{}]+?)\s*\{\s*display: none;/.exec(readFileSync('src/app/clash.css', 'utf8'))! as unknown as [string, string, string];
    const { search } = await start(ARCH, MEP);
    button('가까운 곳').click();
    await search();
    expect([document.querySelectorAll('.over').length, document.querySelectorAll(rule).length]).toEqual([1, 0]);
    rows()[1]!.click();
    expect([...document.querySelectorAll(rule)]).toEqual([document.querySelector('.over')]);
    button('강조 끄기').click();
    expect(document.querySelectorAll(rule).length).toBe(0);
    button('자리 맞추기').click();
    const x = document.querySelector<HTMLInputElement>('.align-dlg input')!;
    x.value = '1';
    x.dispatchEvent(new Event('input'));
    button('적용').click();
    await search();
    expect(document.querySelectorAll(rest).length).toBe(0);
    rows()[1]!.click();
    const fold = document.querySelector('.over details')!;
    expect([document.querySelectorAll(rule).length, [...document.querySelectorAll(rest)]]).toEqual([0, [...fold.children].slice(1)]);
    expect(fold.children[0]!.textContent).toBe('겹친 파일1옮김 1개');
  });
  it('「겹친 곳 찾기」는 같은 파일에서 겹친 짝을 찾고, 앞에 정한 거리는 남는다. 당연히 가까운 짝은 켜면 보인다', async () => {
    const { search } = await start(ARCH);
    button('가까운 곳').click();
    field().value = '80';
    await search();
    expect(notes()).toEqual(['요소 2개에서 80 mm보다 가까운 짝 0개', '당연히 가까운 짝 1개를 뺐습니다. 맞닿은 것 1']);
    expect(panel().querySelector('.empty')!.textContent).toBe('이보다 가까운 곳을 찾지 못했습니다.');
    button('당연히 가까운 짝도 보기').click();
    expect([rows().map(names), badges(0)]).toEqual([[['벽', '이은 벽']], ['0 mm', '맞닿음', '당연히 가까움']]);
    const next = await start(ARCH, MEP);
    button('가까운 곳').click();
    field().value = '80';
    await next.search();
    button('겹친 곳 찾기').click();
    await until(() => rows().length === 1);
    expect([rows().map(names), badges(0), button('겹친 곳').getAttribute('aria-pressed'), field().value]).toEqual([[['벽', '뚫은 관']], ['98.1 mm', '파고듦'], 'true', '3']);
    button('가까운 곳').click();
    expect(field().value).toBe('80');
    field().value = '0';
    panel().querySelector<HTMLButtonElement>('.clash-go')!.click();
    expect(panel().querySelector('.clash-least [role="status"]')!.textContent).toBe('0.1 이상으로 넣어 주세요');
  });
  it('겹친 파일을 옮기면 새 자리에서 재고, CSV에는 거리와 두 점을 적는다', async () => {
    const { app, search } = await start(ARCH, file([duct(31, '덕트', [3000, 240, 500], [500, 400, 300])]));
    const csv = async (): Promise<string[][]> => {
      const r = (app as unknown as { clashPanel: { result: ClashResult } }).clashPanel.result;
      return (await clashCsv(r, Array.from({ length: r.count }, (_, i) => i), [10, 20, 30], (ko) => ko)).trim().split('\r\n').map((t) => t.split(','));
    };
    button('가까운 곳').click();
    await search();
    const [head, one] = await csv();
    expect(head).toEqual(['떨어진 거리 (mm)', '가까운 꼴', '당연히 가까움', '파일 1', '클래스 1', '이름 1', 'GlobalId 1', '파일 2', '클래스 2', '이름 2', 'GlobalId 2', 'X1 (m)', 'Y1 (m)', 'Z1 (m)', 'X2 (m)', 'Y2 (m)', 'Z2 (m)']);
    expect([one!.slice(0, 3), one![6], one![10], one![12], one![15]]).toEqual([['40', '떨어짐', ''], G(20), G(31), '20.2', '20.24']);
    button('자리 맞추기').click();
    const y = document.querySelectorAll<HTMLInputElement>('.align-grid input')[1]!;
    y.value = '-28';
    y.dispatchEvent(new Event('input'));
    button('적용').click();
    await search();
    expect(badges(0)).toEqual(['12 mm', '떨어짐']);
    expect((await csv())[1]!.slice(15, 16)).toEqual(['20.212']);
  });
  it('살핌은 간섭과 따로 남고, 더 가까워지면 다시 살필 것으로 본다. 이슈에는 거리를 적는다', async () => {
    const first = await start(ARCH, MEP);
    button('가까운 곳').click();
    await first.search();
    rows()[1]!.click();
    button('살핌', panel()).click();
    expect([badges(1), Object.values(JSON.parse(localStorage.getItem('opencad-ifc.near-seen')!) as object), localStorage.getItem('opencad-ifc.clash-seen')]).toEqual([['40 mm', '떨어짐', '살핌'], [-40], null]);
    button('이슈로 적기', panel()).click();
    await until(() => !!document.querySelector('dialog.issue-dlg'));
    expect(document.querySelector<HTMLInputElement>('dialog input[type="text"]')!.value).toBe('떨어진 거리: 벽 ↔ 덕트');
    expect(document.querySelector<HTMLTextAreaElement>('dialog textarea')!.value.split('\n')[0]).toBe('떨어짐 · 40 mm');
    // 다시 내보낸 파일: 덕트가 12 mm까지 다가왔고, 같은 짝이 부딪힌 파일에서는 살핀 것이 아니다
    for (const [at, mode, want] of [[212, '가까운 곳', ['12 mm', '떨어짐', '살핀 뒤 가까워짐']], [180, '겹친 곳', ['20 mm', '파고듦']]] as const) {
      const next = await start(ARCH, file([duct(31, '덕트', [3000, at, 500], [500, 400, 300])]));
      button(mode).click();
      await next.search();
      expect(badges(0)).toEqual(want);
    }
    expect(new SeenPairs().state(`${G(20)} ${G(31)}`, 1)).toBeNull();
  });
  it('측정하던 중이면 끝내고 그리며, 그 뒤에 시작한 측정은 강조를 꺼도 지우지 않는다', async () => {
    const { app, view, search } = await start(ARCH, MEP);
    const inner = app as unknown as { setMeasure(kind: string | null): void; measureKind: string | null };
    button('가까운 곳').click();
    await search();
    inner.setMeasure('distance');
    rows()[1]!.click();
    expect([inner.measureKind, view.notes.length]).toEqual([null, 1]);
    inner.setMeasure('distance');
    expect(view.notes).toEqual([]);
    const mine = [{ kind: 'distance', a: [0, 0, 0], label: '1 m' }];
    view.notes = mine;
    button('강조 끄기').click();
    expect(view.notes).toBe(mine);
  });
});
