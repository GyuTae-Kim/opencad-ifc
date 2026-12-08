#!/usr/bin/env node
/**
 * 예제 IFC4 파일(public/samples/opencad-sample-house.ifc)을 만든다: 2층짜리 작은 집.
 * 층마다 외벽 4개(문·창 개구부와 끼운 문·창), 바닥 슬래브, 실(IfcSpace), 2층 위 지붕 슬래브.
 * 벽 타입과 타입 속성, 요소 속성·수량, 재질, Uniclass 분류, 표면 색을 담는다. 모든 내용은 직접 지은 것이다(MIT).
 *
 *   node tools/sample/make-sample.mjs            → public/samples/opencad-sample-house.ifc
 *   node tools/sample/make-sample.mjs <경로>
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const out = resolve(process.argv[2] ?? `${root}/public/samples/opencad-sample-house.ifc`);

const lines = [];
let next = 1;
let guidSeq = 1;
/** 엔터티를 하나 쓰고 번호를 돌려준다 */
const e = (type, ...args) => {
  const id = next++;
  lines.push(`#${id}=${type}(${args.join(',')});`);
  return id;
};
const r = (id) => `#${id}`;
const list = (ids) => `(${ids.map(r).join(',')})`;
const s = (t) => `'${String(t).replace(/'/g, "''")}'`;
const n = (v) => (Number.isInteger(v) ? `${v}.` : String(v).replace(/e/i, 'E'));
/** 22자 GlobalId(첫 글자 2, 나머지는 36진 일련번호) — 다시 만들어도 같다 */
const guid = () => s('2' + (guidSeq++).toString(36).toUpperCase().padStart(21, '0'));

// ── 공통: 단위·맥락·원점 ───────────────────────────────────────────────
const origin = e('IFCCARTESIANPOINT', '(0.,0.,0.)');
const zDir = e('IFCDIRECTION', '(0.,0.,1.)');
const wcs = e('IFCAXIS2PLACEMENT3D', r(origin), '$', '$');
const ctx = e('IFCGEOMETRICREPRESENTATIONCONTEXT', '$', s('Model'), '3', '1.E-05', r(wcs), '$');
const body = e('IFCGEOMETRICREPRESENTATIONSUBCONTEXT', s('Body'), s('Model'), '*', '*', '*', '*', r(ctx), '$', '.MODEL_VIEW.', '$');
const mm = e('IFCSIUNIT', '*', '.LENGTHUNIT.', '.MILLI.', '.METRE.');
const m2 = e('IFCSIUNIT', '*', '.AREAUNIT.', '$', '.SQUARE_METRE.');
const m3 = e('IFCSIUNIT', '*', '.VOLUMEUNIT.', '$', '.CUBIC_METRE.');
const rad = e('IFCSIUNIT', '*', '.PLANEANGLEUNIT.', '$', '.RADIAN.');
const units = e('IFCUNITASSIGNMENT', list([mm, m2, m3, rad]));
const project = e('IFCPROJECT', guid(), '$', s('OpenCAD sample house'), s('OpenCAD IFC 예제 — 2층 집'), '$', '$', '$', list([ctx]), r(units));

/** 놓을 자리(위치만, 회전 없음) */
const at = (x, y, z) => e('IFCAXIS2PLACEMENT3D', r(e('IFCCARTESIANPOINT', `(${n(x)},${n(y)},${n(z)})`)), '$', '$');
const local = (rel, x = 0, y = 0, z = 0) => e('IFCLOCALPLACEMENT', rel ? r(rel) : '$', r(x || y || z ? at(x, y, z) : wcs));
/** 가운데 (cx,cy), 크기 w×d 직사각형을 z0에서 h만큼 위로 돌출한 Body 표현 */
const box = (cx, cy, w, d, z0, h) => {
  const profile = e('IFCRECTANGLEPROFILEDEF', '.AREA.', '$', r(e('IFCAXIS2PLACEMENT2D', r(e('IFCCARTESIANPOINT', `(${n(cx)},${n(cy)})`)), '$')), n(w), n(d));
  const solid = e('IFCEXTRUDEDAREASOLID', r(profile), r(z0 ? at(0, 0, z0) : wcs), r(zDir), n(h));
  return { solid, shape: e('IFCPRODUCTDEFINITIONSHAPE', '$', '$', list([e('IFCSHAPEREPRESENTATION', r(body), s('Body'), s('SweptSolid'), list([solid]))])) };
};

// ── 색 ────────────────────────────────────────────────────────────────
const style = (name, rgb, transparency = 0) => {
  const colour = e('IFCCOLOURRGB', s(name), ...rgb.map(n));
  return e('IFCSURFACESTYLE', s(name), '.BOTH.', list([e('IFCSURFACESTYLESHADING', r(colour), n(transparency))]));
};
const styles = {
  wall: style('Plaster white', [0.86, 0.84, 0.79]),
  slab: style('Concrete grey', [0.62, 0.62, 0.64]),
  roof: style('Roof tile', [0.58, 0.27, 0.21]),
  glass: style('Glass', [0.55, 0.75, 0.92], 0.6),
  door: style('Timber', [0.55, 0.38, 0.22]),
  space: style('Space', [0.6, 0.82, 0.6], 0.7),
};
const paint = (solid, st) => e('IFCSTYLEDITEM', r(solid), list([st]), '$');

// ── 공간 구조 ─────────────────────────────────────────────────────────
const sitePl = local(null);
const site = e('IFCSITE', guid(), '$', s('Site'), '$', '$', r(sitePl), '$', '$', '.ELEMENT.', '$', '$', '$', '$', '$');
const buildingPl = local(sitePl);
const building = e('IFCBUILDING', guid(), '$', s('Sample house'), '$', '$', r(buildingPl), '$', '$', '.ELEMENT.', '$', '$', '$');
e('IFCRELAGGREGATES', guid(), '$', '$', '$', r(project), list([site]));
e('IFCRELAGGREGATES', guid(), '$', '$', '$', r(site), list([building]));

// ── 재질·분류·벽 타입 ─────────────────────────────────────────────────
const concrete = e('IFCMATERIAL', s('Concrete C30/37'), '$', s('Concrete'));
const glass = e('IFCMATERIAL', s('Float glass'), '$', s('Glass'));
const timber = e('IFCMATERIAL', s('Oak'), '$', s('Wood'));
const uniclass = e('IFCCLASSIFICATION', s('NBS'), s('2015'), '$', s('Uniclass'), '$', s('https://www.thenbs.com/our-tools/uniclass-2015'), '$');
const classRef = (code, name) => e('IFCCLASSIFICATIONREFERENCE', s(`https://uniclass.thenbs.com/taxon/${code.toLowerCase()}`), s(code), s(name), r(uniclass), '$', '$');
const refs = { wall: classRef('EF_25_10', 'Walls'), slab: classRef('EF_30_20', 'Floors'), roof: classRef('EF_30_10', 'Roofs'), window: classRef('EF_25_30', 'Doors and windows'), door: classRef('EF_25_30', 'Doors and windows') };

const psv = (name, value) => e('IFCPROPERTYSINGLEVALUE', s(name), '$', value, '$');
const pset = (name, props) => e('IFCPROPERTYSET', guid(), '$', s(name), '$', list(props));
const wallTypePset = pset('Pset_WallCommon', [psv('FireRating', "IFCLABEL('REI 60')"), psv('ThermalTransmittance', 'IFCTHERMALTRANSMITTANCEMEASURE(0.28)')]);
const wallType = e('IFCWALLTYPE', guid(), '$', s('Exterior wall 200'), '$', '$', list([wallTypePset]), '$', '$', '$', '.STANDARD.');

const groups = { wall: [], slab: [], roof: [], window: [], door: [] };
const wallsAll = [];

// ── 층과 요소 ─────────────────────────────────────────────────────────
const L = 10000; // 집 길이(x)
const W = 6000; // 집 폭(y)
const T = 200; // 벽 두께
const H = 3000; // 층 높이
const storeys = [];

for (const [index, name] of ['1F', '2F'].entries()) {
  const elev = index * H;
  const storeyPl = local(buildingPl, 0, 0, elev);
  const storey = e('IFCBUILDINGSTOREY', guid(), '$', s(name), '$', '$', r(storeyPl), '$', '$', '.ELEMENT.', n(elev));
  storeys.push(storey);
  const contained = [];

  // 벽: [이름, 가운데 x, 가운데 y, 길이 방향(x|y), 길이, 개구부 목록 [가운데 위치, 너비, 문턱 높이, 높이, 종류]]
  const walls = [
    ['S', L / 2, T / 2, 'x', L, index === 0 ? [[1500, 1000, 0, 2100, 'door'], [4750, 1500, 900, 1200, 'window'], [7750, 1500, 900, 1200, 'window']] : [[2500, 1500, 900, 1200, 'window'], [7500, 1500, 900, 1200, 'window']]],
    ['N', L / 2, W - T / 2, 'x', L, [[3000, 1500, 900, 1200, 'window'], [7000, 1500, 900, 1200, 'window']]],
    ['W', T / 2, W / 2, 'y', W - 2 * T, [[3000, 1200, 900, 1200, 'window']]],
    ['E', L - T / 2, W / 2, 'y', W - 2 * T, [[3000, 1200, 900, 1200, 'window']]],
  ];
  for (const [side, cx, cy, dir, len, openings] of walls) {
    const sx = dir === 'x' ? len : T;
    const sy = dir === 'x' ? T : len;
    const g = box(cx, cy, sx, sy, 0, H);
    paint(g.solid, styles.wall);
    const wallPl = local(storeyPl);
    const wall = e('IFCWALL', guid(), '$', s(`${name} exterior wall ${side}`), '$', '$', r(wallPl), r(g.shape), s(`W-${name}-${side}`), '.STANDARD.');
    contained.push(wall);
    groups.wall.push(wall);
    wallsAll.push(wall);
    let voided = 0;
    for (const [pos, ow, sill, oh, kind] of openings) {
      // 개구부: 벽 두께보다 조금 두껍게 잘라 벽을 깨끗이 뚫는다. pos는 벽 길이 방향 좌표(x 또는 y)
      const ox = dir === 'x' ? pos : cx;
      const oy = dir === 'x' ? cy : pos;
      const og = box(ox, oy, dir === 'x' ? ow : T * 2, dir === 'x' ? T * 2 : ow, 0, oh);
      const opening = e('IFCOPENINGELEMENT', guid(), '$', s(`${kind === 'door' ? 'Door' : 'Window'} opening`), '$', '$', r(local(wallPl, 0, 0, sill)), r(og.shape), '$', '.OPENING.');
      e('IFCRELVOIDSELEMENT', guid(), '$', '$', '$', r(wall), r(opening));
      voided += ow * oh * T;
      // 끼운 문·창: 벽 가운데의 얇은 판
      const fg = box(ox, oy, dir === 'x' ? ow : 60, dir === 'x' ? 60 : ow, 0, oh);
      paint(fg.solid, kind === 'door' ? styles.door : styles.glass);
      const fillPl = local(storeyPl, 0, 0, sill);
      const fill = kind === 'door'
        ? e('IFCDOOR', guid(), '$', s(`${name} entrance door`), '$', '$', r(fillPl), r(fg.shape), '$', n(oh), n(ow), '.DOOR.', '.SINGLE_SWING_LEFT.', '$')
        : e('IFCWINDOW', guid(), '$', s(`${name} window ${side}`), '$', '$', r(fillPl), r(fg.shape), '$', n(oh), n(ow), '.WINDOW.', '.SINGLE_PANEL.', '$');
      e('IFCRELFILLSELEMENT', guid(), '$', '$', '$', r(opening), r(fill));
      contained.push(fill);
      groups[kind].push(fill);
    }
    // 요소 속성·수량
    e('IFCRELDEFINESBYPROPERTIES', guid(), '$', '$', '$', list([wall]), r(pset('Pset_WallCommon', [psv('IsExternal', 'IFCBOOLEAN(.T.)'), psv('LoadBearing', 'IFCBOOLEAN(.T.)')])));
    const q = (type, qn, value) => e(type, s(qn), '$', '$', n(value), '$');
    const gross = (len * H * T) / 1e9;
    e('IFCRELDEFINESBYPROPERTIES', guid(), '$', '$', '$', list([wall]), r(e('IFCELEMENTQUANTITY', guid(), '$', s('Qto_WallBaseQuantities'), '$', '$', list([
      q('IFCQUANTITYLENGTH', 'Length', len),
      q('IFCQUANTITYLENGTH', 'Height', H),
      q('IFCQUANTITYLENGTH', 'Width', T),
      q('IFCQUANTITYVOLUME', 'GrossVolume', Math.round(gross * 1000) / 1000),
      q('IFCQUANTITYVOLUME', 'NetVolume', Math.round((gross - voided / 1e9) * 1000) / 1000),
    ]))));
  }

  // 바닥 슬래브(층 바닥 아래 200)
  const sg = box(L / 2, W / 2, L, W, 0, 200);
  paint(sg.solid, styles.slab);
  const slab = e('IFCSLAB', guid(), '$', s(`${name} floor slab`), '$', '$', r(local(storeyPl, 0, 0, -200)), r(sg.shape), '$', '.FLOOR.');
  contained.push(slab);
  groups.slab.push(slab);
  e('IFCRELDEFINESBYPROPERTIES', guid(), '$', '$', '$', list([slab]), r(e('IFCELEMENTQUANTITY', guid(), '$', s('Qto_SlabBaseQuantities'), '$', '$', list([
    e('IFCQUANTITYAREA', s('NetArea'), '$', '$', n((L * W) / 1e6), '$'),
    e('IFCQUANTITYVOLUME', s('NetVolume'), '$', '$', n((L * W * 200) / 1e9), '$'),
  ]))));

  // 실
  const pg = box(L / 2, W / 2, L - 2 * T, W - 2 * T, 0, H - 200);
  paint(pg.solid, styles.space);
  const space = e('IFCSPACE', guid(), '$', s(`${index + 1}01`), '$', '$', r(local(storeyPl)), r(pg.shape), s(index === 0 ? 'Living room' : 'Bedroom'), '.ELEMENT.', '.INTERNAL.', '$');
  e('IFCRELAGGREGATES', guid(), '$', '$', '$', r(storey), list([space]));
  e('IFCRELDEFINESBYPROPERTIES', guid(), '$', '$', '$', list([space]), r(e('IFCELEMENTQUANTITY', guid(), '$', s('Qto_SpaceBaseQuantities'), '$', '$', list([
    e('IFCQUANTITYAREA', s('NetFloorArea'), '$', '$', n(((L - 2 * T) * (W - 2 * T)) / 1e6), '$'),
  ]))));

  // 지붕(2층 위)
  if (index === 1) {
    const rg = box(L / 2, W / 2, L + 600, W + 600, 0, 200);
    paint(rg.solid, styles.roof);
    const roof = e('IFCSLAB', guid(), '$', s('Roof slab'), '$', '$', r(local(storeyPl, 0, 0, H)), r(rg.shape), '$', '.ROOF.');
    contained.push(roof);
    groups.roof.push(roof);
  }
  e('IFCRELCONTAINEDINSPATIALSTRUCTURE', guid(), '$', '$', '$', list(contained), r(storey));
}
e('IFCRELAGGREGATES', guid(), '$', '$', '$', r(building), list(storeys));
e('IFCRELDEFINESBYTYPE', guid(), '$', '$', '$', list(wallsAll), r(wallType));
e('IFCRELASSOCIATESMATERIAL', guid(), '$', '$', '$', list([...groups.wall, ...groups.slab, ...groups.roof]), r(concrete));
e('IFCRELASSOCIATESMATERIAL', guid(), '$', '$', '$', list(groups.window), r(glass));
e('IFCRELASSOCIATESMATERIAL', guid(), '$', '$', '$', list(groups.door), r(timber));
for (const [k, ids] of Object.entries(groups)) if (ids.length) e('IFCRELASSOCIATESCLASSIFICATION', guid(), '$', '$', '$', list(ids), r(refs[k]));

const text = [
  'ISO-10303-21;',
  'HEADER;',
  "FILE_DESCRIPTION(('ViewDefinition [ReferenceView]'),'2;1');",
  "FILE_NAME('opencad-sample-house.ifc','2026-12-09T00:00:00',('OpenCAD'),('OpenCAD'),'OpenCAD IFC sample generator','OpenCAD IFC','');",
  "FILE_SCHEMA(('IFC4'));",
  'ENDSEC;',
  'DATA;',
  // ASCII가 아닌 글자는 이어진 만큼 한 덩어리의 \X2\…\X0\로(Part 21)
  ...lines.map((l) => l.replace(/[^\x20-\x7e]+/g, (run) => `\\X2\\${[...run].map((c) => c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')).join('')}\\X0\\`)),
  'ENDSEC;',
  'END-ISO-10303-21;',
  '',
].join('\n');
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, text);
console.log(`${out}: ${lines.length} entities, ${text.length} bytes`);
