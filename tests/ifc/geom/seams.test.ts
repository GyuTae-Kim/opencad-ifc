/** 면으로 두른 입체의 이음매(102차 — seams.ts): 구멍의 가와 바깥 고리의 꼭짓점이 한 직선에 놓인 바닥판이 닫힌 채로 남고, 거기 뚫은 개구부의 부피가 손셈과 같은지 */
import { expect, it } from 'vitest';
import { closedOf, product, productOf, run, volumeOf } from './helpers';

type P2 = [number, number];
const box = (x: number, y: number, w: number, d: number): P2[] => [[x, y], [x + w, y], [x + w, y + d], [x, y + d]];
/** ㄴ자 바닥판(x로 0.2 기움, 세로 두께 0.4)과 그 귀의 줄에 닿은 구멍. faces면 IfcPolygonalFaceSet으로 */
function slab(ring: P2[], hole: P2[], cut: P2[] | null, faces: boolean, extra = false): string {
  const lines: string[] = [];
  let id = 1000;
  const add = (t: string): string => (lines.push(`#${id}=${t};`), `#${id++}`);
  const R = (v: number): string => (Number.isInteger(v) ? `${v}.` : String(v));
  const spots: string[] = [];
  const spot = (x: number, y: number, z: number): number => ((s) => (spots.includes(s) || spots.push(s), spots.indexOf(s) + 1))(`(${[x, y, Number(z.toFixed(12))].map(R)})`);
  const top = ([x, y]: P2): number => spot(x, y, 3 + 0.2 * x);
  const low = ([x, y]: P2): number => spot(x, y, 2.6 + 0.2 * x);
  const side = (r: P2[]): number[][][] => r.map((p, i) => ((q) => [[low(p), low(q), top(q), top(p)]])(r[(i + 1) % r.length]!));
  const inner = [...hole].reverse();
  // 윗면에만 있는 점: 이웃 면이 쓰지 않는다
  const rim = extra ? [ring[0]!, [(ring[0]![0] + ring[1]![0]) / 2, ring[0]![1]] as P2, ...ring.slice(1)] : ring;
  const all = [[rim.map(top), inner.map(top)], [[...ring].reverse().map(low), hole.map(low)], ...side(ring), ...side(inner)];
  const solid = faces
    ? `IFCPOLYGONALFACESET(${add(`IFCCARTESIANPOINTLIST3D((${spots}))`)},.T.,(${all.map(([outer, ...holes]) => add(`IFCINDEXEDPOLYGONALFACE${holes.length ? 'WITHVOIDS' : ''}((${outer})${holes.length ? `,(${holes.map((h) => `(${h})`)})` : ''})`))}),$)`
    : `IFCFACETEDBREP(${add(`IFCCLOSEDSHELL((${all.map((f) => add(`IFCFACE((${f.map((l, i) => add(`IFCFACE${i ? '' : 'OUTER'}BOUND(${add(`IFCPOLYLOOP((${l.map((k) => `@${k}`)}))`)},.T.)`))}))`))}))`)})`;
  const main = add(solid);
  const points = spots.map((s) => add(`IFCCARTESIANPOINT(${s})`));
  let opening = '';
  if (cut) {
    const profile = add(`IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,${add(`IFCPOLYLINE((${[...cut, cut[0]!].map((p) => add(`IFCCARTESIANPOINT((${p.map(R)}))`))}))`)})`);
    opening = `${product('', add(`IFCEXTRUDEDAREASOLID(${profile},#4,#2,10.)`), { cls: 'IFCOPENINGELEMENT', id: 500 })}\n#510=IFCRELVOIDSELEMENT('v',$,$,$,#100,#500);`;
  }
  return product(`${lines.join('\n').replace(/@(\d+)/g, (_, k: string) => points[Number(k) - 1]!)}\n${opening}`, main, { cls: 'IFCSLAB', repType: 'Brep' });
}
/** 어긋난 것들 */
const wrong = (text: string, want: number): string[] => {
  const { batch } = run(text);
  return [...batch.warnings.map((w) => w.code), ...(productOf(batch).status === 'ok' ? [] : ['부분']), ...(closedOf(batch).join() === 'true' ? [] : ['열림']), ...(Math.abs(volumeOf(batch) - want) < 1e-5 ? [] : [`부피 ${volumeOf(batch)} ≠ ${want}`])];
};
/** 네 바퀴의 하나를 돌린다: 어느 점이 빠지는지는 놓인 방향에 달렸다 */
const turned = (r: P2[]): P2[] => r.map(([x, y]) => [0 - y, x]);
const L = turned([[0, 0], [7, 0], [7, 3.5], [3.5, 3.5], [3.5, 7], [0, 7]]);
/** 구멍의 한 변이 귀(3.5, 3.5)에서 나가는 변과 한 줄이다 */
const HOLE = turned(box(2.5, 1.5, 1, 1));
const AREA = 7 * 3.5 + 3.5 * 3.5 - 1;

it('구멍의 가가 바깥 고리의 꼭짓점과 한 직선에 놓인 판이 닫히고, 그 줄에 맞춘 개구부를 뺀 부피가 맞다', () => {
  const cuts: [string, P2[] | null, number][] = [['개구부 없음', null, 0], ['귀의 위를 자름', turned(box(2.5, 3.5, 1, 3.5)), 3.5], ['구멍에 걸침', turned(box(2, 1, 1, 1)), 1 - 0.25], ['가장자리와 구멍을 함께', turned(box(2.5, 0, 1, 7)), 7 - 1], ['떨어진 자리', turned(box(5, 1, 1, 1)), 1]];
  const bad = cuts.flatMap(([name, cut, gone]) => [false, true].flatMap((faces) => wrong(slab(L, HOLE, cut, faces), (AREA - gone) * 0.4).map((w) => `${name} ${faces ? '면 모음' : '껍질'}: ${w}`)));
  // 마름모의 꼭짓점을 잇는 줄에 놓인 구멍
  bad.push(...wrong(slab([[4, 0], [0, 4], [-4, 0], [0, -4]], box(-2, -1, 2, 1), box(-1, 0, 1, 2), false), (32 - 2 - 2) * 0.4));
  expect(bad).toEqual([]);
});

it('이웃 면이 쓰지 않는 곧은 변 가운데의 점은 다시 나눌 때 뺀다', () => {
  // 삼각화가 그 점을 쓰면 이웃과 벌어진다. 점이 있어도 없어도 같은 부피다
  expect([wrong(slab(L, HOLE, null, false, true), AREA * 0.4).filter((w) => w.startsWith('부피')), wrong(slab(box(0, 0, 4, 4), box(1, 1, 1, 1), null, false), 15 * 0.4)]).toEqual([[], []]);
});

it('곧은 줄 위에 꼭짓점이 늘어선 판에서 개구부 둘을 차례로 빼도 닫혀 있다(108차)', () => {
  // ㄷ자의 두 귀를 잇는 대각선이 안쪽 귀를 지난다. 판의 옆면에 닿기만 한 상자가 판을 먼저 나누고, 세모가 그 조각을 다시 나눈다
  const lines: string[] = [];
  let id = 1000;
  const add = (t: string): string => (lines.push(`#${id}=${t};`), `#${id++}`);
  const R = (v: number): string => (Number.isInteger(v) ? `${v}.` : String(v));
  const ring: P2[] = [[2727, 21403], [8545, 21403], [8545, 27221], [7091, 27221], [7091, 25767], [4181, 25767], [4181, 27221], [2727, 27221]];
  const z = ([, y]: P2): number => -0.05 * (y - 21403);
  const h = 120 * Math.hypot(1, 0.05);
  const spots = new Map<string, string>();
  const pt = (p: P2, v: number): string => ((k) => spots.get(k) ?? spots.set(k, add(`IFCCARTESIANPOINT((${k}))`)).get(k)!)([...p, v].map(R).join());
  const face = (l: [P2, number][]): string => add(`IFCFACE((${add(`IFCFACEOUTERBOUND(${add(`IFCPOLYLOOP((${l.map(([p, v]) => pt(p, v))}))`)},.T.)`)}))`);
  const faces = [face(ring.map((p) => [p, z(p)])), face([...ring].reverse().map((p) => [p, z(p) - h])), ...ring.map((p, i) => ((q) => face([[p, z(p) - h], [q, z(q) - h], [q, z(q)], [p, z(p)]]))(ring[(i + 1) % ring.length]!))];
  const main = add(`IFCFACETEDBREP(${add(`IFCCLOSEDSHELL((${faces}))`)})`);
  const cut = (r: P2[], n: number): string => product('', add(`IFCEXTRUDEDAREASOLID(${add(`IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,${add(`IFCPOLYLINE((${[...r, r[0]!].map((p) => add(`IFCCARTESIANPOINT((${p.map(R)}))`))}))`)})`)},${add(`IFCAXIS2PLACEMENT3D(${add('IFCCARTESIANPOINT((0.,0.,-1000.))')},$,$)`)},#2,2000.)`), { cls: 'IFCOPENINGELEMENT', id: n }) + `\n#${n + 5}=IFCRELVOIDSELEMENT('v${n}',$,$,$,#100,#${n});`;
  const opens = [cut([[2788, 22979], [2928, 22979], [2788, 23573]], 500), cut(box(8545, 21511, 1125, 4356), 520)];
  const { batch } = run(product(`${lines.join('\n')}\n${opens.join('\n')}`, main, { cls: 'IFCSLAB', repType: 'Brep' }), 'IFC4', { lengthToMetre: 1e-3 });
  const area = 5818 * 5818 - 2910 * 1454 - (140 * 594) / 2;
  expect([closedOf(batch), batch.warnings, Math.abs(volumeOf(batch) - area * h * 1e-9) < 1e-5]).toEqual([[true], [], true]);
});
