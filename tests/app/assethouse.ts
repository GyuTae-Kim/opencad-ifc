/** 준공 인수인계 장부(111차)의 시험과 견줌이 쓰는 작은 IFC: 표(mm)에서 방과 벽과 문과 기기와 형식과 속성을 적는다. 답은 부르는 쪽이 그 표에서 따로 셈한다 */
import { CutTool, type P2 } from './areaifc';
import { type DeedRow, type JobRow, writeUpkeep } from './upkeepifc';

/** 속성의 값: STEP의 글(IFCLABEL('A')), 달력의 날(IFC2X3), 범위(설정값 · 하한 · 상한), 문서를 가리키는 값 */
export type Said = string | { cal: readonly [number, number, number] } | { set?: string; low?: string; up?: string } | { doc: string };
export type Sets = Readonly<Record<string, Readonly<Record<string, Said>>>>;
/** 위에서 본 네모(x, y, 너비, 깊이)와 밑의 높이와 높이 */
export type Block = readonly [x: number, y: number, w: number, d: number, z: number, h: number];
export interface AssetItem {
  cls: string;
  storey: number;
  /** 없으면 형상이 없다 */
  box?: Block;
  name: string;
  tag?: string;
  pre?: string;
  type?: string;
  objectType?: string;
  sets?: Sets;
  /** 담긴 방, 방의 경계로 적힌 방들 */
  held?: string;
  bound?: readonly string[];
  systems?: readonly string[];
  /** 저를 품은 것의 이름 */
  within?: string;
  docs?: readonly (readonly [name: string, url: string])[];
  /** 눕힌 창(천창 — 112차): 상자의 가운데 40 mm */
  lie?: true;
}
export interface AssetRoomRow {
  key: string;
  storey: number;
  no: string;
  name: string;
  ring: readonly P2[];
  h: number;
  covers?: Readonly<Record<string, string>>;
}
export interface AssetHouse {
  storeys: readonly { name: string; z: number }[];
  rooms: readonly AssetRoomRow[];
  items: readonly AssetItem[];
  /** 벽과 바닥판과 지붕. 문과 창은 벽에 뚫고 끼운다: door는 items의 이름 */
  walls?: readonly { storey: number; box: Block; cls?: string; fits?: readonly string[] }[];
  types?: Readonly<Record<string, { cls: string; name: string; guid?: string; pre?: string; sets?: Sets; docs?: AssetItem['docs'] }>>;
  zones?: readonly { name: string; rooms: readonly string[] }[];
  /** 유지 보수의 일과 자산(112차) */
  jobs?: readonly JobRow[];
  deeds?: readonly DeedRow[];
}
export interface AssetOpts {
  unit?: 'mm' | 'm' | 'ft';
  turn?: number;
  at?: readonly [number, number, number];
  old?: boolean;
  /** 요소의 GlobalId를 모두 이만큼 민다(다른 프로그램이 다시 내보낸 판). 프로젝트의 것은 그대로다 */
  fresh?: number;
  /** 대지에 적을 위도와 경도(도 · 분 · 초 · 백만분의 초)와, 진북의 방향(112차) */
  spot?: { lat?: readonly number[]; lon?: readonly number[] };
  north?: readonly [number, number];
}
const ring = ([x, y, w, d]: Block): P2[] => [[x, y], [x + w, y], [x + w, y + d], [x, y + d]];

export function assetIfc({ storeys, rooms, items, walls = [], types = {}, zones = [], jobs = [], deeds = [] }: AssetHouse, { unit = 'mm', turn = 0, at = [0, 0, 0], old = false, fresh = 0, spot, north }: AssetOpts = {}): string {
  const t = new CutTool({ mm: 1, m: 1e-3, ft: 1 / 304.8 }[unit]);
  const { add, id, text, local, place, L } = t;
  const none = (n: number): string => ',$'.repeat(n);
  const metre = add('IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.)');
  const length = unit === 'm' ? metre : unit === 'mm' ? add('IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.)') : add(`IFCCONVERSIONBASEDUNIT(${add('IFCDIMENSIONALEXPONENTS(1,0,0,0,0,0,0)')},.LENGTHUNIT.,'ft',${add(`IFCMEASUREWITHUNIT(IFCLENGTHMEASURE(0.3048),${metre})`)})`);
  t.ctx = add(`IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-5,${place([0, 0, 0])},${north ? add(`IFCDIRECTION((${north.map((v) => v.toFixed(9)).join()}))`) : '$'})`);
  const project = add(`IFCPROJECT(${id()},$,'P',$,$,$,$,(${t.ctx}),${add(`IFCUNITASSIGNMENT((${length},${add('IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.)')},${add('IFCSIUNIT(*,.PLANEANGLEUNIT.,$,.RADIAN.)')},${add('IFCSIUNIT(*,.TIMEUNIT.,$,.SECOND.)')}${deeds.length ? `,${add(old ? 'IFCMONETARYUNIT(.EUR.)' : "IFCMONETARYUNIT('KRW')")}` : ''}))`)})`);
  for (let k = 0; k < fresh; k++) id();
  const a = (turn * Math.PI) / 180;
  const home = local('$', place(at, [Math.cos(a), Math.sin(a), 0]));
  const hall = add(`IFCBUILDING(${id()},$,'A',$,$,${home},$,$,.ELEMENT.,$,$,$)`);
  if (spot) {
    const angle = (l: readonly number[] | undefined): string => (l ? `(${l.join()})` : '$');
    const land = add(`IFCSITE(${id()},$,'S',$,$,$,$,$,.ELEMENT.,${angle(spot.lat)},${angle(spot.lon)},$,$,$)`);
    add(`IFCRELAGGREGATES(${id()},$,$,$,${project},(${land}))`);
    add(`IFCRELAGGREGATES(${id()},$,$,$,${land},(${hall}))`);
  } else add(`IFCRELAGGREGATES(${id()},$,$,$,${project},(${hall}))`);
  const floors = storeys.map((s) => ((p) => ({ p, own: add(`IFCBUILDINGSTOREY(${id()},$,${text(s.name)},$,$,${p},$,$,.ELEMENT.,${L(s.z)})`), kids: [] as string[], rooms: [] as string[] }))(local(home, place([0, 0, s.z]))));
  add(`IFCRELAGGREGATES(${id()},$,$,$,${hall},(${floors.map((f) => f.own)}))`);

  const paper = (name: string, url: string): string => add(`IFCDOCUMENTREFERENCE(${text(url)},$,${text(name)}${old ? '' : none(2)})`);
  const value = (name: string, v: Said): string => {
    if (typeof v === 'string') return add(`IFCPROPERTYSINGLEVALUE(${text(name)},$,${v},$)`);
    if ('cal' in v) return add(`IFCPROPERTYREFERENCEVALUE(${text(name)},$,$,${add(`IFCCALENDARDATE(${v.cal[2]},${v.cal[1]},${v.cal[0]})`)})`);
    if ('doc' in v) return add(`IFCPROPERTYREFERENCEVALUE(${text(name)},$,$,${paper(name, v.doc)})`);
    return add(`IFCPROPERTYBOUNDEDVALUE(${text(name)},$,${v.up ?? '$'},${v.low ?? '$'},$${old ? '' : `,${v.set ?? '$'}`})`);
  };
  const setsOf = (sets: Sets = {}): string[] => Object.entries(sets).map(([name, props]) => add(`IFCPROPERTYSET(${id()},$,${text(name)},$,(${Object.entries(props).map(([k, v]) => value(k, v))}))`));
  const known = new Map(Object.entries(types).map(([key, x]) => {
    const list = setsOf(x.sets);
    const tail = /^(DOOR|WINDOW)(TYPE|STYLE)$/.test(x.cls) ? (old ? ',.SINGLE_SWING_LEFT.,.NOTDEFINED.,.F.,.F.' : ',$,.DOOR.,.SINGLE_SWING_LEFT.,$,$') : `,$,.${x.pre ?? 'NOTDEFINED'}.`;
    const own = add(`IFC${x.cls}(${x.guid ? `'${x.guid}'` : id()},$,${text(x.name)},$,$,${list.length ? `(${list})` : '$'},$,$${tail})`);
    for (const [n, url] of x.docs ?? []) add(`IFCRELASSOCIATESDOCUMENT(${id()},$,$,$,(${own}),${paper(n, url)})`);
    return [key, { own, kids: [] as string[] }];
  }));
  const spaces = new Map(rooms.map((r) => {
    const f = floors[r.storey]!;
    const own = add(`IFCSPACE(${id()},$,${text(r.no)},$,$,${local(f.p, place([0, 0, 0]))},${t.shape(t.prism([r.ring], 0, r.h))},${text(r.name)},.ELEMENT.,${old ? '.INTERNAL.' : '$'},$)`);
    f.rooms.push(own);
    for (const s of setsOf(r.covers && { Pset_SpaceCoveringRequirements: Object.fromEntries(Object.entries(r.covers).map(([k, v]) => [k, `IFCLABEL(${text(v)})`])) })) add(`IFCRELDEFINESBYPROPERTIES(${id()},$,$,$,(${own}),${s})`);
    return [r.key, { own, kids: [] as string[] }];
  }));
  const fits = new Set(walls.flatMap((w) => w.fits ?? []));
  const made = new Map<string, string>();
  const groups = new Map<string, string[]>();
  const parts = new Map<string, string[]>();
  const put = (it: AssetItem, holder?: string): string => {
    const f = floors[it.storey]!;
    const [w, d, h] = it.box ? [it.box[2], it.box[3], it.box[5]] : [0, 0, 0];
    const leaf = it.cls === 'DOOR' || it.cls === 'WINDOW';
    const pre = it.pre ? `.${it.pre}.` : '$';
    // 문짝은 벽의 가운데 40 mm
    const flat = it.box && it.lie ? ([...it.box.slice(0, 4), it.box[4] + h / 2 - 20, 40] as unknown as Block) : it.box && leaf ? (w >= d ? ([it.box[0], it.box[1] + d / 2 - 20, w, 40, it.box[4], h] as Block) : ([it.box[0] + w / 2 - 20, it.box[1], 40, d, it.box[4], h] as Block)) : it.box;
    const own = add(`IFC${it.cls}(${id()},$,${text(it.name)},$,${it.objectType ? text(it.objectType) : '$'},${local(holder ?? f.p, place([0, 0, 0]))},${flat ? t.shape(t.prism([ring(flat)], flat[4], flat[5])) : '$'},${it.tag ? text(it.tag) : '$'}${leaf ? `,${L(h)},${L(Math.max(w, d))}${old ? '' : ',$,$,$'}` : old ? '' : `,${pre}`})`);
    made.set(it.name, own);
    if (it.within) (parts.get(it.within) ?? parts.set(it.within, []).get(it.within)!).push(own);
    else if (it.held) spaces.get(it.held)!.kids.push(own);
    else f.kids.push(own);
    if (it.type) known.get(it.type)!.kids.push(own);
    for (const s of setsOf(it.sets)) add(`IFCRELDEFINESBYPROPERTIES(${id()},$,$,$,(${own}),${s})`);
    for (const r of it.bound ?? []) add(`IFCRELSPACEBOUNDARY(${id()},$,$,$,${spaces.get(r)!.own},${own},$,.PHYSICAL.,.INTERNAL.)`);
    for (const s of it.systems ?? []) (groups.get(s) ?? groups.set(s, []).get(s)!).push(own);
    for (const [n, url] of it.docs ?? []) add(`IFCRELASSOCIATESDOCUMENT(${id()},$,$,$,(${own}),${paper(n, url)})`);
    return own;
  };
  for (const w of walls) {
    const f = floors[w.storey]!;
    const own = add(`IFC${w.cls ?? 'WALL'}(${id()},$,$,$,$,${local(f.p, place([0, 0, 0]))},${t.shape(t.prism([ring(w.box)], w.box[4], w.box[5]))},$${old && !w.cls ? '' : ',$'})`);
    f.kids.push(own);
    for (const name of w.fits ?? []) {
      const it = items.find((x) => x.name === name)!;
      const b = it.box!;
      const hole = add(`IFCOPENINGELEMENT(${id()},$,$,$,$,${local(f.p, place([0, 0, 0]))},${t.shape(t.prism([ring(b)], b[4], b[5]))},$${old ? '' : ',.OPENING.'})`);
      add(`IFCRELVOIDSELEMENT(${id()},$,$,$,${own},${hole})`);
      add(`IFCRELFILLSELEMENT(${id()},$,$,$,${hole},${put(it)})`);
    }
  }
  for (const it of items) if (!fits.has(it.name)) put(it);
  for (const [whole, kids] of parts) add(`IFCRELAGGREGATES(${id()},$,$,$,${made.get(whole)},(${kids}))`);
  for (const { own, kids } of known.values()) if (kids.length) add(`IFCRELDEFINESBYTYPE(${id()},$,$,$,(${kids}),${own})`);
  for (const [name, kids] of groups) add(`IFCRELASSIGNSTOGROUP(${id()},$,$,$,(${kids}),$,${add(`IFCSYSTEM(${id()},$,${text(name)},$,$)`)})`);
  writeUpkeep(t, jobs, deeds, (n) => made.get(n) ?? known.get(n)?.own, old);
  for (const z of zones) add(`IFCRELASSIGNSTOGROUP(${id()},$,$,$,(${z.rooms.map((r) => spaces.get(r)!.own)}),$,${add(`IFCZONE(${id()},$,${text(z.name)},$,$${old ? '' : ',$'})`)})`);
  for (const { own, kids } of spaces.values()) if (kids.length) add(`IFCRELCONTAINEDINSPATIALSTRUCTURE(${id()},$,$,$,(${kids}),${own})`);
  for (const f of floors) {
    if (f.kids.length) add(`IFCRELCONTAINEDINSPATIALSTRUCTURE(${id()},$,$,$,(${f.kids}),${f.own})`);
    if (f.rooms.length) add(`IFCRELAGGREGATES(${id()},$,$,$,${f.own},(${f.rooms}))`);
  }
  return old ? t.file().replace("FILE_SCHEMA(('IFC4'))", "FILE_SCHEMA(('IFC2X3'))") : t.file();
}
