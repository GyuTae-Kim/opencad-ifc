/** 나가는 길(96차)의 시험이 쓰는 작은 IFC: 위에서 본 표(mm)에서 방 · 벽 · 문 · 계단을 짓는다. 답은 시험이 그 표에서 따로 셈한다 */
import { CutTool, type P2 } from './areaifc';
import type { SiteOpts } from './areahouse';

export type { P2 };
/** 벽에 뚫은 자리: 가운데와 폭의 방향(도), 폭, 뚫은 깊이. bare가 아니면 문을 끼운다. off는 문짝이 벽의 가운데에서 비킨 거리 */
export interface Hole {
  at: P2;
  turn?: number;
  w: number;
  h?: number;
  z?: number;
  deep?: number;
  bare?: true;
  leaf?: number;
  off?: number;
  name?: string;
  op?: string;
  exit?: boolean;
  outer?: boolean;
  /** 문이 아니라 창(97차): 온 넓이에 견준 유리의 몫과, 창짝마다의 여는 방식(타입에 적는다) */
  win?: { glazed?: number; panels?: readonly string[]; /** 짝마다의 자리, 나눈 꼴, 나누는 선의 자리(106차 — 세로 틀 둘, 가로 틀 둘) */ seats?: readonly string[]; parts?: string; split?: readonly (number | null)[]; /** 창짝을 속성 세트로(107차 — IFC4.3): 창에, 형식에, 판마다 */ as?: 'own' | 'type' | 'plates'; /** 막힌 창틀의 폭(125차 — 속은 비치는 유리)과, 창틀의 바깥이 개구부보다 사방으로 큰 만큼 */ rim?: number; grow?: number };
  /** 문의 유리의 몫 */
  glazed?: number;
}
/** 옆에서 본 꼴을 옆으로 민 것(97차): at에서 dir(도) 쪽이 가로 x, 위가 z인 점들을 오른쪽에서 왼쪽으로 wide만큼 */
export interface Slope {
  at: P2;
  dir?: number;
  side: readonly P2[];
  wide: number;
}
export interface Thing {
  cls?: string;
  ring?: readonly P2[];
  slope?: Slope;
  voids?: readonly (readonly P2[])[];
  z?: number;
  h?: number;
  holes?: readonly Hole[];
  pt?: string;
  /** 형상을 적지 않는다(119차) */
  ghost?: true;
  /** 개구부 없이 놓은 창이나 문(125차 — 천창과 유리벽 속의 판)의 이름과 창짝 */
  name?: string;
  win?: NonNullable<Hole['win']>;
}
export interface Level {
  name: string;
  z: number;
  entrance?: boolean;
  rooms?: readonly { ring?: readonly P2[]; slope?: Slope; outside?: boolean; /** 정해진 형이 PARKING(136차) */ parking?: boolean; voids?: readonly (readonly P2[])[]; no: string; name?: string; z?: number; h?: number }[];
  things?: readonly Thing[];
  /** 첫 단의 앞에서 dir(도) 쪽으로 오르는 곧은 계단: 오른쪽 귀, 단의 수(위 바닥까지), 단 높이와 너비, 폭 */
  stairs?: readonly { at: P2; dir: number; n: number; rise: number; going: number; wide: number; z?: number; exit?: boolean }[];
}
export const box = (x: number, y: number, w: number, d: number): P2[] => [[x, y], [x + w, y], [x + w, y + d], [x, y + d]];
/** a에서 b까지 두께 t의 벽(가운데 선) */
export function wall([ax, ay]: P2, [bx, by]: P2, t = 200): P2[] {
  const l = Math.hypot(bx - ax, by - ay);
  const [nx, ny] = [((ay - by) / l) * (t / 2), ((bx - ax) / l) * (t / 2)];
  return [[ax - nx, ay - ny], [bx - nx, by - ny], [bx + nx, by + ny], [ax + nx, ay + ny]];
}

export function walkIfc(levels: readonly Level[], { unit = 'mm', turn = 0, at = [0, 0, 0] }: SiteOpts = {}): string {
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
  const props = (own: string, set: string, list: Readonly<Record<string, boolean | undefined>>): void => {
    const told = Object.entries(list).filter(([, v]) => v !== undefined);
    if (told.length) add(`IFCRELDEFINESBYPROPERTIES(${id()},$,$,$,(${own}),${add(`IFCPROPERTYSET(${id()},$,'${set}',$,(${told.map(([k, v]) => add(`IFCPROPERTYSINGLEVALUE('${k}',$,IFCBOOLEAN(${v ? '.T.' : '.F.'}),$)`))}))`)})`);
  };
  const ratio = (own: string, set: string, v: number | undefined): void => {
    if (v !== undefined) add(`IFCRELDEFINESBYPROPERTIES(${id()},$,$,$,(${own}),${add(`IFCPROPERTYSET(${id()},$,'${set}',$,(${add(`IFCPROPERTYSINGLEVALUE('GlazingAreaFraction',$,IFCPOSITIVERATIOMEASURE(${t.R(v)}),$)`)}))`)})`);
  };
  /** 옆에서 본 꼴을 옆으로 민 입체 */
  const slid = ({ at, dir = 0, side, wide }: Slope, z = 0): string => {
    const d = (dir * Math.PI) / 180;
    const line = add(`IFCPOLYLINE((${[...side, side[0]!].map(t.point)}))`);
    return add(`IFCEXTRUDEDAREASOLID(${add(`IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,${line})`)},${add(`IFCAXIS2PLACEMENT3D(${t.point([...at, z])},${t.way([Math.sin(d), 0 - Math.cos(d), 0])},${t.way([Math.cos(d), Math.sin(d), 0])})`)},${t.way([0, 0, 1])},${L(wide)})`);
  };
  const bodyOf = (b: { ring?: readonly P2[]; slope?: Slope; voids?: readonly (readonly P2[])[]; z?: number; h?: number }, h: number): string => t.shape(b.slope ? slid(b.slope, b.z) : t.prism([b.ring!, ...(b.voids ?? [])], b.z ?? 0, b.h ?? h));
  /** 창의 유리의 몫과 창짝 */
  const panelled = (win: string, axis: string, o: { name?: string | undefined; win: NonNullable<Hole['win']> }): void => {
    ratio(win, 'Pset_WindowCommon', o.win.glazed);
    if (o.win.panels && o.win.as) {
      // IFC4.3의 꼴: 창짝마다 속성 세트 하나. 창에, 형식에, 또는 창을 이루는 판마다
      const { as, panels, seats, split, parts } = o.win;
      const word = (name: string, v: string): string => add(`IFCPROPERTYENUMERATEDVALUE('${name}',$,(IFCLABEL('${v}')),$)`);
      const sets = panels.map((p, i) => add(`IFCPROPERTYSET(${id()},$,'Pset_WindowPanelProperties',$,(${word('OperationType', p)}${seats ? `,${word('PanelPosition', seats[i]!)}` : ''}))`));
      const lining = split ? [add(`IFCPROPERTYSET(${id()},$,'Pset_WindowLiningProperties',$,(${split.flatMap((v, k) => (v == null ? [] : [add(`IFCPROPERTYSINGLEVALUE('${['FirstMullionOffset', 'SecondMullionOffset', 'FirstTransomOffset'][k]}',$,IFCNORMALISEDRATIOMEASURE(${t.R(v)}),$)`)]))}))`)] : [];
      const bind = (to: string, s: string): string => add(`IFCRELDEFINESBYPROPERTIES(${id()},$,$,$,(${to}),${s})`);
      if (as !== 'type') for (const s of lining) bind(win, s);
      if (as === 'own') for (const s of sets) bind(win, s);
      if (as === 'plates') add(`IFCRELAGGREGATES(${id()},$,$,$,${win},(${sets.map((s) => ((own) => (bind(own, s), own))(add(`IFCPLATE(${id()},$,$,$,$,${local(axis, place([0, 0, 0]))},$,$,$)`)))}))`);
      add(`IFCRELDEFINESBYTYPE(${id()},$,$,$,(${win}),${add(`IFCWINDOWTYPE(${id()},$,${text(o.name ?? '')},$,$,${as === 'type' ? `(${[...sets, ...lining]})` : '$'},$,$,$,.WINDOW.,.${parts ?? 'DOUBLE_PANEL_VERTICAL'}.,$,$)`)})`);
    } else if (o.win.panels) add(`IFCRELDEFINESBYTYPE(${id()},$,$,$,(${win}),${add(`IFCWINDOWTYPE(${id()},$,${text(o.name ?? '')},$,$,(${[...o.win.panels.map((p, i) => add(`IFCWINDOWPANELPROPERTIES(${id()},$,$,$,.${p}.,.${o.win!.seats?.[i] ?? 'NOTDEFINED'}.,$,$,$)`)), ...(o.win.split ? [add(`IFCWINDOWLININGPROPERTIES(${id()},$,$,$,$,$,$,$,${[2, 3, 0, 1].map((k) => ((v) => (v == null ? '$' : t.R(v)))(o.win!.split![k]))},$,$,$,$)`)] : [])]}),$,$,$,.WINDOW.,${o.win.parts ? `.${o.win.parts}.` : o.win.panels.length === 1 ? '.SINGLE_PANEL.' : o.win.panels.length === 2 ? '.DOUBLE_PANEL_VERTICAL.' : '.NOTDEFINED.'},$,$)`)})`);
  };
  /** 앞에서 본 네모(가로는 배치의 X)의 막힌 창틀과 비치는 유리. 창틀의 폭이 없으면 한 덩어리 */
  const glassy = (w: number, h: number, leaf: number, off: number, { rim = 0, grow: g = 0 }: NonNullable<Hole['win']>): string => {
    const bar = (x: number, z: number, wide: number, high: number, thick = leaf): string => t.prism([box(x, off - thick / 2, wide, thick)], z, high);
    const [x, z, W, H] = [-w / 2 - g, -g, w + 2 * g, h + 2 * g];
    if (!rim) return bar(x, z, W, H);
    const look = (item: string, clear: number): string => (add(`IFCSTYLEDITEM(${item},(${add(`IFCSURFACESTYLE($,.BOTH.,(${add(`IFCSURFACESTYLERENDERING(${add('IFCCOLOURRGB($,0.5,0.6,0.7)')},${t.R(clear)},$,$,$,$,$,$,.NOTDEFINED.)`)}))`)}),$)`), item);
    return [look(bar(x, z, rim, H), 0), look(bar(x + W - rim, z, rim, H), 0), look(bar(x + rim, z, W - 2 * rim, rim), 0), look(bar(x + rim, z + H - rim, W - 2 * rim, rim), 0), look(bar(x + rim / 2, z + rim / 2, W - rim, H - rim, 8), 0.7)].join();
  };
  const floors = levels.map((s) => {
    const p = local(home, place([0, 0, s.z]));
    const own = add(`IFCBUILDINGSTOREY(${id()},$,${text(s.name)},$,$,${p},$,$,.ELEMENT.,${L(s.z)})`);
    props(own, 'Pset_BuildingStoreyCommon', { EntranceLevel: s.entrance });
    const kids: string[] = [];
    const here = (): string => local(p, place([0, 0, 0]));
    for (const b of s.things ?? []) {
      const cls = b.cls ?? 'WALL';
      const tail = cls === 'WINDOW' ? '$,$,$,$,$,$' : cls.startsWith('FURNISHING') ? '$' : `$,${b.pt ? `.${b.pt}.` : '$'}`;
      const spot = here();
      const own_ = add(`IFC${cls}(${id()},$,${b.name ? text(b.name) : '$'},$,${b.name ? text(b.name) : '$'},${spot},${b.ghost ? '$' : bodyOf(b, 2800)},${tail})`);
      kids.push(own_);
      if (b.win) panelled(own_, spot, { name: b.name, win: b.win });
      for (const o of b.holes ?? []) {
        const r = ((o.turn ?? 0) * Math.PI) / 180;
        const axis = local(p, place([...o.at, o.z ?? 0], [Math.cos(r), Math.sin(r), 0]));
        const deep = o.deep ?? 600;
        const hole = add(`IFCOPENINGELEMENT(${id()},$,$,$,$,${axis},${t.shape(t.prism([box(-o.w / 2, -deep / 2, o.w, deep)], 0, o.h ?? 2100))},$,.OPENING.)`);
        add(`IFCRELVOIDSELEMENT(${id()},$,$,$,${own_},${hole})`);
        if (o.bare) continue;
        const leaf = o.leaf ?? 50;
        if (o.win) {
          const win = add(`IFCWINDOW(${id()},$,${text(o.name ?? '')},$,${text(o.name ?? '')},${local(axis, place([0, 0, 0]))},${t.shape(glassy(o.w, o.h ?? 2100, leaf, o.off ?? 0, o.win))},$,${L(o.h ?? 2100)},${L(o.w)},$,$,$)`);
          add(`IFCRELFILLSELEMENT(${id()},$,$,$,${hole},${win})`);
          props(win, 'Pset_WindowCommon', { FireExit: o.exit, IsExternal: o.outer });
          panelled(win, axis, { name: o.name, win: o.win });
          kids.push(win);
          continue;
        }
        const door = add(`IFCDOOR(${id()},$,${text(o.name ?? '')},$,${text(o.name ?? '')},${local(axis, place([0, 0, 0]))},${t.shape(t.prism([box(-o.w / 2, (o.off ?? 0) - leaf / 2, o.w, leaf)], 0, o.h ?? 2100))},$,${L(o.h ?? 2100)},${L(o.w)},$,${o.op ? `.${o.op}.` : '$'},$)`);
        add(`IFCRELFILLSELEMENT(${id()},$,$,$,${hole},${door})`);
        props(door, 'Pset_DoorCommon', { FireExit: o.exit, IsExternal: o.outer });
        ratio(door, 'Pset_DoorCommon', o.glazed);
        kids.push(door);
      }
    }
    for (const c of s.stairs ?? []) {
      const d = (c.dir * Math.PI) / 180;
      const [x, y] = [Math.cos(d), Math.sin(d)];
      const side: P2[] = [[0, 0]];
      for (let i = 0; i < c.n - 1; i++) side.push([i * c.going, (i + 1) * c.rise], [(i + 1) * c.going, (i + 1) * c.rise]);
      const line = add(`IFCPOLYLINE((${[...side, [(c.n - 1) * c.going, (c.n - 2) * c.rise] as P2, [c.going, 0] as P2, side[0]!].map(t.point)}))`);
      const solid = add(`IFCEXTRUDEDAREASOLID(${add(`IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,${line})`)},${add(`IFCAXIS2PLACEMENT3D(${t.point([...c.at, c.z ?? 0])},${t.way([y, 0 - x, 0])},${t.way([x, y, 0])})`)},${t.way([0, 0, 1])},${L(c.wide)})`);
      const own_ = add(`IFCSTAIR(${id()},$,$,$,$,${here()},${t.shape(solid)},$,$)`);
      props(own_, 'Pset_StairCommon', { FireExit: c.exit });
      kids.push(own_);
    }
    const rooms = (s.rooms ?? []).map((r) => add(`IFCSPACE(${id()},$,${text(r.no)},$,$,${here()},${bodyOf(r, 2600)},${text(r.name ?? '')},.ELEMENT.,${r.outside ? '.EXTERNAL.' : r.parking ? '.PARKING.' : '$'},$)`));
    if (kids.length) add(`IFCRELCONTAINEDINSPATIALSTRUCTURE(${id()},$,$,$,(${kids}),${own})`);
    if (rooms.length) add(`IFCRELAGGREGATES(${id()},$,$,$,${own},(${rooms}))`);
    return own;
  });
  add(`IFCRELAGGREGATES(${id()},$,$,$,${hall},(${floors}))`);
  return t.file();
}
