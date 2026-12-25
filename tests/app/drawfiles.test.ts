/**
 * 겹친 파일도 도면에(77차 — drawfiles.ts · cutjobs.ts · dxf.ts · sheet.ts). 건축 · 구조 · 설비로 나눈 세 파일을 겹친 도면이 한 파일로 지은 것과 같은지, 어느 파일의 것인지 갈리는지 본다.
 * IFC는 손으로 적었고 형상과 답은 진짜 모델 워커가 낸다. 겹친 파일의 자리는 overlay.ts와 같은 셈(align.ts)으로 놓는다. 화면에서 겹쳐 저장하는 길은 overlay.test.ts · sheetdlg.test.ts
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { frameOf, seated, seatedBox, type Pose } from '../../src/app/align';
import { filesOf, jobDxf, joineryIn, sheetPicks, type CutHost, type PlanMore } from '../../src/app/cutjobs';
import type { RoomGauge } from '../../src/app/roomgauge';
import { roomsIn } from '../../src/app/roomjobs';
import { wallsIn } from '../../src/app/walljobs';
import { DrawFiles, joinGrids, seatLayers, type Draft, type Drafts } from '../../src/app/drawfiles';
import { fileTags, markTwins, overText, planJob, sectionJob, storeyAbove, type DrawingCounts, type DxfJob } from '../../src/app/dxf';
import type { Inker } from '../../src/app/glyphink';
import { offset } from '../../src/app/overlay';
import { drawnId, fileOf, ownId, toEnd, type PlanCut } from '../../src/app/plancut';
import { planCutZ } from '../../src/app/section';
import { drive, SheetSet, type Leaf } from '../../src/app/sheetset';
import { Visibility } from '../../src/app/visibility';
import type { GridLines } from '../../src/contracts';
import { file, type Opts, type Part } from './house';
import { opened, type Opened } from './modelcheck';
import { isText, readBook, type PdfPath } from './pdfread';

/** 건축: 8 × 6 m의 바깥벽(남쪽에 문), 방 둘을 나누는 안벽 · 구조: 귀에서 0.1 m 나온 기둥, 위층에 담은 보, 바닥판 · 설비: 입상 덕트 */
const ARC: Part[] = [
  { g: 1, at: [0, 0, 0], size: [2000, 200, 3000] },
  { g: 2, at: [3000, 0, 0], size: [5000, 200, 3000] },
  { g: 3, at: [0, 5800, 0], size: [8000, 200, 3000] },
  { g: 4, at: [0, 200, 0], size: [200, 5600, 3000] },
  { g: 5, at: [7800, 200, 0], size: [200, 5600, 3000] },
  { g: 6, at: [5000, 200, 0], size: [100, 5600, 3000] },
  { g: 7, cls: 'IFCDOOR', at: [2000, 50, 0], size: [1000, 60, 2100], tail: '$,2100.,1000.,.DOOR.,.SINGLE_SWING_LEFT.,$' },
  { g: 8, name: '101', cls: 'IFCSPACE', at: [200, 200, 0], size: [4800, 5600, 2800], tail: `'사무실',.ELEMENT.,.INTERNAL.,$` },
];
const STR: Part[] = [
  { g: 31, cls: 'IFCCOLUMN', at: [-100, -100, 0], size: [400, 400, 3000] },
  { g: 32, cls: 'IFCSLAB', at: [0, 0, -250], size: [8000, 6000, 250] },
  { g: 33, cls: 'IFCBEAM', storey: 2, at: [0, 2800, -500], size: [8000, 300, 400] },
];
const MEP: Part[] = [{ g: 51, cls: 'IFCBUILDINGELEMENTPROXY', at: [6000, 3500, 0], size: [500, 300, 2900] }, { g: 52, cls: 'IFCDUCTSEGMENT', at: [1000, 2500, 2500], size: [6500, 400, 300] }, { g: 53, cls: 'IFCLIGHTFIXTURE', at: [2000, 2200, 2400], size: [600, 600, 80] }];
const AXES: NonNullable<Opts['axes']> = [['1', 100, -1500, 100, 7500], ['2', 7900, -1500, 7900, 7500], ['A', -1500, 100, 9500, 100]];

const all: Opened[] = [];
const load = async (parts: readonly Part[], opts?: Opts): Promise<Opened> => {
  const o = await opened(file(parts, opts));
  all.push(o);
  return o;
};
afterAll(() => all.forEach((o) => o.c.dispose()));

/** 겹친 파일 하나(k째)를 자세대로 놓는다 */
function draft(o: Opened, first: Opened, k: number, name: string, pose: Pose | null = null, more: Partial<Draft> = {}): Draft {
  const space = (id: number): boolean => o.tree.className(o.tree.nodeOf(id)) === 'IfcSpace';
  const at = frameOf(pose, { d: offset(first.index.shift, o.index.shift), mid: [0, 0, 0], zero: first.index.shift.map((v) => -v) as [number, number, number] });
  const boxes = new Map([...o.b.products].map(([id, p]) => [id, { meshes: p.meshes.map((m) => `o${k}:${m}`), box: p.bbox }]));
  const meshes = o.b.meshes.map((m) => ({ ...m, id: `o${k}:${m.id}` }));
  const put = new Map(meshes.map((m) => [m.id, { ...m, ...seated(m, at) }]));
  const parts = new Map([...boxes].filter(([id]) => more.rooms || !space(id)).map(([id, b]) => [id, { meshes: b.meshes, box: seatedBox(b.box, at, () => b.meshes.map((m) => put.get(m)!)) }]));
  return { name, tree: o.tree, client: o.c, index: o.index, raw: { meshes, boxes }, at, rise: pose?.move[2] ?? 0, meshes: [...parts.values()].flatMap((p) => p.meshes.map((m) => put.get(m)!)), parts, rooms: false, grids: false, gone: () => false, ...more };
}
const hostOf = (o: Opened, files: readonly Draft[] = [], now: Partial<Drafts> = {}): CutHost => {
  const vis = new Visibility(o.tree);
  if (now.storey) vis.isolate(o.tree.subtreeIds(now.storey.node), now.storey.name);
  return { index: o.index, tree: o.tree, builder: o.b, vis, client: o.c, over: filesOf(o.index, files.length ? { files, far: [], storey: null, xray: false, ...now } : undefined) };
};
const planOf = ({ index: d, tree }: Opened, turn = 0): DxfJob => planJob(planCutZ(d.storeys[0]!, d.shift), '1층', d.shift, d.lengthUnit.toMetre, storeyAbove(d, tree, d.storeys[0]!.id), d.grids, turn);
const cutX = ({ index: d }: Opened, x: number): DxfJob => sectionJob([{ normal: [1, 0, 0], offset: x - d.shift[0], axis: 'x' }], null, d.shift, d.lengthUnit.toMetre, d.grids)!;
const dxf = async (host: CutHost, job: DxfJob, more?: PlanMore): Promise<{ text: string; counts: DrawingCounts }> => (await jobDxf(host, job, false, true, () => false, more))!;

/** DXF의 도형마다 한 줄: 종류, 도면층, 0.1 mm까지의 좌표(닫힌 고리는 가장 작은 점에서 시작) */
function shapes(text: string): { layer: string; shape: string }[] {
  const plain = (s: string): string => s.replace(/\\U\+([0-9A-F]{4})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)));
  const l = text.slice(text.indexOf('ENTITIES')).split('\r\n').slice(1);
  const out: { layer: string; shape: string }[] = [];
  let e: [number, string][] = [];
  const near = (v: string | undefined): string => (Math.round(Number(v ?? 0) * 10) / 10 + 0).toFixed(1);
  const done = (): void => {
    const one = (c: number): string => e.find(([k]) => k === c)?.[1] ?? '';
    if (!/^(LINE|LWPOLYLINE|HATCH|ARC|TEXT)$/.test(one(0))) return;
    const xs = e.filter(([k]) => k === 10).slice(one(0) === 'HATCH' ? 1 : 0), ys = e.filter(([k]) => k === 20).slice(one(0) === 'HATCH' ? 1 : 0);
    let p = xs.map(([, v], i) => `${near(v)},${near(ys[i]![1])}`);
    if (one(0) === 'LINE') p = [...p, `${near(one(11))},${near(one(21))}`].sort();
    if (one(0) === 'HATCH' || one(70) === '1') p = [p, [...p].reverse()].map((q) => { const at = q.indexOf([...q].sort()[0]!); return [...q.slice(at), ...q.slice(0, at)].join(' '); }).sort().slice(0, 1);
    out.push({ layer: plain(one(8)), shape: `${one(0)} ${plain(one(1))} ${p.join(' ')} ${one(0) === 'ARC' ? [40, 50, 51].map((c) => near(one(c))).join() : ''}` });
  };
  for (let i = 0; i + 1 < l.length; i += 2) {
    if (Number(l[i]) === 0) (done(), (e = []));
    e.push([Number(l[i]), l[i + 1]!]);
  }
  return out;
}
const flat = (list: readonly { layer: string; shape: string }[]): string[] => list.map((s) => `${s.layer.replace(/^.*\$0\$/, '')} ${s.shape}`).sort();
const layers = (text: string): string[] => [...new Set(shapes(text).map((s) => s.layer))].sort();

describe('나눠 적은 건물', () => {
  let whole: Opened, first: Opened, files: Draft[];
  /** 구조는 90° 돌고 옮겨 적은 미터 파일, 설비는 피트 파일 */
  beforeAll(async () => {
    whole = await load([...ARC, ...STR, ...MEP], { axes: AXES });
    first = await load(ARC);
    const str = await load(STR, { unit: 'm', spin: 90, move: [12000, -7000, 1500], axes: AXES });
    files = [draft(str, first, 1, '구조 A동.ifc', { move: [7, 12, -1.5], turn: -90, origin: true }), draft(await load(MEP, { unit: 'ft' }), first, 2, '설비.ifc')];
  });

  it('층 평면 · 돌린 층 평면 · 단면의 선과 해치와 치수와 글이 한 파일로 지은 것과 같고, 겹친 파일의 것에는 파일의 이름이 붙는다', async () => {
    const seen: Record<string, string[]> = {};
    for (const [name, job, plan] of [['평면', planOf, true], ['돌린 평면', (o: Opened) => planOf(o, 27.4), true], ['단면', (o: Opened) => cutX(o, 6.2), false]] as [string, (o: Opened) => DxfJob, boolean][]) {
      const one = await dxf(hostOf(whole, [], { storey: plan ? whole.index.storeys[0]! : null }), job(whole));
      const many = await dxf(hostOf(first, files, { storey: plan ? first.index.storeys[0]! : null }), job(first));
      expect(flat(shapes(many.text)), name).toEqual(flat(shapes(one.text)));
      expect([one.counts.over, many.counts.over]).toEqual([undefined, { drawn: ['구조 A동.ifc', '설비.ifc'], bare: [], mute: [] }]);
      seen[name] = layers(many.text);
    }
    const S = '구조 A동$0$';
    expect(seen['평면']).toEqual(['IfcDoor', 'IfcDoor-PATT', 'IfcDoor-SWNG', 'IfcSpace-IDEN', 'IfcWall', 'IfcWall-DIMS', 'IfcWall-PATT', '구조 A동$0$IfcBeam-OVHD', `${S}IfcColumn`, `${S}IfcColumn-PATT`, `${S}IfcGrid-DIMS`, `${S}IfcGrid-GRID`, `${S}IfcGrid-IDEN`, `${S}IfcSlab-MBND`, '설비$0$IfcBuildingElementProxy', '설비$0$IfcBuildingElementProxy-PATT']);
    expect(seen['단면']).toEqual(expect.arrayContaining(['IfcBuildingStorey-DIMS', 'IfcBuildingStorey-IDEN', `${S}IfcBeam`, `${S}IfcSlab`, '설비$0$IfcBuildingElementProxy']));
  });

  it('천장 설비와 방 안 치수와 덕트의 크기도 한 파일로 지은 것과 같다(78차 · 79차). 설비 파일의 덕트는 그 파일의 또렷한 색이다', async () => {
    const more = { ceiling: true, inside: true, tags: true };
    const one = await dxf(hostOf(whole, [], { storey: whole.index.storeys[0]! }), planOf(whole), more);
    const many = await dxf(hostOf(first, files, { storey: first.index.storeys[0]! }), planOf(first), more);
    expect(flat(shapes(many.text))).toEqual(flat(shapes(one.text)));
    expect(shapes(many.text).filter((x) => x.layer === 'IfcSpace-DIMS' && x.shape.startsWith('TEXT')).map((x) => x.shape.split(' ')[1]).sort()).toEqual(['2700', '4800', '5600', '5600']);
    expect(layers(many.text).filter((l) => l.includes('CLNG'))).toEqual(['설비$0$IfcDuctSegment-CLNG', '설비$0$IfcLightFixture-CLNG', '설비$0$IfcLightFixture-CLNG-HIDN']);
    expect([one.counts.ceiling, many.counts.ceiling, many.counts.inner, many.counts.tags]).toEqual([{ drawn: 2, same: 0 }, { drawn: 2, same: 0 }, one.counts.inner, one.counts.tags]);
    expect([one.counts.tags!.said, layers(many.text).filter((l) => /(Segment|Element)-DIMS/.test(l))]).toEqual([1, ['설비$0$IfcDistributionElement-DIMS', '설비$0$IfcDuctSegment-DIMS']]);
    const dead = { planSymbols: () => Promise.reject(new Error('멈춤')) } as unknown as Draft['client'];
    const mute = await dxf(hostOf(first, [files[0]!, { ...files[1]!, client: dead }], { storey: first.index.storeys[0]! }), planOf(first), more);
    expect([mute.counts.ceiling, mute.counts.over!.mute]).toEqual([{ drawn: 0, same: 0 }, ['설비.ifc']]);
  });

  it('겹친 파일마다 한 색조다: 단면선은 그 색, 해치는 옅게, 너머와 파선은 어둡게. 격자는 처음 연 파일의 것과 같은 색이다', async () => {
    const { text } = await dxf(hostOf(first, files, { storey: first.index.storeys[0]! }), planOf(first));
    const color = (name: string): number => Number(new RegExp(`AcDbLayerTableRecord\\r\\n +2\\r\\n${name.replace(/[$\\+]/g, '\\$&')}\\r\\n +70\\r\\n0\\r\\n +62\\r\\n(\\d+)`).exec(text)![1]);
    const S = [...'구조'].map((c) => `\\U+${c.charCodeAt(0).toString(16).toUpperCase()}`).join('') + ' A\\U+B3D9$0$';
    expect(['IfcColumn', 'IfcColumn-PATT', 'IfcSlab-MBND', 'IfcBeam-OVHD', 'IfcGrid-GRID', 'IfcGrid-DIMS'].map((n) => color(S + n))).toEqual([20, 21, 22, 22, 1, 3]);
    expect(['IfcWall', 'IfcWall-PATT', 'IfcDoor-SWNG'].map(color)).toEqual([7, 9, 3]);
  });

  it('PDF는 처음 연 파일을 굵은 검은 선과 회색 채움으로, 겹친 파일을 가는 회색 선과 파일마다 다른 빗금으로 그리고 이름을 적는다', async () => {
    const { picks } = sheetPicks(hostOf(first, files), { planned: null, narrow: false, turn: 0, grids: () => [] }, null, false);
    const inker: Inker = { ink: (s) => ({ wide: 1.25 * s.length, lines: [[[0.1, 0], [1.1, 0], [1.1, 1], [0.1, 1], [0.1, 0]]] }) };
    const set = new SheetSet(first.index.lengthUnit, inker);
    const watch = { stopped: () => false, tell: () => undefined };
    const leaves = picks.slice(0, 1).map((p): Leaf => ({ name: '1층', draw: (stopped) => p.draw(false, stopped), info: () => ({ file: '건축.ifc', title: '1층', date: '2026-12-25', unit: first.index.lengthUnit }) }));
    const at = (await drive(set.place(await drive(set.survey(leaves, watch), watch.stopped), { paper: 'A3', way: 'wide', scale: 50, sized: true }, watch), watch.stopped))!;
    const { pages } = readBook(await (await drive(set.pdf(at, '건축.ifc', watch), watch.stopped)).text());
    const marks = pages[0]!.marks.slice(pages[0]!.marks.findIndex((m) => isText(m) && / = [\d.]+ mm$/.test(m.text)) + 1);
    expect(marks.filter(isText).slice(0, 3).map((t) => t.text)).toEqual(['건축.ifc', '구조 A동.ifc', '설비.ifc']);
    const art = marks.slice(marks.findIndex((m) => isText(m) && m.text === '설비.ifc') + 1).filter((m): m is PdfPath => !isText(m));
    const strokes = (width: number, gray: number): number => art.filter((m) => !m.fill && !m.clip && Math.abs(m.width - width) < 1e-6 && m.gray === gray).length;
    // 벽 여섯 · 기둥 하나(설비의 기기는 창과 문처럼 가는 선이다)
    expect([strokes(0.35, 0), strokes(0.25, 0.45), strokes(0.13, 0.45)]).toEqual([6, 1, 1]);
    /** 빗금의 기울기: 오른쪽 위로 오르면 1 */
    const slopes = art.filter((m) => m.clip).map((m) => m.at.map((l) => Math.sign((l[1]![0] - l[0]![0]) * (l[1]![1] - l[0]![1])))).map((s) => [...new Set(s)].join());
    expect(slopes).toEqual(['1', '-1']);
  });

  it('겹친 파일의 워커가 멈췄으면 그 파일의 문 · 방 · 파선만 빠지고 이름을 말한다', async () => {
    const dead = { planSymbols: () => Promise.reject(new Error('멈춤')), layers: () => Promise.reject(new Error('멈춤')) } as unknown as Draft['client'];
    const { text, counts } = await dxf(hostOf(first, [{ ...files[0]!, client: dead }], { storey: first.index.storeys[0]! }), planOf(first));
    expect([layers(text).filter((l) => l.endsWith('-OVHD')), counts.swings, counts.over]).toEqual([[], 1, { drawn: ['구조 A동.ifc'], bare: [], mute: ['구조 A동.ifc'] }]);
    expect(overText(counts, ['대지.ifc']).map(([kind]) => kind)).toEqual(['info', 'warn', 'warn']);
  });

  it('겹친 파일의 문도 한 표에 세고 평면에 같은 번호를 붙인다. 돌려 맞춘 파일에서도 크기가 같고, 꼭 같은 자리에 적은 것은 한 번만 세고, 워커가 멈춘 파일은 이름을 말한다(80차)', async () => {
    const wing = draft(first, first, 2, '별동.ifc', { move: [20, 3, 0], turn: 40, origin: true });
    const over = [draft(first, first, 1, '사본.ifc'), wing, { ...draft(first, first, 3, '멈춘 것.ifc'), client: { joinery: () => Promise.reject(new Error('멈춤')) } as unknown as Draft['client'] }];
    const { survey, mute } = (await joineryIn(hostOf(first, over), () => false))!;
    const kind = survey.kinds[0]!;
    expect([survey.kinds.length, survey.twins, mute, kind.items.map((i) => [fileOf(i.id), i.floor!.name, Math.round(i.w * 1e4), Math.round(i.h * 1e4), i.sure])]).toEqual([1, 1, ['멈춘 것.ifc'], [[0, '1층', 10_000, 21_000, true], [2, '1층', 10_000, 21_000, true]]]);
    // 방도 그렇다(82차): 같은 자리의 방은 한 번, 돌려 맞춘 파일의 방은 같은 넓이로
    const rooms = (await roomsIn(hostOf(first, [over[0]!, wing, { ...over[2]!, client: { ...over[2]!.client, rooms: () => Promise.reject(new Error('멈춤')) } as unknown as Draft['client'] }]), () => false))!;
    expect([rooms.twins, rooms.mute, rooms.rooms.map((r) => [fileOf(r.id), r.floor!.name])]).toEqual([1, ['멈춘 것.ifc'], [[0, '1층'], [2, '1층']]]);
    const [own, turned] = rooms.rooms.map((r) => rooms.gauges.get(r.id)!) as [RoomGauge, RoomGauge];
    expect([turned.floor, turned.around, turned.net, turned.marks].map((v, i) => (typeof v === 'number' ? Math.abs(v - [own.floor, own.around, own.net][i]!) < 1e-3 : v))).toEqual([true, true, true, own.marks]);
    // 벽도 그렇다(83차): 같은 자리의 벽은 한 번, 돌려 맞춘 파일의 벽은 같은 길이와 부피로
    const walls = (await wallsIn(hostOf(first, [over[0]!, wing, { ...over[2]!, client: { ...over[2]!.client, walls: () => Promise.reject(new Error('멈춤')) } as unknown as Draft['client'] }]), () => false))!;
    const list = (f: number): number[] => walls.survey.kinds.flatMap((k) => k.items).filter((i) => fileOf(i.id) === f).flatMap((i) => [i.gauge!.size!.long, i.gauge!.size!.net, i.gauge!.volume].map((v) => Math.round(v * 1e3)));
    expect([walls.mute, walls.survey.gone.size, list(0).length > 0, list(1), list(2)]).toEqual([['멈춘 것.ifc'], list(0).length / 3, true, [], list(0)]);
    const { text, counts } = await dxf(hostOf(first, [wing], { storey: first.index.storeys[0]! }), planOf(first), { marks: true });
    expect([counts.marks, shapes(text).filter((x) => x.shape.startsWith('TEXT D1')).map((x) => x.layer).sort()]).toEqual([{ said: 2, tight: 0, unseen: 0 }, ['IfcDoor-IDEN', '별동$0$IfcDoor-IDEN']]);
  });

  it('글과 치수를 놓는 셈은 방과 덕트마다 쉬고, 나눠 셈한 답이 한 번에 셈한 것과 같다(80차)', async () => {
    const { picks } = sheetPicks(hostOf(whole), { planned: null, narrow: false, turn: 0, grids: () => [] }, null, false);
    const drawn = async (): Promise<NonNullable<Awaited<ReturnType<(typeof picks)[0]['draw']>>>> => (await picks[0]!.draw(false, () => false, true))!;
    const steps = (await drawn()).dressing(true, undefined, true, true);
    let rests = 0;
    let got = steps.next();
    for (; !got.done; got = steps.next()) rests++;
    const once = toEnd((await drawn()).dressing(true, undefined, true, true));
    expect([rests >= 12, got.value.counts, got.value.plan.inner, got.value.plan.tags]).toEqual([true, once.counts, once.plan.inner, once.plan.tags]);
    expect([once.plan.inner!.texts.length, once.plan.tags!.length]).toEqual([4, 2]);
  });

  it('층은 0.5 m 안의 것끼리 짝이고, 위쪽의 보는 짝인 층의 건물에서만 찾는다. 짝이 없는 층은 센다', async () => {
    const [d, s] = [first.index, first.index.storeys[0]!];
    const at = (rise: number, tree = files[0]!.tree): Draft => ({ ...files[0]!, tree, rise: rise - 1.5 });
    const beam = drawnId(1, [...files[0]!.parts.keys()].find((id) => files[0]!.tree.className(files[0]!.tree.nodeOf(id)) === 'IfcBeam')!);
    const column = drawnId(1, [...files[0]!.parts.keys()].find((id) => files[0]!.tree.className(files[0]!.tree.nodeOf(id)) === 'IfcColumn')!);
    const look = (rise: number, now: Partial<Drafts> = {}): unknown[] => {
      const f = new DrawFiles(d, { files: [at(rise)], far: [], storey: s, xray: false, ...now });
      return [f.drawn(column), f.drawn(beam), f.above(beam), f.lone];
    };
    expect([look(0), look(-0.45), look(-0.6)]).toEqual([[true, false, true, 0], [true, false, true, 0], [false, false, true, 2]]);
    // 층을 고르지 않은 단면은 모두 그린다. X-ray로 처음 연 파일의 일부만 남겼으면 겹친 파일은 옅은 것이라 뺀다
    expect([look(0, { storey: null }), look(0, { storey: null, xray: true })]).toEqual([[true, true, false, 0], [false, false, false, 0]]);
  });
});

describe('두 파일에 같은 것', () => {
  it('같은 기둥은 두 파일의 도면층에 모두 있고, 벽 치수는 하나일 때와 같다. 같은 방은 앞 파일의 것만 적고 자리가 다른 방은 적는다', async () => {
    const column = STR[0]!;
    const room = (g: number, name: string, x: number, w: number): Part => ({ g, name, cls: 'IFCSPACE', at: [x, 200, 0], size: [w, 5600, 2700], tail: '$,.ELEMENT.,.INTERNAL.,$' });
    const [first, other] = [await load([...ARC, column]), await load([column, room(61, 'Z1', 200, 4800), room(62, 'Z2', 5100, 2700)], { unit: 'm' })];
    const storey = first.index.storeys[0]!;
    const [alone, both] = [await dxf(hostOf(first, [], { storey }), planOf(first)), await dxf(hostOf(first, [draft(other, first, 1, '구조.ifc')], { storey }), planOf(first))];
    const of = (text: string, tail: RegExp): string[] => shapes(text).filter((s) => tail.test(s.layer)).map((s) => s.shape).sort();
    expect(of(both.text, /-DIMS$/)).toEqual(of(alone.text, /-DIMS$/));
    expect([of(both.text, /^구조\$0\$IfcColumn$/), of(alone.text, /^구조/)]).toEqual([of(both.text, /^IfcColumn$/), []]);
    const said = (text: string): string[] => shapes(text).filter((s) => s.layer.endsWith('IfcSpace-IDEN')).map((s) => `${s.layer} ${s.shape.split(' ')[1]}`);
    expect(said(both.text).filter((t) => !/자른|윤곽/.test(t))).toEqual(['IfcSpace-IDEN 101', 'IfcSpace-IDEN 사무실', '구조$0$IfcSpace-IDEN Z2']);
  });

  it('꼭 같은 자리의 같은 종류만 쌍둥이다', () => {
    const box = (x: number, w: number): number[][][] => [[[x, 0, x + w, 0, x + w, 400, x, 400]]];
    const list: Required<PlanCut>['fills'] = [
      { id: 1, layer: 'IfcColumn', regions: box(0, 400) },
      { id: 2, layer: 'IfcWallStandardCase', regions: box(1000, 200) },
      { id: drawnId(1, 1), layer: 'IfcColumn', regions: box(0.4, 400) },
      { id: drawnId(1, 2), layer: 'IfcColumn', regions: box(3, 400) },
      { id: drawnId(1, 3), layer: 'IfcWall', regions: box(1000, 200) },
      { id: drawnId(1, 4), layer: 'IfcSlab', regions: box(0, 400) },
      { id: drawnId(1, 5), layer: 'IfcColumn', regions: [...box(0, 400), ...box(5000, 400)] },
      { id: drawnId(2, 1), layer: 'IfcColumn', regions: [[[400, 400, 0, 400, 0, 0, 200, 0, 400, 0]]] },
    ];
    markTwins(list, 1e-3);
    expect(list.filter((f) => f.twin).map((f) => [fileOf(f.id), ownId(f.id)])).toEqual([[1, 1], [1, 3], [2, 1]]);
  });

  it('격자는 같은 축을 하나만 두고 나머지를 앞 격자에 잇는다. 같은 축이 없으면 따로 둔다', () => {
    const line = (tag: string, x: number, y0 = 0, y1 = 10): GridLines['axes'][number] => ({ tag, points: [x, y0, 0, x, y1, 0] });
    const own: GridLines[] = [{ id: 5, axes: [line('1', 0), line('2', 6)] }];
    const id = drawnId(1, 5);
    const tags = (more: GridLines['axes']): unknown[] => joinGrids(own, [{ id, axes: more }]).map((g) => [g.id, g.axes.map((a) => `${a.tag}${a.of === id ? '*' : ''}`).join()]);
    // 길이가 달라도, 8 mm 벗어나도 같은 축이다. 이름이 다르거나 2 cm 벗어났거나 이어지기만 한 것은 다른 축이다
    expect(tags([line('1', 0.008, -2, 12), line('1a', 3), line('2', 6, 5, 15)])).toEqual([[5, '1,2,1a*']]);
    expect(tags([line('A', 0), line('2', 6.02), line('1', 0, 10, 20)])).toEqual([[5, '1,2'], [id, 'A,2,1']]);
    expect([joinGrids(own, []), own[0]!.axes.length]).toEqual([own, 2]);
  });

  it('켜의 자리는 90° 돌리고 옮기면 방향과 거리가 함께 바뀐다', () => {
    const at = { c: 0, s: 1, at: [10, 20, 3] as [number, number, number] };
    // y = 2인 경계는 x = 10 − 2 = 8에 놓인다: 바깥이 −x 쪽이라 거리는 −8이다
    expect(seatLayers({ parts: [], cuts: { n: [0, 1, 0], at: [2] } }, at).cuts).toEqual({ n: [-1, 0, 0], at: [-8] });
    // 두 축과의 곱(1, 2)인 점은 (10 − 2, 20 + 1)에 놓인다
    expect(seatLayers({ parts: [], cuts: { x: [1, 0, 0], y: [0, 1, 0], rows: [[1, 2]] }, solids: [Float64Array.of(1, 2, 3)], at: [0, 0, 1] }, at)).toMatchObject({ cuts: { x: [0, 1, 0], y: [-1, 0, 0], rows: [[21, -8]] }, solids: [Float64Array.of(-2, 1, 3)], at: [10, 20, 4] });
  });

  it('도면층의 앞 글은 확장자를 떼고 쓸 수 없는 글자를 바꾸고, 크고 작은 글자만 다른 이름도 가른다', () => {
    expect(fileTags(['STR.ifc', 'str.IFCZIP', 'a/b*c.ifc', '.ifc'])).toEqual(['STR$0$', 'str-2$0$', 'a_b_c$0$', '_$0$']);
    expect(fileTags([`${'가'.repeat(80)}.ifc`])[0]).toBe(`${'\\U+AC00'.repeat(60)}$0$`);
  });
});
