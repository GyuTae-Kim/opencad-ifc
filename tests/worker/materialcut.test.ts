/**
 * 형상을 재질마다 나눈 물량(56차) — 진짜 모델 워커로. 답은 손셈이거나 상자의 칸을 더한 것이다(layercases.ts).
 * 나눌 자리가 하나로 정해지지 않는 것은 비우고 까닭을 말하는지, 몫의 합이 늘 요소의 부피인지를 함께 본다
 */
import { describe, expect, it } from 'vitest';
import type { Filter, MaterialSplit, ShapeQuantity } from '../../src/contracts';
import { AIR_LAYER, SHAPE_NAMES, UNNAMED_LAYER } from '../../src/contracts';
import { scheduleCsv } from '../../src/app/schedulecsv';
import { CUT_WHY } from '../../src/app/layersplit';
import { layerCase, random } from './layercases';
import { guid, measured, opened, solidIfc, type El } from './solidifc';

const near = (a: number, b: number, rel = 2e-5): boolean => Math.abs(a - b) <= rel * Math.max(Math.abs(b), 1e-6);
/** 「이름 부피 넓이 두께」의 목록. 나누지 못했으면 까닭 */
const said = (s: MaterialSplit | undefined): (string | number | undefined)[][] | string => (!s ? '없음' : (s.shares?.map((x) => [x.name, x.volume, x.area, x.thickness]) ?? s.reason!));
const volume = (q: ShapeQuantity): number | undefined => q.values.find((v) => v.key === 'volume')!.value;
const ALL: Filter = { k: 'tree', spatial: false };

const THREE: [string, number][] = [['콘크리트', 100], ['단열재', 50], ['벽돌', 90]];
const wall = { items: [{ box: [3000, 240, 2400] as const }] };
/** y가 0인 쪽을 깊이 100만큼 판 홈(1 × 1 m) */
const niche: El['cuts'] = [[[1000, 100, 1000], [500, 0, 500]]];
const { plate, thick, side, varies, spot, none } = CUT_WHY;
const L_WALL: [number, number][] = [[0, 0], [3000, 0], [3000, 200], [200, 200], [200, 2000], [0, 2000]];

describe('how the material is written × what the geometry is (hand-worked, mm model)', () => {
  type Row = [name: string, el: Omit<El, 'g'>, want: [string, number, number?, number?][] | string];
  const rows: Row[] = [
    ['곧은 벽', { ...wall, mat: { layers: THREE, use: [2, 1, 0] } }, [['콘크리트', 0.72, 7.2, 100], ['단열재', 0.36, 7.2, 50], ['벽돌', 0.648, 7.2, 90]]],
    // 홈이 콘크리트를 끝까지 판다: 두 면 다 1 m² 작다
    ['기준선이 가운데인 벽', { ...wall, line: [[0, 120], [3000, 120]], cuts: niche, mat: { layers: THREE, use: [2, 1, -120] } }, [['콘크리트', 0.62, 6.2, 100], ['단열재', 0.36, 7.2, 50], ['벽돌', 0.648, 7.2, 90]]],
    // 홈은 벽돌 90과 단열재 10을 판다
    ['거꾸로 쌓은 벽', { ...wall, cuts: niche, turn: 33, at: [2e8, 5.5e8, 0], mat: { layers: THREE, use: [2, -1, 240] } }, [['콘크리트', 0.72, 7.2, 100], ['단열재', 0.35, 7.2, 50], ['벽돌', 0.558, 6.2, 90]]],
    ['문 뚫린 벽', { ...wall, cuts: [[[900, 240, 2100], [500, 0, 0]]], mat: { layers: THREE, use: [2, 1, 0] } }, [['콘크리트', 0.531, 5.31, 100], ['단열재', 0.2655, 5.31, 50], ['벽돌', 0.4779, 5.31, 90]]],
    // 끝이 45°로 깎여 길이는 3 − y: 켜마다 두 면의 평균 × 두께 × 높이
    ['연귀로 깎인 벽', { items: [{ poly: [[0, 0], [3000, 0], [2760, 240], [0, 240]], h: 2400 }], mat: { layers: THREE, use: [2, 1, 0] } }, [['콘크리트', 2.95 * 0.24, 7.2, 100], ['단열재', 2.875 * 0.12, 6.96, 50], ['벽돌', 2.805 * 0.216, 6.84, 90]]],
    // 위가 2.4에서 3.0으로 오르는 벽: 앞면 8.1 m²
    ['위가 기운 벽', { items: [{ front: [[0, 0], [3000, 0], [3000, 3000], [0, 2400]], thick: 240 }], mat: { layers: THREE, use: [2, 1, 0] } }, [['콘크리트', 0.81, 8.1, 100], ['단열재', 0.405, 8.1, 50], ['벽돌', 0.729, 8.1, 90]]],
    // 3:4로 누운 벽: 면에 수직인 두께가 240, 비탈의 길이 3 m
    ['누운 벽', { items: [{ side: [[0, 0], [300, 0], [2100, 2400], [1800, 2400]], long: 3000 }], mat: { layers: THREE, use: [2, 1, 0] } }, [['콘크리트', 0.9, 9, 100], ['단열재', 0.45, 9, 50], ['벽돌', 0.81, 9, 90]]],
    ['ㄴ자 벽', { items: [{ poly: L_WALL, h: 2400 }], mat: { layers: [['콘크리트', 150], ['단열재', 50]], use: [2, 1, 0] } }, side],
    ['ㄴ자 벽이지만 재질은 하나', { items: [{ poly: L_WALL, h: 2400 }], mat: { layers: [['콘크리트', 150], ['콘크리트', 50]], use: [2, 1, 0] } }, [['콘크리트', 2.304]]],
    ['켜의 합이 두께와 다름', { ...wall, mat: { layers: [['콘크리트', 100], ['단열재', 50]], use: [2, 1, 0] } }, thick],
    ['바닥부터 쌓은 슬래브', { cls: 'IFCSLAB', items: [{ box: [4000, 3000, 250] }], cuts: [[[1000, 1000, 100], [500, 500, 150]]], mat: { layers: [['마감', 50], ['콘크리트', 200]], use: [3, 1, 0] } }, [['마감', 0.6, 12, 50], ['콘크리트', 2.3, 12, 200]]],
    // Position의 z가 아래인 돌출: 첫 켜가 위
    ['위부터 쌓은 슬래브', { cls: 'IFCSLAB', items: [{ box: [4000, 3000, 250], down: true }], cuts: [[[1000, 1000, 100], [500, 500, 150]]], mat: { layers: [['마감', 50], ['콘크리트', 200]], use: [3, 1, 0] } }, [['마감', 0.55, 11, 50], ['콘크리트', 2.35, 12, 200]]],
    ['거울에 배율 2인 사상 슬래브', { cls: 'IFCSLAB', items: [{ box: [2000, 1500, 125] }], map: { scale: 2, mirror: true }, mat: { layers: [['마감', 50], ['콘크리트', 200]], use: [3, 1, 0] } }, [['마감', 0.6, 12, 50], ['콘크리트', 2.4, 12, 200]]],
    // 쌓는 쪽이 적혀 있지 않은 켜 세트
    ['쓰임 없는 켜: 앞뒤가 같음', { items: [{ box: [3000, 120, 2400] }], mat: { layers: [['석고보드', 10], ['단열재', 100], ['석고보드', 10]] } }, [['석고보드', 0.144, 14.4, 20], ['단열재', 0.72, 7.2, 100]]],
    // 108차: 끝에 붙은 막이 어느 쪽인지 몰라도 다른 켜의 자리는 정해진다. 막의 넓이는 한쪽만 파였을 때만 모른다
    ['쓰임 없는 켜: 앞뒤가 같은 켜의 끝에 막', { items: [{ box: [3000, 120, 2400] }], mat: { layers: [['석고보드', 10], ['단열재', 100], ['석고보드', 10], ['방습지', 0]] } }, [['석고보드', 0.144, 14.4, 20], ['단열재', 0.72, 7.2, 100], ['방습지', 0, 7.2, 0]]],
    ['쓰임 없는 켜: 한쪽만 파이고 끝에 막', { items: [{ box: [3000, 240, 2400] }], cuts: [[[1000, 70, 1000], [500, 0, 500]]], mat: { layers: [['석고보드', 70], ['단열재', 100], ['석고보드', 70], ['방습지', 0]] } }, [['석고보드', 0.938, 13.4, 140], ['단열재', 0.72, 7.2, 100], ['방습지', 0, undefined, 0]]],
    ['쓰임 없는 켜: 앞뒤가 달라도 켜마다 잘린 넓이가 같음', { ...wall, mat: { layers: THREE } }, [['콘크리트', 0.72, 7.2, 100], ['단열재', 0.36, 7.2, 50], ['벽돌', 0.648, 7.2, 90]]],
    ['쓰임 없는 켜: 한쪽만 파임', { ...wall, cuts: niche, mat: { layers: THREE } }, side],
    ['쓰임 없는 켜: 입체가 켜마다 나뉨', { items: [{ box: [3000, 90, 2400] }, { box: [3000, 50, 2000], at: [0, 90, 0] }, { box: [3000, 100, 2400], at: [0, 140, 0] }], mat: { layers: THREE } }, [['콘크리트', 0.72, 7.2, 100], ['단열재', 0.3, 6, 50], ['벽돌', 0.648, 7.2, 90]]],
    // 두께는 맞는데 적힌 자리가 형상을 벗어난다: 어느 쪽인지 믿을 수 없다
    ['자리가 어긋난 쓰임: 한쪽만 파임', { ...wall, cuts: niche, mat: { layers: THREE, use: [2, 1, -900] } }, side],
    ['자리가 어긋난 쓰임: 파임 없음', { ...wall, mat: { layers: THREE, use: [2, 1, -900] } }, [['콘크리트', 0.72, 7.2, 100], ['단열재', 0.36, 7.2, 50], ['벽돌', 0.648, 7.2, 90]]],
    // 공기가 흐르는 켜, 모른다고 적은 켜, 재질을 적지 않은 켜, 두께가 없는 막
    ['공기층과 막', { ...wall, mat: { layers: [['벽돌', 90, 'U'], ['공기', 40, 'T'], ['방습지', 0], ['콘크리트', 100], [null, 10]], use: [2, 1, 0] } }, [['벽돌', 0.648, 7.2, 90], [AIR_LAYER, 0.288, 7.2, 40], ['방습지', 0, 7.2, 0], ['콘크리트', 0.72, 7.2, 100], [UNNAMED_LAYER, 0.072, 7.2, 10]]],
    ['자리마다 두께가 다른 켜', { ...wall, mat: { layers: THREE, use: [2, 1, 0], slant: true } }, varies],
    ['재질 하나', { ...wall, mat: '콘크리트' }, [['콘크리트', 1.728, 7.2]]],
    ['재질 하나인 기둥', { cls: 'IFCCOLUMN', items: [{ box: [400, 400, 3000] }], mat: { list: ['콘크리트', '콘크리트'] } }, [['콘크리트', 0.48]]],
    ['재질 목록', { ...wall, mat: { list: ['콘크리트', '단열재'] } }, spot],
    ['단면마다의 재질', { cls: 'IFCBEAM', items: [{ box: [3000, 200, 300] }], mat: { profiles: ['강재', '콘크리트'] } }, spot],
    ['이름 붙은 부분', { cls: 'IFCWINDOW', items: [{ box: [1000, 60, 50] }, { box: [1000, 60, 50], at: [0, 0, 1050] }, { box: [1000, 20, 1000], at: [0, 20, 50] }], mat: { parts: [['Framing', '알루미늄'], ['Glazing', '유리']] }, aspects: [['Framing', [0, 1]], ['Glazing', [2]]] }, [['알루미늄', 0.006], ['유리', 0.02, 1]]],
    ['짝이 없는 부분', { cls: 'IFCWINDOW', items: [{ box: [1000, 60, 50] }, { box: [1000, 20, 1000], at: [0, 20, 50] }], mat: { parts: [['Framing', '알루미늄'], ['Glazing', '유리']] }, aspects: [['Glazing', [1]]] }, spot],
    ['재질이 없음', wall, none],
    ['입체끼리 겹침', { items: [{ box: [3000, 240, 2400] }, { box: [1000, 240, 2400] }], mat: { layers: THREE, use: [2, 1, 0] } }, '없음'],
  ];
  const check = (got: ShapeQuantity[]): void =>
    rows.forEach(([name, , want], i) => {
      const is = said(got[i]!.split);
      const ok = typeof want === 'string' || typeof is === 'string' ? is === want : is.length === want.length && is.every((x, k) => x.every((v, j) => (typeof v === 'number' && typeof want[k]![j] === 'number' ? near(v, want[k]![j] as number) : v === want[k]![j])));
      expect(ok, `${name}: ${JSON.stringify(is)} / ${JSON.stringify(want)}`).toBe(true);
    });
  const IFC = (els: Row[], opt = {}): string => solidIfc(els.map(([, e], i) => ({ g: i + 1, ...e, at: e.at ?? [0, i * 5000, 0] })), opt).replace(/(=IFCWINDOW\([^;]*),\$,\$\);/g, '$1,$,$,$,$,$);');

  it('gives each material only where the split has one meaning, and the reason for the rest', async () => {
    const got = await measured(IFC(rows), rows.map((_, i) => i + 1));
    check(got);
    for (const q of got) if (q.split?.shares) expect(near(q.split.shares.reduce((s, x) => s + x.volume, 0), volume(q)!)).toBe(true);
    const off = got[rows.findIndex(([n]) => n === '켜의 합이 두께와 다름')]!.split!;
    expect([off.layers, off.shape, off.units]).toEqual([150, 240, ['m³', 'm²', 'mm']]);
  });
});

it('matches box-by-box sums on random walls and slabs, whichever side the layers start from', async () => {
  const r = random(56);
  const cases = Array.from({ length: 60 }, () => layerCase(r));
  const got = await measured(solidIfc(cases.map((c, i) => ({ g: i + 1, ...c.el }))), cases.map((_, i) => i + 1));
  let compared = 0;
  cases.forEach((c, i) => {
    const s = got[i]!.split!;
    expect(s.shares?.map((x) => x.name), `${i} ${c.kind}: ${s.reason}`).toEqual([...c.want.keys()]);
    for (const x of s.shares!) {
      const w = c.want.get(x.name)!;
      expect(near(x.volume, w.volume, 5e-5) && near(x.thickness!, w.thick) && (x.area === undefined || near(x.area, w.area, 5e-5)), `${i} ${c.kind} ${x.name}: ${JSON.stringify(x)} / ${JSON.stringify(w)}`).toBe(true);
      compared++;
    }
  });
  expect([compared > 150, new Set(cases.map((c) => c.kind)).size > 8]).toEqual([true, true]);
});

it('adds the area of every layer when they are all one material, the same in the panel and the schedule, or leaves it blank', async () => {
  const two = (a: number, b: number): El['mat'] => ({ layers: [['석고보드', a], ['석고보드', b]] });
  const els: El[] = [
    { g: 1, ...wall, mat: two(120, 120) },
    // 한쪽만 파였는데 쌓는 쪽을 모른다 · 켜의 합이 두께와 다르다 · 켜가 하나면 그래도 요소의 넓은 면이다
    { g: 2, at: [0, 9000, 0], ...wall, cuts: niche, mat: two(40, 200) },
    { g: 3, at: [0, 18000, 0], ...wall, mat: two(60, 60) },
    { g: 4, at: [0, 27000, 0], ...wall, mat: { layers: [['석고보드', 100]] } },
  ];
  const c = await opened(solidIfc(els));
  const ids = await c.byGuid(els.map((e) => guid(e.g)));
  const got = (await c.measure(ids)).map((q) => q.split!);
  expect(got.map((s) => [s.shares!.length, s.shares![0]!.volume, s.shares![0]!.area, s.reason, s.layers])).toEqual([[1, 1.728, 14.4, undefined, undefined], [1, 1.628, undefined, side, undefined], [1, 1.728, undefined, thick, 120], [1, 1.728, 7.2, undefined, 100]]);
  const r = await c.schedule({ filter: { k: 'ids', ids: [...ids] }, groupBy: [], columns: [{ attr: 'Name' }, { material: 'part' }], sum: [{ shape: 'volume' }, { shape: 'face' }, { material: 'thickness' }] });
  expect(r.rows).toEqual([['1', '석고보드', 1.728, 14.4, 240], ['2', '석고보드', 1.628, null, 240], ['3', '석고보드', 1.728, null, 120], ['4', '석고보드', 1.728, 7.2, 100]]);
  // 재질은 하나라 나누지 못한 요소로 세지 않고, 넓이를 비운 요소로 센다
  expect([r.whole, r.blank]).toEqual([undefined, [[side, 1], [thick, 1]]]);
  c.dispose();
});

describe('schedule with one row per material', () => {
  const LAYERS = { layers: [['벽돌', 90], ['공기', 50, 'T'], ['콘크리트', 100]] as [string, number, 'T'?][], use: [2, 1, 0] as [2, 1, 0] };
  const els: El[] = [
    { g: 1, ...wall, mat: LAYERS },
    { g: 2, ...wall, at: [0, 9000, 0], turn: 90, mat: LAYERS },
    { g: 3, cls: 'IFCCOLUMN', at: [9000, 0, 0], items: [{ box: [400, 400, 3000] }], mat: '콘크리트' },
    // 나누지 못한 벽, 재질이 없는 벽, 부피를 비운 벽
    { g: 4, at: [0, 20000, 0], items: [{ poly: L_WALL, h: 2400 }], mat: { layers: [['콘크리트', 150], ['단열재', 50]], use: [2, 1, 0] } },
    { g: 5, at: [0, 30000, 0], items: [{ box: [1000, 200, 1000] }] },
    { g: 6, at: [0, 40000, 0], items: [{ box: [1000, 200, 1000] }, { box: [1000, 200, 1000] }], mat: '콘크리트' },
    // 켜로 된 벽과, 켜마다 부품으로 나눠 적은 같은 벽
    { g: 7, at: [0, 50000, 0], ...wall, mat: LAYERS },
    { g: 8, cls: 'IFCBUILDINGELEMENTPART', of: 7, at: [0, 50000, 0], items: [{ box: [3000, 90, 2400] }], mat: '벽돌' },
    { g: 9, cls: 'IFCBUILDINGELEMENTPART', of: 7, at: [0, 50140, 0], items: [{ box: [3000, 100, 2400] }], mat: '콘크리트' },
  ];

  it('adds up to the same volume as the plain table, and says what it could not split', async () => {
    const c = await opened(solidIfc(els));
    const sum = [{ shape: 'volume' }, { shape: 'face' }, { material: 'thickness' }] as const;
    const plain = await c.schedule({ filter: ALL, groupBy: [], columns: [{ attr: 'Name' }], sum: [...sum] });
    const by = await c.schedule({ filter: ALL, groupBy: [{ material: 'part' }], columns: [{ cls: true }], sum: [...sum] });
    // 벽 셋의 벽돌 0.648 · 공기 0.36 · 콘크리트 0.72, 기둥 0.48. 부품 둘의 부피는 전체에 들어 비운다
    expect(by.rows.map((r) => r.map((v) => (typeof v === 'number' ? Number(v.toFixed(6)) : v)))).toEqual([
      [AIR_LAYER, 'IfcWall', 1.08, 21.6, 150, 3],
      ['벽돌', 'IfcWall, IfcBuildingElementPart', 1.944, 21.6, 270, 4],
      ['콘크리트', 'IfcWall, IfcColumn, IfcBuildingElementPart', 2.64, 21.6, 300, 6],
      ['콘크리트 + 단열재', 'IfcWall', 2.304, 12, 200, 1],
      [null, 'IfcWall', 0.2, 1, null, 1],
    ]);
    expect(near(by.totals[2] as number, plain.totals[1] as number, 1e-9)).toBe(true);
    // 넓이의 합계는 켜마다의 면을 더한 것이라 요소의 면을 더한 것과 다르다
    expect([near(by.totals[3] as number, 21.6 * 3 + 12 + 1), by.totals[4], by.totals[5]]).toEqual([true, plain.totals[3], els.length]);
    expect([by.whole, by.nested, by.terms, by.undivided, by.blank]).toEqual([[[side, 1], [none, 1]], 2, { cols: [0], words: [AIR_LAYER] }, undefined, [[plate, 1], ['입체끼리 겹침', 1]]]);
    // CSV: 머리와 공기층은 화면 언어로, 재질 이름은 파일 글 그대로
    const csv = scheduleCsv(by, (ko) => `<${ko}>`).split('\r\n');
    expect(csv[0]).toBe(`<나눈 재질>,<클래스>,<${SHAPE_NAMES.volume}> (m³),<${SHAPE_NAMES.face}> (m²),<재질 두께> (mm),<개수>`);
    expect(csv.slice(1, 4).map((x) => x.split(',')[0])).toEqual([`<${AIR_LAYER}>`, '벽돌', '콘크리트']);

    // 묶지 않으면 요소마다 재질 수만큼 줄이고, 층으로 묶으면 재질의 칸에 이어지며 개수는 요소의 수다
    const rows = await c.schedule({ filter: { k: 'ids', ids: [...(await c.byGuid([1, 3].map(guid)))] }, groupBy: [], columns: [{ attr: 'Name' }, { material: 'part' }], sum: [{ shape: 'volume' }] });
    expect([rows.rows, rows.elements]).toEqual([[['1', AIR_LAYER, 0.36], ['1', '벽돌', 0.648], ['1', '콘크리트', 0.72], ['3', '콘크리트', 0.48]], 2]);
    const floor = await c.schedule({ filter: { k: 'ids', ids: [...(await c.byGuid([1, 2, 3].map(guid)))] }, groupBy: [{ storey: true }], columns: [{ material: 'part' }], sum: [{ shape: 'volume' }] });
    expect(floor.rows.map((r) => [r[0], r[1], near(r[2] as number, 3.936), r[3]])).toEqual([['1층', '벽돌, 공기층, 콘크리트', true, 3]]);
    expect(scheduleCsv(floor, (ko) => `<${ko}>`)).toContain(`"벽돌, <${AIR_LAYER}>, 콘크리트"`);

    // 겉넓이는 재질마다 나눌 수 없다: 열을 통째로 비우고 말한다
    const skin = await c.schedule({ filter: ALL, groupBy: [{ material: 'part' }], columns: [], sum: [{ shape: 'surface' }, { shape: 'volume' }] });
    expect([skin.undivided, skin.totals[1], skin.rows.every((r) => r[1] === null), near(skin.totals[2] as number, plain.totals[1] as number, 1e-9)]).toEqual([[1], null, true, true]);
    // 색칠은 나누지 않고 낱 재질을 이은 글로
    expect((await c.colorBy({ material: 'part' })).groups.map((x) => x.label).sort()).toContain('벽돌 + 콘크리트');
    c.dispose();
  });

  it('reads layers the same way in feet, in IFC2X3, and from the type', async () => {
    const one: El[] = [{ g: 1, ...wall, cuts: niche, line: [[0, 120], [3000, 120]], mat: { layers: THREE, use: [2, -1, 120] } }];
    const [mm] = await measured(solidIfc(one), [1]);
    const [ft] = await measured(solidIfc(one, { unit: 'ft' }), [1]);
    const [old] = await measured(solidIfc(one, { schema: 'IFC2X3' }), [1]);
    expect(said(mm!.split)).toEqual([['콘크리트', 0.72, 7.2, 100], ['단열재', 0.35, 7.2, 50], ['벽돌', 0.558, 6.2, 90]]);
    expect(said(old!.split)).toEqual(said(mm!.split));
    const F = 0.3048;
    expect(ft!.split!.shares!.every((x, i) => near(x.volume * F ** 3, [0.72, 0.35, 0.558][i]!) && near(x.area! * F ** 2, [7.2, 7.2, 6.2][i]!) && near(x.thickness! * F * 1000, [100, 50, 90][i]!))).toBe(true);
    // 형식에만 적힌 켜 세트(쓰임 없음): 재질은 형식의 것이고, 어느 쪽부터인지는 적혀 있지 않다
    const text = solidIfc([{ g: 1, ...wall, mat: { layers: THREE } }], { rels: [['IFCRELDEFINESBYTYPE', "(@1),#99999"]] });
    const mat = /IFCRELASSOCIATESMATERIAL\([^(]*\((#\d+)\)/.exec(text)!;
    const typed = text.replace(mat[0], mat[0].replace(`(${mat[1]})`, '(#99999)')).replace('ENDSEC;\nEND-ISO', `#99999=IFCWALLTYPE('${guid(77)}',$,'외벽',$,$,$,$,$,$,.STANDARD.);\nENDSEC;\nEND-ISO`);
    expect(said((await measured(typed, [1]))[0]!.split)).toEqual([['콘크리트', 0.72, 7.2, 100], ['단열재', 0.36, 7.2, 50], ['벽돌', 0.648, 7.2, 90]]);
  });
});
