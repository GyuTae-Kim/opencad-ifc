/**
 * 3D 모델 저장(54차)의 시험이 쓰는 손으로 적은 IFC와 그 답. 요소마다 밑면을 뻗은 입체들을 주고(mm), 답(모형 좌표 m의 꼭짓점과 부피)은 앱의 셈을 쓰지 않고 여기서 따로 셈한다.
 * 서로 수직이 아닌 면이 고루 들게 한다: 비스듬히 자른 윗면, 기울여 뻗은 기둥, 기울여 놓은 배치와 사상, 거울, 축마다 다른 배율(비스듬히 늘어나는 것까지), 실처럼 가는 삼각형, 구멍 난 판
 */
export type V3 = readonly [number, number, number];
export const guid = (n: number): string => String(n).padStart(22, '0');

/** 요소 좌표(mm)의 입체 하나: 밑면(시계 반대 방향)을 위로 뻗는다 */
export interface Body {
  poly: [number, number][];
  h: number;
  /** 윗면의 기울기: 높이 = h + a·x + b·y(볼록한 밑면만) */
  slant?: [number, number];
  /** 뻗는 방향이 높이 1에 x·y로 기우는 양 */
  lean?: [number, number];
  /** 밑면의 구멍(시계 반대 방향) */
  hole?: [number, number][];
  /** 윗면을 뺀 열린 껍질 */
  open?: boolean;
  /** 색(sRGB)과 투명도(0 = 불투명) */
  color?: readonly [number, number, number, number];
  /** 삼각형마다 돌아가며 쓰는 색 */
  tints?: V3[];
}
interface Axes {
  at?: V3;
  z?: V3;
  x?: V3;
}
export interface Thing extends Axes {
  g: number;
  cls?: string;
  name?: string;
  storey?: 0 | 1;
  /** 이 요소를 부품으로 갖는 요소의 g */
  of?: number;
  bodies?: Body[];
  /** 입체들을 사상 하나로 넣는다. key가 같으면 형상을 나눠 쓴다 */
  map?: { key: string; origin?: Axes; scale?: V3; turn?: number; mirror?: boolean; at?: V3 };
  /** 뺄 상자(요소 좌표) */
  cut?: { at: V3; size: V3 };
}
/** 요소 하나의 답(모형 좌표 m) */
export interface Truth {
  g: number;
  points: V3[];
  /** 부피. 열린 껍질이 있으면 null */
  vol: number | null;
}

const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V3): V3 => {
  const l = Math.hypot(...a);
  return [a[0] / l, a[1] / l, a[2] / l];
};
type Move = (p: V3) => V3;
/** 원점과 세 축(열)으로 옮긴다 */
const frame = (o: V3, X: V3, Y: V3, Z: V3): Move => (p) => [0, 1, 2].map((k) => o[k]! + X[k]! * p[0] + Y[k]! * p[1] + Z[k]! * p[2]) as unknown as V3;
function placed({ at = [0, 0, 0], z = [0, 0, 1], x = [1, 0, 0] }: Axes): Move {
  const Z = unit(z);
  const d = dot(x, Z);
  const X = unit([x[0] - d * Z[0], x[1] - d * Z[1], x[2] - d * Z[2]]);
  return frame(at, X, cross(Z, X), Z);
}
const det = (f: Move): number => {
  const o = f([0, 0, 0]);
  const c = ([[1, 0, 0], [0, 1, 0], [0, 0, 1]] as V3[]).map((e) => f(e).map((v, k) => v - o[k]!) as unknown as V3);
  return dot(c[0]!, cross(c[1]!, c[2]!));
};
const area = (p: readonly [number, number][]): number => p.reduce((s, [x, y], i) => s + (x * p[(i + 1) % p.length]![1] - p[(i + 1) % p.length]![0] * y) / 2, 0);
/** 넓이의 가운데 */
const middle = (p: readonly [number, number][]): [number, number] => {
  const a = 6 * area(p);
  const at = (k: 0 | 1): number => p.reduce((s, v, i) => ((q) => s + (v[k] + q[k]) * (v[0] * q[1] - q[0] * v[1]))(p[(i + 1) % p.length]!), 0) / a;
  return [at(0), at(1)];
};
const top = (b: Body, x: number, y: number): V3 => {
  const h = b.h + (b.slant ? b.slant[0] * x + b.slant[1] * y : 0);
  return [x + (b.lean?.[0] ?? 0) * h, y + (b.lean?.[1] ?? 0) * h, h];
};
const volume = (b: Body): number => ((c) => (area(b.poly) - (b.hole ? area(b.hole) : 0)) * (b.h + (b.slant ? b.slant[0] * c[0] + b.slant[1] * c[1] : 0)))(middle(b.poly));
const corners = (b: Body): V3[] => [...b.poly, ...(b.hole ?? [])].flatMap(([x, y]) => [[x, y, 0] as V3, top(b, x, y)]);

export interface ModelOpts {
  /** 모형 전체를 옮긴 자리(mm) */
  move?: V3;
  unit?: 'mm' | 'm';
}
export function modelIfc(things: readonly Thing[], { move = [0, 0, 0], unit: len = 'mm' }: ModelOpts = {}): { text: string; truth: Truth[] } {
  const lines: string[] = [];
  const add = (t: string): string => `#${lines.push(`#${lines.length + 1}=${t};`)}`;
  const real = (v: number): string => ((s) => (/[.e]/.test(s) ? s.replace('e', 'E').replace(/^(-?\d+)E/, '$1.E') : `${s}.`))(String(v));
  const L = (v: number): string => real(len === 'mm' ? v : Number((v / 1000).toPrecision(15)));
  const pt = (p: readonly number[]): string => add(`IFCCARTESIANPOINT((${p.map(L)}))`);
  const dir = (p: readonly number[]): string => add(`IFCDIRECTION((${p.map(real)}))`);
  const axis = ({ at = [0, 0, 0], z, x }: Axes = {}): string => add(`IFCAXIS2PLACEMENT3D(${pt(at)},${z || x ? dir(z ?? [0, 0, 1]) : '$'},${z || x ? dir(x ?? [1, 0, 0]) : '$'})`);
  const loop = (p: readonly [number, number][]): string => add(`IFCPOLYLINE((${[...p, p[0]!].map(pt)}))`);
  const ctx = add(`IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-6,${axis()},$)`);
  const units = add(`IFCUNITASSIGNMENT((${add(`IFCSIUNIT(*,.LENGTHUNIT.,${len === 'mm' ? '.MILLI.' : '$'},.METRE.)`)},${add('IFCSIUNIT(*,.PLANEANGLEUNIT.,$,.RADIAN.)')}))`);
  const project = add(`IFCPROJECT('${guid(9000)}',$,'프로젝트',$,$,$,$,(${ctx}),${units})`);
  const body = (b: Body): string => {
    let id: string;
    if (b.slant || b.open || b.tints) {
      const n = b.poly.length;
      const spots = [...b.poly.map(([x, y]) => [x, y, 0]), ...b.poly.map(([x, y]) => top(b, x, y))];
      const tris: number[][] = [];
      for (let i = 1; i + 1 < n; i++) tris.push([0, i + 1, i], ...(b.open ? [] : [[n, n + i, n + i + 1]]));
      for (let i = 0; i < n; i++) ((j) => tris.push([i, j, n + j], [i, n + j, n + i]))((i + 1) % n);
      id = add(`IFCTRIANGULATEDFACESET(${add(`IFCCARTESIANPOINTLIST3D((${spots.map((p) => `(${p.map(L)})`)}))`)},$,${b.open ? '.F.' : '.T.'},(${tris.map((t) => `(${t.map((v) => v + 1)})`)}),$)`);
      if (b.tints) add(`IFCINDEXEDCOLOURMAP(${id},$,${add(`IFCCOLOURRGBLIST((${b.tints.map((c) => `(${c.map(real)})`)}))`)},(${tris.map((_, i) => (i % b.tints!.length) + 1)}))`);
    } else {
      const profile = add(b.hole ? `IFCARBITRARYPROFILEDEFWITHVOIDS(.AREA.,$,${loop(b.poly)},(${loop(b.hole)}))` : `IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,${loop(b.poly)})`);
      const way: V3 = [b.lean?.[0] ?? 0, b.lean?.[1] ?? 0, 1];
      id = add(`IFCEXTRUDEDAREASOLID(${profile},${axis()},${dir(way)},${L(b.h * Math.hypot(...way))})`);
    }
    if (b.color) {
      const [r, g, bl, clear] = b.color.map(real) as [string, string, string, string];
      const style = add(`IFCSURFACESTYLE($,.BOTH.,(${add(`IFCSURFACESTYLERENDERING(${add(`IFCCOLOURRGB($,${r},${g},${bl})`)},${clear},$,$,$,$,$,$,.NOTDEFINED.)`)}))`);
      add(`IFCSTYLEDITEM(${id},(${style}),$)`);
    }
    return id;
  };
  const rep = (items: readonly string[], type: string): string => add(`IFCSHAPEREPRESENTATION(${ctx},'Body','${type}',(${items}))`);
  const shape = (items: readonly string[], type = 'SolidModel'): string => add(`IFCPRODUCTDEFINITIONSHAPE($,$,(${rep(items, type)}))`);
  let rel = 8000;
  const link = (cls: string, rest: string): string => add(`${cls}('${guid(rel++)}',$,$,$,${rest})`);
  const base = add(`IFCLOCALPLACEMENT($,${axis({ at: move })})`);
  const building = add(`IFCBUILDING('${guid(9001)}',$,'가동',$,$,${base},$,$,.ELEMENT.,$,$,$)`);
  const floors = [0, 1].map((i) => {
    const at = add(`IFCLOCALPLACEMENT(${base},${axis({ at: [0, 0, i * 3000] })})`);
    return { at, id: add(`IFCBUILDINGSTOREY('${guid(9002 + i)}',$,'${i + 1}층',$,$,${at},$,$,.ELEMENT.,${L(i * 3000)})`) };
  });
  link('IFCRELAGGREGATES', `${project},(${building})`);
  link('IFCRELAGGREGATES', `${building},(${floors.map((f) => f.id)})`);
  const own = new Map<number, string>();
  const maps = new Map<string, string>();
  const truth: Truth[] = [];
  for (const t of things) {
    const floor = floors[t.storey ?? 0]!;
    const at = add(`IFCLOCALPLACEMENT(${floor.at},${axis(t)})`);
    const put = placed(t);
    let inner: Move = (p) => p;
    let look = '$';
    if (t.bodies && t.map) {
      const { key, origin = {}, scale: [a, b, c] = [1, 1, 1], turn = 0, mirror, at: to = [0, 0, 0] } = t.map;
      if (!maps.has(key)) maps.set(key, add(`IFCREPRESENTATIONMAP(${axis(origin)},${rep(t.bodies.map(body), 'SolidModel')})`));
      const [X, Y]: V3[] = [[Math.cos(turn), Math.sin(turn), 0], [-Math.sin(turn), Math.cos(turn), 0]];
      const U2 = Y!.map((v) => (mirror ? -v : v) || 0) as unknown as V3;
      const target = add(`IFCCARTESIANTRANSFORMATIONOPERATOR3DNONUNIFORM(${dir(X!)},${dir(U2)},${pt(to)},${real(a)},${dir([0, 0, 1])},${real(b)},${real(c)})`);
      look = shape([add(`IFCMAPPEDITEM(${maps.get(key)},${target})`)], 'MappedRepresentation');
      const [from, onto] = [placed(origin), frame(to, X!.map((v) => v * a) as unknown as V3, U2.map((v) => v * b) as unknown as V3, [0, 0, c])];
      inner = (p) => onto(from(p));
    } else if (t.bodies) look = shape(t.bodies.map(body));
    const cls = t.cls ?? 'IFCWALL';
    const tail = cls === 'IFCSPACE' ? '$,.ELEMENT.,$,$' : cls === 'IFCELEMENTASSEMBLY' ? '$,$,$' : '$,$';
    const id = add(`${cls}('${guid(t.g)}',$,${t.name === '' ? '$' : `'${(t.name ?? `요소 ${t.g}`).replace(/'/g, "''")}'`},$,$,${at},${look},${tail})`);
    own.set(t.g, id);
    if (t.cut) {
      const [x, y, z] = t.cut.size;
      const hole = add(`IFCOPENINGELEMENT('${guid(t.g + 5000)}',$,'개구부',$,$,${add(`IFCLOCALPLACEMENT(${at},${axis({ at: t.cut.at })})`)},${shape([body({ poly: [[0, 0], [x, 0], [x, y], [0, y]], h: z })])},$,.OPENING.)`);
      link('IFCRELVOIDSELEMENT', `${id},${hole}`);
    }
    if (!t.bodies) continue;
    const model: Move = (p) => put(inner(p)).map((v, k) => (v + move[k]! + (k === 2 ? (t.storey ?? 0) * 3000 : 0)) / 1000) as unknown as V3;
    const points = t.bodies.flatMap(corners);
    // 개구부는 밑면과 윗면을 똑바로 지난다
    const through = t.cut && ([0, t.bodies[0]!.h] as const).flatMap((z) => [0, 1, 2, 3].map((i): V3 => [t.cut!.at[0] + (i & 1 ? t.cut!.size[0] : 0), t.cut!.at[1] + (i & 2 ? t.cut!.size[1] : 0), z]));
    const vol = t.bodies.reduce((s, b) => s + volume(b), 0) - (t.cut ? t.cut.size[0] * t.cut.size[1] * t.bodies[0]!.h : 0);
    truth.push({ g: t.g, points: [...points, ...(through ?? [])].map(model), vol: t.bodies.some((b) => b.open) ? null : (vol * Math.abs(det(inner))) / 1e9 });
  }
  for (const whole of new Set(things.flatMap((t) => (t.of === undefined ? [] : [t.of])))) link('IFCRELAGGREGATES', `${own.get(whole)},(${things.filter((t) => t.of === whole).map((t) => own.get(t.g))})`);
  for (const [i, f] of floors.entries()) {
    const mine = things.filter((t) => t.of === undefined && (t.storey ?? 0) === i);
    const [rooms, rest] = [mine.filter((t) => t.cls === 'IFCSPACE'), mine.filter((t) => t.cls !== 'IFCSPACE')].map((l) => l.map((t) => own.get(t.g)));
    if (rest!.length) link('IFCRELCONTAINEDINSPATIALSTRUCTURE', `(${rest}),${f.id}`);
    if (rooms!.length) link('IFCRELAGGREGATES', `${f.id},(${rooms})`);
  }
  return { text: `ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION((''),'2;1');\nFILE_NAME('a.ifc','2026-12-23T00:00:00',(''),(''),'','','');\nFILE_SCHEMA(('IFC4'));\nENDSEC;\nDATA;\n${lines.join('\n')}\nENDSEC;\nEND-ISO-10303-21;\n`, truth };
}

/** 되풀이해도 같은 난수 */
export function dice(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** 꼴을 고루 섞은 요소들 */
export function mixed(r: () => number, n: number): Thing[] {
  const between = (a: number, b: number): number => a + (b - a) * r();
  const chance = (p: number): boolean => r() < p;
  const way = (): V3 => unit([between(-1, 1), between(-1, 1), between(-1, 1) || 0.5]);
  const place = (): Axes => ({ at: [between(-9000, 9000), between(-9000, 9000), between(-500, 2500)], ...(chance(0.6) ? { z: chance(0.5) ? way() : ([0, 0, 1] as V3), x: way() } : {}) });
  const ring = (size: number): [number, number][] => {
    const k = 3 + Math.floor(r() * 5);
    const from = between(0, 6);
    const at = Array.from({ length: k }, (_, i) => from + ((i + between(0.1, 0.9)) * 2 * Math.PI) / k);
    const p = at.map((a): [number, number] => [size * Math.cos(a), size * between(0.5, 1) * 0.999 * Math.sin(a)]);
    // 같은 타원 위에 두어 볼록하게
    const b = between(0.4, 1);
    p.forEach((q, i) => (q[1] = size * b * Math.sin(at[i]!)));
    // 이웃한 점에서 0.3 mm 떨어진 점: 실처럼 가는 삼각형
    if (chance(0.3)) p.splice(1, 0, [size * Math.cos(at[0]! + 0.3 / size), size * b * Math.sin(at[0]! + 0.3 / size)]);
    return p;
  };
  const shapeless = (): Body => {
    const size = between(120, 1500);
    const poly = ring(size);
    const b: Body = { poly, h: between(size * 2, size * 4) };
    const kind = Math.floor(r() * 6);
    if (kind === 1) b.slant = [between(-0.7, 0.7), between(-0.7, 0.7)];
    if (kind === 2) b.lean = [between(-0.6, 0.6), between(-0.6, 0.6)];
    if (kind === 3 && poly.length > 4) Object.assign(b, { h: between(20, 200), hole: poly.slice(0, 3).map(([x, y]) => [x * 0.2, y * 0.2]) });
    if (kind === 4) b.tints = Array.from({ length: 1 + Math.floor(r() * 4) }, () => [r(), r(), r()] as V3);
    if (kind === 5) b.open = true;
    if (chance(0.7) && kind !== 4) b.color = [r(), r(), r(), chance(0.3) ? between(0.1, 0.9) : 0];
    return b;
  };
  const kits = Array.from({ length: 1 + Math.floor(n / 6) }, () => ({ bodies: Array.from({ length: 1 + Math.floor(r() * 3) }, shapeless), origin: chance(0.5) ? place() : {} }));
  const out: Thing[] = [];
  for (let i = 0; i < n; i++) {
    const t: Thing = { g: 100 + i, storey: chance(0.5) ? 1 : 0, ...place(), cls: ['IFCWALL', 'IFCSLAB', 'IFCBEAM', 'IFCMEMBER', 'IFCDOOR', 'IFCSPACE', 'IFCPLATE'][Math.floor(r() * 7)]!, name: chance(0.1) ? '' : `요소 "${i}" 's\\n` };
    if (t.cls === 'IFCDOOR') t.cls = 'IFCMEMBER';
    if (chance(0.5)) {
      const k = Math.floor(r() * kits.length);
      const s = between(0.3, 2);
      Object.assign(t, { bodies: kits[k]!.bodies, map: { key: `kit${k}`, origin: kits[k]!.origin, scale: chance(0.5) ? [s, s, s] : [s, between(0.3, 2), between(0.3, 2)], turn: chance(0.5) ? between(0, 6) : 0, mirror: chance(0.35), at: [between(-900, 900), between(-900, 900), 0] } });
    } else if (chance(0.25)) Object.assign(t, { bodies: [{ poly: [[0, 0], [2400, 0], [2400, 700], [0, 700]], h: 250 }], cut: { at: [between(100, 900), between(80, 200), -100], size: [between(200, 1200), between(100, 400), 600] } });
    else t.bodies = Array.from({ length: 1 + Math.floor(r() * 3) }, shapeless);
    out.push(t);
  }
  // 조립품: 형상이 없는 것과, 제 형상이 있는 요소 아래에 부품을 둔 것
  const free = out.filter((t) => t.cls !== 'IFCSPACE');
  if (free.length > 5) {
    out.push({ g: 99, cls: 'IFCELEMENTASSEMBLY', name: '조립품', storey: free[0]!.storey ?? 0 });
    for (const t of free.slice(0, 2)) Object.assign(t, { of: 99, storey: free[0]!.storey });
    Object.assign(free[3]!, { of: free[2]!.g, storey: free[2]!.storey });
  }
  return out;
}
