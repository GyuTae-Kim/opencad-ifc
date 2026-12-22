// @vitest-environment jsdom
/** 앞 판과 비교(39차 — compare.ts·compareview.ts·src/ifc/compare.ts). 두 판의 IFC는 손으로 적었고, 요소마다의 자료는 진짜 모델 워커 본체(ModelSession)가 낸다 */
import type { Scene3d, Viewer3d } from 'opencad-viewer3d';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '../../site/i18n.mjs';
import { IfcApp, readBytes } from '../../src/app/app';
import { ModelClient } from '../../src/app/client';
import { compareModels, comparisonCsv, sameNumber, wholeDiffs, type Comparison, type Row, type Side } from '../../src/app/compare';
import { fmtLength } from '../../src/app/format';
import { sideOf } from '../../src/app/compareview';
import { facing, GoneLayer, type Extra } from '../../src/app/gonelayer';
import { parseMeshId } from '../../src/app/scene';
import type { ModelIndexData, ShapeSamples } from '../../src/contracts';
import { until } from './fakes';
import { LocalWorker } from './localworker';

const G = (n: number): string => String(n).padStart(22, '0');

/** 부재 하나(mm). hole은 벽 안 개구부의 왼쪽 자리 */
interface Part {
  g: number;
  name?: string;
  cls?: string;
  /** 0이면 층에 넣지 않는다 */
  storey?: 0 | 1 | 2;
  type?: string;
  at?: [number, number, number];
  /** 평면에서 돌린 각(도) */
  turn?: number;
  size?: [number, number, number];
  hole?: number;
  /** 배치는 두고 돌출 입체만 올린 높이 */
  lift?: number;
  /** 크기가 같은 부재끼리 형상 하나를 나눠 쓴다(IfcMappedItem) */
  mapped?: boolean;
  /** 형상 자리에 점 하나만 적는다(만들 수 없는 형상) */
  dot?: number;
  /** 형상을 면으로 적는다(BREP) */
  faces?: boolean;
  props?: [string, string][];
  qty?: number;
  material?: string;
  /** GlobalId를 그대로 적는다 */
  guid?: string;
}
interface Opts {
  /** 첫 번호와 간격(내보낼 때마다 번호가 다른 파일) */
  from?: number;
  by?: number;
  unit?: 'mm' | 'm';
  /** 좌표에 더할 끝자리 */
  noise?: number;
  storeyZ?: number;
  /** 모형 전체를 옮긴 자리(mm)와 수직축으로 돌린 각(도)·x축으로 기울인 각. 층 배치에 적거나(기본), inPoints면 배치는 원점에 두고 형상의 점에 적는다 */
  move?: [number, number, number];
  spin?: number;
  tilt?: number;
  inPoints?: boolean;
  /** 부재의 배치는 모두 층의 원점이고, 자리는 돌출 입체의 Position에 적는다 */
  inSolids?: boolean;
  /** 좌표의 소수 자릿수(적는 단위에서) */
  digits?: number;
  /** 격자 축: 이름과 두 점(mm) */
  axes?: [tag: string, x0: number, y0: number, x1: number, y1: number][];
  /** 존: 이름과 구성원의 g */
  zones?: { g: number; name: string; has: number[]; cls?: string }[];
}

const PARTS: Part[] = [
  { g: 1, name: '벽 1', size: [4000, 200, 3000], hole: 1000, type: '외벽', props: [['FireRating', "IFCLABEL('F30')"], ['Width', 'IFCPOSITIVELENGTHMEASURE(L200)']], qty: 11.25, material: '콘크리트' },
  { g: 2, name: '벽 2', at: [6000, 0, 0], size: [3333.3333333333, 200, 3000] },
  { g: 3, name: '기둥', cls: 'IFCCOLUMN', at: [1000, 5000, 0], size: [400, 400, 3000], storey: 2 },
];

function file(parts: readonly Part[], { from = 100, by = 1, unit = 'mm', noise = 0, storeyZ = 3000, move = [0, 0, 0], spin = 0, tilt = 0, inPoints = false, inSolids = false, digits, axes, zones }: Opts = {}): string {
  const lines: string[] = [];
  let n = from;
  const add = (t: string): string => {
    lines.push(`#${n}=${t};`);
    n += by;
    return `#${n - by}`;
  };
  const real = (v: number): string => (Number.isInteger(v) ? `${v}.` : String(v));
  const cutTo = (v: number): number => (digits === undefined ? v : Number(v.toFixed(digits)));
  const L = (v: number): string => real(cutTo(unit === 'm' ? Number((v / 1000).toPrecision(15)) : v + (v ? noise : 0)));
  /** 모형 전체의 이동을 점에 */
  const whole = ([x, y, z]: readonly number[]): number[] => {
    const [a, b] = [(spin * Math.PI) / 180, (tilt * Math.PI) / 180];
    const [v, w] = [y! * Math.cos(b) - z! * Math.sin(b), y! * Math.sin(b) + z! * Math.cos(b)];
    return [x! * Math.cos(a) - v * Math.sin(a) + move[0], x! * Math.sin(a) + v * Math.cos(a) + move[1], w + move[2]];
  };
  const pt = (p: readonly number[]): string => add(`IFCCARTESIANPOINT((${p.map(L)}))`);
  const dir = (p: readonly number[]): string => add(`IFCDIRECTION((${p.map(real)}))`);
  const axis = (p: readonly number[], turn = 0): string => add(`IFCAXIS2PLACEMENT3D(${pt(p)},${turn ? dir([0, 0, 1]) : '$'},${turn ? dir([Math.cos((turn * Math.PI) / 180), Math.sin((turn * Math.PI) / 180), 0]) : '$'})`);
  const place = (rel: string, p: readonly number[], turn = 0): string => add(`IFCLOCALPLACEMENT(${rel},${axis(p, turn)})`);
  const ctx = add(`IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-5,${axis([0, 0, 0])},$)`);
  const units = add(`IFCUNITASSIGNMENT((${add(`IFCSIUNIT(*,.LENGTHUNIT.,${unit === 'm' ? '$' : '.MILLI.'},.METRE.)`)},${add('IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.)')},${add('IFCSIUNIT(*,.PLANEANGLEUNIT.,$,.RADIAN.)')}))`);
  const project = add(`IFCPROJECT('${G(900)}',$,'P',$,$,$,$,(${ctx}),${units})`);
  const box = ([w, d, h]: readonly number[], x = 0, z = 0, o: readonly number[] = [0, 0, 0], turn = 0): string => add(`IFCEXTRUDEDAREASOLID(${add(`IFCRECTANGLEPROFILEDEF(.AREA.,$,${add(`IFCAXIS2PLACEMENT2D(${pt([x + w! / 2, d! / 2])},$)`)},${L(w!)},${L(d!)})`)},${axis([o[0]!, o[1]!, o[2]! + z], turn)},${dir([0, 0, 1])},${L(h!)})`);
  const brep = ([w, d, h]: readonly number[], to = (q: readonly number[]): readonly number[] => q): string => {
    const v = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => pt(to([i & 1 ? w! : 0, i & 2 ? d! : 0, i & 4 ? h! : 0])));
    const f = [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]].map((r) => add(`IFCFACE((${add(`IFCFACEOUTERBOUND(${add(`IFCPOLYLOOP((${r.map((i) => v[i]!)}))`)},.T.)`)}))`));
    return add(`IFCFACETEDBREP(${add(`IFCCLOSEDSHELL((${f}))`)})`);
  };
  const shape = (item: string, type = 'SweptSolid'): string => add(`IFCPRODUCTDEFINITIONSHAPE($,$,(${add(`IFCSHAPEREPRESENTATION(${ctx},'Body','${type}',(${item}))`)}))`);
  const maps = new Map<string, string>();
  const mapped = (size: readonly number[]): string => {
    const key = String(size);
    if (!maps.has(key)) maps.set(key, add(`IFCREPRESENTATIONMAP(${axis([0, 0, 0])},${add(`IFCSHAPEREPRESENTATION(${ctx},'Body','SweptSolid',(${box(size)}))`)})`));
    return add(`IFCMAPPEDITEM(${maps.get(key)},${add(`IFCCARTESIANTRANSFORMATIONOPERATOR3D($,$,${pt([0, 0, 0])},1.,$)`)})`);
  };
  const base = inPoints || (!spin && !tilt && !move.some(Boolean)) ? '$' : (() => {
    const [o, x, z] = [whole([0, 0, 0]), whole([1, 0, 0]), whole([0, 0, 1])];
    return add(`IFCLOCALPLACEMENT($,${add(`IFCAXIS2PLACEMENT3D(${pt(o)},${dir(z.map((v, k) => v - o[k]!))},${dir(x.map((v, k) => v - o[k]!))})`)})`);
  })();
  const storeys = [1, 2].map((i) => {
    const p = place(base, [0, 0, i === 1 || inPoints ? 0 : storeyZ]);
    return { p, id: add(`IFCBUILDINGSTOREY('${G(900 + i)}',$,'${i}층',$,$,${p},$,$,.ELEMENT.,${L(i === 1 ? 0 : storeyZ)})`), has: [] as string[] };
  });
  let rel = 950;
  const link = (cls: string, rest: string): string => add(`${cls}('${G(rel++)}',$,$,$,${rest})`);
  link('IFCRELAGGREGATES', `${project},(${storeys.map((s) => s.id)})`);
  const own = new Map<number, string>();
  for (const p of parts) {
    const s = storeys[(p.storey || 1) - 1]!;
    const at = place(s.p, inPoints || inSolids ? [0, 0, 0] : (p.at ?? [0, 0, 0]), inPoints || inSolids ? 0 : p.turn);
    const size = p.size ?? [1000, 200, 3000];
    /** 형상을 모형 좌표의 점으로 바로 적는다(돌린 부재까지) */
    const spot = (q: readonly number[]): number[] => {
      const a = ((p.turn ?? 0) * Math.PI) / 180;
      const o = p.at ?? [0, 0, 0];
      return whole([o[0] + q[0]! * Math.cos(a) - q[1]! * Math.sin(a), o[1] + q[0]! * Math.sin(a) + q[1]! * Math.cos(a), o[2] + q[2]! + (p.storey === 2 ? storeyZ : 0)]);
    };
    const id = add(`${p.cls ?? 'IFCWALL'}('${p.guid ?? G(p.g)}',$,'${p.name ?? ''}',$,$,${at},${p.dot !== undefined ? shape(pt([p.dot, 0, 0])) : p.mapped ? shape(mapped(size), 'MappedRepresentation') : p.faces || inPoints ? shape(brep(size, inPoints ? spot : undefined), 'Brep') : shape(box(size, 0, p.lift, inSolids ? p.at : undefined, inSolids ? p.turn : 0))},$,$)`);
    if (p.storey !== 0) s.has.push(id);
    own.set(p.g, id);
    if (p.hole !== undefined) {
      const o = add(`IFCOPENINGELEMENT('${G(500 + p.g)}',$,'개구부',$,$,${place(at, [0, 0, 0])},${shape(box([900, size[1]!, 2100], p.hole))},$,.OPENING.)`);
      link('IFCRELVOIDSELEMENT', `${id},${o}`);
    }
    if (p.type) link('IFCRELDEFINESBYTYPE', `(${id}),${add(`IFCWALLTYPE('${G(600 + p.g)}',$,'${p.type}',$,$,$,$,$,$,.STANDARD.)`)}`);
    if (p.props) link('IFCRELDEFINESBYPROPERTIES', `(${id}),${add(`IFCPROPERTYSET('${G(700 + p.g)}',$,'Pset_WallCommon',$,(${p.props.map(([k, v]) => add(`IFCPROPERTYSINGLEVALUE('${k}',$,${v.replace(/L([\d.]+)/, (_, x: string) => L(Number(x)))},$)`))}))`)}`);
    if (p.qty) link('IFCRELDEFINESBYPROPERTIES', `(${id}),${add(`IFCELEMENTQUANTITY('${G(800 + p.g)}',$,'Qto_WallBaseQuantities',$,$,(${add(`IFCQUANTITYAREA('NetSideArea',$,$,${real(p.qty)},$)`)}))`)}`);
    if (p.material) link('IFCRELASSOCIATESMATERIAL', `(${id}),${add(`IFCMATERIAL('${p.material}',$,$)`)}`);
  }
  if (axes) {
    const list = axes.map(([tag, x0, y0, x1, y1]) => add(`IFCGRIDAXIS('${tag}',${add(`IFCPOLYLINE((${[[x0, y0, 0], [x1, y1, 0]].map((q) => pt((inPoints ? whole(q) : q).slice(0, 2)))}))`)},.T.)`));
    const curves = add(`IFCSHAPEREPRESENTATION(${ctx},'FootPrint','GeometricCurveSet',(${add(`IFCGEOMETRICCURVESET((${pt([0, 0])}))`)}))`);
    storeys[0]!.has.push(add(`IFCGRID('${G(990)}',$,'격자',$,$,${place(storeys[0]!.p, [0, 0, 0])},${add(`IFCPRODUCTDEFINITIONSHAPE($,$,(${curves}))`)},(${list.slice(0, -1)}),(${list.slice(-1)}),$,.RECTANGULAR.)`));
  }
  for (const z of zones ?? []) own.set(z.g, add(z.cls ? `${z.cls}('${G(z.g)}',$,'${z.name}',$,$${z.cls === 'IFCZONE' ? ',$' : ''})` : `IFCZONE('${G(z.g)}',$,'${z.name}',$,$,$)`));
  for (const z of zones ?? []) if (z.has.length) link('IFCRELASSIGNSTOGROUP', `(${z.has.map((g) => own.get(g)!)}),$,${own.get(z.g)}`);
  for (const s of storeys) if (s.has.length) link('IFCRELCONTAINEDINSPATIALSTRUCTURE', `(${s.has}),${s.id}`);
  return `ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION((''),'2;1');\nFILE_NAME('a.ifc','2026-12-23T00:00:00',(''),(''),'','','');\nFILE_SCHEMA(('IFC4'));\nENDSEC;\nDATA;\n${lines.join('\n')}\nENDSEC;\nEND-ISO-10303-21;\n`;
}

const client = (): ModelClient => new ModelClient({ createModelWorker: () => new LocalWorker() });
const utf8 = (s: string): ArrayBuffer => new TextEncoder().encode(s).buffer as ArrayBuffer;

async function side(text: string): Promise<Side & { client: ModelClient; index: ModelIndexData }> {
  const c = client();
  const { index } = await c.open(1, 'a.ifc', utf8(text), { geometry: false }).done;
  return { ...(await sideOf(c, index!)), client: c, index: index! };
}

async function compare(old: string, now: string): Promise<Comparison> {
  const [a, b] = await Promise.all([side(old), side(now)]);
  return (await compareModels(b, a, (m) => fmtLength(m, b.index.lengthUnit), () => undefined, () => false))!;
}

/** 줄 하나를 [상태, 이름, 바뀐 칸: 앞 → 지금 …]으로 */
const said = (r: Row): string[] => [r.state, r.name, ...r.diffs.map((d) => `${d.kind} ${[d.word, d.name].filter(Boolean).join(' ')}: ${d.before === null ? '' : `${d.before} → `}${d.after}`)];
/** 부재 g만 바꾼 판 */
const but = (g: number, to: Partial<Part>): Part[] => PARTS.map((p) => (p.g === g ? { ...p, ...to } : p));

describe('두 판 견주기', () => {
  it('두 수가 같은지: 정수는 꼭 같아야 하고, 끝자리와 반올림만 다른 수는 같다', () => {
    const same: [number, number][] = [[1, 1], [0, -0], [0.1, Math.fround(0.1)], [3333.3333333333, 3333.333], [12.35, 12.3456], [0.0012345678, 0.001235], [1e21, 1e21]];
    const other: [number, number][] = [[1234567, 1234568], [12, 12.3], [12.3, 12.34], [3600, 3600.4], [12.35, 12.36], [0.25, 0.251], [1, -1], [0, 1e-9]];
    for (const [a, b] of same) expect([a, b, sameNumber(a, b), sameNumber(b, a)]).toEqual([a, b, true, true]);
    for (const [a, b] of other) expect([a, b, sameNumber(a, b), sameNumber(b, a)]).toEqual([a, b, false, false]);
  });

  it('번호·차례·끝자리·단위·형상을 적는 방식만 다른 파일은 달라진 것이 없다', async () => {
    const now = file(PARTS);
    // 번호를 새로 매기고 부재를 거꾸로 적음
    expect(await compare(file([...PARTS].reverse(), { from: 5000, by: 3 }), now)).toMatchObject({ rows: [], matched: 6, same: 6, unpaired: { now: 0, old: 0 }, strangers: false });
    // 층에 넣지 않은 요소의 묶음 마디(「미배정」)는 견줄 요소가 아니다
    expect(await compare(file(but(3, { storey: 0 })), file(but(3, { storey: 0 })))).toMatchObject({ rows: [], matched: 6, unpaired: { now: 0, old: 0 } });
    // 좌표의 끝자리(0.00001 mm)와 반올림
    expect((await compare(file(PARTS, { noise: 1e-5 }), now)).rows.map(said)).toEqual([]);
    expect((await compare(file(but(2, { size: [3333.333, 200, 3000] })), now)).rows.map(said)).toEqual([]);
    // 미터로 적은 같은 모형
    expect((await compare(file(PARTS, { unit: 'm' }), now)).rows.map(said)).toEqual([]);
    // 돌출 입체를 면으로 적음
    expect((await compare(file(but(3, { faces: true })), now)).rows.map(said)).toEqual([]);
  });

  it('더해진 것과 빠진 것', async () => {
    const now = [...PARTS.slice(0, 2), { g: 4, name: '벽 4', at: [0, 9000, 0] as [number, number, number] }];
    const r = await compare(file(PARTS), file(now));
    expect(r.rows.map(said)).toEqual([['added', '벽 4'], ['removed', '기둥']]);
    expect(r.rows.map((x) => [x.cls, x.guid, x.storey, x.id > 0])).toEqual([['IfcWall', G(4), '1층', true], ['IfcColumn', G(3), '2층', false]]);
    expect([r.matched, r.same]).toEqual([5, 5]);
  });

  it.each<[string, Partial<Part>, string[]]>([
    ['이름', { name: '벽 하나' }, ['name 이름: 벽 1 → 벽 하나']],
    ['클래스', { cls: 'IFCWALLSTANDARDCASE' }, ['type 클래스: IfcWall → IfcWallStandardCase']],
    ['형식', { type: '내벽' }, ['type 형식: 외벽 → 내벽']],
    ['속성 값', { props: [['FireRating', "IFCLABEL('F60')"], ['Width', 'IFCPOSITIVELENGTHMEASURE(L250)']] }, ['values Pset_WallCommon.FireRating: F30 → F60', 'values Pset_WallCommon.Width: 200 mm → 250 mm']],
    ['없어진 속성', { props: [['Width', 'IFCPOSITIVELENGTHMEASURE(L200)'], ['IsExternal', 'IFCBOOLEAN(.T.)']] }, ['values Pset_WallCommon.FireRating: F30 → ', 'values Pset_WallCommon.IsExternal:  → TRUE']],
    ['수량', { qty: 12.5 }, ['quantity Qto_WallBaseQuantities.NetSideArea: 11.25 m² → 12.5 m²']],
    ['줄여 보이면 같은 수', { qty: 11.25004 }, []],
    ['재질', { material: '벽돌' }, ['values 재질: 콘크리트 → 벽돌']],
    ['자리', { at: [0, 30, 40] }, ['place 이동: 50 mm']],
    ['돌아감', { turn: 30 }, ['place 회전: 30°']],
    ['길이', { size: [4500, 200, 3000] }, ['shape 크기: 4000 mm × 200 mm × 3000 mm → 4500 mm × 200 mm × 3000 mm', 'shape 부피: 2.022 m³ → 2.322 m³']],
    ['구멍의 자리(크기와 부피는 같다)', { hole: 1500 }, ['shape 모양이 다름: ']],
    ['구멍이 없어짐', { hole: undefined }, ['shape 부피: 2.022 m³ → 2.4 m³']],
  ])('바뀐 것: %s', async (_, to, want) => {
    const r = await compare(file(PARTS), file(but(1, to), { from: 777 }));
    expect(r.rows.map(said)).toEqual(want.length ? [['changed', to.name ?? '벽 1', ...want]] : []);
  });

  it('층을 옮기거나 층 높이를 바꾸면 그 층의 요소도 자리가 바뀐 것이다', async () => {
    expect((await compare(file(PARTS), file(but(3, { storey: 1, at: [1000, 5000, 3000] })))).rows.map(said)).toEqual([['changed', '기둥', 'storey 층: 2층 → 1층']]);
    const r = await compare(file(PARTS), file(PARTS, { storeyZ: 3200 }));
    expect(r.rows.map(said)).toEqual([['changed', '2층', 'values Elevation: 3000 mm → 3200 mm', 'place 이동: 200 mm'], ['changed', '기둥', 'place 이동: 200 mm']]);
  });

  it('배치는 그대로 두고 형상의 점을 옮겨 적은 것도 자리로 본다', async () => {
    expect((await compare(file(PARTS), file(but(2, { lift: 70 })))).rows.map(said)).toEqual([['changed', '벽 2', 'place 이동: 70 mm']]);
    // 배치와 형상의 점이 함께 달라져 제자리면 그대로다
    expect((await compare(file(PARTS), file(but(2, { at: [6000, 0, -70], lift: 70 })))).rows.map(said)).toEqual([]);
  });

  it('형상 하나를 나눠 쓰는 요소들은 그 형상이 바뀌면 모두 바뀐 것이고, 저마다 만든 형상으로 바꿔 적기만 하면 그대로다', async () => {
    const posts = (size: [number, number, number], own = false): Part[] => [0, 1, 2].map((i) => ({ g: 10 + i, name: `기둥 ${i}`, at: [i * 2000, 0, 0], size, mapped: !own }));
    expect((await compare(file(posts([300, 300, 3000])), file(posts([300, 300, 2800])))).rows.map((x) => said(x).slice(1, 3))).toEqual([0, 1, 2].map((i) => [`기둥 ${i}`, 'shape 크기: 300 mm × 300 mm × 3000 mm → 300 mm × 300 mm × 2800 mm']));
    expect((await compare(file(posts([300, 300, 3000])), file(posts([300, 300, 3000], true)))).rows.map(said)).toEqual([]);
  });

  it('형상을 만들지 못한 요소는 정의가 같으면 그대로, 다르면 견주지 못했다고 적는다', async () => {
    expect((await compare(file(but(2, { dot: 5 })), file(but(2, { dot: 5 }), { from: 900 }))).rows).toEqual([]);
    expect((await compare(file(but(2, { dot: 5 })), file(but(2, { dot: 6 })))).rows.map(said)).toEqual([['changed', '벽 2', 'shape 정의가 다름(형상을 다 만들지 못해 견주지 못함): ']]);
  });

  it('GlobalId가 겹치거나 빈 요소는 짝에서 빼고 수로, 짝이 거의 없으면 그렇다고 알린다', async () => {
    const twice = [...PARTS, { g: 5, guid: G(3), name: '겹친 기둥' }];
    const r = await compare(file(PARTS), file(twice));
    expect([r.rows, r.unpaired]).toEqual([[], { now: 2, old: 1 }]);
    const many = (k: number): Part[] => Array.from({ length: 40 }, (_, i) => ({ g: k + i, name: `W${i}` }));
    const s = await compare(file(many(100)), file(many(200)));
    expect([s.strangers, s.rows.length, s.matched]).toEqual([true, 80, 3]);
  });

  it('고친 내용까지 견주고, CSV는 바뀐 칸마다 한 줄이며 수식이 될 글을 막는다', async () => {
    const [a, b] = await Promise.all([side(file(PARTS)), side(file(PARTS))]);
    const wall = b.ids[b.guids.indexOf(G(1))]!;
    await b.client.edit({ c: 'setAttr', targets: [wall], attr: 'Name', value: '=1+2' });
    const r = (await compareModels(b, a, String, () => undefined, () => false))!;
    expect(r.rows.map(said)).toEqual([['changed', '=1+2', 'name 이름: 벽 1 → =1+2']]);
    expect(comparisonCsv(r.rows, (ko) => ko).split('\r\n')).toEqual(['상태,클래스,이름,GlobalId,층,갈래,바뀐 칸,앞 판,지금 판', `바뀐 것,IfcWall,'=1+2,${G(1)},1층,이름,이름,벽 1,'=1+2`, '']);
  });
});

/** 짝이 넉넉한 모형(mm): 두 층에 네 개씩, 하나는 비스듬하다 */
const HOUSE: Part[] = Array.from({ length: 8 }, (_, i) => ({
  g: 20 + i,
  name: `벽 ${i}`,
  storey: i < 4 ? 1 : 2,
  at: [(i % 4) * 5000 + 1234.5, (i % 3) * 7000 - 321.25, 0],
  size: [3000 + i * 111, 200, 2700],
  ...(i === 5 ? { turn: 33 } : {}),
}));
const alter = (g: number, to: Partial<Part>): Part[] => HOUSE.map((p) => (p.g === g ? { ...p, ...to } : p));
/** 모형 전체의 이동 줄들 */
const moved = (r: Comparison): string[] => (r.whole ? (r.whole.motion.still ? ['반올림'] : wholeDiffs(r.whole.motion, (m) => fmtLength(m, { name: 'MILLIMETRE', toMetre: 0.001 })).map((d) => `${d.word}: ${d.before === null ? '' : `${d.before} → `}${d.after}`)) : []);

describe('모형 전체의 이동(41차)', () => {
  const M: [number, number, number] = [10000, -2500, 300];

  it.each([false, true])('통째로 옮긴 파일은 한 번만 알린다(형상의 점에 적은 파일: %s)', async (inPoints) => {
    const r = await compare(file(HOUSE, { inPoints }), file(HOUSE, { inPoints, move: M, from: 3000 }));
    expect([moved(r), r.rows.map(said), r.whole!.together, r.whole!.of]).toEqual([['이동: X 10000 mm · Y -2500 mm · Z 300 mm'], [], 8, 8]);
  });

  it.each([false, true])('원점이 아닌 곳을 중심으로 돌린 파일(형상의 점에 적은 파일: %s)', async (inPoints) => {
    // 90° 회전 뒤 (x, y) → (−y + 20000, x − 10000)
    const r = await compare(file(HOUSE, { inPoints }), file(HOUSE, { inPoints, spin: 90, move: [20000, -10000, 0] }));
    expect([moved(r), r.rows.map(said)]).toEqual([['회전(위에서 볼 때 반시계 방향): 90°', '기준점: X 0 mm · Y 0 mm · Z 0 mm → X 20000 mm · Y -10000 mm · Z 0 mm'], []]);
  });

  it('부재의 배치가 모두 층의 원점인 파일(자리는 형상의 Position)을 옮기고 돌림', async () => {
    const r = await compare(file(HOUSE, { inSolids: true }), file(alter(22, { size: [4000, 200, 2700] }), { inSolids: true, spin: 30, move: M }));
    expect(moved(r)[0]).toBe('회전(위에서 볼 때 반시계 방향): 30°');
    expect(r.rows.map((x) => said(x).slice(0, 3))).toEqual([['changed', '벽 2', 'shape 크기: 3222 mm × 200 mm × 2700 mm → 4000 mm × 200 mm × 2700 mm']]);
  });

  it('기울인 회전', async () => {
    const r = await compare(file(HOUSE), file(HOUSE, { tilt: 10, spin: 20 }));
    expect([moved(r)[0]!.startsWith('회전(기울임 포함): 22.3'), r.rows.map(said)]).toEqual([true, []]);
  });

  it.each([false, true])('옮기고 돌린 뒤 벽 하나를 더 옮기고 하나는 늘이고 하나는 제자리에 두면 그것들만 바뀐 것이다(형상의 점: %s)', async (inPoints) => {
    const to = alter(22, { at: [2 * 5000 + 1234.5 + 60, 2 * 7000 - 321.25 + 80, 0] }).map((p) => (p.g === 26 ? { ...p, size: [4000, 200, 2700] as [number, number, number] } : p));
    const r = await compare(file(HOUSE, { inPoints }), file(to, { inPoints, spin: 30, move: M }));
    expect(moved(r)[0]).toBe('회전(위에서 볼 때 반시계 방향): 30°');
    expect(r.rows.map(said)).toEqual([
      ['changed', '벽 2', 'place 이동: 100 mm'],
      ['changed', '벽 6', 'shape 크기: 3666 mm × 200 mm × 2700 mm → 4000 mm × 200 mm × 2700 mm', 'shape 부피: 1.97964 m³ → 2.16 m³'],
    ]);
  });

  it('요소 하나뿐인 모형: 요소만 옮겼으면 요소의 자리, 층까지 함께 옮겼으면 모형 전체다', async () => {
    const one: Part[] = [HOUSE[0]!];
    const a = await compare(file(one), file([{ ...one[0]!, at: [1334.5, -321.25, 0] }]));
    expect([moved(a), a.rows.map(said)]).toEqual([[], [['changed', '벽 0', 'place 이동: 100 mm']]]);
    const b = await compare(file(one), file(one, { move: M }));
    expect([moved(b), b.rows.map(said)]).toEqual([['이동: X 10000 mm · Y -2500 mm · Z 300 mm'], []]);
  });

  it.each([
    ['반', (i: number) => i % 2 === 0],
    ['한 층', (i: number) => i < 4],
    ['여덟 가운데 일곱(하나가 제자리)', (i: number) => i !== 3],
  ])('%s만 옮긴 파일은 전체 이동으로 보지 않는다', async (_, pick) => {
    const to = HOUSE.map((p, i) => (pick(i) ? { ...p, at: [p.at![0] + 500, p.at![1], 0] as [number, number, number] } : p));
    const r = await compare(file(HOUSE), file(to));
    expect([moved(r), r.rows.map(said)]).toEqual([[], HOUSE.filter((_, i) => pick(i)).map((p) => ['changed', p.name!, 'place 이동: 500 mm'])]);
  });

  it('거의 모두 옮긴 파일에서 제자리에 남은 하나는 그렇다고 적고, 한 동(셋 가운데 하나)만 옮긴 파일은 전체 이동이 아니다', async () => {
    const many = (to: (i: number) => number): Part[] => Array.from({ length: 120 }, (_, i) => ({ g: 100 + i, name: `W${i}`, at: [(i % 12) * 3000 + to(i), Math.floor(i / 12) * 3000, 0] }));
    const r = await compare(file(many(() => 0)), file(many((i) => (i === 50 ? 0 : 700))));
    expect([moved(r), r.whole!.together, r.whole!.of, r.rows.map(said)]).toEqual([['이동: X 700 mm · Y 0 mm · Z 0 mm'], 119, 120, [['changed', 'W50', 'place 제자리에 남음(전체와 함께 옮겨지지 않음): ']]]);
    const one = await compare(file(many(() => 0)), file(many((i) => (i < 40 ? 700 : 0))));
    expect([moved(one), one.rows.length, one.rows.every((x) => x.diffs[0]!.after === '700 mm')]).toEqual([[], 40, true]);
  });

  it('단위만 바꾼 파일은 옮긴 것도 달라진 것도 아니다', async () => {
    const r = await compare(file(HOUSE, { move: M, spin: 30 }), file(HOUSE, { move: M, spin: 30, unit: 'm' }));
    expect([moved(r), r.rows.map(said)]).toEqual([[], []]);
  });

  const FAR: [number, number, number] = [312345678.125, 4123456789.375, 45000];
  it.each([false, true])('측량 좌표를 소수 셋째 자리에서 끊은 파일: 그대로인 것과 옮긴 것(형상의 점: %s)', async (inPoints) => {
    const exact = file(HOUSE, { inPoints, move: FAR, spin: 12.34567 });
    const still = await compare(exact, file(HOUSE, { inPoints, move: FAR, spin: 12.34567, unit: 'm', digits: 3 }));
    expect(still.rows.map(said)).toEqual([]);
    const to: [number, number, number] = [FAR[0] + 100000, FAR[1], FAR[2]];
    const r = await compare(exact, file(HOUSE, { inPoints, move: to, spin: 12.34567, unit: 'm', digits: 3 }));
    expect([r.rows.map(said), moved(r).length > 0, r.whole!.motion.still]).toEqual([[], true, false]);
    const [x, y, z] = r.whole!.motion.to.map((v, k) => v - r.whole!.motion.from[k]!);
    expect([Math.abs(x! - 100) < 2e-3, Math.abs(y!) < 2e-3, Math.abs(z!) < 2e-3]).toEqual([true, true, true]);
  });

  it.each<[string, Opts]>([['mm 첫째 자리', { digits: 1 }], ['mm 둘째 자리', { digits: 2 }], ['m 넷째 자리', { unit: 'm', digits: 4 }], ['m 다섯째 자리', { unit: 'm', digits: 5 }]])('형상의 점을 %s까지 적은 파일은 넓이와 부피가 그만큼 달라져도 그대로다(옮기고 돌린 파일도)', async (_, cut) => {
    // 비스듬한 얇은 벽: 점의 0.05 mm가 두께에 바로 든다
    const thin = Array.from({ length: 24 }, (_, i): Part => ({ g: 20 + i, name: `얇은 벽 ${i}`, at: [(i % 6) * 3100.37 + 0.21, Math.floor(i / 6) * 2700.73, 0], turn: 7.3 * i, size: [2000 + 137 * i, 50, 2500] }));
    const to = thin.map((p) => (p.g === 25 ? { ...p, size: [p.size![0], 52, 2500] as [number, number, number] } : p));
    for (const go of [{}, { spin: 23.5, move: [12345, 6789, 0] as [number, number, number] }]) {
      const r = await compare(file(thin, { inPoints: true }), file(to, { inPoints: true, ...cut, ...go }));
      expect([r.rows.map((x) => x.name), !!r.whole && !r.whole.motion.still]).toEqual([['얇은 벽 5'], 'spin' in go]);
    }
    // 옮기기만 한 파일은 반올림의 어긋남을 회전으로 적지 않는다
    const by = await compare(file(thin, { inPoints: true }), file(thin, { inPoints: true, ...cut, move: [12345, 6789, 0] }));
    expect([by.rows.length, moved(by).map((x) => x.split(':')[0])]).toEqual([0, ['이동']]);
  });

  it('0.1 mm보다 적게 두꺼워진 판은 반올림이 아니라 바뀐 것이다', async () => {
    const plate = (d: number): string => file(but(2, { size: [3000, d, 3000] }), { inPoints: true });
    expect((await compare(plate(0.85), plate(0.9))).rows.map((x) => [x.name, x.diffs.some((d) => d.word === '부피')])).toEqual([['벽 2', true]]);
  });

  it('측량 좌표를 끊은 파일에서도 정말 옮긴 벽(10 mm)과 늘인 벽(20 mm)은 바뀐 것이다', async () => {
    const to = alter(22, { at: [2 * 5000 + 1234.5 + 10, 2 * 7000 - 321.25, 0] }).map((p) => (p.g === 26 ? { ...p, size: [3686, 200, 2700] as [number, number, number] } : p));
    const r = await compare(file(HOUSE, { inPoints: true, move: FAR, spin: 30 }), file(to, { inPoints: true, move: FAR, spin: 30, unit: 'm', digits: 3 }));
    expect(r.rows.map((x) => [x.name, x.diffs[0]!.word])).toEqual([['벽 2', '이동'], ['벽 6', '크기']]);
  });

  it('GlobalId가 모두 바뀐 파일은 짝이 없어 이동을 말하지 않는다', async () => {
    const r = await compare(file(HOUSE), file(HOUSE.map((p) => ({ ...p, g: p.g + 100 })), { move: M }));
    expect([r.rows.filter((x) => x.state === 'added').length, r.rows.filter((x) => x.state === 'removed').length]).toEqual([8, 8]);
  });

  it('모든 벽의 크기가 똑같이 바뀐 것은 이동이 아니다', async () => {
    const r = await compare(file(HOUSE, { inPoints: true }), file(HOUSE.map((p) => ({ ...p, size: [p.size![0], 200, 2800] as [number, number, number] })), { inPoints: true }));
    expect([moved(r), r.rows.length, r.rows.every((x) => x.diffs[0]!.word === '크기')]).toEqual([[], 8, true]);
  });

  it('CSV의 맨 앞에 모형 전체의 이동을 적는다', () => {
    expect(comparisonCsv([], (ko) => ko, [{ kind: 'place', word: '이동', before: null, after: 'X 1 m' }]).split('\r\n')[1]).toBe('모형 전체,,,,,자리,이동,,X 1 m');
  });
});

describe('격자 축선과 묶음(41차)', () => {
  type Axes = NonNullable<Opts['axes']>;
  const GRID: Axes = [['A', 0, -1000, 0, 21000], ['B', 6000, -1000, 6000, 21000], ['C', 12000, -1000, 12000, 21000], ['1', -1000, 0, 13000, 0]];
  const diff = async (axes: Axes, opts: Opts = {}): Promise<string[]> => (await compare(file(HOUSE, { axes: GRID }), file(HOUSE, { axes, ...opts }))).rows.filter((r) => r.name === '격자').flatMap((r) => said(r).slice(2));
  const swap = (tag: string, to: Partial<Record<0 | 1 | 2 | 3 | 4, string | number>>): Axes => GRID.map((a) => (a[0] === tag ? (Object.assign([...a], to) as Axes[number]) : a));

  it.each<[string, Axes, string[]]>([
    ['그대로', GRID, []],
    ['거꾸로 그은 축과 길이가 다른 축', swap('B', { 2: 25000, 4: -3000 }), []],
    ['축 하나를 옮김', swap('B', { 1: 6500, 3: 6500 }), ['axes 옮겨진 축 B: 500 mm']],
    ['축 하나를 돌림', swap('B', { 1: 5500, 2: 0, 3: 6500, 4: 1000 }), ['axes 돌아간 축 B: 45°']],
    ['이름을 바꿈', swap('C', { 0: 'D' }), ['axes 축 이름: C → D']],
    ['축을 뺌', GRID.filter((a) => a[0] !== 'C'), ['axes 빠진 축: C']],
    ['축을 더함', [...GRID.slice(0, 3), ['D', 18000, -1000, 18000, 21000], GRID[3]!], ['axes 더해진 축: D']],
  ])('축선: %s', async (_, axes, want) => expect(await diff(axes)).toEqual(want));

  it('모형 전체를 옮기고 돌린 파일에서는 그 이동을 뺀 축만', async () => {
    expect(await diff(GRID, { move: [5000, 7000, 0], spin: 30 })).toEqual([]);
    expect(await diff(swap('B', { 1: 6500, 3: 6500 }), { move: [5000, 7000, 0], spin: 30 })).toEqual(['axes 옮겨진 축 B: 500 mm']);
  });

  it('존·시스템·그룹의 구성원: 차례만 바뀐 것은 같고, 더해지고 빠진 것을 이름으로', async () => {
    const zones = (has: number[], outer = [980]): Opts => ({ zones: [{ g: 980, name: '존 1', has }, { g: 981, name: '묶음', has: outer, cls: 'IFCGROUP' }] });
    const old = file(HOUSE, zones([20, 21, 22]));
    expect(await compare(old, file(HOUSE, zones([22, 20, 21])))).toMatchObject({ rows: [], matched: 13, same: 13 });
    const r = await compare(old, file(HOUSE, zones([20, 23, 22, 24], [980, 25])));
    expect(r.rows.map(said)).toEqual([
      ['changed', '존 1', 'members 빠진 구성원: 벽 1', 'members 더해진 구성원: 벽 3, 벽 4'],
      ['changed', '묶음', 'members 더해진 구성원: 벽 5'],
    ]);
    expect(r.rows.every((x) => x.group)).toBe(true);
    // 없어진 묶음
    const gone = await compare(old, file(HOUSE, { zones: [{ g: 980, name: '존 1', has: [20, 21, 22] }] }));
    expect(gone.rows.map(said)).toEqual([['removed', '묶음']]);
  });
});

/** 장면·보이기·겉모습·맞춤만 적어 두는 뷰어 대역 */
class Seen3d {
  scene: Scene3d | null = null;
  shown = new Map<string, boolean>();
  looks = new Map<string, { opacity?: number; pickable?: boolean } | null>();
  fits: string[][] = [];
  sections: unknown[] = [];
  ready = false;
  setScene(s: Scene3d): void {
    this.scene = s;
    this.shown.clear();
    this.looks.clear();
  }
  setItemVisible(id: string, on: boolean): void {
    this.shown.set(id, on);
  }
  setItemLooks(list: [string, { opacity?: number } | null][]): void {
    for (const [id, l] of list) this.looks.set(id, l);
  }
  async fitItems(ids: string[]): Promise<void> {
    this.fits.push([...ids]);
  }
  camera = { yaw: 0, pitch: 0.5 };
  getCamera(): { yaw: number; pitch: number } {
    return this.camera;
  }
  setCamera(c: { yaw: number; pitch: number }): void {
    this.camera = c;
  }
  flyTo(c: { yaw: number; pitch: number }): void {
    this.camera = c;
  }
  fitBounds = { min: [0, 0, 0], max: [0, 0, 0] };
  onPick(): () => void {
    this.ready = true;
    return () => undefined;
  }
  /** 앞 판에서 옮겨 온 것 */
  gone(): string[] {
    return [...this.scene!.meshes, ...this.scene!.lines!].map((x) => x.id).filter((id) => id.startsWith('gone:'));
  }
  /** 보이는 빠진 것 */
  seen(): string[] {
    return this.gone().filter((id) => this.shown.get(id) !== false);
  }
}
const asViewer = (f: Seen3d): Viewer3d => new Proxy(f, { get: (t, k) => (k in t ? (typeof Reflect.get(t, k) === 'function' ? (Reflect.get(t, k) as () => void).bind(t) : Reflect.get(t, k)) : typeof k === 'string' && k !== 'then' ? () => undefined : undefined) }) as unknown as Viewer3d;
/** 그린 것들의 범위(모형 좌표 mm, 0.1 mm까지) */
function range(e: Pick<Extra, 'meshes' | 'lines'>, shift: readonly number[], of: 'meshes' | 'lines' = 'meshes'): number[] {
  const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (const m of e[of]) {
    const o = m.origin ?? [0, 0, 0];
    const t = ('matrix' in m && m.matrix) || [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    for (let i = 0; i < m.positions.length; i += 3) {
      const [x, y, z] = [0, 1, 2].map((k) => m.positions[i + k]! + o[k]!) as [number, number, number];
      for (let k = 0; k < 3; k++) {
        const v = t[k]! * x + t[k + 4]! * y + t[k + 8]! * z + t[k + 12]! + shift[k]!;
        box[k] = Math.min(box[k]!, v);
        box[k + 3] = Math.max(box[k + 3]!, v);
      }
    }
  }
  return box.map((v) => Math.round(v * 1e4) / 10 + 0);
}

describe('빠진 것의 형상(41차 — gonelayer.ts)', () => {
  /** old에만 있는 부재 g를 옮겨 온 것과, 그것이 그대로 있는 now의 형상 범위 */
  const both = async (g: number, old: string, now: string): Promise<[number[], number[], number[]]> => {
    const [a, b] = await Promise.all([side(old), side(now)]);
    const r = (await compareModels(b, a, String, () => undefined, () => false))!;
    let extra: Extra | null = null;
    const layer = new GoneLayer({ viewer: () => null, stage: (e) => (extra = e), only: () => null });
    const at = a.ids[a.guids.indexOf(G(g))]!;
    expect(await layer.load(a.client, [at], new Set(), b.index.shift, r.whole?.motion, () => undefined, () => false)).toBe(true);
    const s = await b.client.query<ShapeSamples>({ q: 'shapes', ids: Uint32Array.of(b.ids[b.guids.indexOf(G(g))]!) });
    const { box, origin } = s.shapes[0]!;
    return [range(extra!, b.index.shift), range(extra!, b.index.shift, 'lines'), box.map((v, k) => Math.round((v + origin[k % 3]!) * 1e4) / 10 + 0)];
  };

  it.each<[string, Opts, Opts]>([
    ['그대로', {}, {}],
    ['옮기고 돌린 파일', {}, { spin: 30, move: [10000, -2500, 300] }],
    ['기울인 파일', { move: [500, 0, 0] }, { spin: 40, tilt: 15 }],
    ['측량 좌표로 옮긴 파일', {}, { spin: 12.5, move: [312345678, 4123456789, 0] }],
    ['점에 적은 파일', { inPoints: true }, { inPoints: true, spin: 30, move: [10000, -2500, 300] }],
    ['미터로 바꾼 파일', {}, { unit: 'm', move: [10000, 0, 0] }],
  ])('지금 모형에서 있을 자리에 놓는다: %s', async (_, old, now) => {
    const [mesh, line, want] = await both(25, file(HOUSE, old), file(HOUSE, now));
    for (const got of [mesh, line]) got.forEach((v, k) => expect(Math.abs(v - want[k]!)).toBeLessThan(1));
  });

  it('모형 너머에 있는 것을 누르면 바깥쪽에서 보게 카메라를 돌린다', () => {
    const box = { min: [-5, -4, 0], max: [5, 4, 6] } as { min: [number, number, number]; max: [number, number, number] };
    const deg = (at: [number, number, number], yaw = 0, pitch = 30): number => Math.round((facing({ yaw: (yaw * Math.PI) / 180, pitch: (pitch * Math.PI) / 180 }, at, box) * 180) / Math.PI);
    // yaw 0은 남쪽(-Y)에서, 90은 동쪽(+X)에서 본다
    expect([deg([0, -4, 3]), deg([5, 0, 3]), deg([-5, 0, 3])]).toEqual([0, 54, -54]);
    expect(Math.abs(deg([0, 4, 3]))).toBe(144);
    expect([deg([5, 0, 3], 45), deg([0, -4, 3], 350)]).toEqual([45, 350]);
    expect([deg([0.5, 0.5, 3]), deg([0, 4, 3], 0, 90)]).toEqual([0, 0]);
  });

  it('형상 하나를 나눠 쓰는 것들은 묶음이 나뉘어도 모두 그려진다', async () => {
    const posts: Part[] = Array.from({ length: 60 }, (_, i) => ({ g: 100 + i, name: `기둥 ${i}`, at: [i * 2000, 0, 0], size: [300, 300, 3000], mapped: true }));
    const a = await side(file(posts));
    let extra: Extra | null = null;
    const layer = new GoneLayer({ viewer: () => null, stage: (e) => (extra = e), only: () => null });
    const ids = posts.map((p) => a.ids[a.guids.indexOf(G(p.g))]!);
    await layer.load(a.client, ids, new Set(), [0, 0, 0], undefined, () => undefined, () => false);
    expect([layer.count, extra!.meshes.length, extra!.lines.length, range(extra!, [0, 0, 0])]).toEqual([60, 60, 60, [0, 0, 0, 118300, 300, 3000]]);
  });
});

describe('비교 탭', () => {
  let saved: { name: string; text: string } | null = null;
  afterEach(() => {
    document.body.innerHTML = '';
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  const start = async (now: string, old = client, view: Seen3d | null = null) => {
    saved = null;
    vi.stubGlobal('showSaveFilePicker', async (o: { suggestedName: string }) => ({ name: o.suggestedName, createWritable: async () => ({ write: async (b: Blob) => void (saved = { name: o.suggestedName, text: new TextDecoder().decode(await readBytes(b)) }), close: async () => {} }) }));
    document.body.innerHTML = '<div id="app"></div>';
    const app = new IfcApp(document.getElementById('app')!, { client: client(), otherClient: old, ...(view ? { viewer: () => asViewer(view) } : { noViewer: true }) });
    app.mount();
    await expect(app.openFile(new Blob([now]), 'now.ifc')).resolves.toBe(true);
    if (view) await until(() => view.scene?.meshes.length);
    const el = document.getElementById('panel-compare')!;
    document.getElementById('tab-compare')!.click();
    await until(() => el.querySelector('.compare'));
    const button = (text: string, at: ParentNode = el): HTMLButtonElement => [...at.querySelectorAll('button')].find((b) => b.textContent === text)!;
    /** 파일 고르기 창에서 고른 것처럼 */
    const pick = (text: string, name = 'old.ifc'): void => {
      const input = el.querySelector<HTMLInputElement>('input[type=file]')!;
      Object.defineProperty(input, 'files', { value: [new File([text], name)], configurable: true });
      input.dispatchEvent(new Event('change'));
    };
    const lines = (): string[] => [...el.querySelectorAll('.compare-row')].map((b) => [...b.querySelectorAll('.badge, .cls, .ftext, .compare-word')].map((x) => x.textContent).join('|'));
    const toasts = (): string[] => [...document.querySelectorAll('.toast-text')].map((t) => t.textContent!);
    return { app, el, button, pick, lines, toasts };
  };
  const NOW = [...but(1, { name: '벽 하나', size: [4500, 200, 3000] }).slice(0, 2), { g: 4, name: '벽 4', at: [0, 9000, 0] as [number, number, number] }];

  it('앞 판을 고르면 목록·색·범례가 나오고, 줄을 누르면 그 요소를 고르고 바뀐 칸을 펼친다', async () => {
    const { app, el, button, pick, lines } = await start(file(NOW));
    pick(file(PARTS));
    await until(() => lines().length);
    // 지금 모형의 트리 차례, 빠진 것은 맨 뒤
    expect(lines()).toEqual(['더해진 것|벽 4|IfcWall|1층', '바뀐 것|벽 하나|IfcWall|1층|이름|형상', '빠진 것|기둥|IfcColumn|2층']);
    expect([...document.querySelectorAll('.legend-item')].map((b) => b.textContent)).toEqual(['더해진 것1', '바뀐 것1', '그대로인 것1']);
    const row = el.querySelectorAll<HTMLButtonElement>('.compare-row')[1]!;
    row.click();
    expect(row.getAttribute('aria-expanded')).toBe('true');
    expect([...el.querySelectorAll('.compare-detail tr')].map((tr) => tr.textContent)).toEqual(['이름벽 1 → 벽 하나', '크기4000 mm × 200 mm × 3000 mm → 4500 mm × 200 mm × 3000 mm', '부피2.022 m³ → 2.322 m³', `GlobalId${G(1)}`]);
    await until(() => document.querySelector('#panel-props')?.textContent?.includes('벽 하나'));
    // 빠진 것은 지금 모형에 없어 고른 것을 바꾸지 않는다
    el.querySelectorAll<HTMLButtonElement>('.compare-row')[2]!.click();
    expect(app.snapshot().selected).toHaveLength(1);
    // 거르기와 CSV: 보이는 줄만
    button('빠진 것 1개').click();
    expect(lines()).toEqual(['빠진 것|기둥|IfcColumn|2층']);
    button('빠진 것 1개').click();
    const [kind, cls] = el.querySelectorAll('select');
    kind!.value = 'shape';
    kind!.dispatchEvent(new Event('change'));
    expect(lines()).toEqual(['바뀐 것|벽 하나|IfcWall|1층|이름|형상']);
    kind!.value = '';
    kind!.dispatchEvent(new Event('change'));
    cls!.value = 'IfcWall';
    cls!.dispatchEvent(new Event('change'));
    button('CSV 저장').click();
    await until(() => saved);
    expect(saved!.name).toBe('now-비교.csv');
    expect(saved!.text.split('\r\n').map((l) => l.split(',').slice(0, 3).join())).toEqual(['상태,클래스,이름', '더해진 것,IfcWall,벽 4', '바뀐 것,IfcWall,벽 하나', '바뀐 것,IfcWall,벽 하나', '바뀐 것,IfcWall,벽 하나', '']);
    // 달라진 것만 보기: 보이는 줄의 것만, 빠진 것만 보이면 누를 수 없다
    button('더해진 것 1개').click();
    button('달라진 것만 보기').click();
    const vis = (app as unknown as { vis: { isolated: Set<number> | null; isolateLabel: string } }).vis;
    expect([vis.isolated!.size, vis.isolateLabel]).toEqual([1, '달라진 것']);
    cls!.value = '';
    cls!.dispatchEvent(new Event('change'));
    button('빠진 것 1개').click();
    expect(button('달라진 것만 보기').disabled).toBe(true);
    // 고치면 알리는 줄만 더해지고 거르기는 그대로다
    (app as unknown as { comparePanel: { changed(): void } }).comparePanel.changed();
    expect([button('빠진 것 1개').getAttribute('aria-pressed'), lines(), !!button('다시 견주기')]).toEqual(['true', ['빠진 것|기둥|IfcColumn|2층'], true]);
  });

  it('줄에서 새 이슈 창을 열면 바뀐 칸이 설명에 차 있고 그 요소가 골라진다(40차)', async () => {
    const { app, el, button, pick, lines } = await start(file(but(1, { name: '벽 하나', props: undefined })));
    pick(file([...PARTS, { g: 7, name: '없어진 벽' }]));
    await until(() => lines().length);
    const ask = async (i: number): Promise<(string | number)[]> => {
      const row = el.querySelectorAll<HTMLButtonElement>('.compare-list > li > .compare-row')[i]!;
      row.click();
      button('이슈로 적기', row.nextElementSibling!).click();
      await until(() => document.querySelector('dialog'));
      const dlg = document.querySelector('dialog')!;
      const got = [...dlg.querySelectorAll<HTMLInputElement>('input[type=text], textarea')].map((x) => x.value).filter(Boolean);
      button('취소', dlg).click();
      return [...got, app.snapshot().selected.length];
    };
    expect(await ask(0)).toEqual(['바뀐 것: 벽 하나', `앞 판과 비교 — old.ifc\nIfcWall · 1층\nGlobalId ${G(1)}\n이름: 벽 1 → 벽 하나\nPset_WallCommon.FireRating: F30 → (없음)\nPset_WallCommon.Width: 200 mm → (없음)`, 1]);
    // 앞 판에만 있는 요소는 고를 것이 없다
    expect(await ask(1)).toEqual(['빠진 것: 없어진 벽', `앞 판과 비교 — old.ifc\nIfcWall · 1층\nGlobalId ${G(7)}`, 0]);
  });

  describe('빠진 것 보기(41차)', () => {
    const LOST: Part[] = [...PARTS, { g: 8, name: '없어진 방', cls: 'IFCBUILDINGELEMENTPROXY', at: [0, 9000, 0] }, { g: 9, name: '없어진 벽', at: [9000, 9000, 0] }];

    it('견주면 옅은 면과 점선으로 얹고, 지금 모형의 것과 섞지 않는다', async () => {
      const view = new Seen3d();
      const { app, button, pick, lines } = await start(file(PARTS), client, view);
      const before = view.scene!;
      pick(file(LOST));
      await until(() => lines().length);
      expect(view.gone()).toHaveLength(4);
      const extra = { meshes: view.scene!.meshes.filter((m) => m.id.startsWith('gone:')), lines: view.scene!.lines!.filter((l) => l.id.startsWith('gone:')) };
      expect(extra.lines.every((l) => l.dashed && l.fit === false)).toBe(true);
      expect(extra.meshes.every((m) => m.fit === false && !m.closed && !m.edges)).toBe(true);
      // 고르기·측정에서 빠지고, 앱이 지금 모형의 그물로 읽지 않는다
      expect(view.gone().every((id) => view.looks.get(id)?.pickable === false && parseMeshId(id) === null)).toBe(true);
      expect(view.scene!.meshes.filter((m) => !m.id.startsWith('gone:')).map((m) => m.id)).toEqual(before.meshes.map((m) => m.id));
      expect(view.scene!.bounds).toEqual({ min: [0, 0, 0].map((v, k) => v - (app as unknown as { index: ModelIndexData }).index.shift[k]!), max: expect.anything() });
      const legend = document.querySelector<HTMLElement>('.legend-gone');
      expect(legend).toBeNull(); // 더해지거나 바뀐 것이 없으면 색칠하지 않는다
      // 끄고 켜기
      expect(button('빠진 것 보기').getAttribute('aria-pressed')).toBe('true');
      expect(view.seen()).toHaveLength(4);
      button('빠진 것 보기').click();
      expect([button('빠진 것 보기').getAttribute('aria-pressed'), view.seen()]).toEqual(['false', []]);
      button('빠진 것 보기').click();
      expect(view.seen()).toHaveLength(4);
      // 닫으면 걷힌다
      app.closeToStart();
      expect((app as unknown as { extra: unknown }).extra).toBeNull();
    });

    it('빠진 줄을 누르면 그 자리로 가고, 다른 것만 볼 때는 숨는다', async () => {
      const view = new Seen3d();
      const { app, el, button, pick, lines } = await start(file(but(1, { name: '벽 하나' })), client, view);
      pick(file(LOST));
      await until(() => lines().length);
      expect(document.querySelector('.legend-gone')!.textContent).toBe('빠진 것2');
      const row = (name: string): HTMLButtonElement => [...el.querySelectorAll<HTMLButtonElement>('.compare-row')].find((b) => b.textContent!.includes(name))!;
      const wall = view.gone().filter((id) => view.scene!.meshes.concat().some((m) => m.id === id)).at(-1)!;
      const opacity = (): number => view.looks.get(wall)!.opacity!;
      const faint = opacity();
      row('없어진 벽').click();
      expect(view.fits.at(-1)).toContain(wall);
      expect([app.snapshot().selected.length, opacity() > faint]).toEqual([0, true]);
      row('벽 하나').click();
      await until(() => app.snapshot().selected.length);
      expect(opacity()).toBe(faint);
      // 고른 것만 보기: 숨는다
      const inner = app as unknown as { isolate(ids: number[], label: string): void; vis: { unisolate?(): void } };
      inner.isolate([...app.snapshot().selected], '고른 것');
      expect(view.seen()).toEqual([]);
      // 달라진 것만 보기: 아래에 보이는 줄의 것만 남는다
      button('달라진 것만 보기').click();
      expect(view.seen()).toHaveLength(4);
      button('바뀐 것 1개').click();
      button('달라진 것만 보기').click();
      expect(view.seen()).toEqual([]);
      // 범례의 줄도 함께 숨는다
      button('빠진 것 보기').click();
      expect(document.querySelector<HTMLElement>('.legend-gone')!.hidden).toBe(true);
    });

    it('빠진 실은 누를 때만 보인다', async () => {
      const view = new Seen3d();
      const room = LOST.map((p) => (p.g === 8 ? { ...p, cls: 'IFCSPACE' } : p));
      const { el, pick, lines } = await start(file(PARTS), client, view);
      pick(file(room));
      await until(() => lines().length);
      expect([view.gone().length, view.seen().length]).toEqual([4, 2]);
      [...el.querySelectorAll<HTMLButtonElement>('.compare-row')].find((b) => b.textContent!.includes('없어진 방'))!.click();
      expect(view.seen()).toHaveLength(4);
    });

    it('짝이 거의 없는 파일은 단추를 누를 때 앞 판을 다시 읽어 얹는다', async () => {
      const view = new Seen3d();
      const many = (k: number): Part[] => Array.from({ length: 40 }, (_, i) => ({ g: k + i, name: `W${i}` }));
      const { button, pick, lines } = await start(file(many(100)), client, view);
      pick(file(many(200)));
      await until(() => lines().length);
      expect([view.gone().length, button('빠진 것 보기').getAttribute('aria-pressed')]).toEqual([0, 'false']);
      button('빠진 것 보기').click();
      await until(() => view.gone().length);
      await until(() => button('빠진 것 보기'));
      expect([view.gone().length, button('빠진 것 보기').getAttribute('aria-pressed')]).toEqual([80, 'true']);
    });
  });

  it('모형 전체가 옮겨진 파일은 위에 한 번 알리고, 자리가 바뀐 줄의 이슈 글과 CSV에도 적는다', async () => {
    const { el, button, pick, lines } = await start(file(alter(22, { at: [2 * 5000 + 1234.5 + 100, 2 * 7000 - 321.25, 0] }), { move: [10000, -2500, 300] }));
    pick(file(HOUSE));
    await until(() => lines().length);
    expect(lines()).toEqual(['바뀐 것|벽 2|IfcWall|1층|자리']);
    expect(el.querySelector('.compare-whole')!.textContent).toBe('모형 전체가 함께 옮겨졌습니다(견준 요소 8개 가운데 7개). 아래의 자리와 형상은 이 이동을 뺀 차이입니다.이동X 10000 mm · Y -2500 mm · Z 300 mm');
    button('CSV 저장').click();
    await until(() => saved);
    expect(saved!.text.split('\r\n')[1]).toBe('모형 전체,,,,,자리,이동,,X 10000 mm · Y -2500 mm · Z 300 mm');
    el.querySelector<HTMLButtonElement>('.compare-row')!.click();
    button('이슈로 적기').click();
    await until(() => document.querySelector('dialog'));
    expect(document.querySelector('dialog textarea') && [...document.querySelectorAll<HTMLTextAreaElement>('dialog textarea')].map((t) => t.value).join()).toContain('이동: 100 mm\n모형 전체 — 이동: X 10000 mm · Y -2500 mm · Z 300 mm');
  });

  it('모형 전체가 옮겨지기만 했으면 그렇다고, 자릿수만 다르면 그렇다고 알린다', async () => {
    const { el, pick } = await start(file(HOUSE, { move: [10000, 0, 0] }));
    pick(file(HOUSE));
    await until(() => el.textContent!.includes('함께 옮겨진 것 말고는 달라진 것이 없습니다.'));
    pick(file(HOUSE, { move: [10000, 0, 0], spin: 0.0001, inPoints: false, digits: 0 }));
    await until(() => el.textContent!.includes('자릿수가 다릅니다'));
    expect(el.querySelector('.compare-whole')).toBeNull();
  });

  it('구성원이 바뀐 존의 줄을 누르면 그 구성원을 고른다', async () => {
    const zone = (has: number[]): string => file(HOUSE, { zones: [{ g: 980, name: '존 1', has }] });
    const { app, el, pick, lines } = await start(zone([20, 21, 22]));
    pick(zone([20, 21]));
    await until(() => lines().length);
    expect(lines()).toEqual(['바뀐 것|존 1|IfcZone|구성원']);
    el.querySelector<HTMLButtonElement>('.compare-row')!.click();
    await until(() => app.snapshot().selected.length);
    expect(app.snapshot().selected).toHaveLength(3);
  });

  it('견준 뒤에 고치면 알리고, 다시 견주면 고친 내용이 든다', async () => {
    const { app, el, button, pick, lines } = await start(file(PARTS));
    pick(file(PARTS));
    await until(() => el.textContent!.includes('두 판에서 달라진 것이 없습니다.'));
    expect(document.querySelector('.legend')).toBeNull();
    await app.client.edit({ c: 'setAttr', targets: [await app.client.byGuid([G(2)]).then((x) => x[0]!)], attr: 'Name', value: '새 이름' }).then((s) => (app as unknown as { afterChange(s: unknown): void }).afterChange(s));
    expect(el.textContent).toContain('견준 뒤에 고친 내용은 들어 있지 않습니다.');
    button('다시 견주기').click();
    await until(() => lines().length);
    expect(lines()).toEqual(['바뀐 것|새 이름|IfcWall|1층|이름']);
    expect(el.textContent).not.toContain('견준 뒤에');
  });

  it('견주는 도중에 고치면 진행 화면을 덮지 않고, 끝난 결과와 취소한 뒤의 앞 결과에 알린다', async () => {
    const { app, el, button, pick } = await start(file(PARTS));
    const edited = (): void => (app as unknown as { comparePanel: { changed(): void } }).comparePanel.changed();
    const note = (): boolean => el.textContent!.includes('견준 뒤에 고친 내용은 들어 있지 않습니다.');
    pick(file(PARTS));
    edited();
    expect(!!el.querySelector('.compare-run')).toBe(true);
    await until(() => el.querySelector('.compare-file'));
    expect(note()).toBe(true);
    pick(file(PARTS));
    await until(() => el.querySelector('.compare-file'));
    expect(note()).toBe(false);
    pick(file(PARTS));
    edited();
    expect(!!el.querySelector('.compare-run')).toBe(true);
    button('취소').click();
    expect([!!el.querySelector('.compare-file'), note()]).toEqual([true, true]);
  });

  it('도는 중에 취소하거나 모형을 닫으면 앞 판의 워커를 버리고, 읽지 못한 파일은 까닭을 알린다', async () => {
    const ended = vi.fn();
    class Watched extends LocalWorker {
      override terminate(): void {
        ended();
      }
    }
    const { app, el, button, pick, toasts } = await start(file(PARTS), () => new ModelClient({ createModelWorker: () => new Watched() }));
    pick(file(NOW));
    await until(() => button('취소'));
    button('취소').click();
    expect([ended.mock.calls.length <= 1, !!button('앞 판 고르기')]).toEqual([true, true]);
    pick('ISO-10303-21 아님', 'bad.ifc');
    await until(() => toasts().length);
    expect(button('앞 판 고르기')).toBeTruthy();
    pick(file(NOW), 'old.txt');
    expect(toasts().at(-1)).toBe('.ifc·.ifczip 파일만 열 수 있습니다.');
    ended.mockClear();
    pick(file(NOW));
    await until(() => el.querySelector('.compare-row'));
    expect(ended).toHaveBeenCalledTimes(1);
    app.closeToStart();
    expect(el.querySelector('.compare-row')).toBeNull();
  });
});
