/**
 * 겹친 파일들을 IFC 하나로(58차 — merge.ts). 합친 파일은 두 겹으로 확인한다: 앱의 읽기로 요소마다의 자리와 값을, 앱의 파서를 쓰지 않는 글 읽개(plainstep.ts)로
 * 번호·참조·프로젝트의 수·떨어진 개체를. IFC는 손으로 적었다
 */
import { describe, expect, it } from 'vitest';
import type { MergeBase, MergedFile, MergeNote, MergePart, MergeSeat, MergeStop } from '../../../src/contracts';
import { placementMatrix } from '../../../src/ifc/geom/placement';
import { Writer } from '../../../src/ifc/write';
import { mergeStep } from '../../../src/ifc/write/merge';
import { openIfc, unpackIfc } from '../../../src/ifc/parse';
import { file, G, HOUSE, type Opts } from '../../app/house';
import { round, type Tally } from './mergejumble';
import { plain, plainArgs, plainLoose, plainLost, plainText, type Plain } from './plainstep';

const HERE: MergeSeat = { c: 1, s: 0, at: [0, 0, 0] };
const turned = (deg: number, at: [number, number, number]): MergeSeat => ({ c: Math.cos((deg * Math.PI) / 180), s: Math.sin((deg * Math.PI) / 180), at });
const bytesOf = (text: string): Uint8Array => new TextEncoder().encode(text);
type Input = string | Uint8Array;
const opened = async (text: Input) => {
  const bytes = typeof text === 'string' ? bytesOf(text) : text;
  const { store } = await openIfc(bytes);
  return { store, w: new Writer(store, store.file.bytes, { fileName: 'a.ifc', now: () => 0 }) };
};

interface Merged {
  first: Awaited<ReturnType<typeof opened>>;
  parts: MergePart[];
  /** 합친 파일(하나라도 거절되면 그것을 뺀 것) */
  out: Uint8Array;
  file: MergedFile;
}
/** 화면이 하는 차례대로: 첫 파일의 사실 → 파일마다 살피고 쓰기 → 끼우기 */
async function merge(first: Input, others: [Input, MergeSeat?][], o: { zip?: boolean; edit?: (w: Writer) => void } = {}): Promise<Merged> {
  const a = await opened(first);
  o.edit?.(a.w);
  let base = mergeStep(a.store, a.w, { do: 'base' }) as MergeBase;
  expect(base.stops).toEqual([]);
  const parts: MergePart[] = [];
  for (const [text, seat = HERE] of others) {
    const b = await opened(text);
    const look = mergeStep(b.store, b.w, { do: 'part', base, seat, write: false }) as MergePart;
    const part = mergeStep(b.store, b.w, { do: 'part', base, seat, write: true }) as MergePart;
    // 미리 본 것과 쓴 것이 같은 말을 한다
    expect(part.notes).toEqual(look.notes);
    expect(part.stops).toEqual(look.stops);
    expect(part.base.next).toBe(look.base.next);
    parts.push(part);
    base = part.base;
  }
  const made = (await mergeStep(a.store, a.w, { do: 'file', base, blobs: parts.flatMap((p) => p.blob ?? []), zip: !!o.zip })) as MergedFile;
  return { first: a, parts, file: made, out: new Uint8Array(await made.blob.arrayBuffer()) };
}
const stops = async (first: Input, other: Input, seat?: MergeSeat): Promise<MergeStop[]> => (await merge(first, [[other, seat]])).parts[0]!.stops;
const notes = (list: MergeNote[]): Record<string, number> => Object.fromEntries(list.flatMap((n) => [[n.code, n.n], ...(n.of ? [[`${n.code}.of`, n.of]] : [])]));

/** 글 읽개로 본 합본: 번호가 겹치지 않고, 끊긴 참조와 떨어진 개체가 늘지 않고, 프로젝트가 하나다 */
function sound(m: Merged, ...inputs: string[]): Plain[] {
  const list = plain(plainText(m.out));
  expect(new Set(list.map((p) => p.id)).size).toBe(list.length);
  expect(list.filter((p) => p.type === 'IFCPROJECT').length).toBe(1);
  expect(plainLost(list)).toBe(inputs.reduce((n, t) => n + plainLost(plain(t)), 0));
  const guids = list.flatMap((p) => /^'([^']{22})'$/.exec(plainArgs(p)[0]!)?.[1] ?? []);
  expect(new Set(guids).size).toBe(guids.length);
  expect(m.file.problems).toEqual([]);
  return list;
}

/** 요소마다 모형 좌표의 행렬(m) */
async function seats(text: Input): Promise<Map<string, number[]>> {
  const { store } = await opened(text);
  const k = /\.LENGTHUNIT\.,\$/.test(typeof text === 'string' ? text : plainText(text)) ? 1 : 0.001;
  const out = new Map<string, number[]>();
  for (const id of store.idsOf('IFCPRODUCT', true)) {
    // 배치를 부모까지 손으로 곱한다
    let m = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    for (let p = refOf(store.attr(id, 'ObjectPlacement')); p; p = refOf(store.attr(p, 'PlacementRelTo'))) m = times([...placementMatrix(store, refOf(store.attr(p, 'RelativePlacement')))], m);
    out.set(store.guid(id)!, m.map((v, i) => (i > 11 && i < 15 ? v * k : v)));
  }
  return out;
}
const refOf = (v: unknown): number => (v && typeof v === 'object' && 'id' in v ? Number(v.id) : 0);
const times = (a: number[], b: number[]): number[] => a.map((_, i) => [0, 1, 2, 3].reduce((n, k) => n + a[k * 4 + (i % 4)]! * b[(i >> 2) * 4 + k]!, 0));
const seatMatrix = ({ c, s, at }: MergeSeat): number[] => [c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, ...at, 1];
/** 합친 뒤의 자리가 따로 읽어 옮긴 자리와 같다 */
async function samePlaces(out: Uint8Array, first: string, other: string, seat: MergeSeat = HERE): Promise<number> {
  const [now, a, b] = [await seats(out), await seats(first), await seats(other)];
  expect(now.size).toBe(a.size + b.size);
  const want = [...a, ...[...b].map(([g, m]): [string, number[]] => [g, times(seatMatrix(seat), m)])];
  for (const [g, m] of want) now.get(g)!.forEach((v, i) => expect(Math.abs(v - m[i]!), `${g}의 ${i}째 ${v} · ${m[i]}`).toBeLessThan(i > 11 ? 2e-7 : 1e-12));
  return want.length;
}

/** GlobalId가 겹치지 않는 둘째 파일 */
const other = (text: string): string => text.replace(/'0{8}(\d{14})'/g, "'1zzzzzzz$1'");
const A = HOUSE.slice(0, 3);
const B = HOUSE.slice(3, 6);

describe('두 파일을 하나로', () => {
  it('첫 파일의 바이트를 그대로 두고 둘째 파일의 문장을 번호만 옮겨 끝에 붙인다', async () => {
    const [text1, b] = [file(A), other(file(B, { from: 7, by: 3 }))];
    const m = await merge(text1, [[b]]);
    sound(m, text1, b);
    const a = plainText(bytesOf(text1));
    const text = plainText(m.out);
    const cut = a.lastIndexOf('ENDSEC;');
    // 머리의 시각과 전처리기만 새로 적는다
    const from = a.indexOf('FILE_SCHEMA');
    expect(text.slice(text.indexOf('FILE_SCHEMA')).startsWith(a.slice(from, cut))).toBe(true);
    expect(text.endsWith(a.slice(cut))).toBe(true);
    expect(m.parts[0]!.notes).toEqual([]);
    expect(m.file.added).toBe(plain(text).length - plain(a).length);
    expect(await samePlaces(m.out, text1, b)).toBeGreaterThan(8);
  });

  it('프로젝트와 단위·문맥은 하나이고, 층과 그 안의 요소는 두 파일 것이 나란히 있다', async () => {
    const [a, b] = [file(A), other(file(B))];
    const list = sound(await merge(a, [[b]]), a, b);
    const of = (t: string): Plain[] => list.filter((p) => p.type === t);
    expect(['IFCPROJECT', 'IFCUNITASSIGNMENT', 'IFCGEOMETRICREPRESENTATIONCONTEXT', 'IFCBUILDINGSTOREY', 'IFCWALL'].map((t) => of(t).length)).toEqual([1, 1, 1, 4, 6]);
    expect(of('IFCRELAGGREGATES').map((p) => plainArgs(p)[4])).toEqual(Array(2).fill(`#${of('IFCPROJECT')[0]!.id}`));
    expect(new Set(of('IFCSHAPEREPRESENTATION').map((p) => plainArgs(p)[0]))).toEqual(new Set([`#${of('IFCGEOMETRICREPRESENTATIONCONTEXT')[0]!.id}`]));
    // 둘째 파일에서 빠진 것: 프로젝트·단위 배정과 단위들·문맥과 그 배치
    expect(plainLoose(list)).toEqual(plainLoose([...plain(a), ...plain(b)]));
  });

  it.each<[string, MergeSeat, Opts, Opts]>([
    ['옮김', turned(0, [12.5, -3.25, 1.2]), {}, {}],
    ['돌림', turned(30, [5, 6, 7]), {}, {}],
    ['미터', turned(-90, [1.25, 0, 0]), { unit: 'm' }, { unit: 'm' }],
    ['측량 좌표', turned(12.345, [-1500.5, 20.25, 0]), { move: [312345678.25, 4123456789.5, 45678.125] }, { move: [312345678.25, 4123456789.5, 45678.125], spin: 33 }],
    ['IFC2X3', turned(45, [0, 0, 3]), { schema: 'IFC2X3' }, { schema: 'IFC2X3' }],
    ['IFC4X3', turned(180, [10, 0, 0]), { schema: 'IFC4X3_ADD2' }, { schema: 'IFC4X3_ADD2' }],
    ['대지와 동', turned(5, [100, 0, 0]), {}, { blocks: [{ g: 40, name: '가동', has: [23, 24], move: [9000, 0, 0], spin: 20 }] }],
  ])('맞춘 자리는 맨 위 배치에 옮겨 넣는다: %s', async (_, seat, oa, ob) => {
    const [a, b] = [file(A, oa), other(file(B, { from: 900, ...ob }))];
    const m = await merge(a, [[b, seat]]);
    const list = sound(m, a, b);
    await samePlaces(m.out, a, b, seat);
    const tops = plain(b).filter((p) => p.type === 'IFCLOCALPLACEMENT' && plainArgs(p)[0] === '$').length;
    expect(notes(m.parts[0]!.notes)).toEqual({ moved: tops });
    // 형상의 좌표는 다시 쓰지 않는다: 배치의 점과 방향만 늘었다
    const points = (l: readonly Plain[], type: string): string[] => l.filter((p) => p.type === type).map((p) => p.text);
    const before = [...plain(a), ...plain(b)];
    for (const type of ['IFCEXTRUDEDAREASOLID', 'IFCRECTANGLEPROFILEDEF']) expect(points(list, type).length).toBe(points(before, type).length);
    expect(plainLoose(list)).toEqual(plainLoose(before));
  });

  it('옮긴 값은 1 nm까지 적어 셈의 끝자리가 남지 않는다', async () => {
    const m = await merge(file(A, { unit: 'm' }), [[other(file(B, { unit: 'm' })), { c: 1, s: 0, at: [0.1 + 0.2, 1 / 3, -0] }]]);
    const text = plainText(m.out);
    expect(text).toContain('IFCCARTESIANPOINT((0.3,0.333333333,0.))');
  });

  it('겹친 GlobalId는 새로 짓고 수를 알린다. 같은 파일을 두 번 담으면 요소가 모두 겹친다고 알린다', async () => {
    const [a, b] = [file(A), file([...A.slice(0, 1), ...B])];
    const m = await merge(a, [[b]]);
    const list = sound(m, a, b);
    const twice = plain(b).filter((p) => a.includes(plainArgs(p)[0]!) && /^'\d{22}'$/.test(plainArgs(p)[0]!) && p.type !== 'IFCPROJECT').length;
    expect(notes(m.parts[0]!.notes)).toEqual({ guid: twice, 'guid.of': 2 });
    expect(list.filter((p) => p.type === 'IFCWALL').length).toBe(7);
    const again = await merge(a, [[a], [a]]);
    sound(again, a, a, a);
    for (const p of again.parts) expect(notes(p.notes)).toMatchObject({ same: 3, 'guid.of': 2 });
  });

  it('세 파일을 이어 담아도 앞에 담은 것과 겹치지 않는다', async () => {
    const [a, b, c] = [file(A), other(file(B)), other(file(HOUSE.slice(6), { from: 3000 }))];
    const m = await merge(a, [[b, turned(10, [1, 2, 3])], [c, turned(20, [4, 5, 6])]]);
    sound(m, a, b, c);
    expect(notes(m.parts[0]!.notes).guid).toBeUndefined();
    // 두 층과 관계의 번호가 둘째 파일과 같다
    expect(notes(m.parts[1]!.notes)['guid.of']).toBe(2);
  });

  it('앱에서 고친 첫 파일은 고친 값과 새로 만든 개체까지 담고, 저장하지 않은 편집은 그대로 남는다', async () => {
    const [a, b] = [file([{ ...A[0]!, props: [['지울 것', "IFCLABEL('x')"]] }, ...A.slice(1)]), other(file(B))];
    let id = 0;
    const m = await merge(a, [[b]], {
      edit: (w) => {
        id = plain(a).find((p) => p.type === 'IFCWALL')!.id;
        w.apply({ c: 'setAttr', targets: [id], attr: 'Name', value: "고친 '#12' 벽" });
        w.apply({ c: 'setProp', targets: [id], pset: 'Pset_새것', prop: '값', value: { type: 'IFCLABEL', value: '#99' }, scope: 'occurrence' });
        w.apply({ c: 'deleteProp', targets: [id], pset: 'Pset_WallCommon', prop: '지울 것' });
      },
    });
    sound(m, a, b);
    const { store } = await opened(m.out);
    expect(store.attr(id, 'Name')).toBe("고친 '#12' 벽");
    // 마지막 속성을 지운 세트는 관계와 함께 지워진다
    expect([...store.idsOf('IFCPROPERTYSET')].map((p) => store.attr(p, 'Name'))).toEqual(['Pset_새것']);
    expect(m.first.w.overlay.deleted.size).toBeGreaterThan(1);
    expect(m.first.w.overlay.patched.size).toBeGreaterThan(1);
  });

  it('.ifczip으로 저장하면 안의 파일이 .ifc로 저장한 것과 같다', async () => {
    const [a, b] = [file(A), other(file(B))];
    const [one, two] = [await merge(a, [[b]]), await merge(a, [[b]], { zip: true })];
    const inside = await unpackIfc(two.out);
    expect(plainText(inside.bytes)).toBe(plainText(one.out));
  });
});

describe('문맥·지도·프로젝트에 붙은 것', () => {
  it('첫 파일에 없는 형상 문맥은 첫 파일의 프로젝트에 더하고, 하위 문맥은 같은 것을 찾아 쓴다', async () => {
    const sub = (at: string, name: string): string => `IFCGEOMETRICREPRESENTATIONSUBCONTEXT('${name}','Model',*,*,*,*,${at},$,.MODEL_VIEW.,$)`;
    /** 문맥 뒤에 하위 문맥들과 2차원 문맥을 */
    const withSubs = (text: string, names: string[], plan: boolean): string => {
      const ctx = /#(\d+)=IFCGEOMETRICREPRESENTATIONCONTEXT/.exec(text)![1]!;
      const lines = names.map((n, i) => `#${90001 + i}=${sub(`#${ctx}`, n)};`);
      if (plan) lines.push(`#90050=IFCGEOMETRICREPRESENTATIONCONTEXT($,'Plan',2,1.E-5,#90051,$);`, '#90051=IFCAXIS2PLACEMENT2D(#90052,$);', '#90052=IFCCARTESIANPOINT((0.,0.));');
      return text.replace('\nENDSEC;\nEND-', `\n${lines.join('\n')}\nENDSEC;\nEND-`).replace(`,$,$,$,$,(#${ctx}),`, `,$,$,$,$,(#${ctx}${plan ? ',#90050' : ''}),`);
    };
    const a = withSubs(file(A), ['Body'], false);
    const b = withSubs(other(file(B)), ['Body', 'Axis'], true);
    const m = await merge(a, [[b], [b]]);
    const list = sound(m, a, b, b);
    const [root, plan] = list.filter((p) => p.type === 'IFCGEOMETRICREPRESENTATIONCONTEXT');
    expect(list.filter((p) => p.type === 'IFCGEOMETRICREPRESENTATIONCONTEXT').length).toBe(2);
    expect(plainArgs(list.find((p) => p.type === 'IFCPROJECT')!)[7]).toBe(`(#${root!.id},#${plan!.id})`);
    // Body는 첫 파일의 것을, 없던 Axis는 처음 담은 것을 함께 쓴다
    expect(list.filter((p) => p.type === 'IFCGEOMETRICREPRESENTATIONSUBCONTEXT').map((p) => plainArgs(p).slice(0, 7))).toEqual(["'Body'", "'Axis'"].map((n) => [n, "'Model'", '*', '*', '*', '*', `#${root!.id}`]));
    expect(notes(m.parts[0]!.notes)).toEqual({ context: 1 });
    expect(notes(m.parts[1]!.notes).context).toBeUndefined();
  });

  it('둘째 파일의 지도 변환은 빼고 알리고, 첫 파일의 지도 변환과 진북은 그대로 둔다', async () => {
    const [a, b] = [file(A, { map: [200000, 500000, 10], north: [0, 1] }), other(file(B, { map: [200100, 500000, 10, 30], north: [0.5, 0.8] }))];
    const m = await merge(a, [[b, turned(-30, [100, 0, 0])]]);
    const list = sound(m, a, b);
    expect(list.filter((p) => p.type === 'IFCMAPCONVERSION').map((p) => p.text)).toEqual(plain(a).filter((p) => p.type === 'IFCMAPCONVERSION').map((p) => p.text));
    expect(list.filter((p) => p.type === 'IFCPROJECTEDCRS').length).toBe(1);
    expect(notes(m.parts[0]!.notes)).toEqual({ map: 1, moved: 1 + 1 });
  });

  it('문맥의 좌표계가 달라도 그 차이를 셈해 같은 자리에 놓고, 문맥마다 차이가 다르면 합치지 않는다', async () => {
    /** 문맥의 WorldCoordinateSystem을 옮긴다 */
    const wcs = (text: string, p: string): string => {
      const axis = /IFCGEOMETRICREPRESENTATIONCONTEXT\(\$,'Model',3,1.E-5,#(\d+)/.exec(text)![1]!;
      const point = new RegExp(`#${axis}=IFCAXIS2PLACEMENT3D\\(#(\\d+)`).exec(text)![1]!;
      return text.replace(new RegExp(`#${point}=IFCCARTESIANPOINT\\([^;]*;`), `#${point}=IFCCARTESIANPOINT((${p}));`);
    };
    const [a, b] = [file(A), wcs(other(file(B)), '1000.,0.,0.')];
    const m = await merge(a, [[b, turned(90, [0, 0, 1])]]);
    sound(m, a, b);
    // 둘째 파일의 모든 것은 좌표계의 1 m만큼 옮겨진 자리에 있었다
    await samePlaces(m.out, a, b, { c: Math.cos(Math.PI / 2), s: 1, at: [0, 1, 1] });
    const plan = (t: string): string => t.replace('\nENDSEC;\nEND-', "\n#90050=IFCGEOMETRICREPRESENTATIONCONTEXT($,'Plan',2,1.E-5,#90051,$);\n#90051=IFCAXIS2PLACEMENT2D(#90052,$);\n#90052=IFCCARTESIANPOINT((0.,0.));\nENDSEC;\nEND-").replace(/(IFCPROJECT\([^;]*\(#\d+)\)/, '$1,#90050)');
    expect((await stops(plan(a), plan(b))).map((s) => s.code)).toEqual(['wcs']);
    // 첫 파일에 없는 문맥이어도 같다. 좌표계가 같으면 합친다
    expect((await stops(a, plan(b))).map((s) => s.code)).toEqual(['wcs']);
    expect(await stops(a, plan(other(file(B))))).toEqual([]);
  });

  it('프로젝트에만 붙은 속성과 분류는 빼고 수를 알린다. 요소와 함께 가리키면 프로젝트만 뺀다', async () => {
    const own = other(file(B));
    const id = (cls: string): string => new RegExp(`#(\\d+)=${cls}\\(`).exec(own)![1]!;
    const [project, wall] = [id('IFCPROJECT'), id('IFCWALL')];
    const b = own.replace('\nENDSEC;\nEND-', `
#90001=IFCPROPERTYSET('${G(80001)}',$,'P',$,(#90002));
#90002=IFCPROPERTYSINGLEVALUE('only',$,IFCLABEL('x'),$);
#90003=IFCRELDEFINESBYPROPERTIES('${G(80003)}',$,$,$,(#${project}),#90001);
#90004=IFCCLASSIFICATIONREFERENCE($,'A1','both',$,$,$);
#90005=IFCRELASSOCIATESCLASSIFICATION('${G(80005)}',$,$,$,(#${project},#${wall}),#90004);
#90006=IFCWALLTYPE('${G(80006)}',$,'T',$,$,$,$,$,$,.STANDARD.);
#90007=IFCRELDECLARES('${G(80007)}',$,$,$,#${project},(#90006));
ENDSEC;\nEND-`);
    const a = file(A);
    const m = await merge(a, [[b]]);
    const list = sound(m, a, b);
    expect(notes(m.parts[0]!.notes)).toEqual({ project: 1 });
    expect(list.some((p) => p.text.includes("'only'"))).toBe(false);
    const by = (type: string): Plain => list.find((p) => p.type === type)!;
    expect(plainArgs(by('IFCRELASSOCIATESCLASSIFICATION'))[4]).toBe(`(#${list.filter((p) => p.type === 'IFCWALL')[3]!.id})`);
    expect(plainArgs(by('IFCRELDECLARES'))[4]).toBe(`#${by('IFCPROJECT').id}`);
  });

  it('배치가 없는 제품과 층은: 형상이 있으면 새 배치를 주고, 높이를 실을 수 없는 층은 알린다', async () => {
    const strip = (t: string): string => t.replace(/(IFCWALL\('[^']*',\$,'[^']*',\$,\$,)#\d+/, '$1$$').replace(/(IFCBUILDINGSTOREY\('[^']*',\$,'2층',\$,\$,)#\d+/, '$1$$');
    const [a, b] = [file(A), strip(other(file(B)))];
    const seat = turned(30, [1, 2, 3]);
    const m = await merge(a, [[b, seat]]);
    sound(m, a, b);
    expect(notes(m.parts[0]!.notes)).toEqual({ moved: 3, storey: 1 });
    const walls = [...(await seats(m.out))].filter(([g]) => g.startsWith('1zz'));
    // 배치가 없던 벽은 원점에서, 배치가 없는 층은 그대로다
    expect(walls.filter(([, x]) => Math.abs(x[12]! - 1) < 1e-9 && Math.abs(x[13]! - 2) < 1e-9 && Math.abs(x[14]! - 3) < 1e-9).length).toBe(2);
  });
});

describe('단위', () => {
  /** 한 종류의 단위를 바꾼다 */
  const degrees = (t: string): string => t.replace(/IFCSIUNIT\(\*,\.PLANEANGLEUNIT\.,\$,\.RADIAN\.\)/, "IFCCONVERSIONBASEDUNIT(#90001,.PLANEANGLEUNIT.,'DEGREE',#90002)").replace('\nENDSEC;\nEND-', '\n#90001=IFCDIMENSIONALEXPONENTS(0,0,0,0,0,0,0);\n#90002=IFCMEASUREWITHUNIT(IFCPLANEANGLEMEASURE(0.0174532925199433),#90003);\n#90003=IFCSIUNIT(*,.PLANEANGLEUNIT.,$,.RADIAN.);\nENDSEC;\nEND-');
  const props = (v: [string, string][], qty?: number) => [{ ...B[0]!, props: v, ...(qty ? { qty } : {}) }, ...B.slice(1)];

  it('길이의 단위가 다르면 합치지 않는다', async () => {
    expect(await stops(file(A), other(file(B, { unit: 'm' })))).toEqual([{ code: 'length', detail: 'mm · m' }]);
    expect(await stops(file(A, { unit: 'ft' }), other(file(B, { unit: 'm' })))).toEqual([{ code: 'length', detail: 'ft · m' }]);
  });

  it('각도의 단위가 다르면, 속성에는 그 파일의 단위를 따로 적고 쓰지 않으면 그냥 합친다', async () => {
    const [a, b] = [file(A), degrees(other(file(props([['기울기', 'IFCPLANEANGLEMEASURE(30.)'], ['이름', "IFCLABEL('x')"]]))))];
    const m = await merge(a, [[b]]);
    const list = sound(m, a, b);
    expect(notes(m.parts[0]!.notes)).toEqual({ unit: 1 });
    const [lean, name] = list.filter((p) => p.type === 'IFCPROPERTYSINGLEVALUE').map(plainArgs);
    expect(name![3]).toBe('$');
    const unit = list.find((p) => `#${p.id}` === lean![3])!;
    expect(unit.text).toContain("'DEGREE'");
    const calm = degrees(other(file(B)));
    const n = await merge(a, [[calm]]);
    expect(notes(n.parts[0]!.notes)).toEqual({});
    // 쓰지 않는 단위는 남기지 않는다
    expect(plainText(n.out)).not.toContain('DEGREE');
  });

  it('각도를 형상에 쓰면(원호의 매개변수, 회전체) 합치지 않고 단위를 말한다', async () => {
    const arc = (t: string): string => degrees(t).replace('\nENDSEC;\nEND-', "\n#90010=IFCTRIMMEDCURVE(#90011,(IFCPARAMETERVALUE(0.)),(IFCPARAMETERVALUE(90.)),.T.,.PARAMETER.);\n#90011=IFCCIRCLE(#90012,100.);\n#90012=IFCAXIS2PLACEMENT2D(#90013,$);\n#90013=IFCCARTESIANPOINT((0.,0.));\nENDSEC;\nEND-");
    expect(await stops(file(A), arc(other(file(B))))).toEqual([{ code: 'unit', detail: 'rad · °' }]);
    expect(await stops(degrees(file(A)), arc(other(file(B))))).toEqual([]);
  });

  it('넓이의 단위가 달라도 수량에 적고, 한쪽만 적은 단위도 다른 것으로 본다', async () => {
    const [a, b] = [file(A), other(file(props([], 12.5))).replace('IFCSIUNIT(*,.AREAUNIT.,$,', 'IFCSIUNIT(*,.AREAUNIT.,.MILLI.,')];
    const m = await merge(a, [[b]]);
    const list = sound(m, a, b);
    const q = plainArgs(list.find((p) => p.type === 'IFCQUANTITYAREA')!);
    expect(list.find((p) => `#${p.id}` === q[2])!.text).toBe('IFCSIUNIT(*,.AREAUNIT.,.MILLI.,.SQUARE_METRE.)');
    const euro = a.replace(/(IFCUNITASSIGNMENT\(\()/, '$1#90001,').replace('\nENDSEC;\nEND-', "\n#90001=IFCMONETARYUNIT('EUR');\nENDSEC;\nEND-");
    expect(notes((await merge(euro, [[other(file(B))]])).parts[0]!.notes)).toEqual({});
  });
});

describe('합치지 않는 파일', () => {
  const add = (t: string, more: string): string => t.replace('\nENDSEC;\nEND-', `\n${more}\nENDSEC;\nEND-`);
  it.each<[string, (b: string) => string, MergeStop['code'], MergeSeat?]>([
    ['스키마가 다르다', (b) => b.replace("(('IFC4'))", "(('IFC4X3_ADD2'))"), 'schema'],
    ['프로젝트가 둘이다', (b) => add(b, `#90001=IFCPROJECT('${G(80001)}',$,'Q',$,$,$,$,$,$);`), 'project'],
    ['한 번호를 두 번 적었다', (b) => add(b, `${/#(\d+)=IFCWALL/.exec(b)![0]}('${G(80001)}',$,$,$,$,$,$,$,$);`), 'twice'],
    ['부모 없는 선형 배치', (b) => add(b, '#90001=IFCLINEARPLACEMENT($,#90002,$);\n#90002=IFCAXIS2PLACEMENTLINEAR($,$,$);'), 'placement', turned(0, [1, 0, 0])],
    ['격자 없는 격자 배치', (b) => add(b, '#90001=IFCGRIDPLACEMENT($,#90002,$);\n#90002=IFCVIRTUALGRIDINTERSECTION((),(0.,0.));'), 'placement', turned(0, [1, 0, 0])],
    ['서로를 부모로 삼은 배치', (b) => add(b, '#90001=IFCLOCALPLACEMENT(#90002,$);\n#90002=IFCLOCALPLACEMENT(#90001,$);'), 'placement', turned(0, [1, 0, 0])],
    ['돌린 구조 해석', (b) => add(b, `#90001=IFCSTRUCTURALPOINTCONNECTION('${G(80001)}',$,$,$,$,$,$,$,$);`), 'load', turned(5, [1, 0, 0])],
  ])('%s', async (_, change, code, seat) => {
    const x43 = code === 'placement';
    const o: Opts = x43 ? { schema: 'IFC4X3_ADD2' } : {};
    const [a, b] = [file(A, o), change(other(file(B, o)))];
    const m = await merge(a, [[b, seat]]);
    expect(m.parts[0]!.stops.map((s) => s.code)).toEqual([code]);
    // 거절한 파일은 자취가 없다
    expect(m.file.added).toBe(0);
    expect(m.parts[0]!.blob).toBeUndefined();
    // 옮기지 않으면 배치를 고칠 것도 없다
    if (seat) expect((await merge(a, [[b]])).parts[0]!.stops).toEqual([]);
  });

  it('첫 파일이 잘렸거나 프로젝트가 없으면 그 까닭을 준다', async () => {
    const cut = await opened(file(A).replace(/\nENDSEC;\nEND-[\s\S]*$/, '\n#99999=IFCWALL('));
    expect((mergeStep(cut.store, cut.w, { do: 'base' }) as MergeBase).stops.map((s) => s.code)).toContain('broken');
    const twice = await opened(add(file(A), `#100=IFCCARTESIANPOINT((0.,0.,0.));`));
    expect((mergeStep(twice.store, twice.w, { do: 'base' }) as MergeBase).stops).toEqual([{ code: 'twice', detail: '#100' }]);
    const none = await opened(file(A).replace(/#\d+=IFCPROJECT\([^;]*;/, ''));
    expect((mergeStep(none.store, none.w, { do: 'base' }) as MergeBase).stops).toEqual([{ code: 'project', n: 0 }]);
  });
});

describe('흐트러뜨린 파일들', () => {
  it('이스케이프 없이 적은 8비트 글은 그 파일의 글자표로 풀어 다시 적고, 문장 사이의 주석은 남긴다', async () => {
    // 「벽」·「층」·「거실」의 CP949 바이트. 첫 파일은 UTF-8이라 바이트를 그대로 옮기면 어느 글자표로도 다 읽을 수 없다
    const room = '\xb0\xc5\xbd\xc7';
    const text = other(file(B)).replace(/벽 3/, room).replace(/벽/g, '\xba\xae').replace(/층/g, '\xc3\xfe').replace('DATA;\n', `DATA;\n/* ${room} #1 */\n`);
    const b = Uint8Array.from(text, (c) => c.charCodeAt(0));
    const m = await merge(file(A), [[b]]);
    const out = plainText(m.out);
    expect(out).toContain('/* \\X2\\AC70C2E4\\X0\\ #1 */');
    const { store } = await opened(m.out);
    expect([...store.idsOf('IFCWALL')].map((id) => store.attr(id, 'Name'))).toEqual(['벽 0', '벽 1', '벽 2', '거실', '벽 4', '벽 5']);
    expect([...store.idsOf('IFCBUILDINGSTOREY')].map((id) => store.attr(id, 'Name'))).toEqual(['1층', '2층', '1층', '2층']);
  });

  it('차례·번호·주석·글자가 뒤섞인 파일을 합쳐도 뿌리 개체마다 하는 말과 자리가 그대로다', async () => {
    const sum: Tally = { roots: 0, seats: 0, renamed: 0, lost: 0, loose: 0 };
    for (let seed = 1; seed <= 24; seed++) await round(seed, sum);
    expect(sum).toEqual({ roots: 542, seats: 261, renamed: 192, lost: 62, loose: 214 });
  });
});
