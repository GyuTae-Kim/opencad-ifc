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

/** 면으로 두른 기운 판(mm — 윗면의 높이가 dip, 세로 두께 h)에서 높이 low ~ high(개구부마다 다르면 그 줄)의 개구부들을 차례로 뺀 결과. at만큼 옮기고 turn만큼 돌려 적고, 읽을 때 at을 되돌린다 */
function tilted(ring: P2[], voids: P2[][], dip: (p: P2) => number, h: number, cuts: P2[][], range: P2 | readonly P2[], turn = 0, at = [0, 0, 0]): [boolean[], string[], number] {
  const lines: string[] = [];
  let id = 1000;
  const add = (t: string): string => (lines.push(`#${id}=${t};`), `#${id++}`);
  // 15자리로 적는다: 끝자리가 얽히는 꼴은 개구부 높이의 마지막 자리에도 갈린다
  const R = (n: number): string => ((v) => (Number.isInteger(v) ? `${v}.` : String(v)))(Number(n.toPrecision(15)));
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  const on = ([x, y]: P2): number[] => [x * c - y * s + at[0]!, x * s + y * c + at[1]!];
  const spots = new Map<string, string>();
  const pt = (p: P2, v: number): string => ((k) => spots.get(k) ?? spots.set(k, add(`IFCCARTESIANPOINT((${k}))`)).get(k)!)([...on(p), v + at[2]!].map(R).join());
  const face = (rings: [P2, number][][]): string => add(`IFCFACE((${rings.map((l, i) => add(`IFCFACE${i ? '' : 'OUTER'}BOUND(${add(`IFCPOLYLOOP((${l.map(([p, v]) => pt(p, v))}))`)},.T.)`))}))`);
  const rings = [ring, ...voids.map((v) => [...v].reverse())];
  const faces = [
    face(rings.map((r) => r.map((p) => [p, dip(p)]))),
    face(rings.map((r) => [...r].reverse().map((p) => [p, dip(p) - h]))),
    ...rings.flatMap((r) => r.map((p, i) => ((q) => face([[[p, dip(p) - h], [q, dip(q) - h], [q, dip(q)], [p, dip(p)]]]))(r[(i + 1) % r.length]!))),
  ];
  const main = add(`IFCFACETEDBREP(${add(`IFCCLOSEDSHELL((${faces}))`)})`);
  const opens = cuts.map((r, i) => {
    const n = 500 + 20 * i;
    const [low, high] = (Array.isArray(range[0]) ? range[i] : range) as P2;
    const profile = add(`IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,${add(`IFCPOLYLINE((${[...r, r[0]!].map((p) => add(`IFCCARTESIANPOINT((${on(p).map(R)}))`))}))`)})`);
    const solid = add(`IFCEXTRUDEDAREASOLID(${profile},${add(`IFCAXIS2PLACEMENT3D(${add(`IFCCARTESIANPOINT((0.,0.,${R(at[2]! + low)}))`)},$,$)`)},#2,${R(high - low)})`);
    return `${product('', solid, { cls: 'IFCOPENINGELEMENT', id: n })}\n#${n + 5}=IFCRELVOIDSELEMENT('v${n}',$,$,$,#100,#${n});`;
  });
  const { batch } = run(product(`${lines.join('\n')}\n${opens.join('\n')}`, main, { cls: 'IFCSLAB', repType: 'Brep' }), 'IFC4', { lengthToMetre: 1e-3, shift: at.map((v) => v * 1e-3) as [number, number, number] });
  return [closedOf(batch), batch.warnings.map((w) => w.code), volumeOf(batch)];
}
/** ㄷ자: 가운데 (x, y), 한 변 2r, 위에 2q × (r − q)가 트였다 */
const U = (x: number, y: number, r: number, q: number): P2[] => [[x - r, y - r], [x + r, y - r], [x + r, y + r], [x + q, y + r], [x + q, y + q], [x - q, y + q], [x - q, y + r], [x - r, y + r]];

it('곧은 줄 위에 꼭짓점이 늘어선 판에서 개구부 둘을 차례로 빼도 닫혀 있다(108차)', () => {
  // ㄷ자의 두 귀를 잇는 대각선이 안쪽 귀를 지난다. 판의 옆면에 닿기만 한 상자가 판을 먼저 나누고, 세모가 그 조각을 다시 나눈다
  const ring: P2[] = [[2727, 21403], [8545, 21403], [8545, 27221], [7091, 27221], [7091, 25767], [4181, 25767], [4181, 27221], [2727, 27221]];
  const h = 120 * Math.hypot(1, 0.05);
  const [shut, said, volume] = tilted(ring, [], ([, y]) => -0.05 * (y - 21403), h, [[[2788, 22979], [2928, 22979], [2788, 23573]], box(8545, 21511, 1125, 4356)], [-1000, 1000]);
  const area = 5818 * 5818 - 2910 * 1454 - (140 * 594) / 2;
  expect([shut, said, Math.abs(volume - area * h * 1e-9) < 1e-5]).toEqual([[true], [], true]);
});

it('한 줄에 놓인 세 점을 이은 삼각형이 갈리면, 개구부에서 떨어진 이웃 면도 그 점을 지나게 다시 나눈다(113차)', () => {
  // ㄷ자의 두 귀를 잇는 대각선 위에 안쪽 귀가 놓여 넓이가 0인 삼각형이 있다. 첫 개구부가 그것을 지나고, 대각선의 다른 쪽(밑면)은 개구부의 상자 밖이다
  const dip = ([x, y]: P2): number => 0.3 * ((x - 27905) * Math.cos((156 * Math.PI) / 180) + (y - 32037) * Math.sin((156 * Math.PI) / 180));
  const h = 400 * Math.hypot(1, 0.3);
  const cuts = [box(28628, 34206, 733, 45), box(27905, 32262, 723, 862)];
  const area = 2892 * 2892 - 1446 * 723;
  // 첫 개구부는 ㄷ자의 트인 데에 있어 판과 닿기만 한다
  const bad = [cuts.slice(0, 1), cuts].flatMap((list, i) => {
    const [shut, said, volume] = tilted(U(29351, 33483, 1446, 723), [], dip, h, list, [-2000, 2000], 0.9035777770914137);
    const want = (area - i * 723 * 862) * h * 1e-9;
    return shut[0] && !said.length && Math.abs(volume - want) < 1e-5 ? [] : [`개구부 ${i + 1}: ${shut} ${said} 부피 ${volume} ≠ ${want}`];
  });
  expect(bad).toEqual([]);
});

it('측량 좌표의 기운 판에서 빼는 차례에 따라 끝자리가 얽히면 거꾸로 된 차례로 다시 뺀다(113차)', () => {
  const h = 80 * Math.hypot(1, 0.2);
  const cuts = [box(6662, 2790, 678, 823), [[4125, 4697], [5525, 4697], [4125, 5819]] as P2[], box(6662, 3404, 1017, 3456)];
  const [shut, said, volume] = tilted(U(5644, 4825, 2035, 1018), [box(5034, 4215, 305, 305)], ([, y]) => 0.2 * (y - 2790), h, cuts, [-500 - h, 1314], 0, [2e8, 5e8, 40000]);
  // 판 − 트인 데 − 구멍 − 세모 − 두 상자 + 두 상자가 겹친 데
  const area = 4070 * 4070 - 2036 * 1017 - 305 * 305 - (1400 * 1122) / 2 - 678 * 823 - 1017 * 3456 + 678 * 209;
  expect([shut, said, Math.abs(volume - area * h * 1e-9) < 1e-5]).toEqual([[true], [], true]);
});

it('먼 좌표에서 한 줄에 놓인 고리의 넓이가 반올림만큼 남아도, 그것을 메우던 넓이 0인 조각과 함께 버려 닫혀 있다(127차)', () => {
  // ㄴ자의 두 귀를 잇는 대각선이 꺾인 꼭짓점을 지난다. 판에 닿기만 하는 세모와 상자, 밑에서 100을 판 홈이 그 넓이 0인 삼각형을 가른다
  const [r, x0, y0] = [4232, 6049, 29447];
  const area = 4 * r * r - r * r;
  const want = (area * 200 - 855 * 1858 * 100) * 1e-9;
  const bad = Array.from({ length: 12 }, (_, k) => {
    const [x, y] = [x0 + 731 * k, y0 - 517 * k];
    const ring: P2[] = [[x - r, y - r], [x + r, y - r], [x + r, y], [x, y], [x, y + r], [x - r, y + r]];
    const cuts: P2[][] = [[[x - r, y + r], [x - r + 2489, y + r], [x - r, y + r + 3431]], box(x + r - 855, y - 1858, 1710, 3716), box(x + r, y - r, 2229, 272)];
    const [shut, said, volume] = tilted(ring, [], () => 0, 200, cuts, [[-150, 500], [-700, -100], [-150, -50]], 1.1, [2e8, 5e8, 40000]);
    return shut[0] && !said.length && Math.abs(volume - want) < 1e-4 * want ? '' : `${k}: ${shut} ${said} ${volume} ≠ ${want}`;
  }).filter(Boolean);
  expect(bad).toEqual([]);
});
