// @vitest-environment jsdom
/** 앞 판과 비교(39차 — compare.ts·compareview.ts·src/ifc/compare.ts). 두 판의 IFC는 손으로 적었고, 요소마다의 자료는 진짜 모델 워커 본체(ModelSession)가 낸다 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import '../../site/i18n.mjs';
import { IfcApp, readBytes } from '../../src/app/app';
import { ModelClient } from '../../src/app/client';
import { compareModels, comparisonCsv, sameNumber, type Comparison, type Row, type Side } from '../../src/app/compare';
import { fmtLength } from '../../src/app/format';
import { sideOf } from '../../src/app/compareview';
import type { ModelIndexData } from '../../src/contracts';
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
}

const PARTS: Part[] = [
  { g: 1, name: '벽 1', size: [4000, 200, 3000], hole: 1000, type: '외벽', props: [['FireRating', "IFCLABEL('F30')"], ['Width', 'IFCPOSITIVELENGTHMEASURE(L200)']], qty: 11.25, material: '콘크리트' },
  { g: 2, name: '벽 2', at: [6000, 0, 0], size: [3333.3333333333, 200, 3000] },
  { g: 3, name: '기둥', cls: 'IFCCOLUMN', at: [1000, 5000, 0], size: [400, 400, 3000], storey: 2 },
];

function file(parts: readonly Part[], { from = 100, by = 1, unit = 'mm', noise = 0, storeyZ = 3000 }: Opts = {}): string {
  const lines: string[] = [];
  let n = from;
  const add = (t: string): string => {
    lines.push(`#${n}=${t};`);
    n += by;
    return `#${n - by}`;
  };
  const real = (v: number): string => (Number.isInteger(v) ? `${v}.` : String(v));
  const L = (v: number): string => real(unit === 'm' ? Number((v / 1000).toPrecision(15)) : v + (v ? noise : 0));
  const pt = (p: readonly number[]): string => add(`IFCCARTESIANPOINT((${p.map(L)}))`);
  const dir = (p: readonly number[]): string => add(`IFCDIRECTION((${p.map(real)}))`);
  const axis = (p: readonly number[], turn = 0): string => add(`IFCAXIS2PLACEMENT3D(${pt(p)},${turn ? dir([0, 0, 1]) : '$'},${turn ? dir([Math.cos((turn * Math.PI) / 180), Math.sin((turn * Math.PI) / 180), 0]) : '$'})`);
  const place = (rel: string, p: readonly number[], turn = 0): string => add(`IFCLOCALPLACEMENT(${rel},${axis(p, turn)})`);
  const ctx = add(`IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-5,${axis([0, 0, 0])},$)`);
  const units = add(`IFCUNITASSIGNMENT((${add(`IFCSIUNIT(*,.LENGTHUNIT.,${unit === 'm' ? '$' : '.MILLI.'},.METRE.)`)},${add('IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.)')},${add('IFCSIUNIT(*,.PLANEANGLEUNIT.,$,.RADIAN.)')}))`);
  const project = add(`IFCPROJECT('${G(900)}',$,'P',$,$,$,$,(${ctx}),${units})`);
  const box = ([w, d, h]: readonly number[], x = 0, z = 0): string => add(`IFCEXTRUDEDAREASOLID(${add(`IFCRECTANGLEPROFILEDEF(.AREA.,$,${add(`IFCAXIS2PLACEMENT2D(${pt([x + w! / 2, d! / 2])},$)`)},${L(w!)},${L(d!)})`)},${axis([0, 0, z])},${dir([0, 0, 1])},${L(h!)})`);
  const brep = ([w, d, h]: readonly number[]): string => {
    const v = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => pt([i & 1 ? w! : 0, i & 2 ? d! : 0, i & 4 ? h! : 0]));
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
  const storeys = [1, 2].map((i) => {
    const p = place('$', [0, 0, i === 1 ? 0 : storeyZ]);
    return { p, id: add(`IFCBUILDINGSTOREY('${G(900 + i)}',$,'${i}층',$,$,${p},$,$,.ELEMENT.,${L(i === 1 ? 0 : storeyZ)})`), has: [] as string[] };
  });
  let rel = 950;
  const link = (cls: string, rest: string): string => add(`${cls}('${G(rel++)}',$,$,$,${rest})`);
  link('IFCRELAGGREGATES', `${project},(${storeys.map((s) => s.id)})`);
  for (const p of parts) {
    const s = storeys[(p.storey || 1) - 1]!;
    const at = place(s.p, p.at ?? [0, 0, 0], p.turn);
    const size = p.size ?? [1000, 200, 3000];
    const id = add(`${p.cls ?? 'IFCWALL'}('${p.guid ?? G(p.g)}',$,'${p.name ?? ''}',$,$,${at},${p.dot !== undefined ? shape(pt([p.dot, 0, 0])) : p.mapped ? shape(mapped(size), 'MappedRepresentation') : p.faces ? shape(brep(size), 'Brep') : shape(box(size, 0, p.lift))},$,$)`);
    if (p.storey !== 0) s.has.push(id);
    if (p.hole !== undefined) {
      const o = add(`IFCOPENINGELEMENT('${G(500 + p.g)}',$,'개구부',$,$,${place(at, [0, 0, 0])},${shape(box([900, size[1]!, 2100], p.hole))},$,.OPENING.)`);
      link('IFCRELVOIDSELEMENT', `${id},${o}`);
    }
    if (p.type) link('IFCRELDEFINESBYTYPE', `(${id}),${add(`IFCWALLTYPE('${G(600 + p.g)}',$,'${p.type}',$,$,$,$,$,$,.STANDARD.)`)}`);
    if (p.props) link('IFCRELDEFINESBYPROPERTIES', `(${id}),${add(`IFCPROPERTYSET('${G(700 + p.g)}',$,'Pset_WallCommon',$,(${p.props.map(([k, v]) => add(`IFCPROPERTYSINGLEVALUE('${k}',$,${v.replace(/L([\d.]+)/, (_, x: string) => L(Number(x)))},$)`))}))`)}`);
    if (p.qty) link('IFCRELDEFINESBYPROPERTIES', `(${id}),${add(`IFCELEMENTQUANTITY('${G(800 + p.g)}',$,'Qto_WallBaseQuantities',$,$,(${add(`IFCQUANTITYAREA('NetSideArea',$,$,${real(p.qty)},$)`)}))`)}`);
    if (p.material) link('IFCRELASSOCIATESMATERIAL', `(${id}),${add(`IFCMATERIAL('${p.material}',$,$)`)}`);
  }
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
const said = (r: Row): string[] => [r.state, r.name, ...r.diffs.map((d) => `${d.kind} ${d.name ?? d.word}: ${d.before === null ? '' : `${d.before} → `}${d.after}`)];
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

describe('비교 탭', () => {
  let saved: { name: string; text: string } | null = null;
  afterEach(() => {
    document.body.innerHTML = '';
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  const start = async (now: string, old = client) => {
    saved = null;
    vi.stubGlobal('showSaveFilePicker', async (o: { suggestedName: string }) => ({ name: o.suggestedName, createWritable: async () => ({ write: async (b: Blob) => void (saved = { name: o.suggestedName, text: new TextDecoder().decode(await readBytes(b)) }), close: async () => {} }) }));
    document.body.innerHTML = '<div id="app"></div>';
    const app = new IfcApp(document.getElementById('app')!, { client: client(), otherClient: old, noViewer: true });
    app.mount();
    await expect(app.openFile(new Blob([now]), 'now.ifc')).resolves.toBe(true);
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
