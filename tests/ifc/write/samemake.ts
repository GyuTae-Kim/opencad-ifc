/**
 * 이름과 내용이 같은 재질·분류·도면층을 하나로 하기(65차 — same.ts) 시험이 함께 쓰는 것: 재질을 적은 표에서 IFC를 만들고, 같은 표에서 답(무엇이 몇 개 남는지)을 낸다.
 * 답은 README 「65차」의 표에서 바로 낸다: 이름은 글자까지, 적지 않은 것과 빈 글은 같고, 수는 SI로 같은 값이면 같다. 합친 파일은 앱의 파서를 쓰지 않는 읽개로 본다.
 * 표의 값은 모두 SI(m·kg)로 적고, 파일마다 단위와 적는 꼴($·빈 글, 집합의 차례, 관계를 묶어 적기)을 바꾼다
 */
import { PER } from '../../app/house';
import { plainArgs, plainSaid, type Plain } from './plainstep';

export type Schema = 'IFC2X3' | 'IFC4' | 'IFC4X3_ADD2';
/** 분류 체계와 항목. date는 IFC2X3에서 IfcCalendarDate */
export interface Sys { sys: true; n: string; source?: string; edition?: string; date?: string; text?: string }
export interface Ref { code?: string; n?: string; at?: string; text?: string; sort?: string; up?: Ref | Sys | undefined }
type Value = ['label', string] | ['len', number] | ['real', number] | ['density', number];
export interface Mat {
  n: string;
  text?: string;
  cat?: string;
  /** 속성 세트들: 이름 → 속성 */
  props?: [string, [string, Value][]][];
  look?: { rgb: [number, number, number]; n: string };
  cls?: Ref[];
  /** 이 재질이 가리키는 다른 재질(IfcMaterialRelationship) */
  mix?: Mat[];
}
export interface Part { m?: Mat | undefined; thick?: number; vent?: 'T' | 'F' | 'U'; n?: string; share?: number; rect?: [number, number]; props?: Mat['props'] }
export interface Pack { k: 'layers' | 'profiles' | 'bits' | 'list'; n?: string; text?: string; parts: Part[] }
export interface Sheet { n: string; text?: string; ident?: string; /** 켜짐·얼림·잠금과 선 색. 있으면 IfcPresentationLayerWithStyle */ shown?: ['T' | 'F', 'T' | 'F', 'T' | 'F']; rgb?: [number, number, number] }
/** 벽 하나: 재질(요소에, usage로, 형식에), 분류들, 도면층(표현에나 항목에) */
export interface Wall { n: string; m?: Mat | Pack | undefined; on?: 'wall' | 'usage' | 'type'; cls?: Ref[]; sheets?: [Sheet, 'rep' | 'item'][] }
export interface SameSpec {
  schema: Schema;
  unit: keyof typeof PER;
  walls: Wall[];
  /** 아무도 가리키지 않는 것들 */
  idle?: (Mat | Ref | Sys | Pack)[];
  /** 없는 엔터티도 든 도면층 */
  lost?: boolean;
}

/** 0.2 m를 그 단위로 적은 글. 앱과 다른 셈으로, 곱셈의 끝자리가 붙은 그대로 */
const put = (v: number, per: number): string => {
  const x = (v * 1000) / per;
  return Number.isInteger(x) ? `${x}.` : /e/.test(String(x)) ? x.toFixed(18) : String(x);
};
let clock = 0;
/** 표를 IFC로. r은 적는 꼴을 고른다 */
export function makeSame(spec: SameSpec, r: () => number = () => 0.99): string {
  const per = PER[spec.unit];
  const old = spec.schema === 'IFC2X3';
  const lines: string[] = [];
  let id = 0;
  const add = (body: string): string => {
    lines.push(`#${++id}=${body};`);
    return `#${id}`;
  };
  const pick = <T>(list: readonly T[]): T => list[Math.floor(r() * list.length)]!;
  const guid = (): string => `'${(++clock).toString(36).toUpperCase().padStart(22, '0')}'`;
  const said = (t: string | undefined): string => (t ? `'${t}'` : pick(['$', "''", '$']));
  const must = (t: string | undefined): string => `'${t ?? ''}'`;
  const shuffle = <T>(list: readonly T[]): T[] => list.map((x) => [r(), x] as const).sort((a, b) => a[0] - b[0]).map(([, x]) => x);
  const memo = new Map<object, string>();
  const once = <T extends object>(x: T, make: () => string): string => memo.get(x) ?? memo.set(x, make()).get(x)!;

  const project0 = `IFCPROJECT(${guid()},$,'P',$,$,$,$`;
  const origin = add(`IFCAXIS2PLACEMENT3D(${add('IFCCARTESIANPOINT((0.,0.,0.))')},$,$)`);
  // 정밀도와 진북은 파일마다 다르다
  const model = add(`IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,${pick(['1.E-5', '0.001', '1.E-4'])},${origin},${pick(['$', add('IFCDIRECTION((0.6,0.8))')])})`);
  const inches = (n: string, m: number): string => add(`IFCCONVERSIONBASEDUNIT(${add('IFCDIMENSIONALEXPONENTS(1,0,0,0,0,0,0)')},.LENGTHUNIT.,'${n}',${add(`IFCMEASUREWITHUNIT(IFCLENGTHMEASURE(${m}),${add('IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.)')})`)})`);
  const length = { mm: () => add('IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.)'), cm: () => add('IFCSIUNIT(*,.LENGTHUNIT.,.CENTI.,.METRE.)'), m: () => add('IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.)'), in: () => inches('INCH', 0.0254), ft: () => inches('FOOT', 0.3048) }[spec.unit]();
  const project = add(`${project0},(${model}),${add(`IFCUNITASSIGNMENT((${length}))`)})`);
  const building = add(`IFCBUILDING(${guid()},$,'B',$,$,$,$,$,.ELEMENT.,$,$,$)`);
  const storey = add(`IFCBUILDINGSTOREY(${guid()},$,'1F',$,$,$,$,$,.ELEMENT.,0.)`);
  add(`IFCRELAGGREGATES(${guid()},$,$,$,${project},(${building}))`);
  add(`IFCRELAGGREGATES(${guid()},$,$,$,${building},(${storey}))`);

  const value = ([k, v]: Value): string => (k === 'label' ? `IFCLABEL('${v}')` : k === 'len' ? `IFCLENGTHMEASURE(${put(v, per)})` : k === 'density' ? `IFCMASSDENSITYMEASURE(${Number.isInteger(v) ? `${v}.` : v})` : `IFCREAL(${Number.isInteger(v) ? `${v}.` : v})`);
  const props = (list: Mat['props'], of: string): void => {
    for (const [n, items] of shuffle(list ?? [])) {
      const set = shuffle(items).map(([p, v]) => add(`IFCPROPERTYSINGLEVALUE('${p}',${said('')},${value(v)},$)`));
      add(old ? `IFCEXTENDEDMATERIALPROPERTIES(${of},(${set.join()}),${said('')},'${n}')` : `IFCMATERIALPROPERTIES('${n}',${said('')},(${set.join()}),${of})`);
    }
  };
  const sys = (s: Sys): string =>
    once(s, () => {
      const date = s.date ? (old ? add(`IFCCALENDARDATE(${s.date.split('-').reverse().map(Number).join()})`) : `'${s.date}'`) : old ? '$' : said('');
      return add(old ? `IFCCLASSIFICATION(${must(s.source)},${must(s.edition)},${date},'${s.n}')` : `IFCCLASSIFICATION(${said(s.source)},${said(s.edition)},${date},'${s.n}',${said(s.text)},${said('')},$)`);
    });
  const ref = (c: Ref): string =>
    once(c, () => {
      const up = !c.up ? '$' : 'sys' in c.up ? sys(c.up) : ref(c.up);
      return add(`IFCCLASSIFICATIONREFERENCE(${said(c.at)},${said(c.code)},${said(c.n)},${up}${old ? '' : `,${said(c.text)},${said(c.sort)}`})`);
    });
  /** 재질에 단 분류. IFC4에서는 관계 하나가 여러 재질을 한 번에 가리킬 수 있다 */
  const tags = new Map<string, string[]>();
  const colour = ([a, b, c]: readonly number[], n: string): string => add(`IFCSURFACESTYLE('${n}',.BOTH.,(${add(`IFCSURFACESTYLERENDERING(${add(`IFCCOLOURRGB($,${a},${b},${c})`)},${old ? '$' : '0.'},$,$,$,$,$,$,.FLAT.)`)}))`);
  const mat = (m: Mat): string =>
    once(m, () => {
      const me = add(old ? `IFCMATERIAL('${m.n}')` : `IFCMATERIAL('${m.n}',${said(m.text)},${said(m.cat)})`);
      memo.set(m, me);
      props(m.props, me);
      if (m.look) {
        const style = colour(m.look.rgb, m.look.n);
        const item = add(`IFCSTYLEDITEM($,(${old ? add(`IFCPRESENTATIONSTYLEASSIGNMENT((${style}))`) : style}),$)`);
        add(`IFCMATERIALDEFINITIONREPRESENTATION($,$,(${add(`IFCSTYLEDREPRESENTATION(${model},$,$,(${item}))`)}),${me})`);
      }
      if (m.cls?.length && old) add(`IFCMATERIALCLASSIFICATIONRELATIONSHIP((${shuffle(m.cls).map(ref).join()}),${me})`);
      else for (const c of m.cls ?? []) (tags.get(ref(c)) ?? tags.set(ref(c), []).get(ref(c))!).push(me);
      if (m.mix?.length && !old) add(`IFCMATERIALRELATIONSHIP('섞음',$,${me},(${shuffle(m.mix).map(mat).join()}),$)`);
      return me;
    });
  const pack = (p: Pack): string =>
    once(p, () => {
      const parts = p.parts.map((x) => {
        const m = x.m ? mat(x.m) : '$';
        const vent = x.vent ? `.${x.vent}.` : '$';
        if (p.k === 'list') return m;
        const one =
          p.k === 'layers'
            ? add(`IFCMATERIALLAYER(${m},${put(x.thick!, per)},${vent}${old ? '' : `,${said(x.n)},${said('')},${said('')},$`})`)
            : p.k === 'bits'
              ? add(`IFCMATERIALCONSTITUENT(${said(x.n)},${said('')},${m},${x.share ?? '$'},${said('')})`)
              : add(`IFCMATERIALPROFILE(${said(x.n)},$,${m},${add(`IFCRECTANGLEPROFILEDEF(.AREA.,'각',$,${put(x.rect![0], per)},${put(x.rect![1], per)})`)},$,${said('')})`);
        props(x.props, one);
        return one;
      });
      if (p.k === 'list') return add(`IFCMATERIALLIST((${parts.join()}))`);
      if (p.k === 'layers') return add(`IFCMATERIALLAYERSET((${parts.join()}),${said(p.n)}${old ? '' : `,${said(p.text)}`})`);
      if (p.k === 'bits') return add(`IFCMATERIALCONSTITUENTSET(${said(p.n)},${said(p.text)},(${shuffle(parts).join()}))`);
      return add(`IFCMATERIALPROFILESET(${said(p.n)},${said(p.text)},(${parts.join()}),$)`);
    });
  const any = (x: Mat | Pack): string => ('k' in x ? pack(x) : mat(x));

  const sheets = new Map<Sheet, string[]>();
  const made: string[] = [];
  for (const w of spec.walls) {
    const item = add(`IFCBOUNDINGBOX(${add('IFCCARTESIANPOINT((0.,0.,0.))')},${put(1, per)},${put(0.2, per)},${put(3, per)})`);
    const rep = add(`IFCSHAPEREPRESENTATION(${model},'Box','BoundingBox',(${item}))`);
    const wall = add(`IFCWALL(${guid()},$,'${w.n}',$,$,${add(`IFCLOCALPLACEMENT($,${origin})`)},${add(`IFCPRODUCTDEFINITIONSHAPE($,$,(${rep}))`)},$${old ? '' : ',$'})`);
    made.push(wall);
    if (w.m) {
      let [to, on] = [any(w.m), wall];
      if (w.on === 'usage' && 'k' in w.m && w.m.k === 'layers') to = add(`IFCMATERIALLAYERSETUSAGE(${to},.AXIS2.,.POSITIVE.,${put(-0.1, per)}${old ? '' : ',$'})`);
      if (w.on === 'type') {
        on = add(`IFCWALLTYPE(${guid()},$,'형식 ${w.n}',$,$,$,$,$,$,.STANDARD.)`);
        add(`IFCRELDEFINESBYTYPE(${guid()},$,$,$,(${wall}),${on})`);
      }
      add(`IFCRELASSOCIATESMATERIAL(${guid()},$,$,$,(${on}),${to})`);
    }
    for (const c of w.cls ?? []) add(`IFCRELASSOCIATESCLASSIFICATION(${guid()},$,$,$,(${wall}),${ref(c)})`);
    for (const [s, at] of w.sheets ?? []) (sheets.get(s) ?? sheets.set(s, []).get(s)!).push(at === 'rep' ? rep : item);
  }
  add(`IFCRELCONTAINEDINSPATIALSTRUCTURE(${guid()},$,$,$,(${made.join()}),${storey})`);
  for (const x of spec.idle ?? []) 'k' in x ? pack(x) : 'sys' in x ? sys(x) : 'up' in x || 'code' in x ? ref(x as Ref) : mat(x as Mat);
  for (const [to, list] of tags) {
    // 여럿을 관계 하나로 적거나 하나씩 적는다
    if (r() < 0.6) add(`IFCEXTERNALREFERENCERELATIONSHIP(${said('')},$,${to},(${list.join()}))`);
    else for (const m of list) add(`IFCEXTERNALREFERENCERELATIONSHIP(${said('')},$,${to},(${m}))`);
  }
  for (const [s, items] of sheets) {
    const list = [...items, ...(spec.lost && r() < 0.5 ? ['#999999'] : [])].join();
    const styles = s.shown && s.rgb ? `(${colour(s.rgb, '선')})` : '()';
    add(s.shown ? `IFCPRESENTATIONLAYERWITHSTYLE('${s.n}',${said(s.text)},(${list}),${said(s.ident)},${s.shown.map((v) => `.${v}.`).join()},${styles})` : `IFCPRESENTATIONLAYERASSIGNMENT('${s.n}',${said(s.text)},(${list}),${said(s.ident)})`);
  }
  return `ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION((''),'2;1');\nFILE_NAME('a.ifc','2026-01-01T00:00:00',(''),(''),'','','');\nFILE_SCHEMA(('${spec.schema}'));\nENDSEC;\nDATA;\n${lines.join('\n')}\nENDSEC;\nEND-ISO-10303-21;\n`;
}

// ───────────────────────── 표에서 내는 답 ─────────────────────────

type Any = Mat | Pack | Ref | Sys | Sheet;
const near = (v: number): number => Number(v.toPrecision(9));
/** 표의 것 하나가 말하는 모든 것. 스키마에 칸이 없는 것은 뺀다. 이름이 없는 것은 lone이 저마다 다른 글로 만든다 */
export function meaning(x: Any, old: boolean, lone: (x: object) => string = () => ''): unknown {
  const t = (s: string | undefined): string => s ?? '';
  const deep = (y: Any | undefined): unknown => y && meaning(y, old, lone);
  const sorted = (list: unknown[]): unknown[] => list.map((y) => JSON.stringify(y)).sort();
  const props = (list: Mat['props']): unknown => sorted((list ?? []).map(([n, items]) => [n, sorted(items.map(([p, [k, v]]) => [p, k, typeof v === 'number' ? near(v) : v]))]));
  if ('k' in x) {
    const parts = x.parts.map((p) => [deep(p.m), x.k === 'layers' ? [near(p.thick!), p.vent ?? ''] : x.k === 'bits' ? (p.share ?? null) : x.k === 'profiles' ? p.rect!.map(near) : null, old || x.k === 'list' ? '' : t(p.n), x.k === 'list' ? [] : props(p.props)]);
    return [x.k, x.k === 'list' ? '' : t(x.n), old || x.k === 'list' ? '' : t(x.text), x.k === 'bits' ? sorted(parts) : parts];
  }
  if ('sys' in x) return ['sys', x.n, t(x.source), t(x.edition), t(x.date), old ? '' : t(x.text), x.n ? '' : lone(x)];
  if ('up' in x || 'code' in x) return ['ref', t((x as Ref).code), t(x.n), t((x as Ref).at), old ? '' : t((x as Ref).text), old ? '' : t((x as Ref).sort), deep((x as Ref).up) ?? null, (x as Ref).code || x.n ? '' : lone(x)];
  const m = x as Mat;
  return ['mat', m.n, old ? '' : t(m.text), old ? '' : t(m.cat), props(m.props), m.look ? [m.look.rgb, m.look.n] : null, sorted((m.cls ?? []).map(deep)), old ? [] : sorted((m.mix ?? []).map(deep)), m.n ? '' : lone(m)];
}
export const sheetOf = (s: Sheet, lone: (x: object) => string = () => ''): unknown => ['sheet', s.n, s.text ?? '', s.ident ?? '', s.shown ?? null, s.shown ? (s.rgb ?? null) : null, s.n ? '' : lone(s)];

/** 파일 하나에 든 것들을 갈래마다: 재질 · 켜와 구성 · 분류 · 도면층 */
function stock(spec: SameSpec): Any[][] {
  const old = spec.schema === 'IFC2X3';
  const out: Set<Any>[] = [new Set(), new Set(), new Set(), new Set()];
  const see = (x: Any | undefined): void => {
    if (!x) return;
    if ('k' in x) {
      out[1]!.add(x);
      for (const p of x.parts) see(p.m);
    } else if ('sys' in x) out[2]!.add(x);
    else if ('up' in x || 'code' in x) {
      out[2]!.add(x);
      see((x as Ref).up);
    } else {
      if (out[0]!.has(x)) return;
      out[0]!.add(x);
      (x as Mat).cls?.forEach(see);
      if (!old) (x as Mat).mix?.forEach(see);
    }
  };
  for (const w of spec.walls) {
    see(w.m);
    w.cls?.forEach(see);
    for (const [s] of w.sheets ?? []) out[3]!.add(s);
  }
  spec.idle?.forEach(see);
  return out.map((s) => [...s]);
}
/** 갈래마다 합친 파일에 남는 수와, 파일마다 앞의 것과 하나가 되는 수·이름이 없는 수 */
export function answerSame(specs: readonly SameSpec[]): { left: number[]; joined: number[][]; blank: number[] } {
  const seen = new Set<string>();
  const left = [0, 0, 0, 0];
  const joined: number[][] = [];
  const blank: number[] = [];
  let n = 0;
  const ids = new Map<object, string>();
  const lone = (x: object): string => ids.get(x) ?? ids.set(x, `홀로 ${n++}`).get(x)!;
  for (const spec of specs) {
    const mine = stock(spec).map((list, kin) => list.map((x) => JSON.stringify(kin === 3 ? sheetOf(x as Sheet, lone) : meaning(x, spec.schema === 'IFC2X3', lone))));
    joined.push(mine.map((list) => list.filter((s) => seen.has(s)).length));
    blank.push(stock(spec).flat().filter((x) => !('k' in x) && !x.n && !(x as Ref).code).length);
    mine.forEach((list, kin) => (left[kin]! += list.filter((s) => !seen.has(s)).length));
    for (const s of mine.flat()) seen.add(s);
  }
  return { left, joined, blank };
}

// ───────────────────────── 합친 파일에서 읽는 답 ─────────────────────────

/** 벽마다 재질·분류·도면층이 말하는 것을 표와 같은 꼴로. unit은 파일의 길이 단위 */
export function readSame(list: readonly Plain[], unit: keyof typeof PER): { walls: Map<string, string>; counts: number[] } {
  const by = new Map(list.map((p) => [p.id, p]));
  const args = new Map(list.map((p) => [p.id, plainArgs(p)]));
  const old = !list.some((p) => p.type === 'IFCMATERIAL' && args.get(p.id)!.length > 1);
  const id = (t: string | undefined): number => (t?.[0] === '#' ? Number(t.slice(1)) : 0);
  const ids = (t: string | undefined): number[] => [...(t ?? '').matchAll(/#(\d+)/g)].map((m) => Number(m[1]));
  const text = (t: string | undefined): string => (t?.[0] === "'" ? plainSaid(t) : '');
  const raw = (t: string): number => Number(/[-+]?[\d.]+(?:E[-+]?\d+)?/i.exec(t.replace(/^\w+\(/, ''))![0]);
  const num = (t: string): number => near(raw(t));
  const long = (t: string): number => near((raw(t) * PER[unit]) / 1000);
  const all = (type: RegExp): Plain[] => list.filter((p) => type.test(p.type));
  const sorted = (l: unknown[]): unknown[] => l.map((y) => JSON.stringify(y)).sort();
  /** 가리키는 쪽에서 찾는다: 대상 → 문장들 */
  const back = (type: RegExp, at: (a: string[], p: Plain) => string | undefined): Map<number, Plain[]> => {
    const out = new Map<number, Plain[]>();
    for (const p of all(type)) for (const i of ids(at(args.get(p.id)!, p))) (out.get(i) ?? out.set(i, []).get(i)!).push(p);
    return out;
  };
  const sets = back(/^IFC(EXTENDED)?MATERIALPROPERTIES$/, (a) => (old ? a[0] : a[3]));
  const looks = back(/^IFCMATERIALDEFINITIONREPRESENTATION$/, (a) => a[3]);
  const tags = old ? back(/^IFCMATERIALCLASSIFICATIONRELATIONSHIP$/, (a) => a[1]) : back(/^IFCEXTERNALREFERENCERELATIONSHIP$/, (a) => a[3]);
  const mixes = back(/^IFCMATERIALRELATIONSHIP$/, (a) => a[2]);
  const props = (of: number): unknown =>
    sorted((sets.get(of) ?? []).map((p) => {
      const a = args.get(p.id)!;
      const value = (t: string): [string, unknown] => (/^IFCLABEL/.test(t) ? ['label', text(t.slice(9, -1))] : /^IFCLENGTH/.test(t) ? ['len', long(t)] : /^IFCREAL/.test(t) ? ['real', num(t)] : ['density', num(t)]);
      return [text(old ? a[3] : a[0]), sorted(ids(old ? a[1] : a[2]).map((q) => [text(args.get(q)![0]), ...value(args.get(q)![2]!)]))];
    }));
  const rgb = (style: number): number[] => args.get(id(args.get(ids(args.get(style)![2])[0]!)![0]))!.slice(1).map(Number);
  const say = (i: number): unknown => {
    const p = by.get(i);
    if (!p) return null;
    const a = args.get(i)!;
    if (p.type === 'IFCMATERIALLAYERSETUSAGE') return say(id(a[0]));
    if (p.type === 'IFCMATERIALLIST') return ['list', '', '', ids(a[0]).map((m) => [say(m), null, '', []])];
    if (p.type === 'IFCMATERIALLAYERSET') return ['layers', text(a[1]), text(a[2]), ids(a[0]).map((q) => ((b) => [say(id(b[0])) ?? undefined, [long(b[1]!), b[2] === '$' ? '' : b[2]!.replace(/\./g, '')], text(b[3]), props(q)])(args.get(q)!))];
    if (p.type === 'IFCMATERIALCONSTITUENTSET') return ['bits', text(a[0]), text(a[1]), sorted(ids(a[2]).map((q) => ((b) => [say(id(b[2])) ?? undefined, b[3] === '$' ? null : num(b[3]!), text(b[0]), props(q)])(args.get(q)!)))];
    if (p.type === 'IFCMATERIALPROFILESET') return ['profiles', text(a[0]), text(a[1]), ids(a[2]).map((q) => ((b) => [say(id(b[2])) ?? undefined, args.get(id(b[3]))!.slice(3).map(long), text(b[0]), props(q)])(args.get(q)!))];
    if (p.type === 'IFCCLASSIFICATION') {
      const date = a[2]![0] === '#' ? args.get(id(a[2]))!.map((x) => x.padStart(2, '0')).reverse().join('-') : text(a[2]);
      return ['sys', text(a[3]), text(a[0]), text(a[1]), date, text(a[4]), ''];
    }
    if (p.type === 'IFCCLASSIFICATIONREFERENCE') return ['ref', text(a[1]), text(a[2]), text(a[0]), text(a[4]), text(a[5]), say(id(a[3])), ''];
    const look = looks.get(i)?.[0];
    const style = look && ids(args.get(ids(args.get(ids(args.get(look.id)![2])[0]!)![3])[0]!)![1])[0]!;
    const face = style && (by.get(style)!.type === 'IFCSURFACESTYLE' ? style : ids(args.get(style)![0])[0]!);
    return ['mat', text(a[0]), text(a[1]), text(a[2]), props(i), face ? [rgb(face), text(args.get(face)![0])] : null, sorted((tags.get(i) ?? []).flatMap((q) => ids(args.get(q.id)![old ? 0 : 2])).map(say)), sorted((mixes.get(i) ?? []).flatMap((q) => ids(args.get(q.id)![3])).map(say)), ''];
  };
  const typeOf = new Map(all(/^IFCRELDEFINESBYTYPE$/).flatMap((p) => ids(args.get(p.id)![4]).map((w) => [w, id(args.get(p.id)![5])] as const)));
  const mats = new Map(all(/^IFCRELASSOCIATESMATERIAL$/).flatMap((p) => ids(args.get(p.id)![4]).map((w) => [w, id(args.get(p.id)![5])] as const)));
  const refs = back(/^IFCRELASSOCIATESCLASSIFICATION$/, (a) => a[4]);
  const sheets = back(/^IFCPRESENTATIONLAYER/, (a) => a[2]);
  const walls = new Map(all(/^IFCWALL$/).map((p) => {
    const a = args.get(p.id)!;
    const rep = ids(args.get(id(a[6]))![2])[0]!;
    const layers = [rep, ...ids(args.get(rep)![3])].map((i) => sorted((sheets.get(i) ?? []).map((q) => ((b) => ['sheet', text(b[0]), text(b[1]), text(b[3]), b[4] ? b.slice(4, 7).map((x) => x.replace(/\./g, '')) : null, b[4] && ids(b[7]).length ? rgb(ids(b[7])[0]!) : null, ''])(args.get(q.id)!))));
    const m = mats.get(p.id) ?? mats.get(typeOf.get(p.id)!);
    return [text(a[2]), JSON.stringify([m ? say(m) : null, sorted((refs.get(p.id) ?? []).map((q) => say(id(args.get(q.id)![5])))), ...layers])];
  }));
  const count = (type: RegExp): number => all(type).length;
  return { walls, counts: [count(/^IFCMATERIAL$/), count(/^IFCMATERIAL(LIST|LAYERSET|PROFILESET|CONSTITUENTSET)$/), count(/^IFCCLASSIFICATION(REFERENCE)?$/), count(/^IFCPRESENTATIONLAYER/)] };
}
/** 표의 벽마다의 답 */
export function wantWalls(spec: SameSpec): Map<string, string> {
  const old = spec.schema === 'IFC2X3';
  const sorted = (l: unknown[]): unknown[] => l.map((y) => JSON.stringify(y)).sort();
  return new Map(spec.walls.map((w) => [w.n, JSON.stringify([w.m ? meaning(w.m, old) : null, sorted((w.cls ?? []).map((c) => meaning(c, old))), ...(['rep', 'item'] as const).map((at) => sorted((w.sheets ?? []).filter(([, on]) => on === at).map(([s]) => sheetOf(s))))])]));
}

// ───────────────────────── 무작위 ─────────────────────────

const clone = <T>(x: T): T => structuredClone(x);
const SYS: Sys = { sys: true, n: 'Uniclass 2015', source: 'NBS', edition: '1', date: '2020-01-02' };
/** 하나만 고친 판들: 이름 → 고치기. 두께와 값은 앞의 여덟 자리 안에서 다르다 */
const TWEAKS: Record<string, (m: Mat, old: boolean) => void> = {
  '이름의 빈칸': (m) => (m.n += ' '),
  '이름의 대소문자': (m) => (m.n = m.n === m.n.toLowerCase() ? m.n.toUpperCase() : m.n.toLowerCase()),
  '이름 없음': (m) => (m.n = ''),
  설명: (m) => (m.text = `${m.text ?? ''}+`),
  구분: (m) => (m.cat = m.cat ? '' : 'steel'),
  '속성 값': (m) => (m.props = [['Pset_MaterialCommon', [['MassDensity', ['density', 2400.001]]]]]),
  '속성 길이': (m) => (m.props = [['치수', [['두께', ['len', 0.20001]]]]]),
  '속성 이름': (m) => (m.props = [['Pset_MaterialCommon', [['Density', ['density', 2400]]]]]),
  '세트 이름': (m) => (m.props = [['Pset_Other', [['MassDensity', ['density', 2400]]]]]),
  '속성 없음': (m) => delete m.props,
  색: (m) => (m.look = { rgb: [0.5, 0.5, 0.501], n: '회색' }),
  '색의 이름': (m) => (m.look = { rgb: [0.5, 0.5, 0.5], n: '회색 2' }),
  '색 없음': (m) => delete m.look,
  '분류 없음': (m) => delete m.cls,
  '분류의 판': (m, old) => (m.cls = [{ code: 'Pr_20', n: 'Structural', at: 'https://a.test/x', ...(old ? {} : { text: '' }), up: { ...SYS, edition: '2' } }]),
};
const PART: Record<string, (p: Pack) => void> = {
  '켜 두께': (p) => (p.parts[0]!.thick = 0.2002),
  '켜 두께의 끝자리': (p) => (p.parts[0]!.thick = 0.20000002),
  통기: (p) => (p.parts[0]!.vent = p.parts[0]!.vent === 'T' ? 'F' : 'T'),
  '통기 모름': (p) => (p.parts[0]!.vent = 'U'),
  '켜 차례': (p) => p.parts.reverse(),
  '켜 수': (p) => p.parts.push(clone(p.parts[0]!)),
  '켜의 이름': (p) => (p.parts[0]!.n = '바깥'),
  비율: (p) => (p.parts[0]!.share = 0.3),
  단면: (p) => (p.parts[0]!.rect = [0.3, 0.6001]),
  '묶음 이름': (p) => (p.n = `${p.n ?? ''}2`),
  '묶음 이름의 빈칸': (p) => (p.n = `${p.n ?? ''} `),
  '묶음 이름 없음': (p) => (p.n = ''),
  '켜의 속성': (p) => (p.parts[0]!.props = [['켜', [['등급', ['label', 'A']]]]]),
  '켜의 재질 없음': (p) => delete p.parts[0]!.m,
};
const REFS: Record<string, (c: Ref, old: boolean) => void> = {
  부호: (c) => (c.code = `${c.code}_1`),
  '부호 없음': (c) => (c.code = ''),
  '항목 이름': (c) => (c.n = 'other'),
  '항목 위치': (c) => (c.at = 'https://a.test/y'),
  '이름도 부호도 없음': (c) => ([c.code, c.n] = ['', '']),
  '체계 없음': (c) => (c.up = undefined),
  '체계의 판': (c) => (c.up = { ...SYS, edition: '2' }),
  '체계의 출처': (c) => (c.up = { ...SYS, source: 'other' }),
  '체계의 날짜': (c) => (c.up = { ...SYS, date: '2021-01-02' }),
  '체계 이름의 대소문자': (c) => (c.up = { ...SYS, n: 'UNICLASS 2015' }),
  '체계 이름 없음': (c) => (c.up = { ...SYS, n: '' }),
  '상위 항목': (c, old) => (c.up = old ? { ...SYS } : { code: 'Pr', n: 'Products', up: { ...SYS } }),
  '상위 항목의 상위': (c, old) => (c.up = old ? { ...SYS, edition: '3' } : { code: 'Pr', n: 'Products', up: { ...SYS, edition: '2' } }),
};
const SHEETS: Record<string, (s: Sheet) => void> = {
  '도면층 설명': (s) => (s.text = '구조'),
  식별자: (s) => (s.ident = 'S-1'),
  보임: (s) => (s.shown = ['T', 'F', 'F']),
  끔: (s) => (s.shown = ['F', 'F', 'F']),
  얼림: (s) => (s.shown = ['T', 'T', 'F']),
  '선 색': (s) => ([s.shown, s.rgb] = [['T', 'F', 'F'], [1, 0, 0]]),
  '다른 선 색': (s) => ([s.shown, s.rgb] = [['T', 'F', 'F'], [1, 0, 0.5]]),
  '도면층 이름의 대소문자': (s) => (s.n = s.n.toLowerCase()),
  '도면층 이름 없음': (s) => (s.n = ''),
};

/** 세 파일의 표. 작은 이름 못에서 뽑아 같은 것과 하나만 다른 것이 자주 만난다. up은 무엇을 몇 번 지었는지 센다 */
export function dealSame(r: () => number, up: (key: string) => void): SameSpec[] {
  const pick = <T>(list: readonly T[]): T => list[Math.floor(r() * list.length)]!;
  const schema = pick(['IFC2X3', 'IFC4', 'IFC4X3_ADD2'] as const);
  const old = schema === 'IFC2X3';
  const tweak = <T>(x: T, all: Record<string, (x: T, old: boolean) => unknown>, odds: number): T => {
    if (r() < odds) {
      const key = pick(Object.keys(all));
      all[key]!(x, old);
      up(key);
    }
    return x;
  };
  const ref = (): Ref => tweak<Ref>({ code: pick(['Pr_20', 'Pr_25']), n: 'Structural', at: pick(['', 'https://a.test/x']), up: r() < 0.8 ? { ...SYS } : { ...SYS, n: 'KBIMS', source: undefined! } }, REFS, 0.45);
  const mat = (deep = false): Mat => {
    const m: Mat = { n: pick(['콘크리트', 'Steel']), ...(r() < 0.3 ? { text: '구조용' } : {}) };
    if (r() < 0.6) m.props = [['Pset_MaterialCommon', [['MassDensity', ['density', 2400]]]], ...(r() < 0.4 ? ([['치수', [['두께', ['len', 0.2]], ['등급', ['label', 'C24']], ['비', ['real', 0.1]]]]] as Mat['props'] & object) : [])];
    if (r() < 0.6) m.look = { rgb: [0.5, 0.5, 0.5], n: '회색' };
    if (r() < 0.4) m.cls = [{ code: 'Pr_20', n: 'Structural', at: 'https://a.test/x', up: { ...SYS } }];
    if (!deep && !old && r() < 0.15) {
      m.mix = [mat(true)];
      up('재질 사이의 관계');
    }
    return tweak(m, TWEAKS, 0.45);
  };
  // 한 벌에는 묶음의 종류를 하나나 둘만 두어 같은 것끼리 자주 만나게 한다
  const some = [0, 1].map(() => pick(old ? (['layers', 'layers', 'list'] as const) : (['layers', 'layers', 'profiles', 'bits', 'list'] as const)));
  const pack = (): Pack => {
    const k = pick(some);
    up(`묶음 ${k}`);
    const parts = [0.2, 0.05].slice(0, r() < 0.2 ? 1 : 2).map((thick): Part => ({ m: r() < 0.85 ? { n: thick > 0.1 ? '콘크리트' : 'Steel' } : mat(), ...(k === 'layers' ? { thick, vent: 'F' as const } : k === 'bits' ? { share: 0.5, n: `구성 ${thick}` } : k === 'profiles' ? { rect: [0.3, 0.6] as [number, number] } : {}) }));
    const p: Pack = { k, ...(k === 'list' ? {} : { n: pick(['외벽', '외벽', 'W-1']) }), parts };
    const fit = Object.fromEntries(Object.entries(PART).filter(([key]) => (/두께|통기/.test(key) ? k === 'layers' : key === '비율' ? k === 'bits' : key === '단면' ? k === 'profiles' : k !== 'list' || /차례|수$/.test(key)) && !(old && /켜의 (이름|속성)/.test(key)) && !(k === 'list' && key === '켜의 재질 없음')));
    return tweak(p, fit, 0.35);
  };
  const sheet = (): Sheet => tweak<Sheet>({ n: pick(['A-WALL', 'S-COL']) }, SHEETS, 0.5);
  return [0, 1, 2].map((q): SameSpec => {
    // 한 파일 안에서는 거의 하나를 여럿이 함께 쓰고, 가끔 같은 것을 따로 짓는다
    const pool = <T>(make: () => T, n: number): (() => T) => {
      const list = Array.from({ length: n }, make);
      if (r() < 0.3) {
        list.push(clone(pick(list)));
        up('한 파일 안에 같은 것 둘');
      }
      return () => pick(list);
    };
    const [m, p, c, s] = [pool(mat, 3), pool(pack, 3), pool(ref, 3), pool(sheet, 2)];
    const walls = Array.from({ length: 3 + Math.floor(r() * 3) }, (_, i): Wall => {
      const on = pick(['wall', 'wall', 'usage', 'type'] as const);
      up(`재질을 단 곳 ${on}`);
      return { n: `벽 ${q}-${i}`, m: r() < 0.4 ? m() : r() < 0.93 ? p() : undefined, on, cls: r() < 0.6 ? [...new Set([c(), ...(r() < 0.2 ? [c()] : [])])] : [], sheets: r() < 0.7 ? [[s(), pick(['rep', 'item'] as const)], ...(r() < 0.2 ? ([[sheet(), 'rep']] as [Sheet, 'rep'][]) : [])] : [] };
    });
    const idle = r() < 0.4 ? [pick([mat, ref, pack, () => ({ ...SYS })])()] : [];
    if (idle.length) up('아무도 가리키지 않는 것');
    const lost = r() < 0.2;
    if (lost) up('없는 엔터티가 든 도면층');
    return { schema, unit: pick(['mm', 'mm', 'cm', 'm', 'in', 'ft']), walls, idle, lost };
  });
}
