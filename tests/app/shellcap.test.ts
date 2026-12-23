/**
 * 판이 얇은 속 빈 설비가 정말 겹쳤는지(51차 — passgeom.ts sunk, shellcap.ts). 답은 같은 자리의 속이 찬 것과 견준 깊이이고, 맞닿기만 한 것·속을 지나는 것·구멍을 지나는 것은 겹치지 않은 것이다.
 * 손으로 적은 IFC에서 끝까지 찾는 것은 clashshell.test.ts
 */
import type { Mesh3d } from 'opencad-viewer3d';
import { describe, expect, it } from 'vitest';
import { clashOf, finish, shapeOf, type Shape } from '../../src/app/clashgeom';
import { fullOf, passesOf, sunk } from '../../src/app/passgeom';
import { capped } from '../../src/app/shellcap';
import { box, cells, elbow, holed, pipe, rect, round, straight, tube, type Cell, type P3, type Section, type Turn } from './solids';

const L = 0.003;
const S = (m: Mesh3d | Mesh3d[]): Shape => finish(shapeOf([m].flat()));
const then = (...t: Turn[]): Turn => (p) => t.reduce((q, f) => f(q), p);
const move = (x: number, y: number, z: number): Turn => (p) => [p[0] + x, p[1] + y, p[2] + z];
const yaw = (deg: number): Turn => ([x, y, z]) => {
  const [c, s] = [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)];
  return [x * c - y * s, x * s + y * c, z];
};
/** 놓는 자세: 그대로, 옆으로 누인 채 거꾸로 돌려 원점에서 1 km, 한 바퀴 넘게 돌린 것 */
const POSES: Turn[] = [(p) => p, then(yaw(197), ([x, y, z]): P3 => [z, x, y], yaw(-31), move(1000, -700, 40)), then(yaw(425), move(3, 90, -5))];
const DUCT = rect(0.4, 0.25);
/** 가지가 +y로 0.5 나온 티. rim을 주면 끝에 그만한 폭의 테두리(2 mm)가 있다 */
const tee = (t: number, to: Turn, rim = 0): Mesh3d => {
  const rims: Cell[] = rim ? [[-0.6, -0.2 - rim, -0.125 - rim, -0.598, 0.2 + rim, 0.125 + rim], [-0.1 - rim, 0.498, -0.075 - rim, 0.1 + rim, 0.5, 0.075 + rim]] : [];
  return cells([[-0.6, -0.2, -0.125, 0.6, 0.2, 0.125], [-0.1, 0, -0.075, 0.1, 0.5, 0.075], ...rims], t ? [[-0.6, -0.2 + t, -0.125 + t, 0.6, 0.2 - t, 0.125 - t], [-0.1 + t, 0, -0.075 + t, 0.1 - t, 0.5, 0.075 - t]] : [], to);
};
/** 옆과 앞에 구멍이 셋 난 상자(공조기의 겉). 앞면이 y 0 */
const casing = (t: number, to: Turn): Mesh3d => cells([[-0.5, -0.4, -0.3, 0.5, 0, 0.3]], t ? [[-0.5 + t, -0.4 + t, -0.3 + t, 0.5 - t, -t, 0.3 - t], [-0.5, -0.3, -0.1, -0.5 + t, -0.1, 0.1], [-0.3, -t, -0.2, -0.1, 0, 0.2], [0.1, -t, -0.2, 0.3, 0, 0.2]] : [], to);
const line = (s: Section | [Section, Section], from: number, to: number, t: number, place: Turn): Mesh3d => (typeof s === 'function' ? straight(s, from, to, t, place) : tube(s, [from, to].map((y): Turn => ([x, , z]) => place([x, y, z])), t));

type Make = (t: number, to: Turn) => Mesh3d | Mesh3d[];
/** 벽: x 0~4, y 0~0.2, z 0~3 */
const wall: Make = (_, to) => box([0, 0, 0], [4, 0.2, 3], to);
const at = (x: number, y: number, z: number, deg = 0): Turn => then(yaw(deg), move(x, y, z));
const run = (from: number, to: number, place: Turn = (p) => p, s: Section | [Section, Section] = DUCT): Make => (t, pose) => line(s, from, to, t, then(place, pose));
const main = run(-1, 1);
/** [이름, 얇은 것, 상대, 상대도 설비인지]. 반올림으로 1.8 mm까지 겹친 것은 맞닿은 것이다 */
const REAL: [string, Make, Make, boolean?][] = [
  ['벽 속에서 끝남', run(-0.8, 0.02, at(1.5, 0, 1.5)), wall],
  ['뒤쪽에서 비스듬히 들어와 끝남', run(-1, 0.02, at(1.5, 0.2, 1.5, 200)), wall],
  ['둥근 것이 벽을 뚫음', run(-1, 1, at(1.5, 0, 1.5, 20), round(0.1)), wall],
  ['벽을 따라 5 mm 묻힘', run(-1, 1, at(1.5, -0.195, 1.5, 90)), wall],
  ['윗변에 걸침', run(-1, 1, at(1.5, 0, 3.115)), wall],
  ['5 mm 판을 뚫음', run(-1, 1, at(1.5, 0, 1.5)), (_, to) => box([0, 0, 0], [4, 0.005, 3], to)],
  ['좁은 구멍에 걸림', run(-1, 1, at(1.5, 0, 1.5)), (_, to) => holed(4, 0.2, 3, [[1.32, 1.68, 1.4, 1.6]], to)],
  ['축소관이 벽 속에서 끝남', run(-0.8, 0.05, at(1.5, 0, 1.5), [DUCT, rect(0.28, 0.2)]), wall],
  ['엘보의 끝이 듦', (t, to) => elbow(DUCT, 0.4, t, 8, then(at(1.5, 0.02, 1.5, 180), to)), wall],
  ['티의 가지가 듦', (t, to) => tee(t, then(at(2, -0.48, 1.5), to)), wall],
  ['테두리 티의 가지가 듦', (t, to) => tee(t, then(at(2, -0.48, 1.5), to), 0.03), wall],
  ['구멍 난 상자가 듦', (t, to) => casing(t, then(at(2, 0.06, 1.5), to)), wall],
  ['속이 찬 관이 옆판을 지남', main, (_, to) => pipe(0.1, 0, 0.03, -1, 1, 24, then(yaw(90), to))],
  ['덕트끼리 엇갈림', main, run(-1, 1, at(0, 0, 0.12, 100)), true],
  ['가지가 옆판을 넘어 듦', run(0.18, 1, (p) => p, rect(0.2, 0.15)), run(-1, 1, yaw(90)), true],
  ['같은 크기를 포갬', run(-1, 0.05), run(-1, 0, yaw(180)), true],
  ['엘보를 덕트가 지남', main, (t, to) => elbow(DUCT, 0.4, t, 8, then(move(0.1, 0, 0.05), to)), true],
  ['테두리 티와 덕트', main, (t, to) => tee(t, then(at(-0.62, 0, 0, -90), to), 0.03), true],
];
const NEAR: [string, Make, Make, boolean?][] = [
  ['벽 앞에서 멈춤', run(-0.8, 0.0018, at(1.5, 0, 1.5)), wall],
  ['벽 뒤에 붙임(축이 거꾸로)', run(-1, 1, at(1.5, 0.3982, 1.5, -90)), wall],
  ['윗변에 놓임', run(-1, 1, at(1.5, 0, 3.1232)), wall],
  ['꼭 맞는 구멍을 지남', run(-1, 1, at(1.5018, 0, 1.5)), (_, to) => holed(4, 0.2, 3, [[1.3, 1.7, 1.375, 1.625]], to)],
  ['엘보의 끝이 벽에 닿음', (t, to) => elbow(DUCT, 0.4, t, 8, then(at(1.5, 0.0018, 1.5, 180), to)), wall],
  ['테두리 티의 가지가 벽에 닿음', (t, to) => tee(t, then(at(2, -0.4982, 1.5), to), 0.03), wall],
  ['구멍 난 상자가 벽에 닿음', (t, to) => casing(t, then(at(2, 0.0018, 1.5), to)), wall],
  ['속이 찬 관이 속을 지남', main, (_, to) => pipe(0, 0, 0.03, -2, 2, 24, to)],
  ['속이 찬 관이 바닥에 놓임', main, (t, to) => pipe(0, -0.0968 + t, 0.03, -2, 2, 24, to)],
  ['가지가 옆판에 맞닿음', run(0.1982, 1, (p) => p, rect(0.2, 0.15)), run(-1, 1, yaw(90)), true],
  ['나란히 붙임', main, run(-1, 1, move(0.3982, 0, 0)), true],
  ['끝끼리 맞닿음', run(-1, 0.0018), run(0, 1), true],
  ['이음 고리를 끼움', main, (t, to) => straight(rect(0.4 + 2 * t, 0.25 + 2 * t), -0.05, 0.05, t, to), true],
  ['큰 덕트 속의 작은 덕트', main, run(-1.2, 1.2, move(0.1, 0, 0), rect(0.1, 0.06)), true],
  ['상자 속의 관', casing, (_, to) => pipe(0, 0, 0.03, -0.38, -0.02, 24, to)],
];
/** 앱과 같은 차례: 판끼리, 얇은 것을 메워서, 상대도 설비면 뒤집어서 */
const found = (a: Shape, b: Shape, both = false): number | null => (finish(clashOf(a, b, L)) ?? finish(sunk(a, b, L)) ?? (both ? finish(sunk(b, a, L)) : null))?.depth ?? null;

describe('얇은 설비의 속을 메워 본 겹침', () => {
  it('속이 찬 것과 같은 깊이로 겹친다', () => {
    let compared = 0;
    for (const [name, run, other, both] of REAL)
      for (const [k, to] of POSES.entries()) {
        const t = [0.0005, 0.0008, 0.002][k]!;
        const want = finish(clashOf(S(run(0, to)), S(other(0, to)), L))!.depth;
        const [a, b] = [S(run(t, to)), S(other(t, to))];
        expect(finish(clashOf(a, b, L)), `${name} ${k}`).toBeNull();
        expect(found(a, b, both), `${name} ${k}`).toBeCloseTo(want, 3);
        if (both) expect(found(b, a, both), `${name} ${k} 거꾸로`).toBeCloseTo(want, 3);
        compared++;
      }
    expect(compared).toBe(54);
  });

  it('맞닿거나 속이나 구멍을 지나는 것은 겹치지 않는다', () => {
    let compared = 0;
    for (const [name, run, other, both] of NEAR)
      for (const [k, to] of POSES.entries()) {
        const t = [0.0005, 0.0008, 0.002][k]!;
        const [a, b] = [S(run(t, to)), S(other(t, to))];
        expect([found(a, b, both), both ? found(b, a, both) : null], `${name} ${k}`).toEqual([null, null]);
        compared++;
      }
    expect(compared).toBe(45);
  });

  it('관통 자리도 같은 셈으로 까닭을 센다', () => {
    const here = POSES[1]!;
    const missOf = (name: string, list: typeof REAL): string | null => finish(passesOf(S(list.find((x) => x[0] === name)![1](0.0008, here)), S(wall(0, here)), false)).miss;
    expect(['벽 속에서 끝남', '벽을 따라 5 mm 묻힘', '윗변에 걸침', '엘보의 끝이 듦', '테두리 티의 가지가 듦'].map((n) => missOf(n, REAL))).toEqual(['end', 'along', 'edge', 'end', 'end']);
    expect(['벽 앞에서 멈춤', '벽 뒤에 붙임(축이 거꾸로)', '윗변에 놓임', '테두리 티의 가지가 벽에 닿음'].map((n) => missOf(n, NEAR))).toEqual([null, null, null, null]);
  });

  it('속이 비지 않은 널과 가는 관은 넣지 않고, 메울 수 없는 것은 판이 들어간 거리를 어림으로 적는다', () => {
    const W = S(wall(0, (p) => p));
    const plate = S(box([1, -0.5, 1], [0.4, 1.2, 0.001]));
    expect([finish(fullOf(plate)), finish(sunk(plate, W, L))]).toEqual([{ it: null, bare: true }, null]);
    // 속이 찬 Ø20 관의 굽은 끝이 2.5 mm, 비스듬한 모서리가 3 mm 넘게 든 것
    for (const deg of [0, 30]) expect(finish(sunk(S(elbow(round(0.01, 16), 0.1, 0, 8, at(1.5, deg ? 0 : 0.0025, 1.5, 180 + deg))), W, L))).toBeNull();
    // 끝이 평평하지 않은 엘보: 끝의 고리가 26°로 꺾여 한 면이 아니다
    const six: Section = (g) => [[-1, -1], [0, -1], [1, -1], [1, 1], [0, 1], [-1, 1]].map(([x, z]) => [x! * (0.2 + g), z! * (0.125 + g)]);
    const bent = (t: number, y: number): Shape => S(tube(six, [0, 1, 2].map((i): Turn => ([x, , z]) => at(1.5, y, 1.5)([x + (i === 1 ? 0.3 : 0), i * 0.4 - 0.8 - (i === 2 ? Math.abs(x) * 0.6 : 0), z])), t));
    const got = finish(sunk(bent(0.001, 0.05), W, L));
    expect([finish(fullOf(bent(0.001, 0.05))).it, got?.rough, got?.kind]).toEqual([null, true, 'cross']);
    expect(got!.depth).toBeCloseTo(0.05, 2);
    expect(finish(sunk(bent(0.001, 0.0018), W, L))).toBeNull();
  });

  it('트인 끝만 막는다: 메운 부피가 속이 찬 것과 같고, 그물이 열렸거나 속이 찬 것은 막지 않는다', () => {
    const to = POSES[1]!;
    for (const make of [(t: number) => elbow(DUCT, 0.4, t, 8, to), (t: number) => tee(t, to), (t: number) => tee(t, to, 0.03), (t: number) => casing(t, to), (t: number) => line([DUCT, round(0.1, 4)], 0, 1, t, to)]) {
      const [thin, solid] = [S(make(0.0008)), S(make(0))];
      expect(finish(fullOf(thin)).it!.vol / solid.vol).toBeCloseTo(1, 3);
      expect(finish(capped(solid.solids[0]!))).toBeNull();
    }
    const shell = S(tee(0.0008, to)).solids[0]!;
    expect(finish(capped({ ...shell, n: shell.n - 1 }))).toBeNull();
  });
});
