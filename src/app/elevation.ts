/**
 * 입면도 네 방향(85차, 순수 — DOM 없음): 건물의 어느 쪽에서 무엇을 보는지와 그 이름. 창은 elevationdlg.ts, 도면 묶음(drawset.ts)에도 들어간다. 땅 선과 번호는 facade.ts, 처마와 용마루는 levelmarks.ts.
 *
 * - 방향: 「돌리기」에서 고른 각이 있으면 그 각이고, 없으면 벽이 놓인 방향이 하나로 모일 때 그 방향이다(sectionturn.ts wayOf). 결정(2026-12-25): 층 평면은 저절로 돌리지 않지만(좌표가 달라진다)
 *   입면도는 돌린다. 비스듬히 본 벽은 폭을 잴 수 없어 입면도가 아니다. 돌린 각은 저장하기 전에 말하고 표제란에 적는다
 * - 이름: 파일에 북쪽이 적혀 있으면(지도 변환, 없으면 진북) 그 면이 향하는 쪽을 여덟 방위로 적는다. 이웃한 두 면은 늘 직각이라 이름이 겹치지 않는다. 없으면 앞 · 오른쪽 · 뒤 · 왼쪽이고, 앞은 3D 보기처럼 −Y 쪽에서 본 면이다.
 *   차례와 도면 번호는 늘 앞 · 오른쪽 · 뒤 · 왼쪽이라, 북쪽을 고쳐 적어도 같은 면은 같은 번호다
 * - 그리는 것: 건물에 든(IfcBuilding 아래의) 요소에서 밖에서 보이는 모서리. 화면에서 숨긴 것과 숨긴 클래스는 빼고, 층 하나만 보는 중이어도 모든 층을 그린다. 고른 것이나 찾은 것만 보는 중(narrow)이면 그 안의 것만이다
 *   (켜지 않은 층의 평면과 같은 규칙 — cutjobs.ts). 대지에 바로 든 나무와 담은 그리지 않고 센다. 건물에 든 것이 하나도 없는 파일이면 모두 그린다
 * - 재료의 해치(110차): 고르면 보이는 면마다 그 재료의 해치를 넣는다(facadehatch.ts)
 * - 일의 양: 방향마다 가려진 선을 지우는 일(beyond.ts) 한 번. 만든 것은 기억해, 묶음에서 고르기를 바꿔도 다시 셈하지 않는다
 */
import type { ExpressId, ModelIndexData } from '../contracts';
import type { Counted, CutHost, SheetPick } from './cutjobs';
import { drawWhole, floorsIn } from './cutjobs';
import { sectionSavedText, SECTION_DXF_EMPTY, type Drawing } from './dxf';
import { GROUND } from './facade';
import { planElements, type CutAxis, type CutOptions, type CutSide } from './plancut';
import { boundsIn, degText, fromTurn, settle, wayOf } from './sectionturn';
import { northOf } from './sheetdlg';
import { levelFrame } from './turnedcut';

/** 네 면: 자르는 축과 잘라 낸 쪽(보는 사람이 선 쪽), 이름과 파일 이름의 꼬리 */
const SIDES: readonly { axis: CutAxis; side: CutSide; name: string; tail: string }[] = [
  { axis: 1, side: -1, name: '앞쪽 입면도', tail: 'front' },
  { axis: 0, side: 1, name: '오른쪽 입면도', tail: 'right' },
  { axis: 1, side: 1, name: '뒤쪽 입면도', tail: 'back' },
  { axis: 0, side: -1, name: '왼쪽 입면도', tail: 'left' },
];
/** 북쪽부터 시계 방향으로 */
const WINDS: readonly (readonly [name: string, tail: string])[] = [['북측 입면도', 'N'], ['북동측 입면도', 'NE'], ['동측 입면도', 'E'], ['남동측 입면도', 'SE'], ['남측 입면도', 'S'], ['남서측 입면도', 'SW'], ['서측 입면도', 'W'], ['북서측 입면도', 'NW']];
/** 입면도에 그리지 않는 클래스(보이게 켰어도) */
const AIR = /^Ifc(Space|SpatialZone|Opening|Virtual|Annotation|Grid)/;
/** 건물의 맨 앞에서 이만큼 떨어진 데서 본다(m) */
const OFF = 1e-3;

/** 형상에서 찾은 각에서 그물의 반올림을 턴다: 0.001°의 배수와 2e-5°(100 m에서 0.04 mm) 안이면 그 배수다. 도면의 가로는 모형 원점에서 돌린 축을 따라 재므로, 원점이 먼 파일에서는 각이 아주 조금만 달라도 자리가 통째로 밀린다 */
const neat = (deg: number | null): number | null => (deg !== null && Math.abs(deg - Math.round(deg * 1e3) / 1e3) < 2e-5 ? Math.round(deg * 1e3) / 1e3 : deg);
/** 네 면이 향하는 쪽의 이름. north는 위에서 본 도면(X가 오른쪽)에서 북쪽을 가리키는 방향 */
export function sidesOf(turn: number, north: readonly [number, number] | undefined): { name: string; tail: string }[] {
  if (!north) return SIDES.map(({ name, tail }) => ({ name, tail }));
  // 앞이 향하는 쪽의 방위(북쪽에서 시계 방향으로)
  const [x, y] = fromTurn([0, -1, 0], turn);
  const first = Math.round((Math.atan2(x * north[1] - y * north[0], x * north[0] + y * north[1]) * 180) / Math.PI / 45);
  // 앞의 오른쪽은 시계 반대 방향으로 90°다
  return SIDES.map((_, i) => ((w) => ({ name: w[0], tail: w[1] }))(WINDS[(((first - 2 * i) % 8) + 8) % 8]!));
}

export interface Elevations {
  picks: SheetPick[];
  /** 저장하기 전에 말할 것: 이름을 어떻게 지었는지와 돌린 각 */
  notes: string[];
}
/** 입면도 넷. turn은 「돌리기」에서 고른 각(고르지 않았으면 0), narrow면 고른 것이나 찾은 것만 보는 중이다. 그릴 것이 없으면 빈 목록 */
export function elevationsOf(host: CutHost, { turn: chosen, exact, narrow, index }: { turn: number; /** 벽의 방향을 찾지 않고 turn 그대로(90차 — 앞 판을 같은 각으로) */ exact?: boolean; narrow: boolean; index: Pick<ModelIndexData, 'lengthUnit' | 'map' | 'north' | 'shift'> }, counted: Counted): Elevations {
  const { tree, builder, vis } = host;
  const floors = floorsIn(host);
  const whole = drawWhole(host, narrow);
  const scene = whole.scene;
  const drawable = (id: ExpressId): boolean => whole.include(id) && !AIR.test(whole.layer(id));
  let [inside, outside] = [0, 0];
  for (const [id, { meshes }] of scene.products) if (meshes.length && drawable(id) && !GROUND.test(whole.layer(id))) floors.housed(id) ? inside++ : outside++;
  if (!inside && !outside) return { picks: [], notes: [] };
  const include = (id: ExpressId): boolean => drawable(id) && (!inside || GROUND.test(whole.layer(id)) || floors.housed(id));
  const body = (): ReturnType<typeof planElements> => planElements(scene.products, scene.meshes, (id) => include(id) && !GROUND.test(whole.layer(id)), whole.layer);
  // 벽의 방향. 벽이 없거나 한 방향으로 모이지 않으면 모형의 축
  const walls = planElements(scene.products, scene.meshes, (id) => include(id) && whole.layer(id).startsWith('IfcWall'), whole.layer).flatMap((e) => e.meshes);
  const own = chosen || exact ? null : neat(wayOf(walls));
  const turn = chosen || exact ? chosen : settle(own ?? 0, Math.hypot(...((b) => (b ? [b[3] - b[0], b[4] - b[1]] : [0, 0]))(boundsIn(walls, 0))));
  const north = northOf(index, { z: 0, shift: index.shift, toMetre: 1 });
  const names = sidesOf(turn, north);
  let box: ReturnType<typeof boundsIn> | undefined;
  const hidden = [...vis.hidden].filter((id) => builder.products.has(id) && !vis.classHidden(id) && tree.nodeOf(id) >= 0 && (!inside || floors.housed(id))).length;
  const picks = SIDES.map(({ axis, side }, i): SheetPick => {
    const { name, tail } = names[i]!;
    const cut: CutOptions = { z: 0, axis, side, shift: index.shift, toMetre: index.lengthUnit.toMetre, facade: { out: inside ? outside : 0 }, ...(turn ? { frame: levelFrame(turn) } : {}) };
    const made = new Map<string, Drawing | null>();
    return {
      job: { cut, tail: `elevation-${tail}`, empty: SECTION_DXF_EMPTY, saved: sectionSavedText, title: { what: name, ...(turn ? { turn: degText(turn) } : {}) }, face: true },
      on: true,
      other: true,
      turn,
      hidden,
      // 켜를 나누는 것은 입면도에서 재료의 해치다(110차)
      draw: async (layered, stopped, _ceiling, marked = false) => {
        const key = `${marked} ${layered}`;
        if (made.has(key)) return made.get(key)!;
        const marks = marked ? await counted.joinery(stopped) : undefined;
        if (stopped()) return null;
        box ??= boundsIn(body().flatMap((e) => e.meshes), turn);
        if (!box) return null;
        const d = await whole.draw({ ...cut, z: side > 0 ? box[axis + 3]! + OFF : box[axis]! - OFF }, include, stopped, marks, layered);
        if (!stopped()) made.set(key, d);
        return d;
      },
    };
  });
  return {
    picks,
    notes: [
      north ? (index.map ? '방위는 파일에 적힌 지도 좌표의 북쪽에서 셌습니다.' : '방위는 파일에 적힌 진북에서 셌습니다.') : '파일에 북쪽이 적혀 있지 않아 앞 · 오른쪽 · 뒤 · 왼쪽으로 이름을 지었습니다. 앞쪽은 모형의 −Y 쪽에 가까운 면입니다.',
      ...(turn ? [chosen ? `「돌리기」에서 고른 ${degText(turn)}°에 맞춰 봅니다.` : `벽이 놓인 방향에 맞춰 ${degText(turn)}° 돌려 봅니다.`] : own === null && walls.length ? ['벽의 방향이 하나로 모이지 않아 모형의 축을 따라 봅니다. 다른 방향으로 보려면 층 평면이나 단면의 「돌리기」에서 각을 고르세요.'] : []),
    ],
  };
}
