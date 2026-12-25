/**
 * 물량 내역서(93차)의 시험이 쓰는 작은 IFC: 축에 나란한 네모 입체들의 표(mm)에서 짓는다. 집 전체를 돌리고 옮기고 단위를 바꿔도 표는 그대로다.
 * 답은 시험이 표의 칸에서 따로 셈한다(truthOf): 모든 입체의 면으로 공간을 칸으로 나누고, 칸마다 든 요소들 가운데 하나에게만 그 부피를 준다. 앱의 셈을 쓰지 않는다
 */
export type V3 = [number, number, number];
export type Block = [x: number, y: number, z: number, dx: number, dy: number, dz: number];
export interface BillItem {
  /** IFC의 클래스에서 Ifc를 뺀 것 */
  cls: string;
  pt?: string;
  storey: number;
  /** 층의 바닥에서 잰 네모들. 둘 넘게면 저마다의 입체다 */
  boxes: Block[];
  /** 개구부의 네모들. fill이면 거기 문이나 창을 끼운다 */
  holes?: { box: Block; fill?: 'DOOR' | 'WINDOW'; type?: string }[];
  type?: string;
  /** 켜: 재질의 이름(없으면 null) · 두께, 쌓는 축(벽은 두께, 판은 z). sense가 없으면 어느 쪽부터인지 적지 않는다. air면 그 켜는 공기층이다 */
  layers?: [name: string | null, thick: number, air?: true][];
  axis?: 0 | 1 | 2;
  sense?: 1 | -1;
  material?: string | string[];
  /** H형강의 단면(높이, 폭, 웨브, 날개). 네모는 그것을 두른 것이고, 가장 긴 쪽이 축이다 */
  steel?: [web: number, flange: number];
  /** 제 형상과 재질 없이 부품(IfcBuildingElementPart)들로 이룬 것: 네모마다의 재질 */
  parts?: string[];
  /** 이 계단(IfcStair)의 부품 */
  stair?: number;
  bare?: boolean;
  said?: Record<string, number>;
}
export interface BillRoom {
  storey: number;
  box: Block;
  number: string;
  covers: Partial<Record<'FloorCovering' | 'WallCovering' | 'CeilingCovering' | 'SkirtingBoard', string>>;
}
export interface BillHouse {
  storeys: { name: string; z: number }[];
  items: BillItem[];
  rooms?: BillRoom[];
  /** 재질의 밀도(kg/m³). old면 IFC2X3처럼 속성에 바로 적는다 */
  density?: Record<string, number>;
}
export interface BillOpts {
  unit?: 'mm' | 'm' | 'ft';
  turn?: number;
  at?: V3;
}
/** H형강을 이룬 네모 셋 */
export function steelBoxes([x, y, z, dx, dy, dz]: Block, [web, flange]: [number, number]): Block[] {
  if (dz > dx && dz > dy) return [[x, y, z, dx, flange, dz], [x, y + dy - flange, z, dx, flange, dz], [x + (dx - web) / 2, y + flange, z, web, dy - 2 * flange, dz]];
  return dx > dy ? [[x, y, z, dx, dy, flange], [x, y, z + dz - flange, dx, dy, flange], [x, y + (dy - web) / 2, z + flange, dx, web, dz - 2 * flange]] : [[x, y, z, dx, dy, flange], [x, y, z + dz - flange, dx, dy, flange], [x + (dx - web) / 2, y, z + flange, web, dy, dz - 2 * flange]];
}

export function billIfc({ storeys, items, rooms = [], density = {} }: BillHouse, { unit = 'mm', turn = 0, at = [0, 0, 0] }: BillOpts = {}): string {
  const lines: string[] = [];
  const add = (t: string): string => `#${lines.push(`#${lines.length + 1}=${t};`)}`;
  const k = { mm: 1, m: 1e-3, ft: 1 / 304.8 }[unit];
  const R = (v: number): string => (Number.isInteger(v) ? `${v}.` : String(v).includes('e') ? v.toFixed(15) : String(v));
  const L = (v: number): string => R(Number((v * k).toPrecision(15)));
  const S = (s: string | null | undefined): string => (s ? `'${s.replace(/[^\x20-\x7e]/g, (c) => `\\X2\\${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}\\X0\\`)}'` : '$');
  let n = 1;
  const id = (): string => `'${String(n++).padStart(22, '0')}'`;
  const pt = (p: readonly number[]): string => add(`IFCCARTESIANPOINT((${p.map(L)}))`);
  const dir = (p: readonly number[]): string => add(`IFCDIRECTION((${p.map(R)}))`);
  const place = (p: readonly number[], z: V3 = [0, 0, 1], x: V3 = [1, 0, 0]): string => add(`IFCAXIS2PLACEMENT3D(${pt(p)},${dir(z)},${dir(x)})`);
  const local = (to: string, axis: string): string => add(`IFCLOCALPLACEMENT(${to},${axis})`);
  const metre = add('IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.)');
  const length = unit === 'm' ? metre : unit === 'mm' ? add('IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.)') : add(`IFCCONVERSIONBASEDUNIT(${add('IFCDIMENSIONALEXPONENTS(1,0,0,0,0,0,0)')},.LENGTHUNIT.,'FOOT',${add(`IFCMEASUREWITHUNIT(IFCLENGTHMEASURE(0.3048),${metre})`)})`);
  const ctx = add(`IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-5,${place([0, 0, 0])},$)`);
  const project = add(`IFCPROJECT(${id()},$,'P',$,$,$,$,(${ctx}),${add(`IFCUNITASSIGNMENT((${length},${add('IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.)')},${add('IFCSIUNIT(*,.VOLUMEUNIT.,$,.CUBIC_METRE.)')},${add('IFCSIUNIT(*,.PLANEANGLEUNIT.,$,.RADIAN.)')}))`)})`);
  const a = (turn * Math.PI) / 180;
  const home = local('$', place(at, [0, 0, 1], [Math.cos(a), Math.sin(a), 0]));
  const building = add(`IFCBUILDING(${id()},$,'A',$,$,${home},$,$,.ELEMENT.,$,$,$)`);
  add(`IFCRELAGGREGATES(${id()},$,$,$,${project},(${building}))`);
  const floors = storeys.map((s) => ((p) => ({ p, id: add(`IFCBUILDINGSTOREY(${id()},$,${S(s.name)},$,$,${p},$,$,.ELEMENT.,${L(s.z)})`), kids: [] as string[], rooms: [] as string[] }))(local(home, place([0, 0, s.z]))));
  add(`IFCRELAGGREGATES(${id()},$,$,$,${building},(${floors.map((f) => f.id)}))`);
  const shape = (solids: string[]): string => add(`IFCPRODUCTDEFINITIONSHAPE($,$,(${add(`IFCSHAPEREPRESENTATION(${ctx},'Body','SweptSolid',(${solids}))`)}))`);
  const flat = (x: number, y: number): string => add(`IFCAXIS2PLACEMENT2D(${pt([x, y])},$)`);
  /** 원점 o에서 본 네모를 z로 민 것 */
  const solid = ([x, y, z, dx, dy, dz]: Block, o: V3): string => add(`IFCEXTRUDEDAREASOLID(${add(`IFCRECTANGLEPROFILEDEF(.AREA.,$,${flat(dx / 2, dy / 2)},${L(dx)},${L(dy)})`)},${place([x - o[0], y - o[1], z - o[2]])},${dir([0, 0, 1])},${L(dz)})`);
  /** 가장 긴 쪽으로 민 H형강 */
  const beam = ([x, y, z, dx, dy, dz]: Block, [web, flange]: [number, number], o: V3): string => {
    const up = dz > dx && dz > dy;
    const [w, h, long] = up ? [dx, dy, dz] : dx > dy ? [dy, dz, dx] : [dx, dz, dy];
    const mid: V3 = up ? [x + dx / 2 - o[0], y + dy / 2 - o[1], z - o[2]] : dx > dy ? [x - o[0], y + dy / 2 - o[1], z + dz / 2 - o[2]] : [x + dx / 2 - o[0], y - o[1], z + dz / 2 - o[2]];
    const axis = up ? place(mid) : dx > dy ? place(mid, [1, 0, 0], [0, 1, 0]) : place(mid, [0, 1, 0], [-1, 0, 0]);
    return add(`IFCEXTRUDEDAREASOLID(${add(`IFCISHAPEPROFILEDEF(.AREA.,$,$,${L(w)},${L(h)},${L(web)},${L(flange)},$,$,$)`)},${axis},${dir([0, 0, 1])},${L(long)})`);
  };
  /** 가장 긴 가로 쪽으로 민 네모(보 · 형재) */
  const bar = (b: Block, o: V3): string => {
    const [x, y, z, dx, dy, dz] = b;
    if (dz >= dx && dz >= dy) return solid(b, o);
    const [w, long] = dx > dy ? [dy, dx] : [dx, dy];
    const axis = dx > dy ? place([x - o[0], y + dy / 2 - o[1], z + dz / 2 - o[2]], [1, 0, 0], [0, 1, 0]) : place([x + dx / 2 - o[0], y - o[1], z + dz / 2 - o[2]], [0, 1, 0], [-1, 0, 0]);
    return add(`IFCEXTRUDEDAREASOLID(${add(`IFCRECTANGLEPROFILEDEF(.AREA.,$,$,${L(w)},${L(dz)})`)},${axis},${dir([0, 0, 1])},${L(long)})`);
  };
  const cache = new Map<string, string>();
  const once = (key: string, make: () => string): string => cache.get(key) ?? (cache.set(key, make()), cache.get(key)!);
  const matter = (name: string): string => once(`m ${name}`, () => add(`IFCMATERIAL(${S(name)},$,$)`));
  const set = (l: NonNullable<BillItem['layers']>): string => once(`l ${JSON.stringify(l)}`, () => add(`IFCMATERIALLAYERSET((${l.map(([m, t, air]) => add(`IFCMATERIALLAYER(${m === null ? '$' : matter(m)},${L(t)},${air ? '.T.' : '$'},$,$,$,$)`))}),$,$)`));
  const steps = new Map<number, string[]>();
  for (const e of items) {
    const f = floors[e.storey]!;
    const o = e.boxes[0]!.slice(0, 3) as V3;
    // 두께의 축이 배치의 y가 되게: x로 얇은 벽은 배치를 90° 돌린다. 네모는 돌리지 않은 자리에서 적고 거꾸로 돌려 놓는다
    const spin = e.axis === 0;
    const p = local(f.p, spin ? place([o[0] + e.boxes[0]![3], o[1], o[2]], [0, 0, 1], [0, 1, 0]) : place(o));
    const turned = ([x, y, z, dx, dy, dz]: Block): Block => (spin ? [y - o[1], o[0] + e.boxes[0]![3] - x - dx, z - o[2], dy, dx, dz] : [x - o[0], y - o[1], z - o[2], dx, dy, dz]);
    const zero: V3 = [0, 0, 0];
    const solids = e.boxes.map((b) => (e.steel ? beam(turned(b), e.steel, zero) : /^(BEAM|MEMBER)$/.test(e.cls) ? bar(turned(b), zero) : solid(turned(b), zero)));
    const tail = e.cls === 'COVERING' || /^(BUILDINGELEMENTPROXY|FURNITURE|PLATE|MEMBER|COLUMN|BEAM|FOOTING|RAILING|WALL|SLAB)$/.test(e.cls) ? `,${e.pt ? `.${e.pt}.` : '$'}` : e.cls === 'STAIRFLIGHT' ? ',$,$,$,$,$' : '';
    const own = add(`IFC${e.cls}(${id()},$,${S(e.type)},$,$,${p},${e.bare || e.parts ? '$' : shape(solids)},$${tail})`);
    if (e.parts) {
      const list = e.parts.map((m, i) => {
        const part = add(`IFCBUILDINGELEMENTPART(${id()},$,$,$,$,${p},${shape([solids[i]!])},$,$)`);
        add(`IFCRELASSOCIATESMATERIAL(${id()},$,$,$,(${part}),${matter(m)})`);
        return part;
      });
      add(`IFCRELAGGREGATES(${id()},$,$,$,${own},(${list}))`);
    }
    if (e.stair !== undefined) steps.set(e.stair, [...(steps.get(e.stair) ?? []), own]);
    else f.kids.push(own);
    for (const h of e.holes ?? []) {
      const hole = add(`IFCOPENINGELEMENT(${id()},$,$,$,$,${local(p, place([0, 0, 0]))},${shape([solid(turned(h.box), zero)])},$,.OPENING.)`);
      add(`IFCRELVOIDSELEMENT(${id()},$,$,$,${own},${hole})`);
      if (!h.fill) continue;
      const [w, tall] = [Math.max(h.box[3], h.box[4]) > Math.min(h.box[3], h.box[4]) ? (e.axis === 0 ? h.box[4] : h.box[3]) : h.box[3], h.box[5]];
      const b = turned(h.box);
      const door = add(`IFC${h.fill}(${id()},$,$,$,$,${local(p, place([b[0], b[1], b[2]]))},${shape([solid([0, b[4] / 2 - 20, 0, b[3], 40, b[5]], zero)])},$,${L(tall)},${L(w)},$,$,$)`);
      add(`IFCRELFILLSELEMENT(${id()},$,$,$,${hole},${door})`);
      if (h.type) add(`IFCRELDEFINESBYTYPE(${id()},$,$,$,(${door}),${once(`t ${h.fill} ${h.type}`, () => add(`IFC${h.fill}TYPE(${id()},$,${S(h.type)},$,$,$,$,$,$,.${h.fill}.,.NOTDEFINED.,$,$)`))})`);
      f.kids.push(door);
    }
    if (e.type && /^(WALL|SLAB|COVERING|COLUMN|BEAM)$/.test(e.cls)) add(`IFCRELDEFINESBYTYPE(${id()},$,$,$,(${own}),${once(`t ${e.cls} ${e.type}`, () => add(`IFC${e.cls}TYPE(${id()},$,${S(e.type)},$,$,$,$,$,$,.NOTDEFINED.)`))})`);
    const stuff = e.layers ? (e.sense ? add(`IFCMATERIALLAYERSETUSAGE(${set(e.layers)},.AXIS${e.axis === 2 ? 3 : 2}.,.${e.sense < 0 ? 'NEGATIVE' : 'POSITIVE'}.,${L(e.sense > 0 ? 0 : e.boxes[0]![3 + (e.axis ?? 1)]!)},$)`) : set(e.layers)) : Array.isArray(e.material) ? add(`IFCMATERIALLIST((${e.material.map(matter)}))`) : e.material ? matter(e.material) : '';
    if (stuff) add(`IFCRELASSOCIATESMATERIAL(${id()},$,$,$,(${own}),${stuff})`);
    if (e.said) add(`IFCRELDEFINESBYPROPERTIES(${id()},$,$,$,(${own}),${add(`IFCELEMENTQUANTITY(${id()},$,'Qto_${e.cls[0]}${e.cls.slice(1).toLowerCase()}BaseQuantities',$,$,(${Object.entries(e.said).map(([q, v]) => add(/Area/.test(q) ? `IFCQUANTITYAREA('${q}',$,$,${R(v)},$)` : /Volume/.test(q) ? `IFCQUANTITYVOLUME('${q}',$,$,${R(v)},$)` : `IFCQUANTITYLENGTH('${q}',$,$,${L(v)},$)`))}))`)})`);
  }
  for (const list of steps.values()) {
    const own = add(`IFCSTAIR(${id()},$,$,$,$,${local(floors[0]!.p, place([0, 0, 0]))},$,$,$)`);
    add(`IFCRELAGGREGATES(${id()},$,$,$,${own},(${list}))`);
    floors[0]!.kids.push(own);
  }
  for (const r of rooms) {
    const f = floors[r.storey]!;
    const o = r.box.slice(0, 3) as V3;
    const own = add(`IFCSPACE(${id()},$,${S(r.number)},$,$,${local(f.p, place(o))},${shape([solid(r.box, o)])},$,.ELEMENT.,.INTERNAL.,$)`);
    f.rooms.push(own);
    const covers = Object.entries(r.covers);
    if (covers.length) add(`IFCRELDEFINESBYPROPERTIES(${id()},$,$,$,(${own}),${add(`IFCPROPERTYSET(${id()},$,'Pset_SpaceCoveringRequirements',$,(${covers.map(([key, v]) => add(`IFCPROPERTYSINGLEVALUE('${key}',$,IFCLABEL(${S(v)}),$)`))}))`)})`);
  }
  for (const [name, v] of Object.entries(density)) add(`IFCMATERIALPROPERTIES('Pset_MaterialCommon',$,(${add(`IFCPROPERTYSINGLEVALUE('MassDensity',$,IFCMASSDENSITYMEASURE(${R(v)}),$)`)}),${matter(name)})`);
  for (const f of floors) {
    if (f.kids.length) add(`IFCRELCONTAINEDINSPATIALSTRUCTURE(${id()},$,$,$,(${f.kids}),${f.id})`);
    if (f.rooms.length) add(`IFCRELAGGREGATES(${id()},$,$,$,${f.id},(${f.rooms}))`);
  }
  return `ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION((''),'2;1');\nFILE_NAME('a.ifc','2026-12-26T00:00:00',(''),(''),'','','');\nFILE_SCHEMA(('IFC4'));\nENDSEC;\nDATA;\n${lines.join('\n')}\nENDSEC;\nEND-ISO-10303-21;\n`;
}

/** 차례(작을수록 먼저). 표를 짓는 시험이 저마다 정한다 */
export interface Told {
  rank: number;
  /** 벽끼리 겹친 자리를 넘겨주는 상대들 */
  yields?: readonly number[];
}
/** 요소마다, 켜마다: 제 부피와 남은 부피, 넘겨준 것(받은 쪽 — 그것이 벽이면 그 자리에 든 다른 것 가운데 첫째도)마다의 부피(m³) */
export function truthOf({ storeys, items }: BillHouse, told: readonly Told[]): { own: number; left: number; lost: { by: number; also?: number; volume: number }[] }[][] {
  const solids = items.map((e) => ({
    boxes: (e.bare ? [] : e.boxes).flatMap((b) => (e.steel ? steelBoxes(b, e.steel) : [b])).map((b) => lift(b, storeys[e.storey]!.z)),
    holes: (e.holes ?? []).map((h) => lift(h.box, storeys[e.storey]!.z)),
    // 켜의 경계(두께의 축에서 잰 자리): 재는 쪽이 거꾸로면 뒤에서부터
    cuts: ((l) => (l.length < 2 || e.bare ? [] : l.slice(0, -1).reduce<number[]>((s, [, t]) => [...s, (s.at(-1) ?? 0) + t], [])))((e.layers ?? []).filter(([, t]) => t > 0)),
  }));
  const span = (b: Block, axis: number): [number, number] => [b[axis]!, b[axis]! + b[axis + 3]!];
  const layerAt = (i: number, mid: V3): number => {
    const { cuts, boxes } = solids[i]!;
    if (!cuts.length) return 0;
    const axis = items[i]!.axis ?? 1;
    const [lo, hi] = span(boxes[0]!, axis);
    // x로 얇은 벽은 배치를 90° 돌려 놓아 두께의 축이 모형의 -x다
    const from = ((items[i]!.sense ?? 1) < 0) !== (axis === 0) ? hi - mid[axis]! : mid[axis]! - lo;
    return cuts.filter((c) => from > c).length;
  };
  const stops = [0, 1, 2].map((k) => [...new Set(solids.flatMap(({ boxes, holes, cuts }, i) => [...boxes, ...holes].flatMap((b) => span(b, k)).concat(cuts.length && (items[i]!.axis ?? 1) === k ? cuts.flatMap((c) => ((s) => [s[0] + c, s[1] - c])(span(boxes[0]!, k))) : [])))].sort((a, b) => a - b));
  const out = items.map((e) => Array.from({ length: Math.max(1, (e.layers ?? []).filter(([, t]) => t > 0).length) }, () => ({ own: 0, left: 0, lost: [] as { by: number; also?: number; volume: number }[] })));
  const has = (b: Block, p: V3): boolean => [0, 1, 2].every((k) => p[k]! > b[k]! && p[k]! < b[k]! + b[k + 3]!);
  for (let i = 0; i + 1 < stops[0]!.length; i++)
    for (let j = 0; j + 1 < stops[1]!.length; j++) {
      const [x, y] = [(stops[0]![i]! + stops[0]![i + 1]!) / 2, (stops[1]![j]! + stops[1]![j + 1]!) / 2];
      const column = solids.flatMap((s, m) => (s.boxes.some((b) => x > b[0] && x < b[0] + b[3] && y > b[1] && y < b[1] + b[4]) ? [m] : []));
      if (!column.length) continue;
      for (let k = 0; k + 1 < stops[2]!.length; k++) {
        const p: V3 = [x, y, (stops[2]![k]! + stops[2]![k + 1]!) / 2];
        const on = column.filter((m) => solids[m]!.boxes.some((b) => has(b, p)) && !solids[m]!.holes.some((b) => has(b, p)));
        const v = (stops[0]![i + 1]! - stops[0]![i]!) * (stops[1]![j + 1]! - stops[1]![j]!) * (stops[2]![k + 1]! - stops[2]![k]!) * 1e-9;
        for (const m of on) {
          const cell = out[m]![layerAt(m, p)]!;
          cell.own += v;
          const wall = on.find((h) => told[m]!.yields?.includes(h));
          const best = on.filter((h) => h !== m && (told[h]!.rank < told[m]!.rank || (told[h]!.rank === told[m]!.rank && !told[m]!.yields && h < m))).sort((a, b) => told[a]!.rank - told[b]!.rank || a - b)[0];
          if ((wall ?? best) === undefined) cell.left += v;
          else cell.lost.push({ by: (wall ?? best)!, volume: v, ...(wall !== undefined && best !== undefined ? { also: best } : {}) });
        }
      }
    }
  return out;
}
const lift = ([x, y, z, dx, dy, dz]: Block, by: number): Block => [x, y, z + by, dx, dy, dz];

/** 손으로 셈한 집: 기둥 넷과 보 둘이 위층 바닥판을 파고들고, 켜 있는 바깥벽이 기둥 둘을 지난다. 답은 bill.test.ts */
export const SAMPLE: BillHouse = {
  storeys: [{ name: '1층', z: 0 }, { name: '2층', z: 3000 }],
  items: [
    { cls: 'SLAB', storey: 0, type: '바닥판', boxes: [[0, 0, -200, 8000, 6000, 200]], axis: 2, material: '콘크리트', said: { NetArea: 40 } },
    { cls: 'SLAB', storey: 1, type: '지붕 밑판', boxes: [[0, 0, -200, 8000, 6000, 200]], holes: [{ box: [5000, 2000, -200, 1000, 2000, 200] }], axis: 2, sense: 1, layers: [['콘크리트', 200], ['방수', 0]] },
    ...([[0, 0], [7600, 0], [0, 5600], [7600, 5600], [7600, 5600]] as const).map(([x, y]): BillItem => ({ cls: 'COLUMN', storey: 0, type: 'C 400', boxes: [[x, y, 0, 400, 400, 3000]], material: '콘크리트' })),
    ...[50, 5650].map((y): BillItem => ({ cls: 'BEAM', storey: 0, type: 'B 300', boxes: [[0, y, 2400, 8000, 300, 600]], material: '콘크리트' })),
    { cls: 'WALL', storey: 0, type: '바깥벽', boxes: [[0, 100, 0, 8000, 200, 2400]], holes: [{ box: [2000, 100, 900, 2000, 200, 1000], fill: 'WINDOW', type: '고정창' }], axis: 1, sense: 1, layers: [['벽돌', 90], ['단열재', 100], ['석고보드', 10]] },
    { cls: 'WALL', storey: 0, type: '칸막이', boxes: [[4000, 300, 0, 100, 3000, 2400]], holes: [{ box: [4000, 1000, 0, 100, 1000, 2000], fill: 'DOOR', type: '여닫이' }], axis: 0, layers: [['석고보드', 12.5], ['공기', 75, true], ['석고보드', 12.5]] },
    { cls: 'WALL', storey: 1, type: '난간벽', boxes: [[0, 0, 0, 1000, 100, 1000]], axis: 1 },
    { cls: 'COVERING', pt: 'FLOORING', storey: 0, type: '마루 바닥', boxes: [[500, 400, 0, 3400, 5000, 15]], axis: 2, material: '마루' },
    ...([[-400, -400], [7200, -400], [-400, 5200], [7200, 5200]] as const).map(([x, y]): BillItem => ({ cls: 'FOOTING', storey: 0, boxes: [[x, y, -600, 1200, 1200, 400]], material: '콘크리트' })),
    { cls: 'RAILING', storey: 1, boxes: [[2000, 5900, 0, 4000, 50, 1000]], material: '강재' },
    { cls: 'STAIRFLIGHT', storey: 0, boxes: [[9000, 0, 0, 2000, 1000, 300]], material: '콘크리트', stair: 0 },
    { cls: 'FURNITURE', storey: 0, boxes: [[1000, 1000, 15, 600, 600, 700]] },
    { cls: 'FOOTING', storey: 0, boxes: [[0, 0, 0, 1, 1, 1]], material: '콘크리트', bare: true },
  ],
  rooms: [{ storey: 0, number: '101', box: [500, 400, 15, 3400, 5000, 2385], covers: { FloorCovering: '원목', WallCovering: '페인트', CeilingCovering: '석고보드', SkirtingBoard: 'MDF 걸레받이' } }],
  density: { 강재: 7850 },
};
