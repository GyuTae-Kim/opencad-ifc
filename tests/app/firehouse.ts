/** 방화구획도(106차)의 시험이 쓰는 작은 IFC: 표(mm)에서 방 · 벽 · 바닥판 · 문과 창 · 빈 개구부 · 관과 댐퍼를 적고 등급을 요소나 형식에 단다. 답은 시험이 그 표에서 따로 셈한다 */
import { CutTool, type P2 } from './areaifc';

export interface FireThing {
  cls: string;
  storey: number;
  ring?: readonly P2[];
  voids?: readonly (readonly P2[])[];
  /** 켜마다의 고리: 형상은 부품(IfcBuildingElementPart)에만 있다 */
  parts?: readonly (readonly P2[])[];
  z?: number;
  h?: number;
  name?: string;
  /** 요소에 적은 등급과 형식에 적은 등급, 방화구획으로 쓰는 것인지 */
  rate?: string;
  typed?: string;
  line?: boolean;
  pt?: string;
  holes?: readonly { cls: 'WINDOW' | 'DOOR' | 'NONE'; ring: readonly P2[]; z: number; h: number; name?: string; rate?: string; typed?: string; guard?: boolean }[];
}
export interface FireOpts {
  unit?: 'mm' | 'm' | 'ft';
  turn?: number;
  at?: readonly [number, number, number];
}
export const box = (x: number, y: number, w: number, d: number): P2[] => [[x, y], [x + w, y], [x + w, y + d], [x, y + d]];

export function fireIfc(storeys: readonly { name: string; z: number }[], things: readonly FireThing[], { unit = 'mm', turn = 0, at = [0, 0, 0] }: FireOpts = {}): string {
  const t = new CutTool({ mm: 1, m: 1e-3, ft: 1 / 304.8 }[unit]);
  const { add, id, text, local, place, L } = t;
  const metre = add('IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.)');
  const length = unit === 'm' ? metre : unit === 'mm' ? add('IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.)') : add(`IFCCONVERSIONBASEDUNIT(${add('IFCDIMENSIONALEXPONENTS(1,0,0,0,0,0,0)')},.LENGTHUNIT.,'ft',${add(`IFCMEASUREWITHUNIT(IFCLENGTHMEASURE(0.3048),${metre})`)})`);
  t.ctx = add(`IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-5,${place([0, 0, 0])},$)`);
  const project = add(`IFCPROJECT(${id()},$,'P',$,$,$,$,(${t.ctx}),${add(`IFCUNITASSIGNMENT((${length},${add('IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.)')},${add('IFCSIUNIT(*,.PLANEANGLEUNIT.,$,.RADIAN.)')}))`)})`);
  const a = (turn * Math.PI) / 180;
  const home = local('$', place(at, [Math.cos(a), Math.sin(a), 0]));
  const hall = add(`IFCBUILDING(${id()},$,'A',$,$,${home},$,$,.ELEMENT.,$,$,$)`);
  add(`IFCRELAGGREGATES(${id()},$,$,$,${project},(${hall}))`);
  const floors = storeys.map((s) => ((p) => ({ p, own: add(`IFCBUILDINGSTOREY(${id()},$,${text(s.name)},$,$,${p},$,$,.ELEMENT.,${L(s.z)})`), kids: [] as string[], rooms: [] as string[] }))(local(home, place([0, 0, s.z]))));
  add(`IFCRELAGGREGATES(${id()},$,$,$,${hall},(${floors.map((f) => f.own)}))`);
  const set = (cls: string, list: readonly string[]): string => add(`IFCPROPERTYSET(${id()},$,'Pset_${{ WALL: 'Wall', SLAB: 'Slab', DOOR: 'Door', WINDOW: 'Window', OPENINGELEMENT: 'OpeningElement' }[cls] ?? 'Element'}Common',$,(${list}))`);
  const rating = (s: string): string => add(`IFCPROPERTYSINGLEVALUE('FireRating',$,IFCLABEL(${text(s)}),$)`);
  const flag = (name: string, v: boolean): string => add(`IFCPROPERTYSINGLEVALUE('${name}',$,IFCBOOLEAN(${v ? '.T.' : '.F.'}),$)`);
  const types = new Map<string, string>();
  const said = (own: string, cls: string, { rate, typed, line, guard }: { rate?: string | undefined; typed?: string | undefined; line?: boolean | undefined; guard?: boolean | undefined }): void => {
    const list = [...(rate === undefined ? [] : [rating(rate)]), ...(line === undefined ? [] : [flag('Compartmentation', line)]), ...(guard === undefined ? [] : [flag('ProtectedOpening', guard)])];
    if (list.length) add(`IFCRELDEFINESBYPROPERTIES(${id()},$,$,$,(${own}),${set(cls, list)})`);
    if (typed === undefined) return;
    const key = `${cls} ${typed}`;
    if (!types.has(key)) types.set(key, add(`IFC${cls}TYPE(${id()},$,${text(key)},$,$,(${set(cls, [rating(typed)])}),$,$,$,${cls === 'DOOR' ? '.DOOR.,.SINGLE_SWING_LEFT.,$,$' : cls === 'WINDOW' ? '.WINDOW.,.SINGLE_PANEL.,$,$' : cls === 'WALL' ? '.STANDARD.' : '.FLOOR.'})`));
    add(`IFCRELDEFINESBYTYPE(${id()},$,$,$,(${own}),${types.get(key)})`);
  };
  for (const b of things) {
    const f = floors[b.storey]!;
    const p = local(f.p, place([0, 0, 0]));
    const body = (ring: readonly P2[], voids: readonly (readonly P2[])[] = []): string => t.shape(t.prism([ring, ...voids], b.z ?? 0, b.h ?? 2800));
    const tail = b.cls === 'SPACE' ? "'',.ELEMENT.,$,$" : `$,${b.pt ? `.${b.pt}.` : '$'}`;
    const own = add(`IFC${b.cls}(${id()},$,${text(b.name ?? '')},$,$,${p},${b.ring ? body(b.ring, b.voids) : '$'},${tail})`);
    (b.cls === 'SPACE' ? f.rooms : f.kids).push(own);
    if (b.parts) add(`IFCRELAGGREGATES(${id()},$,$,$,${own},(${b.parts.map((r) => add(`IFCBUILDINGELEMENTPART(${id()},$,'켜',$,$,${local(p, place([0, 0, 0]))},${body(r)},$,$)`.replace("'켜'", text('켜'))))}))`);
    said(own, b.cls, b);
    for (const w of b.holes ?? []) {
      const at0 = local(p, place([0, 0, 0]));
      const hole = add(`IFCOPENINGELEMENT(${id()},$,$,$,$,${at0},${t.shape(t.prism([w.ring], w.z, w.h))},$,.OPENING.)`);
      add(`IFCRELVOIDSELEMENT(${id()},$,$,$,${own},${hole})`);
      said(hole, 'OPENINGELEMENT', { guard: w.guard });
      if (w.cls === 'NONE') continue;
      const [xs, ys] = [w.ring.map((q) => q[0]), w.ring.map((q) => q[1])];
      const [x0, y0, x1, y1] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
      const across = x1 - x0 >= y1 - y0;
      const mid = across ? (y0 + y1) / 2 : (x0 + x1) / 2;
      const fit = add(`IFC${w.cls}(${id()},$,${text(w.name ?? '')},$,$,${local(at0, place([0, 0, 0]))},${t.shape(t.prism([across ? box(x0, mid - 30, x1 - x0, 60) : box(mid - 30, y0, 60, y1 - y0)], w.z, w.h))},$,${L(w.h)},${L(across ? x1 - x0 : y1 - y0)},$,$,$)`);
      add(`IFCRELFILLSELEMENT(${id()},$,$,$,${hole},${fit})`);
      f.kids.push(fit);
      said(fit, w.cls, w);
    }
  }
  for (const f of floors) {
    if (f.kids.length) add(`IFCRELCONTAINEDINSPATIALSTRUCTURE(${id()},$,$,$,(${f.kids}),${f.own})`);
    if (f.rooms.length) add(`IFCRELAGGREGATES(${id()},$,$,$,${f.own},(${f.rooms}))`);
  }
  return t.file();
}
