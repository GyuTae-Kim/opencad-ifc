/**
 * GLB에 담는 속성(61차)의 시험이 쓰는 손으로 적은 속성·수량·재질·분류와 그 답. modelifc.ts가 지은 IFC의 요소·층·건물에 고루 붙인다.
 * 답은 글을 적을 때 함께 적어 두고, 앱의 읽개와 쓰개를 쓰지 않는다. 객체는 Map으로 둔다(「__proto__」 같은 이름도 이름이다)
 */
import { guid } from './modelifc';

export type Json = string | number | boolean | null | Json[] | Map<string, Json>;
type Pairs = [string, Json][];
export interface Facts {
  psets: Map<string, Json>;
  quantities: Map<string, Json>;
  materials: Json[];
  classifications: Json[];
}
export interface Answer extends Facts {
  /** 형식의 GlobalId·클래스·이름과 그 세트·재질·분류 */
  type?: Facts & { guid: string; cls: string; name: string };
}

/** 열쇠를 차례로 놓은 글(견줄 때) */
export function canon(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canon).join()}]`;
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  const pairs = v instanceof Map ? [...v] : Object.entries(v);
  return `{${pairs.map(([k, x]) => `${JSON.stringify(k)}:${canon(x)}`).sort().join()}}`;
}

/** Part 21 글과 그 뜻 */
const TEXTS: readonly (readonly [string, string])[] = [
  ['REI 60', 'REI 60'],
  [`it''s "q"`, `it's "q"`],
  ['C:\\\\a\\\\b', 'C:\\a\\b'],
  ['\\X2\\BCBDB3CC\\X0\\', '벽돌'],
  ['null', 'null'],
  ['100', '100'],
  ['a\\X\\0Ab', 'a\nb'],
  ['\\X2\\D83DDE00\\X0\\', '😀'],
  ['\\X2\\D800\\X0\\', '\ufffd'],
  ['', ''],
];
const NAMES = ['FireRating', '재료', '10', '2', '__proto__', 'constructor', 'a.b', '"x"', 'Status', 'Width'];
const SETS = ['Pset_WallCommon', 'pset_wallcommon', 'Pset_A', '세트', '7', '__proto__'];

export function adorn(text: string, gs: readonly number[], r: () => number, len = 'mm'): { text: string; truth: Map<string, Answer>; seen: Record<string, number> } {
  const lines: string[] = [];
  let next = Math.max(...[...text.matchAll(/^#(\d+)=/gm)].map((m) => Number(m[1])));
  const add = (t: string): string => {
    lines.push(`#${++next}=${t};`);
    return `#${next}`;
  };
  let serial = 20000;
  const seen: Record<string, number> = {};
  const saw = (k: string): void => void (seen[k] = (seen[k] ?? 0) + 1);
  const pick = <T>(list: readonly T[]): T => list[Math.floor(r() * list.length)]!;
  const chance = (p: number): boolean => r() < p;
  const some = <T>(list: readonly T[], n: number): T[] => list.map((x) => [r(), x] as const).sort((a, b) => a[0] - b[0]).slice(0, n).map((x) => x[1]);
  const real = (v: number): string => ((s) => (/[.e]/.test(s) ? s.replace('e', 'E').replace(/^(-?\d+)E/, '$1.E') : `${s}.`))(String(v));
  const cm = add('IFCSIUNIT(*,.LENGTHUNIT.,.CENTI.,.METRE.)');
  const m2 = add('IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.)');
  const with_ = (value: number, unit?: string): Json => (unit ? new Map<string, Json>([['value', value], ['unit', unit]]) : value);
  const size = (): number => pick([0, 12.5, 200, -3, 1.5e-7, 123456789.125]);

  /** 값 하나: Part 21 글과 답. unit은 따로 붙은 단위(cm) */
  const value = (kind: string, unit = false): [string, Json] => {
    if (kind === 'text') return ((t) => [`${pick(['IFCLABEL', 'IFCTEXT', 'IFCIDENTIFIER'])}('${t[0]}')`, t[1]] as [string, Json])(pick(TEXTS));
    if (kind === 'int') return ((n) => [`IFCINTEGER(${n})`, n] as [string, Json])(Math.floor(r() * 50) - 20);
    if (kind === 'real') return ((n) => [`IFCREAL(${real(n)})`, n] as [string, Json])(size());
    if (kind === 'bool') return ((b) => [`IFCBOOLEAN(${b ? '.T.' : '.F.'})`, b] as [string, Json])(chance(0.5));
    if (kind === 'logical') return ['IFCLOGICAL(.U.)', 'UNKNOWN'];
    return ((n) => [`IFCLENGTHMEASURE(${real(n)})`, with_(n, unit ? 'cm' : len)] as [string, Json])(size());
  };
  const KINDS = ['text', 'int', 'real', 'bool', 'logical', 'length'];

  /** 속성 하나와 그것이 만드는 줄들 */
  const property = (name: string, depth = 0): [string, Pairs] => {
    const q = name.replace(/'/g, "''");
    const kind = pick(['single', 'single', 'single', 'none', 'enum', 'list', 'range', 'table', 'ref', ...(depth ? [] : ['complex'])]);
    saw(kind);
    const unit = chance(0.3);
    const u = unit ? cm : '$';
    const one = pick(KINDS);
    if (kind === 'single') {
      saw(one);
      if (unit && one === 'length') saw('unit');
      const [t, v] = value(one, unit);
      return [add(`IFCPROPERTYSINGLEVALUE('${q}',$,${t},${one === 'length' ? u : '$'})`), [[name, v]]];
    }
    if (kind === 'none') return [add(`IFCPROPERTYSINGLEVALUE('${q}',$,$,$)`), [[name, null]]];
    if (kind === 'enum') {
      const of = pick(['text', 'real', 'bool']);
      saw(`enum ${of}`);
      const list = [0, 1].slice(0, 1 + Math.floor(r() * 2)).map(() => value(of));
      return [add(`IFCPROPERTYENUMERATEDVALUE('${q}',$,(${list.map((x) => x[0])}),$)`), [[name, list.map((x) => x[1])]]];
    }
    if (kind === 'list') {
      const list = [0, 1, 2].map(() => value(one, unit));
      return [add(`IFCPROPERTYLISTVALUE('${q}',$,(${list.map((x) => x[0])}),${one === 'length' ? u : '$'})`), [[name, list.map((x) => x[1])]]];
    }
    if (kind === 'range') {
      const [lo, hi, set] = [chance(0.7), chance(0.7), chance(0.3)];
      const [a, b, c] = [size(), size(), size()];
      const L = (on: boolean, v: number): string => (on ? `IFCLENGTHMEASURE(${real(v)})` : '$');
      saw(lo && hi ? 'both' : lo || hi ? 'one end' : 'no end');
      const range = new Map<string, Json>([...(lo ? [['lower', a] as const] : []), ...(hi ? [['upper', b] as const] : []), ['unit', unit ? 'cm' : len]]);
      return [add(`IFCPROPERTYBOUNDEDVALUE('${q}',$,${L(hi, b)},${L(lo, a)},${u},${L(set, c)})`), [[name, lo || hi ? range : null], ...(set ? [[`${name}.SetPointValue`, with_(c, unit ? 'cm' : len)] as [string, Json]] : [])]];
    }
    if (kind === 'table') {
      const rows = [0, 1].map(() => [value('int'), value('length')] as const);
      return [add(`IFCPROPERTYTABLEVALUE('${q}',$,(${rows.map((x) => x[0][0])}),(${rows.map((x) => x[1][0])}),$,$,$,$)`), [[name, rows.map((x) => [x[0][1], x[1][1]])]]];
    }
    if (kind === 'ref') return [add(`IFCPROPERTYREFERENCEVALUE('${q}',$,$,${add("IFCPERSON($,'Kim','Min',$,$,$,$,$)")})`), [[name, 'Min Kim']]];
    const inner = some(NAMES, 2).map((n) => property(n, 1));
    return [add(`IFCCOMPLEXPROPERTY('${q}',$,'x',(${inner.map((x) => x[0])}))`), inner.flatMap((x) => x[1].map(([n, v]): [string, Json] => [`${name}.${n}`, v]))];
  };
  /** 같은 이름이 또 나오면 「이름 (2)」부터 비어 있는 이름 */
  const keyed = (pairs: Pairs): Map<string, Json> => {
    const out = new Map<string, Json>();
    for (const [name, v] of pairs) {
      let key = name;
      for (let n = 2; out.has(key) || (key !== name && pairs.some((p) => p[0] === key)); n++) key = `${name} (${n})`;
      if (key !== name) saw('twin');
      out.set(key, v);
    }
    return out;
  };
  const pset = (name: string): [string, string, Json] => {
    const props = some(NAMES, 1 + Math.floor(r() * 5)).map((n) => property(n));
    if (chance(0.25)) props.push(...['Twin', 'Twin (2)', 'Twin', 'Twin'].map((n) => property(n, 1)));
    return [add(`IFCPROPERTYSET('${guid(serial++)}',$,'${name}',$,(${props.map((p) => p[0])}))`), name, keyed(props.flatMap((p) => p[1]))];
  };
  const qset = (): [string, string, Json] => {
    const n = size();
    const list: [string, string, Json][] = [
      [add(`IFCQUANTITYLENGTH('Length',$,$,${real(n)},$)`), 'Length', with_(n, len)],
      [add(`IFCQUANTITYLENGTH('Width',$,${cm},${real(n)},$)`), 'Width', with_(n, 'cm')],
      [add(`IFCQUANTITYAREA('Area',$,${m2},${real(n + 1)},$)`), 'Area', with_(n + 1, 'm²')],
      [add(`IFCQUANTITYCOUNT('Count',$,$,3.,$)`), 'Count', 3],
    ];
    const mine = some(list, 1 + Math.floor(r() * 4));
    saw('qto');
    return [add(`IFCELEMENTQUANTITY('${guid(serial++)}',$,'Qto_Base',$,$,(${mine.map((x) => x[0])}))`), 'Qto_Base', new Map(mine.map((x) => [x[1], x[2]]))];
  };
  const item = (cls: string, name: string, v: Json, description?: string): Json => new Map<string, Json>([['class', cls], ['name', name], ['value', v], ...(description ? [['description', description] as const] : [])]);
  const record = (name: string, items: Json[]): Json => new Map<string, Json>([['name', name], ['items', items]]);
  const [gypsum, block] = [add("IFCMATERIAL('Gypsum',$,$)"), add("IFCMATERIAL('Block',$,'Concrete')")];
  const layers = add(`IFCMATERIALLAYERSET((${[[gypsum, 12.5, "'inner'"], [block, 100, '$'], [gypsum, 12.5, '$']].map(([m, t, n]) => add(`IFCMATERIALLAYER(${m},${real(t as number)},$,${n},$,$,$)`))}),'W1',$)`);
  const layered: Json[] = [item('IfcMaterialLayer', 'Gypsum', with_(12.5, len), 'inner'), item('IfcMaterialLayer', 'Block', with_(100, len)), item('IfcMaterialLayer', 'Gypsum', with_(12.5, len))];
  const usage = (offset: number): [string, Json] => [
    add(`IFCMATERIALLAYERSETUSAGE(${layers},.AXIS2.,.POSITIVE.,${real(offset)},$)`),
    record('W1', [...layered, item('IfcMaterialLayerSetUsage', 'LayerSetDirection', 'AXIS2'), item('IfcMaterialLayerSetUsage', 'DirectionSense', 'POSITIVE'), item('IfcMaterialLayerSetUsage', 'OffsetFromReferenceLine', with_(offset, len))]),
  ];
  /** 재질 다섯: 하나 · 켜(옮긴 길이가 다른 둘) · 목록 · 부분 */
  const materials: [string, Json][] = [
    [block, record('Block', [item('IfcMaterial', 'Name', 'Block'), item('IfcMaterial', 'Category', 'Concrete')])],
    usage(-62.5),
    usage(0),
    [add(`IFCMATERIALLIST((${gypsum},${block}))`), record('IfcMaterialList', [item('IfcMaterial', 'Material', 'Gypsum'), item('IfcMaterial', 'Material', 'Block')])],
    [add(`IFCMATERIALCONSTITUENTSET('C1',$,(${add(`IFCMATERIALCONSTITUENT('Core',$,${block},0.75,$)`)}))`), record('C1', [item('IfcMaterialConstituent', 'Core', ['Block', 0.75], 'Block')])],
  ];
  const system = add("IFCCLASSIFICATION($,$,$,'Uniclass',$,$,$)");
  const classes: [string, Json][] = [1, 2, 3].map((k) => [
    add(`IFCCLASSIFICATIONREFERENCE($,'EF_${k}','Walls ''${k}''',${system},$,$)`),
    record('Uniclass', [item('IfcClassificationReference', 'Identification', `EF_${k}`), item('IfcClassificationReference', 'Name', `Walls '${k}'`)]),
  ]);

  const facts = (): Facts => ({ psets: new Map(), quantities: new Map(), materials: [], classifications: [] });
  const idOf = (g: number): string => new RegExp(`^(#\\d+)=IFC\\w+\\('${guid(g)}'`, 'm').exec(text)![1]!;
  const people = [...gs, 9000, 9001, 9002, 9003].map((g) => ({ g, id: idOf(g), cls: new RegExp(`='?(IFC\\w+)\\('${guid(g)}'`).exec(text)![1]!, answer: facts() as Answer, sets: [] as [string, Json][], qtos: [] as [string, Json][] }));
  /** 관계 하나로 여럿에 붙인다 */
  const bind = (cls: string, who: { id: string }[], what: string): string => add(`${cls}('${guid(serial++)}',$,$,$,(${who.map((p) => p.id)}),${what})`);
  for (let k = 0; k < gs.length; k++) {
    const who = some(people, 1 + Math.floor(r() * 3));
    if (who.length > 1) saw('shared set');
    const [id, name, v] = pset(pick(SETS));
    bind('IFCRELDEFINESBYPROPERTIES', who, id);
    for (const p of who) p.sets.push([name, v]);
    if (chance(0.5)) {
      const q = qset();
      bind('IFCRELDEFINESBYPROPERTIES', [who[0]!], q[0]);
      who[0]!.qtos.push([q[1], q[2]]);
    }
  }
  const built = people.filter((p) => p.g < 9000 && p.cls !== 'IFCSPACE');
  // 재질과 분류는 요소에, 형식에, 또는 둘 다에
  const dress = (who: { id: string; answer: Facts }[], odds: number): void => {
    for (const p of who) {
      if (!chance(odds)) continue;
      const m = pick(materials);
      bind('IFCRELASSOCIATESMATERIAL', [p], m[0]);
      p.answer.materials.push(m[1]);
    }
    for (const c of classes) {
      const mine = who.filter(() => chance(odds * 0.6));
      if (!mine.length) continue;
      bind('IFCRELASSOCIATESCLASSIFICATION', mine, c[0]);
      for (const p of mine) p.answer.classifications.push(c[1]);
    }
  };
  const types: { id: string; answer: Facts }[] = [];
  for (const cls of new Set(built.map((p) => p.cls))) {
    if (cls === 'IFCELEMENTASSEMBLY') continue;
    const who = built.filter((p) => p.cls === cls && chance(0.8));
    if (!who.length) continue;
    const sets = some(SETS, Math.floor(r() * 3)).map(pset);
    const q = chance(0.5) ? [qset()] : [];
    const [g, name] = [guid(serial++), chance(0.2) ? '' : `형식 "${cls}"`];
    const id = add(`${cls}TYPE('${g}',$,${name ? `'${name}'` : '$'},$,$,${sets.length + q.length ? `(${[...sets, ...q].map((s) => s[0])})` : '$'},$,$,$,.NOTDEFINED.)`);
    bind('IFCRELDEFINESBYTYPE', who, id);
    const label = cls[3] + cls.slice(4).toLowerCase();
    const type = { ...facts(), psets: keyed(sets.map((s) => [s[1], s[2]])), quantities: keyed(q.map((s) => [s[1], s[2]])), guid: g, cls: `Ifc${label}Type`, name };
    if (!name) saw('unnamed type');
    if (who.length > 1) saw('shared type');
    for (const p of who) p.answer.type = type;
    types.push({ id, answer: type });
  }
  dress(built, 0.5);
  dress(types, 0.7);
  for (const p of people) {
    p.answer.psets = keyed(p.sets);
    p.answer.quantities = keyed(p.qtos);
    if (!p.answer.materials.length && p.answer.type?.materials.length) saw('material of type');
    if (p.answer.materials.length && p.answer.type?.materials.length) saw('material of both');
    if (p.answer.classifications.length && p.answer.type?.classifications.length) saw('class of both');
    if (p.g >= 9000 && p.sets.length) saw('spatial set');
  }
  return { text: text.replace('\nENDSEC;\nEND-ISO', `\n${lines.join('\n')}\nENDSEC;\nEND-ISO`), truth: new Map(people.map((p) => [guid(p.g), p.answer])), seen };
}
