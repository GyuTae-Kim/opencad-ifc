/**
 * 방마다의 결로(117차 — roomdewjobs.ts · roomdewsheet.ts · roomdewbook.ts): 표(mm)에서 지은 집을 진짜 모델 워커로 읽고, 방 사이의 벽과 밖과 땅에 닿는 면의 겉의 온도와 맺히는 것이 손으로 낸 답과 같은지. 켜 속의 셈은 dew.test.ts가 본다. 무작위 견줌은 저장소에 넣지 않았다. 창은 roomdewdesk.test.ts
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Counted, type CutHost } from '../../src/app/cutjobs';
import { LOSS_PEN } from '../../src/app/losssheet';
import { toEnd } from '../../src/app/plancut';
import { compareTable } from '../../src/app/revise';
import type { Revision } from '../../src/app/revision';
import { airFor, roomDewSetOf, roomRows, type RoomDewSet, rowsText } from '../../src/app/roomdewbook';
import { roomDewsMade } from '../../src/app/roomdewdlg';
import { DewBoard } from '../../src/app/dewsheet';
import { dewSetOf } from '../../src/app/dewbook';
import { solved } from '../../src/app/roomdewjobs';
import { coreOf, faceOfSide, type RoomDewBoard } from '../../src/app/roomdewsheet';
import { formOf } from '../../src/app/setform';
import { Visibility } from '../../src/app/visibility';
import { opened, type Opened } from './modelcheck';
import { box, thermIfc, type ThermItem } from './thermhouse';

const no = (): boolean => false;
const all: Opened[] = [];
afterAll(() => all.forEach((o) => o.c.dispose()));
const LAMBDA = { 벽돌: 0.6, 단열재: 0.035, 콘크리트: 2.3 };
const FILM = { wall: 0.13, roof: 0.1, floor: 0.17, air: 0.04 };
/** 욕실(폭 3000) | 벽돌 100 | 침실(3000) | 콘크리트 100 + 단열재 20 | 창고(2000). 깊이 3000 · 높이 2700. 바깥벽은 콘크리트 150 + 단열재 50(안) */
const house = (rooms = ['욕실', '침실', '창고']): ThermItem[] => {
  const outer = [['콘크리트', 150], ['단열재', 50]] as const;
  const W = (ring: ThermItem['ring'], layers: ThermItem['layers'], way: ThermItem['way'], more: Partial<ThermItem> = {}): ThermItem => ({ cls: 'WALL', storey: 0, ring, h: 2700, layers: layers!, way: way!, ...more });
  return [
    W(box(0, 0, 8620, 200), outer, ['y', 1]), W(box(0, 3200, 8620, 200), outer, ['y', -1]), W(box(0, 200, 200, 3000), outer, ['x', 1]), W(box(8420, 200, 200, 3000), outer, ['x', -1]),
    W(box(3200, 200, 100, 3000), [['벽돌', 100]], ['x', 1]), W(box(6300, 200, 120, 3000), [['콘크리트', 100], ['단열재', 20]], ['x', 1]),
    { cls: 'SLAB', storey: 0, ring: box(0, 0, 8620, 3400), z: -200, h: 200, layers: [['콘크리트', 200]], way: ['z', 1] }, { cls: 'ROOF', storey: 0, ring: box(0, 0, 8620, 3400), z: 2700, h: 200, layers: [['콘크리트', 200]], way: ['z', 1] },
    ...([[200, 3000], [3300, 3000], [6420, 2000]] as const).map(([x, w], i): ThermItem => ({ cls: 'SPACE', storey: 0, ring: box(x, 200, w, 3000), h: 2700, name: rooms[i]! })),
  ];
};
interface Site {
  o: Opened;
  host: CutHost;
  counted: Counted;
}
const siteOf = async (items: ThermItem[]): Promise<Site> => {
  const o = await opened(thermIfc({ storeys: [{ name: '1층', z: 0 }], items }));
  all.push(o);
  const host: CutHost = { index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c };
  const counted = new Counted(host);
  counted.thermSet = { lambda: LAMBDA, film: FILM };
  counted.dewSet = { outT: [-5], outH: [80], mu: { 벽돌: 10, 단열재: 60, 콘크리트: 100 } };
  return { o, host, counted };
};
const SET: RoomDewSet = { rooms: roomRows('욕실 | 24 | 80\n침실 | 20 | 50\n창고 | = | 60') as NonNullable<RoomDewSet['rooms']>, earthT: [10], change: 0.5 };
const board = async ({ o, counted }: Site, set: RoomDewSet): Promise<RoomDewBoard> => {
  counted.roomDewSet = set;
  const made = roomDewsMade(await counted.roomDews(no), o.index.lengthUnit);
  if ('why' in made) throw new Error(made.why);
  return made.board;
};

const R = { brick: 0.1 / 0.6, inner: 0.1 / 2.3 + 0.02 / 0.035, outer: 0.15 / 2.3 + 0.05 / 0.035, slab: 0.2 / 2.3 };
const sat = (t: number): number => (t >= 0 ? 610.78 * Math.exp((17.27 * t) / (t + 237.3)) : 610.78 * Math.exp((21.875 * t) / (t + 265.5)));
/** 창고의 온도: 침실 · 밖(세 벽과 지붕과 환기) · 땅으로 드나드는 열이 0이 되는 데 */
const store = ((): number => {
  const ways = [[(3 * 2.7) / (0.26 + R.inner), 20], [((3 + 2 * 2) * 2.7) / (0.17 + R.outer), -5], [6 / (0.1 + 0.04 + R.slab), -5], [(6 * 2.7 * 0.5 * 0.335), -5]] as const;
  // 땅이 창고보다 더우면 바닥으로는 열이 위로 온다
  const [h, b] = ways.reduce(([p, q], [u, t]) => [p + u, q + u * t], [0, 0]);
  const g = 6 / (0.1 + R.slab);
  return (b + g * 10) / (h + g);
})();

describe('파일에서', () => {
  let own: Site;
  let first: RoomDewBoard;
  beforeAll(async () => {
    own = await siteOf(house());
    first = await board(own, SET);
  });
  /** 방 · 면 · 닿는 데마다 겉의 온도 */
  const faces = (b: RoomDewBoard): Record<string, number> => Object.fromEntries(b.sides.flatMap((s) => (s.face ? [[`${b.room(s.room)} ${b.part(s)} ${b.meets(s)}`, s.face.t[0]!]] : [])));

  it('방 사이의 벽은 양쪽의 온도에서 겉을 셈하고, 난방하지 않는 방의 온도는 둘레로 드나드는 열에서 낸다', () => {
    const got = faces(first);
    const at = (ti: number, te: number, rsi: number, r: number, rse: number): number => ti - ((ti - te) * rsi) / (rsi + r + rse);
    const want: Record<string, number> = {
      '욕실 벽 침실': at(24, 20, 0.13, R.brick, 0.13), '침실 벽 욕실': at(20, 24, 0.13, R.brick, 0.13), '침실 벽 창고': at(20, store, 0.13, R.inner, 0.13), '창고 벽 침실': at(store, 20, 0.13, R.inner, 0.13),
      '욕실 벽 밖의 공기': at(24, -5, 0.13, R.outer, 0.04), '욕실 천장 밖의 공기': at(24, -5, 0.1, R.slab, 0.04), '욕실 바닥 땅': at(24, 10, 0.17, R.slab, 0), '창고 바닥 땅': at(store, 10, 0.1, R.slab, 0),
    };
    expect(store).toBeLessThan(10);
    expect([first.found.floats[0]!.t![0]!, ...Object.keys(want).map((k) => got[k])].map((v) => v!.toFixed(2))).toEqual([store, ...Object.values(want)].map((v) => v.toFixed(2)));
  });
  it('겉에 맺히는지는 그 방의 이슬점과 견주고, 속은 습도를 모르는 쪽이 있으면 모른다고 한다', () => {
    const wet = first.sides.filter((s) => faceOfSide(s) === 'wet').map((s) => `${first.room(s.room)} ${first.part(s)} ${first.meets(s)}`);
    const got = faces(first);
    const [air, damp] = [{ 욕실: 24, 침실: 20, 창고: store }, { 욕실: 0.8, 침실: 0.5, 창고: 0.6 }] as Record<string, number>[];
    const hand = Object.entries(got).filter(([k, t]) => ((room) => damp![room]! * sat(air![room]!) > sat(t))(k.split(' ')[0]!)).map(([k]) => k);
    expect([[...wet].sort(), wet.includes('욕실 벽 침실'), wet.includes('욕실 천장 밖의 공기')]).toEqual([hand.sort(), false, true]);
    const floor = first.sides.find((s) => s.to === 'ground')!;
    expect([coreOf(floor), first.remark(floor)]).toEqual(['blind', '땅의 습도 없음']);
  });
  it('조건을 넣지 않은 방에 닿은 면은 마르다고 하지 않고, 환기를 넣지 않으면 온도를 셈하지 않는다', async () => {
    const some = await board(own, { ...SET, rooms: SET.rooms!.slice(0, 1) });
    const side = some.sides.find((s) => s.to === 'room' && some.room(s.room) === '욕실')!;
    expect([some.counts.blank, faceOfSide(side), some.remark(side), some.faceText(side)]).toEqual([2, 'blind', '조건을 넣지 않은 방: 침실', '모름']);
    const still = await board(own, { rooms: SET.rooms!, earthT: [10] });
    expect([still.found.floats[0]!.t, still.floatText(still.found.floats[0]!.lacks[0]!)]).toEqual([undefined, '환기 횟수 없음']);
  });
  it('이음은 온도 계수를 넣은 것만 가장 찬 겉으로 본다', async () => {
    const seams = (b: RoomDewBoard): string[] => b.sides.filter((s) => s.part === 'slab').map((s) => `${b.room(s.room)} ${s.face!.t[0]!.toFixed(1)} ${b.answer(s)}`);
    const some = await board(own, { ...SET, f: { slab: 0.7 } });
    // 밖 + f × (방 − 밖): 욕실 −5 + 0.7 × 29 = 15.3 °C, 침실 12.5 °C(이슬점 9.3 °C)
    expect([seams(first), first.found.unset.map((s) => s.seam), seams(some), some.found.unset]).toEqual([[], ['slab'], ['욕실 15.3 겉: 맺힘', `창고 ${(0.3 * -5 + 0.7 * store).toFixed(1)} 겉: 맺히지 않음`, '침실 12.5 겉: 맺히지 않음'], []]);
  });
  it('달마다 넣으면 맺히는 달을 말하고, 표와 평면과 CSV와 틀이 같은 것을 든다. 앞 판과 견주면 바뀐 면을 적는다', async () => {
    const outT = [-5, -3, 3, 9, 15, 20, 24, 25, 19, 12, 4, -2];
    const was = own.counted.dewSet;
    own.counted.dewSet = { ...was, outT };
    const year = await board(own, SET);
    const roof = year.sides.find((s) => s.part === 'ceil' && year.room(s.room) === '욕실')!;
    const hand = outT.flatMap((te, m) => (0.8 * sat(24) > sat(24 - ((24 - te) * 0.1) / (0.14 + R.slab)) ? [m] : []));
    expect([roof.face!.wet, year.faceText(roof)]).toEqual([hand, expect.stringMatching(/^\d+월 ~ \d+월$/)]);
    const [page] = toEnd(year.lay(LOSS_PEN, { w: year.width(LOSS_PEN), h: Infinity }))!;
    const csv = year.csv();
    expect([page!.signs!.flatMap((s) => s.texts.map((t) => t.text)).filter((t) => t === '천장 겉: 맺힘').length > 0, csv.every((r) => r.length === csv[0]!.length), csv.filter((r) => r[0] === '달').length]).toEqual([true, true, year.sides.filter((s) => s.face).length * 12]);
    own.counted.dewSet = was;
    expect(formOf({ name: '틀', plans: [], sides: [], cuts: [], tables: ['roomdews'], ticks: [], roomDew: { ...SET, f: { slab: 0.7, beam: 3 } } })).toMatchObject({ tables: ['roomdews'], roomDew: { rooms: SET.rooms, earthT: [10], change: 0.5, f: { slab: 0.7 } } });
    // 앞 판은 욕실과 침실 사이가 단열재로만 되어 있었다
    const past = await siteOf(house().map((i) => (i.layers?.[0]?.[0] === '벽돌' ? { ...i, layers: [['단열재', 100]] } : i)));
    own.counted.roomDewSet = { rooms: roomRows('욕실 | 24 | 95\n침실 | 5 | 50\n창고 | 15 | 60') as NonNullable<RoomDewSet['rooms']>, earthT: [10] };
    // 차가운 침실 쪽 벽은 평면에서 욕실 쪽 겉을 짙게 칠한다
    const cold = await board(own, own.counted.roomDewSet);
    const [plan] = toEnd(cold.lay(LOSS_PEN, { w: cold.width(LOSS_PEN), h: Infinity }))!;
    expect([plan!.fills!.some((f) => f.mat === '방 쪽 겉에 맺힘' && f.look?.color === 10), cold.pictured().map((s) => cold.sideName(s)).includes('욕실 · 벽 · 침실')]).toEqual([true, true]);
    // 118차: 방에 들지 않는 글은 꺾거나 번호로 적어, 옆 방의 글과 겹치지 않는다. 글자가 크거나(작은 축척) 언어가 길 때다
    for (const size of [1, 3, 6]) {
      const pen = { ...LOSS_PEN, size: LOSS_PEN.size * size };
      const [sheet] = toEnd(cold.lay(pen, { w: cold.width(pen), h: Infinity }))!;
      const texts = sheet!.signs!.flatMap((x) => x.texts);
      const over = texts.flatMap((a, i) => texts.slice(i + 1).filter((b) => Math.abs(a.x - b.x) < (a.width + b.width) / 2 - 1e-6 && Math.abs(a.y - b.y) < (a.height + b.height) / 2 - 1e-6).map((b) => `${a.text} × ${b.text}`));
      expect([size, over]).toEqual([size, []]);
      if (size === 6) expect(texts.map((x) => x.text).join(' ')).toContain('1 — 욕실 · 천장');
    }
    const diff = (await compareTable('roomdews', own.host, own.counted, { counted: past.counted, host: past.host, pairs: new Map(), changed: { any: { now: new Set() } } } as unknown as Revision, own.o.index.lengthUnit, no))!;
    expect(diff.changes.some((c) => c.how.includes('욕실 · 벽 · 침실'))).toBe(true);
  });
});

it('표의 줄을 읽는다: 칸 · 빈칸 · 열두 달 · 셈할 방. 틀린 줄은 번호와 까닭을 말한다. 이름은 꼭 같은 것, 가장 긴 낱말, * 의 차례다', () => {
  const months = Array.from({ length: 12 }, (_, i) => i + 1);
  const rows = roomRows(`욕실\t24\t70\n욕실 앞 복도 18 55\n\n지하\t${months.join('\t')}\t${months.map((m) => m * 5).join('\t')}\n창고 | = | 80\n* | 20 | 50`);
  if (!Array.isArray(rows)) throw new Error('읽지 못함');
  expect([rows.map((r) => [r.word, r.t?.length ?? '=', r.h.length]), roomRows(rowsText(rows))]).toEqual([[['욕실', 1, 1], ['욕실 앞 복도', 1, 1], ['지하', 12, 12], ['창고', '=', 1], ['*', 1, 1]], rows]);
  expect(['욕실 24', '방\t20\t1\t2', '방\tx\t50', '방\t20\t150', '방\t20\t50\n방 20 60'].map((t) => roomRows(t))).toEqual([{ line: 1, why: 'cells' }, { line: 1, why: 'count' }, { line: 1, why: 'number' }, { line: 1, why: 'range' }, { line: 2, why: 'twice' }]);
  const word = (number: string, name: string): string | undefined => airFor(rows, { number, name })?.word;
  expect([word('101', '욕실'), word('102', '욕실 앞 복도'), word('103', '안방 욕실'), word('', '지하 창고'), word('104', '거실'), airFor(rows.slice(0, 1), { number: '104', name: '거실' })]).toEqual(['욕실', '욕실 앞 복도', '욕실', '지하', '*', undefined]);
  expect([roomDewSetOf({ rooms: [{ word: 'a', t: [1, 2], h: [5] }, { word: 'b', t: null, h: [50] }], change: -1, earthT: [70] }), solved([[2, -1], [-1, 2]], [0, 3])!.map((v) => Number(v.toFixed(9))), solved([[1, 1], [1, 1]], [1, 2])]).toEqual([{ rooms: [{ word: 'b', t: null, h: [50] }] }, [1, 2], null]);
});

it('창과 문의 겉은 열관류율과 방 쪽 표면 열저항에서 낸다. 온 창의 값만 알면 맺히지 않는다고 하지 않고, 유리와 틀을 넣으면 저마다 본다(120차)', async () => {
  // 거실(4000) | 벽돌 100 | 서재(3000). 거실의 창은 열관류율 2.7, 서재의 창(폭 1200)은 적혀 있지 않고, 사이의 문은 2.0
  const outer = [['콘크리트', 150], ['단열재', 50]] as const;
  const items: ThermItem[] = [
    { cls: 'WALL', storey: 0, ring: box(0, 0, 7500, 200), h: 2700, layers: outer, way: ['y', 1], holes: [{ cls: 'WINDOW', ring: box(1000, 0, 1500, 200), z: 900, h: 1200, name: '창', u: 2.7 }, { cls: 'WINDOW', ring: box(5000, 0, 1200, 200), z: 900, h: 1200, name: '모르는 창' }] },
    { cls: 'WALL', storey: 0, ring: box(0, 3200, 7500, 200), h: 2700, layers: outer, way: ['y', -1] }, { cls: 'WALL', storey: 0, ring: box(0, 200, 200, 3000), h: 2700, layers: outer, way: ['x', 1] }, { cls: 'WALL', storey: 0, ring: box(7300, 200, 200, 3000), h: 2700, layers: outer, way: ['x', -1] },
    { cls: 'WALL', storey: 0, ring: box(4200, 200, 100, 3000), h: 2700, layers: [['벽돌', 100]], way: ['x', 1], holes: [{ cls: 'DOOR', ring: box(4200, 1000, 100, 900), z: 0, h: 2100, name: '문', u: 2 }] },
    { cls: 'SPACE', storey: 0, ring: box(200, 200, 4000, 3000), h: 2700, name: '거실' }, { cls: 'SPACE', storey: 0, ring: box(4300, 200, 3000, 3000), h: 2700, name: '서재' },
  ];
  const own = await siteOf(items);
  const set: RoomDewSet = { rooms: roomRows('거실 | 22 | 60\n서재 | 18 | 50') as NonNullable<RoomDewSet['rooms']> };
  const told = (b: RoomDewBoard): string[] => b.sides.flatMap((s) => (s.what ? [`${b.room(s.room)} ${b.part(s)} ${b.meets(s)} ${s.area.toFixed(2)} ${s.face?.t[0]!.toFixed(3) ?? '-'} ${b.faceText(s)} ${coreOf(s)}`] : [])).sort();
  const first = await board(own, set);
  // 22 − 27 × 0.13 × 2.7 = 12.523(이슬점 13.9), 문은 거실 22 − 4 × 0.13 × 2 = 20.96, 서재 18 + 1.04 = 19.04
  expect(told(first)).toEqual(['거실 문 서재 1.89 20.960 평균으로는 맺히지 않음 dry', '거실 창 밖의 공기 1.80 12.523 맺힘 dry', '서재 문 거실 1.89 19.040 평균으로는 맺히지 않음 dry']);
  expect([first.found.left.reduce((s, l) => s + l.hole, 0).toFixed(2), first.found.lights.map((l) => `${l.mark} ${l.told.join()}`), first.sides.filter((s) => s.what).map(faceOfSide).sort(), first.sides.find((s) => s.part === 'window')!.places.map((p) => Math.hypot(p.runs[0]![1][0] - p.runs[0]![0][0], p.runs[0]![1][1] - p.runs[0]![0][1]).toFixed(3))]).toEqual(['1.44', ['D1 2', 'W1 2.7', 'W2 '], ['mean', 'mean', 'wet'], ['1.500']]);
  // 유리 1.1과 틀 4.0: 유리는 18.139로 마르고 틀은 7.960에서 맺힌다. 서재의 창은 유리만 넣었으니 틀은 모른다. 열관류율 표의 온 창의 값은 문에만 넣는다
  own.counted.dewSet = dewSetOf({ ...own.counted.dewSet, inT: [20], inH: [50], pane: { W1: 1.1, W2: 1.3, W9: -1 }, rim: { W1: 4 } });
  own.counted.thermSet = { ...own.counted.thermSet, given: { D1: 3 } };
  const split = await board(own, set);
  expect(told(split)).toEqual(['거실 문 서재 1.89 20.440 평균으로는 맺히지 않음 dry', '거실 창 (유리) 밖의 공기 1.80 18.139 맺히지 않음 dry', '거실 창 (창틀) 밖의 공기 1.80 7.960 맺힘 dry', '서재 문 거실 1.89 19.560 평균으로는 맺히지 않음 dry', `서재 창 (유리) 밖의 공기 1.44 ${(18 - 23 * 0.13 * 1.3).toFixed(3)} 맺히지 않음 dry`, '서재 창 (창틀) 밖의 공기 1.44 - 모름 dry']);
  const [page] = toEnd(split.lay(LOSS_PEN, { w: split.width(LOSS_PEN), h: Infinity }))!;
  const csv = split.csv();
  expect([page!.fills!.some((f) => f.mat === '방 쪽 겉에 맺힘'), csv.every((r) => r.length === csv[0]!.length), split.remark(split.sides.find((s) => s.what === 'rim' && !s.face)!)]).toEqual([true, true, '열관류율 없음 — 넓이는 유리와 틀을 더한 것']);
  // 결로 보기: 밖에 닿는 것만, 안 20 °C 50 %(이슬점 9.3)로
  const walls = new DewBoard((await own.counted.dews(no))!, own.o.index.lengthUnit);
  expect(walls.panes.map((p) => `${p.mark} ${p.what} ${p.area.toFixed(2)} ${p.face?.t[0]!.toFixed(3) ?? '-'} ${p.face?.wet.length ?? '-'}`)).toEqual(['W1 pane 1.80 16.425 0', 'W1 rim 1.80 7.000 1', 'W2 pane 1.44 15.775 0', 'W2 rim 1.44 - -']);
  const rows = walls.csv();
  expect([walls.found.left.open, rows.filter((r) => r[0] === '창과 문').length, rows.every((r) => r.length === rows[0]!.length), walls.tables().some((t) => t.mark === '창과 문과 유리벽의 겉')]).toEqual([0, 4, true, true]);
});
