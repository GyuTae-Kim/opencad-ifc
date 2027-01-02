/**
 * 방과 방 사이의 소리(118차 — soundbook.ts · soundgauge.ts · soundjobs.ts · soundsheet.ts): 표(mm)에서 지은 두 방을 진짜 모델 워커로 읽고, 합친 값과 약한 것과 뚫린 틈이 손으로 낸 답과 같은지. 창은 sounddesk.test.ts
 */
import { afterAll, describe, expect, it } from 'vitest';
import { Counted, type CutHost } from '../../src/app/cutjobs';
import { LOSS_PEN } from '../../src/app/losssheet';
import { toEnd } from '../../src/app/plancut';
import { compareTable } from '../../src/app/revise';
import type { Revision } from '../../src/app/revision';
import { formOf } from '../../src/app/setform';
import { combined, decibelsOf, soundSetOf, wantFor, wantRows, wantsText, type SoundSet } from '../../src/app/soundbook';
import { soundIssues, soundsMade } from '../../src/app/sounddlg';
import type { SoundBoard } from '../../src/app/soundsheet';
import { Visibility } from '../../src/app/visibility';
import { opened, type Opened } from './modelcheck';
import { box, thermIfc, type ThermItem, type ThermOpts } from './thermhouse';

const no = (): boolean => false;
const all: Opened[] = [];
afterAll(() => all.forEach((o) => o.c.dispose()));
const T = (cls: ThermItem['cls'], ring: ThermItem['ring'], z: number, h: number, more: Partial<ThermItem> = {}): ThermItem => ({ cls, storey: 0, ring, z, h, name: cls, ...more });
type Hole = NonNullable<ThermItem['holes']>[number];
const hole = (cls: Hole['cls'], y: number, w: number, z: number, h: number, sound?: string): Hole => ({ cls, ring: box(4000, y, 200, w), z, h, name: cls, ...(sound ? { sound } : {}) });
/** 침실과 거실(4 × 3, 방의 높이 2.4)과 그 사이의 200 벽, 위의 판은 3 m에 */
const house = (wall: Partial<ThermItem>, more: ThermItem[] = []): ThermItem[] => [
  T('SLAB', box(-200, -200, 8600, 3400), -200, 200), T('SLAB', box(-200, -200, 8600, 3400), 3000, 200),
  ...[box(-200, -200, 8600, 200), box(-200, 3000, 8600, 200), box(-200, 0, 200, 3000), box(8200, 0, 200, 3000)].map((r) => T('WALL', r, 0, 3000, { type: '외벽' })),
  T('SPACE', box(0, 0, 4000, 3000), 0, 2400, { name: '침실' }), T('SPACE', box(4200, 0, 4000, 3000), 0, 2400, { name: '거실' }), T('WALL', box(4000, 0, 200, 3000), 0, 3000, { type: '칸막이', material: 'P', sound: 'Rw 50 dB', ...wall }), ...more,
];
interface Site {
  o: Opened;
  host: CutHost;
  counted: Counted;
}
async function siteOf(items: ThermItem[], opts: ThermOpts = {}): Promise<Site> {
  const o = await opened(thermIfc({ storeys: [{ name: '1층', z: 0 }], items }, opts));
  all.push(o);
  const host: CutHost = { index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c };
  return { o, host, counted: new Counted(host) };
}
async function board({ o, counted }: Site, set: SoundSet): Promise<SoundBoard> {
  counted.soundSet = set;
  const made = soundsMade(await counted.sounds(no), o.index);
  if ('why' in made) throw new Error(made.why);
  return made.board;
}
const WANT: SoundSet = { wants: [{ a: '거실', b: '침실', db: 45 }] };
/** 넓이마다 지나가는 비율에서 */
const mix = (...l: [area: number, db: number][]): number => -10 * Math.log10(l.reduce((s, [a, d]) => s + a * 10 ** (-d / 10), 0) / l.reduce((s, [a]) => s + a, 0));

describe('두 방', () => {
  it('좁게 마주 본 띠에서 개구부의 조각과 벽의 위는 사이에 벽이 있으면 저마다의 틈이다(128차)', async () => {
    // 두 방이 100 mm만 마주 보고, 그 가운데 50 mm가 높이 2.1 m의 빈 개구부다. 벽은 2.7 m라 천장(2.4 m) 속에서 위로 0.3 m가 트였다
    const own = await siteOf([
      T('SLAB', box(-200, -200, 8600, 6400), -200, 200), T('SLAB', box(-200, -200, 8600, 6400), 3000, 200),
      T('SPACE', box(0, 0, 4000, 3000), 0, 2400, { name: '침실' }), T('SPACE', box(4200, 2900, 4000, 3000), 0, 2400, { name: '거실' }),
      T('WALL', box(4000, 0, 200, 6000), 0, 2700, { type: '칸막이', material: 'P', sound: 'Rw 50 dB', holes: [hole('NONE', 2950, 800, 0, 2100)] }),
    ]);
    const { gaps } = (await board(own, WANT)).lines[0]!.pair.joint;
    expect(gaps.map((g) => [g.kind, ...[g.w!, g.h!, g.area!].map((v) => Number(v.toFixed(3)))]).sort()).toEqual([['short', 0.1, 0.3, 0.03], ['slit', 0.05, 2.1, 0.105]]);
  });
  it('벽만 있으면 벽의 값이고, 문이 끼면 넓이로 합친다. 약한 것 하나가 몇 dB여야 하는지는 거꾸로 셈한 것이다', async () => {
    const own = await siteOf(house({ holes: [hole('DOOR', 1000, 900, 0, 2100, '27')] }));
    const b = await board(own, WANT);
    const { pair } = b.lines[0]!;
    // 두 방이 마주한 3 × 2.4에서 문 0.9 × 2.1
    expect([b.lines.length, pair.state, pair.db!.toFixed(2)]).toEqual([1, 'low', mix([7.2 - 1.89, 50], [1.89, 27]).toFixed(2)]);
    const { weak } = pair;
    expect([weak!.db, weak!.area.toFixed(2), weak!.cap.toFixed(2)]).toEqual([27, '1.89', (50 + 10 * Math.log10(7.2 / 5.31)).toFixed(2)]);
    expect(mix([7.2 - 1.89, 50], [1.89, weak!.need!])).toBeCloseTo(45, 4);
    // 벽이 60이어도 문은 그대로다: 넣은 값이 파일의 값보다 앞선다
    const better = await board(own, { ...WANT, given: { [pair.joint.pieces.map((p) => b.found.site.kinds[p.kind]!).find((k) => k.part === 'wall')!.key]: 60 } });
    expect([better.lines[0]!.pair.db!.toFixed(2), better.kindRemark(better.found.site.kinds.find((k) => k.part === 'wall')!)]).toEqual([mix([5.31, 60], [1.89, 27]).toFixed(2), '넣은 값']);
    const issues = soundIssues(b, new Map(b.found.site.kinds.flatMap((k) => k.ids.map((id) => [id, `g${id}`] as const))), own.o.index.shift);
    expect([issues.length, issues[0]!.title, issues[0]!.guid === `g${b.found.site.kinds.find((k) => k.part === 'door')!.ids[0]}`]).toEqual([1, '방과 방 사이의 소리 · 침실 ↔ 거실 · 1층', true]);
    // 평면: 번호와 방의 이름, CSV는 짝과 면마다 한 줄
    const [page] = toEnd(b.lay(LOSS_PEN, { w: b.width(LOSS_PEN), h: Infinity }))!;
    const texts = page!.signs!.flatMap((s) => s.texts.map((t) => t.text));
    const csv = b.csv();
    expect([['S1', '침실', '거실'].every((t) => texts.includes(t)), csv.map((r) => r[0]), csv.every((r) => r.length === csv[0]!.length)]).toEqual([true, ['구분', '방 짝', '면', '면'], true]);
    // 앞 판에는 문이 없었다
    const past = await siteOf(house({}));
    own.counted.soundSet = WANT;
    const diff = (await compareTable('sounds', own.host, own.counted, { counted: past.counted, host: past.host, pairs: new Map(), changed: { any: { now: new Set() } } } as unknown as Revision, own.o.index.lengthUnit, no))!;
    expect(diff.changes.map((c) => c.how).join()).toContain('바라는 값 이상 · 50 dB');
  });
  it('값이 빈 면이 있으면 합치지 않고, 천장 속과 구멍과 관의 둘레는 넓이와 함께 따로 말한다', async () => {
    const pipe = (y: number, z: number): ThermItem => T('PIPESEGMENT', [], 0, 0, { side: { ring: [[3000, z], [5200, z], [5200, z + 100], [3000, z + 100]], from: y, to: y + 100 }, name: '관' });
    const told = async (items: ThermItem[]): Promise<unknown[]> => ((b) => [b.lines[0]!.pair.state, b.lines[0]!.pair.db === undefined ? '' : b.value(b.lines[0]!.pair), b.gaps.map((g) => `${g.gap.kind} ${g.gap.area?.toFixed(3) ?? ''}`.trim()).sort()])(await board(await siteOf(items), WANT));
    expect(await told(house({ holes: [hole('DOOR', 1000, 900, 0, 2100)] }))).toEqual(['blind', '', []]);
    // 반자까지만 선 벽: 3 m × 0.6 m
    expect(await told(house({ h: 2400 }))).toEqual(['gap', '< 50', ['short 1.800']]);
    // 0.2 m 구멍에 0.1 m 네모난 관, 천장 속의 빈 구멍 0.5 × 0.4
    expect(await told(house({ holes: [hole('NONE', 500, 200, 1000, 200), hole('NONE', 1500, 500, 2500, 400)] }, [pipe(550, 1050)]))).toEqual(['gap', '< 50', ['hole 0.200', 'pass 0.030']]);
    expect(await told(house({ holes: [hole('NONE', 1000, 900, 0, 2100)] }))).toEqual(['open', '', ['open 1.890']]);
  });
  it('꼭 0.5 m인 구멍은 건물을 돌리거나 피트로 적어도 트인 데가 아니다(134차)', async () => {
    const kinds: string[] = [];
    for (const opts of [{}, ...([17, 45, 123.4] as const).map((turn) => ({ turn, unit: 'ft' as const })), ...([8, 61.7, 200] as const).map((turn) => ({ turn, at: [231_456_789, 451_234_567, 0] as [number, number, number] }))]) for (const [w, h] of [[500, 2100], [900, 1500]] as const) {
      const own = await siteOf(house({ holes: [hole('NONE', 1000, w, 0, h)] }), opts);
      kinds.push(...(await board(own, WANT)).lines[0]!.pair.joint.gaps.map((g) => g.kind));
    }
    expect(kinds).toEqual(Array<string>(14).fill('hole'));
  });
});

it('적힌 글은 수 하나로 읽힐 때만 dB로 쓰고, 바라는 값의 줄은 앞뒤를 가리지 않고 가장 꼭 맞는 것을 고른다', () => {
  expect(['50', 'Rw 52 dB', "R'w = 53", 'STC 45', '≥ 45', '52 (-2;-6)', '42,5 dB', 'Rw+Ctr 48', '50-55', 'A', '1급', '1시간', '45 / 50', '', '300'].map(decibelsOf)).toEqual([50, 52, 53, 45, 45, 52, 42.5, 48, ...Array.from({ length: 7 }, () => undefined)]);
  const rows = wantRows('침실 | 거실 | 50\n*\t침실\t40\n\n침실 | * | 42,5 |') as { line: number };
  expect(rows).toEqual({ line: 4, why: 'twice' });
  const good = wantRows('침실 | 거실 | 50\n*\t침실\t40\n안방 침실 | 거실 | 55');
  if (!Array.isArray(good)) throw new Error('읽지 못함');
  const room = (name: string): { number: string; name: string } => ({ number: '', name });
  expect([wantFor(good, room('거실'), room('작은 침실'))?.db, wantFor(good, room('안방 침실'), room('거실'))?.db, wantFor(good, room('복도'), room('침실'))?.db, wantFor(good, room('복도'), room('거실')), wantRows(wantsText(good))]).toEqual([50, 55, 40, undefined, good]);
  // 같은 정도로 맞으면 큰 값
  expect(wantFor([{ a: '침실', b: '*', db: 40 }, { a: '*', b: '거실', db: 48 }], room('침실'), room('거실'))?.db).toBe(48);
  expect(['침실 | 거실', '침실 | 거실 | 조용', '침실 | 거실 | 300'].map((t) => wantRows(t))).toEqual([{ line: 1, why: 'cells' }, { line: 1, why: 'number' }, { line: 1, why: 'range' }]);
  expect(soundSetOf({ given: { 'wall WT1': 50, x: 'y', z: 500 }, wants: [{ a: 'a', b: '', db: 3 }, { a: 'a', b: 'b', db: 30 }] })).toEqual({ given: { 'wall WT1': 50 }, wants: [{ a: 'a', b: 'b', db: 30 }] });
  expect(formOf({ name: '틀', plans: [], sides: [], cuts: [], tables: ['sounds'], ticks: [], sound: WANT })).toMatchObject({ tables: ['sounds'], sound: WANT });
  // 10 m²의 50 dB 벽에 1 m²의 빈 구멍(0 dB)이면 10.4 dB다
  expect(combined([{ area: 10, db: 50 }, { area: 1, db: 0 }]).toFixed(1)).toBe('10.4');
});
