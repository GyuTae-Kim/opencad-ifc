/** 층의 넓이(91차)의 시험이 쓰는 작은 IFC: 위에서 본 고리를 세운 기둥꼴(mm)들로 층을 짓는다. 답은 시험이 그 표에서 따로 셈한다 */
import { CutTool, type P2 } from './areaifc';

export type { P2 };
export interface Block {
  storey: number;
  /** 없으면 WALL */
  cls?: string;
  ring: readonly P2[];
  voids?: readonly (readonly P2[])[];
  /** 층의 바닥에서 밑까지와 높이. 없으면 벽(0 · 2800) */
  z?: number;
  h?: number;
  /** 개구부 요소들: 고리 · 밑 · 높이 */
  cuts?: readonly (readonly [ring: readonly P2[], z: number, h: number])[];
  name?: string;
  /** 방의 이름 */
  long?: string;
  pt?: string;
}
export interface Site {
  storeys: readonly { name: string; z: number; house?: number; said?: Readonly<Record<string, number>> }[];
  houses?: readonly string[];
  blocks: readonly Block[];
}
export interface SiteOpts {
  unit?: 'mm' | 'm' | 'ft';
  turn?: number;
  at?: readonly [number, number, number];
}
export const box = (x: number, y: number, w: number, d: number): P2[] => [[x, y], [x + w, y], [x + w, y + d], [x, y + d]];

export function siteIfc({ storeys, houses = ['A'], blocks }: Site, { unit = 'mm', turn = 0, at = [0, 0, 0] }: SiteOpts = {}): string {
  const t = new CutTool({ mm: 1, m: 1e-3, ft: 1 / 304.8 }[unit]);
  const { add, id, text, local, place, L, R } = t;
  const metre = add('IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.)');
  const length = unit === 'm' ? metre : unit === 'mm' ? add('IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.)') : add(`IFCCONVERSIONBASEDUNIT(${add('IFCDIMENSIONALEXPONENTS(1,0,0,0,0,0,0)')},.LENGTHUNIT.,'ft',${add(`IFCMEASUREWITHUNIT(IFCLENGTHMEASURE(0.3048),${metre})`)})`);
  t.ctx = add(`IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-5,${place([0, 0, 0])},$)`);
  const project = add(`IFCPROJECT(${id()},$,'P',$,$,$,$,(${t.ctx}),${add(`IFCUNITASSIGNMENT((${length},${add('IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.)')},${add('IFCSIUNIT(*,.PLANEANGLEUNIT.,$,.RADIAN.)')}))`)})`);
  const a = (turn * Math.PI) / 180;
  const home = local('$', place(at, [Math.cos(a), Math.sin(a), 0]));
  const halls = houses.map((name) => add(`IFCBUILDING(${id()},$,${text(name)},$,$,${local(home, place([0, 0, 0]))},$,$,.ELEMENT.,$,$,$)`));
  add(`IFCRELAGGREGATES(${id()},$,$,$,${project},(${halls}))`);
  const floors = storeys.map((s) => ((p) => ({ p, own: add(`IFCBUILDINGSTOREY(${id()},$,${text(s.name)},$,$,${p},$,$,.ELEMENT.,${L(s.z)})`), kids: [] as string[], rooms: [] as string[] }))(local(home, place([0, 0, s.z]))));
  halls.forEach((h, i) => ((own) => own.length && add(`IFCRELAGGREGATES(${id()},$,$,$,${h},(${own}))`))(floors.filter((_, j) => (storeys[j]!.house ?? 0) === i).map((f) => f.own)));
  storeys.forEach(({ said }, i) => said && add(`IFCRELDEFINESBYPROPERTIES(${id()},$,$,$,(${floors[i]!.own}),${add(`IFCELEMENTQUANTITY(${id()},$,'Qto_BuildingStoreyBaseQuantities',$,$,(${Object.entries(said).map(([q, v]) => add(/Area/.test(q) ? `IFCQUANTITYAREA('${q}',$,$,${R(v)},$)` : `IFCQUANTITYLENGTH('${q}',$,$,${L(v)},$)`))}))`)})`));
  for (const b of blocks) {
    const f = floors[b.storey]!;
    const cls = b.cls ?? 'WALL';
    const [z, h] = [b.z ?? 0, b.h ?? 2800];
    const p = local(f.p, place([0, 0, 0]));
    const tail = cls === 'SPACE' ? `${text(b.long ?? '')},.ELEMENT.,${b.pt ? `.${b.pt}.` : '$'},$` : cls === 'DOOR' || cls === 'WINDOW' ? '$,$,$,$,$,$' : `$,${b.pt ? `.${b.pt}.` : '$'}`;
    const own = add(`IFC${cls}(${id()},$,${text(b.name ?? '')},$,$,${p},${t.shape(t.prism([b.ring, ...(b.voids ?? [])], z, h))},${tail})`);
    (cls === 'SPACE' ? f.rooms : f.kids).push(own);
    for (const [ring, z0, high] of b.cuts ?? []) add(`IFCRELVOIDSELEMENT(${id()},$,$,$,${own},${add(`IFCOPENINGELEMENT(${id()},$,$,$,$,${local(p, place([0, 0, 0]))},${t.shape(t.prism([ring], z0, high))},$,.OPENING.)`)})`);
  }
  for (const f of floors) {
    if (f.kids.length) add(`IFCRELCONTAINEDINSPATIALSTRUCTURE(${id()},$,$,$,(${f.kids}),${f.own})`);
    if (f.rooms.length) add(`IFCRELAGGREGATES(${id()},$,$,$,${f.own},(${f.rooms}))`);
  }
  return t.file();
}
