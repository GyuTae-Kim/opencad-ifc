/** 비워 둘 자리(121차)의 시험이 쓰는 작은 IFC: 표(mm)에서 상자로 된 요소를 저마다의 배치(자리와 돌린 각)로 적는다. 형식으로 되풀이하거나 거울로 놓을 수 있다. 답은 시험이 그 표에서 따로 셈한다 */
import { CutTool, type P2 } from './areaifc';

/** 배치의 좌표(mm)로 적은 상자 [x0, y0, z0, x1, y1, z1] */
export type LocalBox = readonly [number, number, number, number, number, number];
export interface RoomThing {
  /** IfcXxx의 Xxx(대문자) */
  cls: string;
  name?: string;
  /** 배치의 자리와 돌린 각(도) */
  at: readonly [number, number, number];
  turn?: number;
  boxes: readonly LocalBox[];
  /** 형식의 이름: 같은 이름이면 형상과 타입을 나눠 쓴다(IfcMappedItem) */
  type?: string;
  /** 형식의 x를 뒤집어 놓는다 */
  mirror?: true;
  pre?: string;
  /** 상자 대신 그 앞면 한 장(닫히지 않은 그물) */
  sheet?: true;
  /** 형상을 적지 않는다 */
  bare?: true;
  /** 부품: 제 형상은 적지 않고 상자마다 부품 하나로 */
  parts?: true;
  /** 비워 둘 입체(122차 — 표현 이름 Clearance). how가 type이면 형식에만, virtual이면 저는 빈 자리만 적은 가상 요소(IfcVirtualElement) */
  clear?: readonly LocalBox[];
  how?: 'type' | 'virtual';
  /** 둘째 파일에 적는다 */
  second?: true;
  /** 벽에 낸 문: 벽의 배치에서 x의 자리와 폭과 높이, 여는 방식. flip이면 문의 배치를 뒤로 돌린다(벽의 -y로 열린다) */
  door?: { x: number; w: number; h: number; op: string; name?: string; flip?: true };
}
export interface RoomOpts {
  unit?: 'mm' | 'm' | 'ft';
  turn?: number;
  at?: readonly [number, number, number];
  floor?: number;
}
/** list 가운데 second가 which인 것의 파일 */
export function roomIfc(list: readonly RoomThing[], { unit = 'mm', turn = 0, at = [0, 0, 0], floor = 0 }: RoomOpts = {}, which = false): string {
  const t = new CutTool({ mm: 1, m: 1e-3, ft: 1 / 304.8 }[unit]);
  const { add, id, text, local, place, L, way, point } = t;
  const foot = (): string => add(`IFCCONVERSIONBASEDUNIT(${add('IFCDIMENSIONALEXPONENTS(1,0,0,0,0,0,0)')},.LENGTHUNIT.,'FOOT',${add(`IFCMEASUREWITHUNIT(IFCLENGTHMEASURE(0.3048),${add('IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.)')})`)})`);
  const u = unit === 'ft' ? foot() : add(`IFCSIUNIT(*,.LENGTHUNIT.,${unit === 'mm' ? '.MILLI.' : '$'},.METRE.)`);
  const units = add(`IFCUNITASSIGNMENT((${u},${add('IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.)')},${add('IFCSIUNIT(*,.VOLUMEUNIT.,$,.CUBIC_METRE.)')},${add('IFCSIUNIT(*,.PLANEANGLEUNIT.,$,.RADIAN.)')}))`);
  t.ctx = add(`IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-5,${place([0, 0, 0])},$)`);
  const spin = (d: number): [number, number, number] => [Math.cos((d * Math.PI) / 180), Math.sin((d * Math.PI) / 180), 0];
  const project = add(`IFCPROJECT(${id()},$,'P',$,$,$,$,(${t.ctx}),${units})`);
  const site = add(`IFCSITE(${id()},$,'S',$,$,${local('$', place(at, spin(turn)))},$,$,.ELEMENT.,$,$,$,$,$)`);
  const base = local(local('$', place(at, spin(turn))), place([0, 0, floor]));
  const house = add(`IFCBUILDING(${id()},$,'B',$,$,${local('$', place([0, 0, 0]))},$,$,.ELEMENT.,$,$,$)`);
  const storey = add(`IFCBUILDINGSTOREY(${id()},$,'1층',$,$,${base},$,$,.ELEMENT.,${L(floor)})`);
  add(`IFCRELAGGREGATES(${id()},$,$,$,${project},(${site}))`);
  add(`IFCRELAGGREGATES(${id()},$,$,$,${site},(${house}))`);
  add(`IFCRELAGGREGATES(${id()},$,$,$,${house},(${storey}))`);
  const kids: string[] = [];
  const sheetOf = ([x0, y0, z0, x1, , z1]: LocalBox): string => {
    const loop = add(`IFCPOLYLOOP((${[[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]].map(point)}))`);
    return add(`IFCSHELLBASEDSURFACEMODEL((${add(`IFCOPENSHELL((${add(`IFCFACE((${add(`IFCFACEOUTERBOUND(${loop},.T.)`)}))`)}))`)}))`);
  };
  const solid = ([x0, y0, z0, x1, y1, z1]: LocalBox): string => t.prism([[[x0, y0], [x1, y0], [x1, y1], [x0, y1]] as P2[]], z0, z1 - z0);
  const rep = (items: readonly string[], kind = 'SweptSolid', what = 'Body'): string => add(`IFCSHAPEREPRESENTATION(${t.ctx},'${what}','${kind}',(${items}))`);
  const shaped = (...r: string[]): string => add(`IFCPRODUCTDEFINITIONSHAPE($,$,(${r}))`);
  const room = (b: RoomThing): string[] => (b.clear && !b.how ? [rep(b.clear.map(solid), 'SweptSolid', 'Clearance')] : []);
  const extra = new Map<string, string>();
  const maps = new Map<string, { map: string; of: string[]; cls: string }>();
  for (const b of list) {
    if (!!b.second !== which) continue;
    const p = local(base, place(b.at, spin(b.turn ?? 0)));
    const tail = b.cls === 'ELEMENTASSEMBLY' ? ',$,$,$' : b.cls === 'DISTRIBUTIONELEMENT' ? ',$' : b.how === 'virtual' ? ',$,.CLEARANCE.' : `,$,${b.pre ? `.${b.pre}.` : '$'}`;
    const make = (cls: string, name: string, shape: string, end = tail): string => add(`IFC${cls}(${id()},$,${text(name)},$,$,${p},${shape}${end})`);
    let shape = '$';
    if (b.type && !b.bare) {
      const known = maps.get(b.type) ?? { map: add(`IFCREPRESENTATIONMAP(${place([0, 0, 0])},${rep(b.boxes.map(solid))})`), of: [], cls: b.cls };
      maps.set(b.type, known);
      const to = add(`IFCCARTESIANTRANSFORMATIONOPERATOR3D(${way([b.mirror ? -1 : 1, 0, 0])},${way([0, 1, 0])},${point([0, 0, 0])},1.,${way([0, 0, 1])})`);
      shape = shaped(rep([add(`IFCMAPPEDITEM(${known.map},${to})`)], 'MappedRepresentation'), ...room(b));
      if (b.clear && b.how === 'type') extra.set(b.type, add(`IFCREPRESENTATIONMAP(${place([0, 0, 0])},${rep(b.clear.map(solid), 'SweptSolid', 'Clearance')})`));
    } else if (b.how === 'virtual') shape = shaped(rep(b.clear!.map(solid)));
    else if (!b.bare && !b.parts) shape = shaped(b.sheet ? rep(b.boxes.map(sheetOf), 'SurfaceModel') : rep(b.boxes.map(solid)), ...room(b));
    const own = make(b.cls, b.name ?? '', shape);
    kids.push(own);
    if (b.type) maps.get(b.type)?.of.push(own);
    if (b.parts) add(`IFCRELAGGREGATES(${id()},$,$,$,${own},(${b.boxes.map((x) => make('BUILDINGELEMENTPROXY', '부품', shaped(rep([solid(x)])), ',$,$'))}))`);
    if (b.door) {
      const { x, w, h, op, name = '문', flip } = b.door;
      const [, y0, , , y1] = b.boxes[0]!;
      const hole = add(`IFCOPENINGELEMENT(${id()},$,$,$,$,${local(p, place([0, 0, 0]))},${shaped(rep([solid([x, y0 - 50, 0, x + w, y1 + 50, h])]))},$,.OPENING.)`);
      add(`IFCRELVOIDSELEMENT(${id()},$,$,$,${own},${hole})`);
      const mid = (y0 + y1) / 2;
      const seat = local(p, flip ? place([x + w, mid, 0], [-1, 0, 0]) : place([x, mid, 0]));
      const door = add(`IFCDOOR(${id()},$,${text(name)},$,$,${seat},${shaped(rep([solid([0, -20, 0, w, 20, h])]))},$,${L(h)},${L(w)},.DOOR.,.${op}.,$)`);
      add(`IFCRELFILLSELEMENT(${id()},$,$,$,${hole},${door})`);
      kids.push(door);
    }
  }
  for (const [name, { map, of, cls }] of maps) add(`IFCRELDEFINESBYTYPE(${id()},$,$,$,(${of}),${add(`IFC${cls}TYPE(${id()},$,${text(name)},$,$,$,(${[map, ...(extra.has(name) ? [extra.get(name)!] : [])]}),$,$,.NOTDEFINED.${cls === 'FURNITURE' ? ',$' : ''})`)})`);
  add(`IFCRELCONTAINEDINSPATIALSTRUCTURE(${id()},$,$,$,(${kids}),${storey})`);
  return t.file();
}
/** 배치의 상자를 방의 좌표(mm)로: 가운데와 두 축과 반폭과 높이 */
export function seated({ at: [x, y, z], turn = 0, mirror }: Pick<RoomThing, 'at' | 'turn' | 'mirror'>, [x0, y0, z0, x1, y1, z1]: LocalBox): { c: P2; u: P2; v: P2; w: number; d: number; lo: number; hi: number } {
  const [c, s] = [Math.cos((turn * Math.PI) / 180), Math.sin((turn * Math.PI) / 180)];
  const [mx, my] = [((x0 + x1) / 2) * (mirror ? -1 : 1), (y0 + y1) / 2];
  return { c: [x + c * mx - s * my, y + s * mx + c * my], u: [c, s], v: [0 - s, c], w: (x1 - x0) / 2, d: (y1 - y0) / 2, lo: z + z0, hi: z + z1 };
}
