/**
 * 판이 얇은 속 빈 설비가 정말 겹쳤는지(51차 — passgeom.ts sunk, shellcap.ts). 답은 같은 자리의 속이 찬 것과 견준 깊이이고, 맞닿기만 한 것·속을 지나는 것·구멍을 지나는 것은 겹치지 않은 것이다.
 * 살이 두꺼운 것의 깊이도 속이 찬 것으로 잰다(52차 — clashfull.ts). 손으로 적은 IFC에서 끝까지 찾는 것은 clashshell.test.ts
 */
import type { Mesh3d } from 'opencad-viewer3d';
import { describe, expect, it } from 'vitest';
import { solidly } from '../../src/app/clashfull';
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

  it('이웃한 두 옆에 구멍이 나 고리끼리 모서리를 나누는 상자도 빈 데 없이 메운다', () => {
    for (const to of POSES) {
      const [thin, solid] = [S(casing(0.005, to)), S(casing(0, to))];
      const { P } = finish(capped(thin.solids[0]!))!;
      expect(S({ id: 'full', positions: P as unknown as Float32Array, color: [1, 1, 1, 1], closed: true }).vol / solid.vol).toBeCloseTo(1, 4);
    }
  });
});

describe('살이 두꺼운 속 빈 설비의 깊이', () => {
  /** 앱과 같은 차례로 찾은 뒤 다시 잰 깊이(mm)와, 51차까지의 깊이 */
  const depths = (a: Shape, b: Shape, both: boolean, least = L): [number, number] | null => {
    const plain = finish(clashOf(a, b, least));
    const hit = plain ?? finish(sunk(a, b, least)) ?? (both ? finish(sunk(b, a, least)) : null);
    const mm = (m: number): number => Math.round(m * 1e4) / 10;
    return hit && [mm((finish(solidly(a, b, true, both, least, hit, !!plain)) ?? hit).depth), mm(hit.depth)];
  };

  it('판이 얇든 두껍든, 최소 깊이가 얼마든 속이 찬 것과 같다', () => {
    // 살 셋 × 최소 깊이 셋 × 자세 셋이 꼴마다 하나씩 돌아간다
    const tally = { compared: 0, shallow: 0, changed: 0 };
    for (const [n, [name, run, other, both = false]] of REAL.entries()) {
      const m = Math.floor(n / 3);
      const [t, least, to] = [[0.004, 0.009, 0.015][n % 3]!, [0.003, 0.01, 0.025][(n + m) % 3]!, POSES[(n + 2 * m) % 3]!];
      const want = finish(clashOf(S(run(0, to)), S(other(0, to)), least));
      const [a, b] = [S(run(t, to)), S(other(t, to))];
      const got = depths(a, b, both, least);
      const where = `${name} 살 ${t} 최소 ${least}`;
      // 속이 찬 것도 최소 깊이보다 얕으면 나오지 않는다
      if (!want) tally.shallow++;
      expect(got?.[0] ?? null, where).toEqual(want && expect.closeTo(want.depth * 1000, 0));
      if (both) expect(depths(b, a, both, least)?.[0] ?? null, `${where} 거꾸로`).toEqual(want && expect.closeTo(want.depth * 1000, 0));
      if (got && Math.abs(got[0] - got[1]) > 1) tally.changed++;
      tally.compared++;
    }
    expect([tally.compared, tally.shallow, tally.changed]).toEqual([18, 2, 9]);
  });

  it('속에 든 것이 안쪽에서 살에 파고들기만 했으면 파고든 만큼이고, 살을 뚫고 겉까지 나오면 속에 든 굵기다', () => {
    for (const to of POSES) {
      const [conduit, big] = [(bite: number): Shape => S(pipe(0, -0.125 + 0.006 + 0.03 - bite, 0.03, -2, 2, 24, to)), S(line(DUCT, -1, 1, 0.006, to))];
      expect([0.0025, 0.004, 0.008].map((bite) => depths(conduit(bite), big, true))).toEqual([null, [expect.closeTo(4, 0), expect.closeTo(4, 0)], [expect.closeTo(57.8, 0), expect.closeTo(6, 0)]]);
      // 5 mm 소켓에 3.5 mm 꽉 끼운 관(모서리에는 1.17배 큰 공이 든다): 소켓의 바깥에는 닿지 않는다
      const [socket, plug] = [S(line(DUCT, -0.1, 0.05, 0.005, to)), S(line(rect(0.397, 0.247), 0, 1, 0.004, to))];
      expect(depths(plug, socket, true)).toEqual([4.1, 4.1]);
    }
  });

  it('설비만 입체마다 메운다: 형강의 날개 사이나 두 관 사이는 살이 아니고, 트레이와 판 넉 장으로 만든 덕트는 메운다', () => {
    const to = POSES[1]!;
    const many = (list: readonly Mesh3d[]): Shape => S([...list]);
    const web = S(cells([[-1, -0.075, -0.15, 1, 0.075, -0.14], [-1, -0.075, 0.14, 1, 0.075, 0.15], [-1, -0.0035, -0.14, 1, 0.0035, 0.14]], [], to));
    const small = rect(0.1, 0.1);
    expect([0.0008, 0.005].map((t) => depths(S(line(small, -1, 1, t, to)), web, false)?.[0])).toEqual([7, 7]);
    // 관 둘(x -0.3과 0.3)로 된 요소의 사이를 지나는 얇은 벽은 닿지 않고, 관 하나를 자르면 그 관의 굵기다
    const pair = many([-0.3, 0.3].map((x) => straight(round(0.05), -1, 1, 0.005, then(move(x, 0, 0), to))));
    const slab = (x: number): Shape => S(box([x, -2, -1], [0.2, 4, 2], to));
    expect([depths(pair, slab(-0.1), false), depths(pair, slab(0.2), false)?.[0]]).toEqual([null, expect.closeTo(100, -0.4)]);
    // 뚜껑 없는 트레이(폭 400, 높이 100)와 판 넉 장으로 만든 덕트가 벽을 지난다
    const W = S(wall(0, to));
    const there = then(at(1.5, 0, 1.5, 180), to);
    const tray = S(cells([[-0.2, -1, -0.05, 0.2, 1, 0.05]], [[-0.196, -1, -0.046, 0.196, 1, 0.05]], there));
    const plates = many([[-0.2, -0.125, 0.4, 0.004], [-0.2, 0.121, 0.4, 0.004], [-0.2, -0.121, 0.004, 0.242], [0.196, -0.121, 0.004, 0.242]].map(([x, z, w, h]) => box([x!, -1, z!], [w!, 2, h!], there)));
    expect([depths(tray, W, false)?.[0], depths(plates, W, false)?.[0]]).toEqual([100, 200]);
    // ㄱ자로 생긴 두꺼운 기기의 안쪽은 속이 아니다
    const ell = S(cells([[-0.3, -0.5, -0.3, 0.3, 0.5, 0], [-0.3, -0.5, 0, 0, 0.5, 0.3]], [], to));
    expect(depths(ell, S(box([-0.02, -0.1, -0.02], [0.4, 0.2, 0.4], to)), false)).toEqual([expect.closeTo(23.4, -0.5), expect.closeTo(23.4, -0.5)]);
  });

  it('두 번 넣은 속 빈 것도 속이 찬 것의 깊이이고, 관통 자리의 깊이와 같다', () => {
    const to = POSES[2]!;
    const duct = (t: number): Shape => S(line(DUCT, -1, 1, t, then(at(1.5, 0, 1.5), to)));
    const [one, two, W] = [duct(0.005), duct(0.005), S(wall(0, to))];
    expect([finish(clashOf(one, two, L))!.kind, depths(one, two, true)]).toEqual(['same', [250, 5.9]]);
    expect([finish(passesOf(one, W, false)).list.map((x) => Math.round(x.depth * 1000)), depths(one, W, false)]).toEqual([[200], [200, 5.9]]);
  });
});
