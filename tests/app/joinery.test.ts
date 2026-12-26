/**
 * 창호표와 평면의 번호(80차 — joinery.ts · joinerysheet.ts · joinerymarks.ts). IFC는 손으로 적었고(mm) 형상과 관계는 진짜 모델 워커가 읽는다. 답은 표에 적은 크기와 개수에서 손으로 셌다.
 * 네모가 아닌 문과 창(81차)의 그림은 윤곽을 민 입체를 바로 준다. 화면에서 저장하는 길은 joineryview.test.ts, 겹친 파일의 자리는 drawfiles.test.ts
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { jobDxf, joineryIn, type CutHost, type JoineryFound } from '../../src/app/cutjobs';
import { planDxf, planJob, storeyAbove, wideText } from '../../src/app/dxf';
import { surveyJoinery, type Fitting } from '../../src/app/joinery';
import { bookSheets } from '../../src/app/boardbook';
import { joineryRows } from '../../src/app/joinerybook';
import { BOARD_PEN, JoineryBoard } from '../../src/app/joinerysheet';
import { toEnd, type PlanCut } from '../../src/app/plancut';
import { planCutZ } from '../../src/app/section';
import { Visibility } from '../../src/app/visibility';
import { file, type Opts, type Part } from './house';
import { opened, type Opened } from './modelcheck';

const all: Opened[] = [];
afterAll(() => all.forEach((o) => o.c.dispose()));
const hostOf = (o: Opened): CutHost => ({ index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c });
async function find(parts: Part[], opts?: Opts): Promise<{ o: Opened; found: JoineryFound }> {
  const o = await opened(file(parts, opts));
  all.push(o);
  return { o, found: (await joineryIn(hostOf(o), () => false))! };
}
/** 종류마다 「번호 이름 폭×높이 개수」(mm) */
const said = ({ survey }: JoineryFound): string[] => survey.kinds.map((k) => `${k.mark} ${k.type || '-'} ${[k.w, k.h].map((v) => Math.round(v * 1e4) / 10).join('×')} ${k.items.length}`);

type V3 = [number, number, number];
/** 문이나 창 하나: 개구부의 왼쪽 자리(x) · 바닥에서 밑까지 · 폭과 높이. 벽 g에 난 개구부는 500 + g다 */
interface Hole { g: number; x: number; z?: number; w: number; h: number; tag?: string; told?: [number, number]; type?: string; op?: string; /** 틀을 이만큼 더 좁게 */ slim?: number }
/** 벽 하나와 거기 끼운 것들. 틀은 개구부보다 사방 10 mm 작다 */
function wall(g: number, at: V3, turn: number, list: Hole[], more: Partial<Part> = {}): { parts: Part[]; rels: [string, string][] } {
  const [c, s] = [Math.cos((turn * Math.PI) / 180), Math.sin((turn * Math.PI) / 180)];
  const door = ({ z = 0 }: Hole): boolean => !z;
  const typed = ({ g: n, type, op, z }: Hole): string | undefined => type && `IFC${z ? 'WINDOW' : 'DOOR'}TYPE('${`t${n}`.padEnd(22, '0')}',$,'${type}',$,$,$,$,$,$,${z ? '.WINDOW.' : '.DOOR.'},.${op ?? 'NOTDEFINED'}.,$,$)`;
  return {
    parts: [
      { g, at, turn, size: [9000, 200, 3000], cuts: list.map((x) => ({ g: 500 + x.g, at: [x.x, 0, x.z ?? 0], size: [x.w, 200, x.h] })), ...more },
      ...list.map((x): Part => {
        const [p, q] = [x.x + 10, 60];
        const [w, h] = x.told ?? [x.w, x.h];
        return { g: x.g, cls: door(x) ? 'IFCDOOR' : 'IFCWINDOW', at: [at[0] + p * c - q * s, at[1] + p * s + q * c, x.z ? x.z + 10 : 0], turn, size: [x.w - 20 - (x.slim ?? 0), 80, x.h - (x.z ? 20 : 10)], typed: typed(x), tail: `${x.tag ? `'${x.tag}'` : '$'},${h}.,${w}.,$,$,$`, storey: more.storey };
      }),
    ],
    rels: list.map((x) => ['IFCRELFILLSELEMENT', `@${500 + x.g},@${x.g}`]),
  };
}
const joined = (...l: ReturnType<typeof wall>[]): [Part[], Opts] => [l.flatMap((x) => x.parts), { rels: l.flatMap((x) => x.rels) }];

/** 1층의 벽 둘(하나는 30° 돌림)과 2층의 벽: 문 다섯, 창 넷 */
const D = (g: number, x: number, more: Partial<Hole> = {}): Hole => ({ g, x, w: 900, h: 2100, type: 'D900', op: 'SINGLE_SWING_LEFT', ...more });
const W = (g: number, x: number, more: Partial<Hole> = {}): Hole => ({ g, x, z: 900, w: 1500, h: 1200, type: 'W1500', ...more });
const HOUSE = joined(
  wall(1, [0, 0, 0], 0, [D(11, 500), D(12, 2000, { op: 'SINGLE_SWING_RIGHT' }), W(13, 3500), W(14, 6000, { z: 1500, w: 600, h: 600, type: 'W600' })]),
  wall(2, [0, 4000, 0], 30, [D(21, 500), D(22, 2000, { w: 800 }), W(23, 4000, { told: [1400, 1200] })]),
  wall(3, [0, 0, 0], 0, [D(31, 500), W(33, 3000, { z: 1000 })], { storey: 2 }),
);

interface Sheet { texts: { layer: string; text: string; at: [number, number] }[]; lines: { layer: string; closed: boolean; p: [number, number][] }[] }
function read(dxf: string): Sheet {
  const out: Sheet = { texts: [], lines: [] };
  for (const part of dxf.slice(dxf.indexOf('ENTITIES')).split(/\r\n +0\r\n/).slice(1)) {
    const l = part.split('\r\n');
    const got = (c: number): string[] => l.flatMap((v, i) => (i % 2 && Number(v) === c ? [l[i + 1]!] : []));
    const layer = got(8)[0] ?? '';
    if (l[0] === 'TEXT') out.texts.push({ layer, text: got(1)[0]!.replace(/\\U\+([0-9A-F]{4})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16))), at: [Number(got(11)[0]), Number(got(21)[0])] });
    if (l[0] === 'LWPOLYLINE') out.lines.push({ layer, closed: got(70)[0] === '1', p: got(10).map((x, i) => [Number(x), Number(got(20)[i])]) });
    if (l[0] === 'LINE') out.lines.push({ layer, closed: false, p: [[Number(got(10)[0]), Number(got(20)[0])], [Number(got(11)[0]), Number(got(21)[0])]] });
  }
  return out;
}

describe('종류로 묶고 번호를 매기기', () => {
  let made: Awaited<ReturnType<typeof find>>;
  beforeAll(async () => void (made = await find(...HOUSE)));
  const board = (): JoineryBoard => new JoineryBoard(made.found.survey, 1e-3);

  it('타입의 이름과 개구부의 크기가 같으면 한 종류이고, 큰 것부터 문은 D · 창은 W의 차례다. 층마다의 개수를 더하면 온 파일의 수다', () => {
    expect(said(made.found)).toEqual(['D1 D900 900×2100 4', 'D2 D900 800×2100 1', 'W1 W1500 1500×1200 3', 'W2 W600 600×600 1']);
    const [d1, , w1] = made.found.survey.kinds;
    expect([d1!.left, d1!.right, d1!.by, d1!.told, w1!.told.map((t) => t.map((v) => Math.round(v * 1000)))]).toEqual([3, 1, 'opening', [], [[1400, 1200]]]);
    const floors = made.found.survey.floors.map((f) => made.found.survey.kinds.map((k) => k.items.filter((i) => i.floor === f || i.floor?.key === f.key).length));
    expect(floors).toEqual([[3, 1, 2, 1], [1, 0, 1, 0]]);
  });

  it('칸마다 번호 · 모두 몇 개 · 이름 · 크기 · 왼쪽과 오른쪽 · 창턱 · 층마다의 개수를 적고, 치수와 그림과 여는 선을 저마다의 도면층에 놓는다', () => {
    const { texts, lines } = read(planDxf(toEnd(board().lay(BOARD_PEN, { w: 40, h: Infinity }))![0]!, 1e-3));
    const frames = lines.filter((l) => /-IDEN$/.test(l.layer) && l.closed && l.p.length === 4);
    const cells = frames.map(({ p }) => {
      const [x0, y0, x1, y1] = [p[0]![0], p[0]![1], p[2]![0], p[2]![1]];
      const own = texts.filter((t) => t.at[0] >= x0 && t.at[0] < x1 && t.at[1] > y0 && t.at[1] < y1);
      return [...own.filter((t) => /-IDEN$/.test(t.layer)).sort((a, b) => b.at[1] - a.at[1] || a.at[0] - b.at[0]), ...own.filter((t) => /-DIMS$/.test(t.layer))].map((t) => t.text).join(' / ');
    });
    expect(cells).toEqual([
      'D1 / 모두 4개 / D900 / 개구부 900×2100 / 외여닫이: 왼쪽 3개 / 오른쪽 1개 / 1층 3 · 2층 1 / 900 / 2100',
      'D2 / 모두 1개 / D900 / 개구부 800×2100 / 외여닫이: 왼쪽 1개 / 1층 1 / 800 / 2100',
      'W1 / 모두 3개 / W1500 / 개구부 1500×1200 / 파일에 적힌 크기는 1400×1200 / 창턱이 서로 다름: 900 (2) / 1000 (1) / 1층 2 · 2층 1 / 1500 / 1200',
      'W2 / 모두 1개 / W600 / 개구부 600×600 / 창턱 1500 / 1층 1 / 600 / 600',
    ]);
    expect(texts.map((t) => t.text)).toEqual(expect.arrayContaining(['문 2종류 5개: 1층 4 · 2층 1', '창 2종류 4개: 1층 3 · 2층 1']));
    // 그림: 틀 880 × 2090이 개구부의 왼쪽에서 10. 여는 선은 꼭짓점이 경첩 쪽(왼쪽)의 가운데
    const [pic, open] = [lines.filter((l) => l.layer === 'IfcDoor')[0]!, lines.filter((l) => l.layer === 'IfcDoor-SWNG')];
    const at = (p: readonly (readonly number[])[], i: number): number[] => p.map((v) => Math.round((v[i]! - Math.min(...pic.p.map((q) => q[i]!))) * 10) / 10);
    expect([pic.closed, Math.max(...at(pic.p, 0)), Math.max(...at(pic.p, 1))]).toEqual([true, 880, 2090]);
    expect([open.length, at(open[0]!.p, 0), at(open[0]!.p, 1)]).toEqual([2, [880, 0, 880], [0, 1045, 2090]]);
  });

  it('표로는 종류마다 한 줄과 하나마다 한 줄이고, 길이는 파일의 단위의 수다(109차)', () => {
    const [kinds, ones] = bookSheets(joineryRows(made.found.survey, made.o.index.lengthUnit, new Map([[made.found.survey.kinds[1]!.items[0]!.id, 'GUID-22']])), '창호표');
    const at = (s: typeof kinds, ...names: string[]): unknown[][] => s!.rows.slice(1).map((r) => names.map((n) => r[s!.rows[0]!.indexOf(n)]));
    expect([kinds!.name, at(kinds, '번호', '종류', '폭 (mm)', '높이 (mm)', '크기를 잰 데', '여는 방식', '왼쪽', '오른쪽', '개수', '1층', '2층', '창턱 높이 (mm)', '가장 높은 창턱 (mm)', '파일에 적힌 크기')]).toEqual(['종류마다', [
      ['D1', '문', 900, 2100, '개구부', '외여닫이', 3, 1, 4, 3, 1, 0, null, ''], ['D2', '문', 800, 2100, '개구부', '외여닫이', 1, null, 1, 1, null, 0, null, ''],
      ['W1', '창', 1500, 1200, '개구부', '', null, null, 3, 2, 1, 900, 1000, '1400 × 1200'], ['W2', '창', 600, 600, '개구부', '', null, null, 1, 1, null, 1500, null, ''],
    ]]);
    expect([ones!.name, ones!.rows.length - 1, at(ones, '번호', '여는 쪽', '층', '창턱 높이 (mm)', 'GlobalId').filter((r) => r[0] === 'D2' || r[3] === 1000)]).toEqual(['하나하나', 9, [['D2', '왼쪽', '1층', 0, 'GUID-22'], ['W1', '', '2층', 1000, '']]]);
  });

  it('종이가 차면 다음 장으로 잇고, 칸 하나가 들어가지 않으면 놓지 않는다', () => {
    const cells = (pages: PlanCut[] | null): number[] | null => pages && pages.map((p) => p.signs!.reduce((n, s) => n + s.lines.filter((l) => l.closed && l.points.length === 8).length, 0));
    expect([cells(toEnd(board().lay(BOARD_PEN, { w: 6, h: 5.5 }))), toEnd(board().lay(BOARD_PEN, { w: 6, h: 3 })), toEnd(board().lay(BOARD_PEN, { w: 1.5, h: 9 }))]).toEqual([[2, 2], null, null]);
  });

  it('평면에는 자른 문과 창의 곁에 그 번호를 붙인다. 글에서 가장 가까운 것이 제 것이고, 절단 높이보다 높은 창은 수를 말한다', async () => {
    const { o } = made;
    const s = o.index.storeys[0]!;
    const host = hostOf(o);
    host.vis.isolate(o.tree.subtreeIds(s.node), s.name);
    const job = planJob(planCutZ(s, o.index.shift), s.name, o.index.shift, 1e-3, storeyAbove(o.index, o.tree, s.id));
    const plain = (await jobDxf(host, job, false, false, () => false))!;
    const out = (await jobDxf(host, job, false, false, () => false, { marks: true }))!;
    expect([out.counts.marks, plain.counts.marks, plain.text.includes('-IDEN')]).toEqual([{ said: 6, tight: 0, unseen: 1 }, undefined, false]);
    // 표의 자리: 벽을 따라 잰 가운데
    const turn = ([x, y]: [number, number]): [number, number] => [x * Math.cos(Math.PI / 6) - y * 0.5, 4000 + x * 0.5 + y * Math.cos(Math.PI / 6)];
    const spots: [string, [number, number]][] = [['D1', [950, 100]], ['D1', [2450, 100]], ['W1', [4250, 100]], ['D1', turn([950, 100])], ['D2', turn([2400, 100])], ['W1', turn([4750, 100])]];
    const texts = read(out.text).texts.filter((t) => /^Ifc(Door|Window)-IDEN$/.test(t.layer));
    const owners = texts.map((t) => spots.map(([mark, p], i) => ({ i, mark, d: Math.hypot(t.at[0] - p[0], t.at[1] - p[1]) })).sort((a, b) => a.d - b.d)[0]!);
    expect([texts.map((t) => t.text), owners.map((x) => x.i).sort()]).toEqual([owners.map((x) => x.mark), [0, 1, 2, 3, 4, 5]]);
  });
});

describe('번호와 크기의 규칙', () => {
  const doors = (...tags: string[]): [Part[], Opts] => joined(wall(1, [0, 0, 0], 0, [D(11, 500, { tag: tags[0] }), D(12, 2000, { tag: tags[1] }), D(13, 4000, { w: 800, tag: tags[2] })]));
  it('Tag는 종류마다 하나로 맞을 때만 쓴다. 요소마다 다르면 앱이 매기고, 파일에 있는 Tag와 같은 번호는 건너뛴다', async () => {
    const marks = async (...tags: string[]): Promise<string[]> => (await find(...doors(...tags))).found.survey.kinds.map((k) => k.mark);
    expect([await marks('SD-7', 'SD-7', 'SD-9'), await marks('285330', '285331', 'D1'), await marks('SD', 'SD', 'SD')]).toEqual([['SD-7', 'SD-9'], ['D2', 'D3'], ['D1', 'D2']]);
  });

  it('요소마다 타입 객체를 따로 적어도 이름과 모양이 같으면 한 종류이고, 이름과 크기가 같아도 타입 객체와 모양이 모두 다르면 다른 종류다', async () => {
    const { found } = await find(...joined(wall(1, [0, 0, 0], 0, [D(11, 500), D(12, 2000), D(13, 4000, { slim: 100 })])));
    expect([said(found), found.survey.kinds.map((k) => k.odd)]).toEqual([['D1 D900 900×2100 2', 'D2 D900 900×2100 1'], [0, 0]]);
  });

  it('타입이 없으면 앞에서 본 모양까지 견주고, 배치를 원점에 두고 돌려 적은 형상도 제 폭으로 잰다. 형상이 없으면 적힌 크기이고 그렇게 말한다', async () => {
    const tail = '$,2100.,900.,$,$,$';
    const loose = (g: number, at: V3, more: Partial<Part>): Part => ({ g, cls: 'IFCDOOR', at, size: [900, 80, 2100], tail, ...more });
    const { found } = await find([loose(1, [0, 0, 0], {}), loose(2, [3000, 500, 0], { turn: 33 }), loose(3, [6000, 0, 0], { size: [900, 80, 2000] }), loose(4, [9000, 0, 0], { bare: true })], { inPoints: true });
    expect([said(found), found.survey.kinds.map((k) => k.by)]).toEqual([['D1 - 900×2100 2', 'D2 - 900×2100 1', 'D3 - 900×2000 1'], ['frame', 'file', 'frame']]);
    expect(new JoineryBoard(found.survey, 1e-3).counts).toEqual({ doors: [3, 4], windows: [0, 0], bare: 1, off: 1, rough: 0 });
  });
});

describe('네모가 아닌 문과 창', () => {
  it('둥근 개구부는 그리는 그물이 아니라 원의 지름으로 재고, 개구부가 없는 둥근 창도 같다. 적힌 크기와 다르다고 하지 않는다', async () => {
    // 지름 1000과 1200: 그리는 그물로는 1000×998과 1199×1199.5다
    const rounds = [1000, 1200];
    const tail = (d: number): string => `$,${d}.,${d}.,$,$,$`;
    const { found } = await find([
      { g: 1, size: [9000, 200, 3000], cuts: rounds.map((d, i) => ({ g: 501 + i, at: [2000 + 3000 * i, 0, 1500] as V3, size: [d, 200, d] as V3, round: d / 2 })) },
      ...rounds.map((d, i): Part => ({ g: 11 + i, cls: 'IFCWINDOW', at: [1650 + 3000 * i, 60, 1150], size: [700, 80, 700], tail: tail(d) })),
      { g: 21, cls: 'IFCWINDOW', at: [2000, 5000, 1500], axes: [[0, 1, 0], [0, 0, 1]], size: [80, 0, 0], round: 450, tail: tail(900) },
    ], { rels: rounds.map((_, i) => ['IFCRELFILLSELEMENT', `@${501 + i},@${11 + i}`]) });
    expect([said(found), found.survey.kinds.map((k) => [k.by, k.told, k.face.sides?.map((v) => Math.round(v * 1000))])]).toEqual([['W1 - 1200×1200 1', 'W2 - 1000×1000 1', 'W3 - 900×900 1'], [['opening', [], [0, 0]], ['opening', [], [0, 0]], ['frame', [], [0, 0]]]]);
  });

  it('평면의 치수도 창호표와 같은 폭이다: 바깥벽과 안벽의 둥근 창에 절단 높이의 폭이 아니라 지름을 적는다(82차)', async () => {
    const hole = (g: number, x: number, d: number, z: number, deep: number): NonNullable<Part['cuts']>[number] => ({ g, at: [x, 0, z], size: [d, deep, d], round: d / 2 });
    const pane = (g: number, at: V3, d: number, turn = 0): Part => ({ g, cls: 'IFCWINDOW', at, turn, size: [d * 0.7, 60, d * 0.7], tail: `$,${d}.,${d}.,$,$,$` });
    const { o, found } = await find([
      { g: 1, size: [9000, 200, 3000], cuts: [hole(501, 3000, 1000, 1400, 200)] }, { g: 2, at: [0, 5800, 0], size: [9000, 200, 3000] }, { g: 3, at: [0, 200, 0], size: [200, 5600, 3000] }, { g: 4, at: [8800, 200, 0], size: [200, 5600, 3000] },
      { g: 5, at: [5000, 200, 0], turn: 90, size: [5600, 100, 3000], cuts: [hole(502, 2000, 800, 1000, 100)] },
      pane(11, [2650, 60, 1050], 1000), pane(12, [4980, 1920, 720], 800, 90),
    ], { rels: [['IFCRELFILLSELEMENT', '@501,@11'], ['IFCRELFILLSELEMENT', '@502,@12']] });
    const s = o.index.storeys[0]!;
    const out = (await jobDxf(hostOf(o), planJob(planCutZ(s, o.index.shift), s.name, o.index.shift, 1e-3, storeyAbove(o.index, o.tree, s.id)), false, true, () => false, { inside: true }))!;
    const { texts } = read(out.text);
    const values = (layer: string): string[] => texts.filter((t) => t.layer === layer).map((t) => t.text);
    // 남쪽 줄: 2500 · 1000 · 안벽까지 1400 · 안벽 100 · 4000. 안벽의 창은 가까운 귀에서 1600
    expect(said(found)).toEqual(['W1 - 1000×1000 1', 'W2 - 800×800 1']);
    expect(values('IfcWall-DIMS')).toEqual(expect.arrayContaining(['2500', '1000', '1400', '100', '4000']));
    expect(values('IfcSpace-DIMS').filter((t) => Number(t) < 3000).sort()).toEqual(['1600', '800']);
    expect([out.counts.wide, wideText(out.counts.wide!).map(([kind]) => kind), wideText({ said: 0, kept: 1 }).map(([kind]) => kind)]).toEqual([{ said: 2, kept: 0 }, ['info'], ['warn']]);
  });

  /** 앞에서 본 윤곽(반시계, m)을 뒤로 80 mm 민 문 하나. 개구부도 그 윤곽이다 */
  const leaf = (id: number, ring: [number, number][], operation: string): Fitting => {
    const n = ring.length;
    const points = [0, 0.08].flatMap((y) => ring.flatMap(([x, z]) => [x, y, z]));
    const fan = ring.slice(2).map((_, i) => [0, i + 1, i + 2]);
    const pair = (i: number): [number, number] => [i, (i + 1) % n];
    const edges = ring.flatMap((_, i) => { const [a, b] = pair(i); return [[a, b], [a + n, b + n], [a, a + n]]; }).flat().flatMap((v) => points.slice(v * 3, v * 3 + 3));
    const indices = [...fan.flat(), ...fan.flatMap(([a, b, c]) => [a! + n, c! + n, b! + n]), ...ring.flatMap((_, i) => { const [a, b] = pair(i); return [a, a + n, b, b, a + n, b + n]; })];
    const [w, h] = [0, 1].map((k) => Math.max(...ring.map((p) => p[k]!))) as [number, number];
    return { id, floor: null, shape: { id, layer: 'IfcDoor', meshes: [{ positions: Float32Array.from(points), indices: Uint32Array.from(indices), edges: Float32Array.from(edges), closed: true }], bbox: [0, 0, 0, w, 0.08, h] }, said: { id, door: true, type: `${id}`, typeId: id, tag: '', operation, panels: [], split: 0.5, width: w, height: h, axes: [1, 0, 0, 0, 1, 0, 0, 0, 1], opening: points } };
  };
  it('칸에 바깥 상자의 크기라고 말하고 양옆의 곧은 변을 적는다. 여는 선은 문짝의 귀에 닿고 윤곽 밖으로 나가지 않는다', () => {
    const arch: [number, number][] = [[0, 0], [0.9, 0], ...Array.from({ length: 25 }, (_, i): [number, number] => [0.45 + 0.45 * Math.cos((i * Math.PI) / 24), 1.95 + 0.45 * Math.sin((i * Math.PI) / 24)])];
    const rake: [number, number][] = [[0, 0], [0.9, 0], [0.9, 2.4], [0, 1.9]];
    const box: [number, number][] = [[0, 0], [0.9, 0], [0.9, 2.4], [0, 2.4]];
    const cell = (ring: [number, number][], operation: string): [string[], number[][]] => {
      const board = new JoineryBoard(toEnd(surveyJoinery([leaf(1, ring, operation)], () => 0)), 1e-3);
      const { texts, lines } = read(planDxf(toEnd(board.lay(BOARD_PEN, { w: 40, h: Infinity }))![0]!, 1e-3));
      const pic = lines.filter((l) => l.layer === 'IfcDoor').flatMap((l) => l.p);
      const [x0, y0] = [0, 1].map((k) => Math.min(...pic.map((p) => p[k]!))) as [number, number];
      return [texts.map((t) => t.text).filter((t) => /개구부 9|네모|높은 높이|곧은|^오른쪽 \d+$/.test(t)), lines.filter((l) => /-SWNG$/.test(l.layer)).flatMap((l) => l.p.map((p) => [Math.round(p[0] - x0), Math.round(p[1] - y0)]))];
    };
    const told = ['개구부 900×2400', '네모가 아님: 가장 넓은 폭과', '가장 높은 높이'];
    expect(cell(arch, 'SINGLE_SWING_LEFT')).toEqual([[...told, '양옆의 곧은 변: 왼쪽 1950', '오른쪽 1950'], [[900, 0], [0, 975], [900, 1950]]]);
    expect(cell(rake, 'SINGLE_SWING_RIGHT')).toEqual([[...told, '양옆의 곧은 변: 왼쪽 1900', '오른쪽 2400'], [[0, 0], [900, 1200], [0, 1900]]]);
    expect(cell(box, 'SINGLE_SWING_LEFT')).toEqual([['개구부 900×2400'], [[900, 0], [0, 1200], [900, 2400]]]);
  });
});
