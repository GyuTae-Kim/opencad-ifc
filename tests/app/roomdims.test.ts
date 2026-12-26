/**
 * 층 평면의 방 안 치수(78차 — roomdims.ts, 81차 벽마다의 길이와 안벽의 문 — roomsides.ts · sidetags.ts). 층은 벽의 표(자리와 길이, mm)로 짓고 답은 그 표에서 손으로 셈한 것이다. 치수선 · 빗금 · 글을 자리로만 짝지어 되읽는다.
 * 화면에서 켜고 저장하는 길은 planmore.test.ts
 */
import { describe, expect, it } from 'vitest';
import { innerText } from '../../src/app/dxf';
import { toEnd, type PlanCut } from '../../src/app/plancut';
import { roomDims, type RoomCounts } from '../../src/app/roomdims';
import { PLAIN, type Lettering, type Room, type RoomText, type TextLine } from '../../src/app/roomtext';
import { holesIn, lengthsOf, SideTags, Taken, type Zone } from '../../src/app/sidetags';
import { wallsOf } from '../../src/app/walldims';

type P2 = [number, number];
/** 잘린 것 하나: 클래스와 고리들(바깥, 구멍…) */
type Part = [layer: string, loops: P2[][], /** 같은 요소의 다른 토막들 */ ...more: P2[][][]];
const box = (x: number, y: number, w: number, h: number, layer = 'IfcWall'): Part => [layer, [[[x, y], [x + w, y], [x + w, y + h], [x, y + h]]]];
/** 두께 200인 네모 집 */
const ring = (w: number, h: number, x = 0, y = 0): Part[] => [box(x, y, w, 200), box(x, y + h - 200, w, 200), box(x, y + 200, 200, h - 400), box(x + w - 200, y + 200, 200, h - 400)];
/** 안쪽이 이 다각형(반시계)인 두께 200의 벽 하나 */
const around = (inner: P2[]): Part => {
  const at = (i: number): P2 => inner[(i + inner.length) % inner.length]!;
  const out = (a: P2, b: P2): P2 => [(b[1] - a[1]) / Math.hypot(b[0] - a[0], b[1] - a[1]), (a[0] - b[0]) / Math.hypot(b[0] - a[0], b[1] - a[1])];
  return ['IfcWall', [inner.map((p, i): P2 => {
    const [m, n] = [out(at(i - 1), p), out(p, at(i + 1))];
    const f = 200 / (1 + m[0] * n[0] + m[1] * n[1]);
    return [p[0] + (m[0] + n[0]) * f, p[1] + (m[1] + n[1]) * f];
  }), inner]];
};
/** 세로 벽 하나를 문의 자리들(벽의 아래 끝에서)로 끊은 것 */
const cut = (x: number, y: number, w: number, h: number, ...holes: P2[]): Part => {
  const ends = [0, ...holes.flat(), h];
  return ['IfcWall', ...holes.concat([[h, h]]).map((_, i) => box(x, y + ends[i * 2]!, w, ends[i * 2 + 1]! - ends[i * 2]!)[1])] as Part;
};
const space = (id: number, x: number, y: number, w: number, h: number): Room => ({ id, layer: 'IfcSpace', region: [[x, y, x + w, y, x + w, y + h, x, y + h]], at: [x + w / 2, y + h / 2], rows: [['101', 1]], trimmed: false });

interface Opts { spaces?: Room[]; rooms?: RoomText[]; swings?: PlanCut['swings']; pen?: Lettering; deg?: number; k?: number }
interface Got { values: string[]; counts: RoomCounts; lines: { a: P2; b: P2; cuts: number }[]; texts: TextLine[] }
/** 치수를 놓고 되읽는다. 값마다 그 글 밑의 두 빗금 사이가 적힌 값과 같은지까지 본다. deg만큼 돌리고 단위 하나가 k⁻¹ mm인 도면 */
function read(parts: Part[], { spaces = [], rooms, swings, pen = PLAIN, deg = 0, k = 1 }: Opts = {}): Got {
  const [c, s] = [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)];
  const turn = (p: readonly number[]): number[] => p.map((_, i) => (i % 2 ? (p[i - 1]! * s + p[i]! * c) * k : (p[i]! * c - p[i + 1]! * s) * k));
  const all = parts.map(([layer, ...regions], i) => ({ id: i + 1, layer, regions: regions.map((r) => r.map((l) => turn(l.flat()))) }));
  const plan: PlanCut = { z: 0, axis: 2, at: 0, bounds: null, swings, fills: all.filter((e) => !/Door|Plate/.test(e.layer)), elements: all.map((e) => ({ id: e.id, layer: e.layer, lines: e.regions.flat().map((points) => ({ points, closed: true })) })) };
  const toMetre = 1e-3 / k;
  const { dims, counts } = toEnd(toEnd(roomDims(plan, toEnd(wallsOf(plan, { shift: [0, 0, 0], toMetre }, 2)), spaces.map((r) => ({ ...r, region: r.region.map(turn) }))))(pen, rooms, undefined));
  const lines: Got['lines'] = [];
  const bad: string[] = [];
  for (const t of dims.texts) {
    const [u, v] = [Math.cos(((t.turn ?? 0) * Math.PI) / 180), Math.sin(((t.turn ?? 0) * Math.PI) / 180)];
    const local = dims.lines.map(({ points: p }) => [0, 2].map((i): P2 => [(p[i]! - t.x) * u + (p[i + 1]! - t.y) * v, (p[i + 1]! - t.y) * u - (p[i]! - t.x) * v]) as [P2, P2]);
    // 짧은 구간의 글은 줄에서 떼어 적는다: 글 밑의 선에서 지시선을 따라 줄로 내려간다
    const under = local.find(([a, b]) => Math.abs(a[1] + t.height * 0.65) + Math.abs(b[1] + t.height * 0.65) < 1e-3 && (a[0] < 0) !== (b[0] < 0));
    const lead = under && local.find(([a, b]) => Math.abs(a[0] - b[0]) < 1e-3 && a[1] < b[1] - 1 && Math.hypot(b[0] - under[0][0], b[1] - under[0][1]) < 1e-3);
    const [x0, y] = lead ? lead[0] : [0, -t.height / 2 - (pen.least ? 0.088 : 0.06) * pen.size / toMetre];
    const on = local.filter(([a, b]) => Math.abs((a[1] + b[1]) / 2 - y) < 1e-6 * t.height);
    const ticks = on.filter(([a, b]) => Math.abs(a[1] - b[1]) > t.height / 100 && a[1] < b[1] === a[0] < b[0]).map(([a, b]) => (a[0] + b[0]) / 2);
    const [l, r] = [ticks.filter((x) => x < x0).reduce((m, x) => Math.max(m, x), -Infinity), ticks.filter((x) => x > x0).reduce((m, x) => Math.min(m, x), Infinity)];
    if (k === 1 && Math.abs(r - l - Number(t.text)) > 0.051) bad.push(`${t.text} ≠ ${r - l}`);
    const back = (x: number): P2 => [t.x + x * u - y * v, t.y + x * v + y * u];
    lines.push({ a: back(l), b: back(r), cuts: on.filter(([a, b]) => Math.abs(a[1] - b[1]) <= t.height / 100 && a[0] > l - 1 && b[0] < r + 1).length - 1 });
  }
  expect(bad).toEqual([]);
  return { values: dims.texts.map((t) => t.text).sort((a, b) => Number(a) - Number(b)), counts, lines, texts: dims.texts };
}
const none = { rooms: 0, values: 0, walled: 0, holes: 0, lost: 0, vague: 0, bare: 0, tight: 0, off: 0, most: 0 };

describe('방 안 치수', () => {
  it('방마다 폭과 깊이를 벽면에서 벽면까지 적는다. 방 요소가 없어도 되고, 돌린 집도 같다', () => {
    const plain = read(ring(5000, 4000));
    expect([plain.values, plain.counts]).toEqual([['3600', '4600'], { ...none, rooms: 1, values: 2 }]);
    expect(plain.lines.map(({ a, b }) => [a, b].map((p) => p.map((v) => Math.round(v))))).toEqual([[[expect.any(Number), 200], [expect.any(Number), 3800]], [[200, expect.any(Number)], [4800, expect.any(Number)]]]);
    expect(read([...ring(5000, 4000), box(2200, 200, 100, 3600)]).values).toEqual(['2000', '2500', '3600', '3600']);
    const turned = read(ring(5000, 4000), { deg: 33.3 });
    expect([turned.values, turned.texts.map((t) => Math.round(t.turn! * 10) / 10)]).toEqual([['3600', '4600'], [-56.7, 33.3]]);
    expect(read(ring(5000, 4000), { k: 1 / 304.8 }).values.sort()).toEqual(['~11\'-9 23/32"', '~15\'-1 3/32"']);
  });

  it('기둥 · 귀의 샤프트 · 문이 난 벽 · 두 겹 벽 · 붙인 마감은 폭을 바꾸거나 바꾸지 않는다', () => {
    const cases: [string, Part[], string][] = [
      ['벽에서 나온 기둥과 가운데 기둥', [...ring(5000, 4000), box(2200, 200, 600, 500, 'IfcColumn'), box(2400, 1800, 500, 500, 'IfcColumn')], '3600 4600'],
      ['귀의 샤프트(깊이의 4분의 1)', [...ring(6000, 5000), box(200, 4000, 900, 100), box(1000, 4100, 100, 700)], '4600 5600'],
      ['칸막이의 문(벽이 두 토막)', [...ring(5000, 4000), box(2200, 200, 100, 1100), box(2200, 2200, 100, 1600), box(2230, 1300, 40, 900, 'IfcDoor')], '900 1100 2000 2500 3600 3600'],
      ['사이가 빈 두 겹 벽', [...ring(5000, 4000), ...ring(4400, 3400, 300, 300)], '3000 4000'],
      ['벽에 붙인 석고보드', [...ring(5000, 4000), box(200, 200, 12.5, 3600, 'IfcCovering'), box(4787.5, 200, 12.5, 3600, 'IfcCovering')], '3600 4575'],
      ['한쪽 벽감', [box(0, 0, 5000, 200), box(0, 3800, 5000, 200), box(0, 200, 200, 3600), box(4800, 200, 200, 1200), box(4800, 2400, 200, 1400), box(5000, 1200, 600, 200), box(5000, 2400, 600, 200), box(5600, 1200, 200, 1400)], '3600 4600'],
    ];
    expect(cases.map(([name, parts]) => [name, read(parts).values.join(' ')])).toEqual(cases.map(([name, , want]) => [name, want]));
  });

  it('폭이나 깊이를 하나로 말할 수 없는 방이 곧은 벽으로 닫혔으면 벽마다의 길이를, 아니면 말할 수 있는 쪽만 넣고 센다', () => {
    const half: P2[] = Array.from({ length: 11 }, (_, i): P2 => [4000 + 2000 * Math.sin(((i + 1) * Math.PI) / 12), 2000 - 2000 * Math.cos(((i + 1) * Math.PI) / 12)]);
    const cases: [string, Part[], string, walled?: boolean][] = [
      ['ㄱ자', [around([[0, 0], [6000, 0], [6000, 2300], [3200, 2300], [3200, 4700], [0, 4700]])], '2300 2400 2800 3200 4700 6000', true],
      ['ㄷ자', [around([[0, 0], [6000, 0], [6000, 4000], [4000, 4000], [4000, 1500], [2000, 1500], [2000, 4000], [0, 4000]])], '2000 2000 2000 2500 2500 4000 4000 6000', true],
      ['넓게 파낸 ㄷ자: 말한 깊이가 방의 전체가 아님', [around([[0, 0], [10000, 0], [10000, 4000], [8800, 4000], [8800, 2500], [1200, 2500], [1200, 4000], [0, 4000]])], '1200 1200 1500 1500 2500 4000 4000 7600 10000', true],
      ['여섯모', [around([[0, 0], [3000, 0], [4500, 2598.0762], [3000, 5196.1524], [0, 5196.1524], [-1500, 2598.0762]])], '3000 3000 3000 3000 3000 3000', true],
      ['두 벽만 나란함', [around([[0, 0], [5000, 0], [4000, 4000], [0, 4000]])], '4000 4000 4123.1 5000', true],
      ['한쪽이 굽음', [around([[0, 0], [4000, 0], ...half, [4000, 4000], [0, 4000]])], '4000'],
      ['한쪽이 유리', [box(0, 0, 5000, 200), box(0, 3800, 5000, 200), box(0, 200, 200, 3600), box(4900, 200, 20, 3600, 'IfcPlate')], '3600'],
      ['1° 기운 벽', [box(0, 0, 5200, 200), box(0, 3800, 5200, 200), box(0, 200, 200, 3600), ['IfcWall', [[[4800, 200], [5000, 200], [5063, 3800], [4863, 3800]]]]], '3600 3600.6 4600 4663', true],
      // 왼쪽 벽이 문으로 끊긴 줄에서도 오른쪽 벽면은 보인다: 귀에서 좁아진 폭 2230으로 읽지 않는다
      ['반쯤 좁아지고 양쪽에 문', [box(0, 0, 3200, 200), box(0, 4010, 3200, 200), box(0, 200, 200, 400), box(0, 1500, 200, 2510), box(3000, 200, 200, 200), box(3000, 1300, 200, 2710), box(80, 600, 40, 900, 'IfcDoor'), box(3080, 400, 40, 900, 'IfcDoor'), box(200, 2000, 570, 100), box(670, 2100, 100, 1910)], '570 1800 2010 2230 2800 3810', true],
    ];
    expect(cases.map(([name, parts]) => { const { values, counts } = read(parts); return [name, values.join(' '), counts.vague, counts.walled, counts.tight]; })).toEqual(cases.map(([name, , want, walled]) => [name, want, walled ? 0 : 1, walled ? 1 : 0, 0]));
    // 0.1°는 3.6 m에 6 mm라 한 폭이다: 줄이 놓인 자리의 값
    const slight = read([box(0, 0, 5200, 200), box(0, 3800, 5200, 200), box(0, 200, 200, 3600), ['IfcWall', [[[4800, 200], [5000, 200], [4993.7, 3800], [4793.7, 3800]]]]]);
    expect([slight.counts.vague, slight.values.map((v) => Math.abs(Number(v) - 4597) < 3.2 || v === '3600')]).toEqual([0, [true, true]]);
  });

  it('얕은 샤프트가 있는 방에서 건너편의 문을 지나는 줄을 샤프트 앞의 폭으로 세지 않는다', () => {
    // 안쪽 3000 × 2400. 오른쪽 벽에 폭 900의 문, 그 아래 귀에 벽에서 400 나온 샤프트(높이 tall)
    const shaft = (tall: number): Part[] => [box(2800, 200, 100, tall), box(2900, 100 + tall, 300, 100)];
    const door = box(3260, 1300, 40, 900, 'IfcDoor');
    const apart = [...ring(3400, 2800).slice(0, 3), box(3200, 200, 200, 1100), box(3200, 2200, 200, 400), door];
    const one: Part[] = [['IfcWall', [[[3400, 1300], [3200, 1300], [3200, 200], [200, 200], [200, 2600], [3200, 2600], [3200, 2200], [3400, 2200], [3400, 2800], [0, 2800], [0, 0], [3400, 0]]]], door];
    for (const [name, walls] of [['문 양옆이 다른 벽', apart], ['한 벽에 뚫은 문', one]] as const) {
      const [half, low] = [read([...walls, ...shaft(960)]), read([...walls, ...shaft(500)])];
      expect([name, half.values[half.values.length - 1], half.counts.walled, low.values]).toEqual([name, '3000', 1, ['2400', '3000']]);
    }
  });

  it('트인 데서 이어진 방은 통째로 보고, 통째로 말할 수 없으면 방 요소마다 본다. 벽이 두르지 않은 방 요소는 센다', () => {
    const open = [space(1, 200, 200, 4000, 3600), space(2, 4200, 200, 4600, 3600)];
    expect(read(ring(9000, 4000), { spaces: open }).values).toEqual(['3600', '8600']);
    // 거실(4600 × 3600)의 벽이 트여 폭 1200인 복도로 이어진다. 복도의 한쪽 끝은 거실이다
    const hall: Part[] = [box(0, 0, 9000, 200), box(0, 200, 200, 3800), box(200, 3800, 4800, 200), box(4800, 1600, 200, 2200), box(4800, 1400, 4200, 200), box(8800, 200, 200, 1200)];
    const parted = read(hall, { spaces: [space(1, 200, 200, 4600, 3600), space(2, 4800, 200, 4000, 1200)] });
    // 복도의 긴 벽들은 전체의 벽마다의 길이로 말한다: 아래벽 8600, 거실에서 꺾인 벽 2200(복도 벽의 두께 200까지), 복도의 위벽 4000
    expect([parted.values, parted.counts.vague, parted.counts.walled]).toEqual([['1200', '2400', '3600', '4000', '4600', '8600'], 0, 1]);
    const bare = read(ring(5000, 4000).slice(0, 3), { spaces: [space(1, 200, 200, 4600, 3600)] });
    expect([bare.values, bare.counts.bare]).toEqual([[], 1]);
    expect(read([], { spaces: [space(1, 0, 0, 1, 1)] }).counts).toEqual({ ...none, bare: 1 });
  });

  it('긴 건물의 끝 방과 멀리 떨어진 건물의 방도 빠뜨리지 않는다', () => {
    // 200 m를 지나는 바깥벽의 끝에 너비 3 m와 2 m인 방. 다른 건물은 대각선으로 150 m 밖에 있다
    const long = [...ring(200_000, 4000), box(194_700, 200, 100, 3600), box(197_700, 200, 100, 3600)];
    expect(read([...long, ...ring(3000, 2500, 250_000, 150_000)]).values).toEqual(['2000', '2100', '2600', '2900', '3600', '3600', '3600', '194500']);
  });

  it('방 요소의 윤곽이 벽면과 다르면 벽면 사이를 적고 얼마나 다른지 말한다', () => {
    const { values, counts } = read(ring(5000, 4000), { spaces: [space(1, 100, 100, 4800, 3800)] });
    expect([values, counts.off, counts.most.toFixed(4)]).toEqual([['3600', '4600'], 1, '0.2000']);
    expect(read(ring(5000, 4000), { spaces: [space(1, 200, 200, 4600, 3600)] }).counts.off).toBe(0);
    // 폭은 같지만 옆으로 0.1 m 밀린 윤곽: 한쪽은 벽 속이고 다른 쪽은 못 미친다(100차)
    expect(((c) => [c.off, c.most.toFixed(4)])(read(ring(5000, 4000), { spaces: [space(1, 100, 200, 4600, 3600)] }).counts)).toEqual([1, '0.1000']);
    const said = innerText({ ...none, rooms: 3, values: 5, walled: 1, holes: 2, lost: 1, vague: 1, bare: 2, tight: 1, off: 1, most: 0.2 }, { name: 'mm', toMetre: 1e-3 } as never).map(([, t]) => t.split(/[.(]/)[0]);
    expect(said).toEqual(['방 3개에 안쪽 치수 5개를 넣었습니다', '방 1개는 폭과 깊이만으로 말할 수 없어 벽마다의 길이를 넣었습니다', '안벽의 문과 개구부 2개에 가까운 벽의 귀에서 떨어진 거리와 폭을 넣었습니다', '안벽의 문과 개구부 1개는 글자가 들어갈 자리가 없거나 벽의 귀를 알 수 없어, 떨어진 거리를 넣지 못했습니다', '방 1개는 폭이나 깊이를 하나로 말할 수 없어 그 치수를 넣지 않았습니다', '방 2개는 벽으로 둘러싸이지 않아 안쪽 치수를 넣지 않았습니다', '방 1개는 글자가 들어갈 자리가 없어 안쪽 치수를 다 넣지 못했습니다', '방 1개는 파일에 적힌 방의 윤곽이 벽면과 다릅니다']);
    expect(innerText(none, { name: 'mm', toMetre: 1e-3 } as never)).toEqual([['warn', '벽으로 둘러싸인 방이 없어 안쪽 치수를 넣지 않았습니다.']]);
  });

  it('글은 방의 글과 문 열림을 비켜 놓고, 비킬 데가 없으면 줄을 끊거나 줄이거나 뺀다', () => {
    /** 방의 글: 가운데 (x, y), 너비 w · 높이 h인 한 줄 */
    const said = (x: number, y: number, w: number, h: number): RoomText[] => [{ id: 9, layer: 'IfcSpace', lines: [{ text: 'x', x, y, width: w, height: h }] }];
    const clash = (g: Got, x0: number, y0: number, x1: number, y1: number): boolean =>
      g.texts.some((t) => { const [w, h] = t.turn ? [t.height, t.width] : [t.width, t.height]; return t.x - w / 2 < x1 && t.x + w / 2 > x0 && t.y - h / 2 < y1 && t.y + h / 2 > y0; });
    // 넓은 방: 줄도 글도 방의 글을 비킨다
    const wide = read(ring(5000, 4000), { rooms: said(2500, 2000, 1500, 900) });
    expect([wide.values, wide.lines.map((l) => l.cuts), clash(wide, 1750, 1550, 3250, 2450)]).toEqual([['3600', '4600'], [0, 0], false]);
    // 방의 글이 폭을 거의 채운다: 세로줄을 글에서 끊는다
    const narrow = read(ring(2400, 4000), { rooms: said(1200, 2000, 1900, 900) });
    expect([narrow.values, narrow.lines.map((l) => l.cuts).sort(), clash(narrow, 250, 1550, 2150, 2450)]).toEqual([['2000', '3600'], [0, 1], false]);
    // 작은 축척의 큰 글이 벽을 넘어 옆방에 놓이지 않는다: 1.3 m인 가운데 방에는 0.5 m 높이의 가로 글이 줄과 함께 들지 않는 자리가 많다
    const pen: Lettering = { ...PLAIN, size: 2.5, least: 0.64 };
    const three = read([...ring(6000, 5200), box(200, 1800, 5600, 100), box(200, 3200, 5600, 100)], { pen, rooms: said(3000, 2550, 2400, 700) });
    const cells = [[200, 1800], [1900, 3200], [3300, 5000]] as const;
    const out = three.texts.filter((t, i) => { const at = (three.lines[i]!.a[1] + three.lines[i]!.b[1]) / 2; const [lo, hi] = cells.find(([a, b]) => at > a - 1 && at < b + 1)!; const h = t.turn ? t.width : t.height; return t.y - h / 2 < lo || t.y + h / 2 > hi; });
    expect([three.counts.rooms, out]).toEqual([3, []]);
    // 문이 방을 거의 다 쓸면 글을 줄이고, 종이에서 읽을 수 없게 되면 뺀다
    const swings: PlanCut['swings'] = [{ id: 5, layer: 'IfcDoor', leaves: [{ hinge: [200, 200], tip: [200, 1100], radius: 900, from: 0, to: 90 }] }];
    const small = read(ring(1500, 1700), { swings });
    expect([small.values, small.texts.some((t) => t.height < 200), small.counts.tight]).toEqual([['1100', '1300'], true, 0]);
    const paper = read(ring(1500, 1700), { swings, pen });
    expect([paper.values, paper.counts]).toEqual([[], { ...none, tight: 1 }]);
  });

  /** 값마다 두 빗금의 자리(정수 mm) */
  const spots = (g: Got): string[] => g.lines.map(({ a, b }, i) => `${g.texts[i]!.text} ${a.map(Math.round)} ${b.map(Math.round)}`).sort();
  /** 세로 안벽(x 2200 ~ 2300)의 문 하나가 어디서 어디까지 적혔는지: 벽을 따라간 자리만 */
  const along = (parts: Part[], opts?: Opts): string[] => { const g = read(parts, opts); return g.lines.filter((_, i) => !['2000', '2500', '3600'].includes(g.texts[i]!.text)).map(({ a, b }) => [a[1], b[1]].map(Math.round).join('-')).sort(); };

  it('안벽의 문은 가까운 귀에서 문설주까지와 폭을 한 줄에 적는다. 벽 하나를 뚫었든 두 토막이든 귀에 붙었든 같고, 바깥벽의 문과 창은 적지 않는다', () => {
    const door = (y: number, h = 900): Part => box(2230, y, 40, h, 'IfcDoor');
    const house = ring(5000, 4000);
    const cases: [string, Part[], string[]][] = [
      ['벽 하나를 뚫음', [...house, cut(2200, 200, 100, 3600, [1000, 1900]), door(1200)], ['1200-2100', '200-1200']],
      ['두 토막', [...house, box(2200, 200, 100, 1000), box(2200, 2100, 100, 1700), door(1200)], ['1200-2100', '200-1200']],
      ['귀에서 100', [...house, cut(2200, 200, 100, 3600, [2600, 3500]), door(2800)], ['2800-3700', '3700-3800']],
      ['귀에 붙음', [...house, box(2200, 200, 100, 2700), door(2900)], ['2900-3800']],
      ['문이 없는 통로', [...house, cut(2200, 200, 100, 3600, [1100, 2100])], ['1300-2300', '200-1300']],
      ['세 켜로 적은 벽', [...house, cut(2200, 200, 12.5, 3600, [1000, 1900]), cut(2212.5, 200, 75, 3600, [1000, 1900]), cut(2287.5, 200, 12.5, 3600, [1000, 1900]), door(1200)], ['1200-2100', '200-1200']],
      ['벽에서 나온 기둥이 먼저 막음', [...house, cut(2200, 200, 100, 3600, [900, 1800]), door(1100), box(1900, 200, 300, 500, 'IfcColumn'), box(2300, 200, 300, 500, 'IfcColumn')], ['1100-2000', '700-1100']],
      ['바깥벽의 문', [box(0, 0, 5000, 200), box(0, 3800, 5000, 200), cut(0, 200, 200, 3600, [900, 1800]), box(60, 1100, 60, 900, 'IfcDoor'), box(4800, 200, 200, 3600), box(2200, 200, 100, 3600)], []],
    ];
    expect(cases.map(([name, parts]) => [name, along(parts), read(parts).counts.lost])).toEqual(cases.map(([name, , want]) => [name, want, 0]));
    // 돌린 집: 귀에서 60 떨어진 통로(그 벽면은 칸보다 좁아 보이지 않는다)와, 귀에 붙은 문과 귀에서 120인 문 사이에 남은 벽면
    const corner: Part[] = [...ring(5000, 4700), box(2200, 3200, 100, 1300), box(2230, 2300, 40, 900, 'IfcDoor'), box(2200, 2200, 220, 100), box(3320, 2200, 1480, 100), box(2420, 2230, 900, 40, 'IfcDoor')];
    for (const deg of [0, 27, 61]) {
      expect([deg, read([...house, cut(2200, 200, 100, 3600, [60, 960])], { deg }).values]).toEqual([deg, ['60', '900', '2000', '2500', '3600', '3600']]);
      const { values, counts } = read(corner, { deg });
      expect([deg, ['120', '900', '2000', '2200', '2300', '2500', '2600', '4300', '4600'].filter((v) => !values.includes(v)), counts.holes, counts.vague]).toEqual([deg, [], 2, 0]);
    }
    // 문 열림이 있는 방을 피해 다른 쪽 방에 적는다
    const swings: PlanCut['swings'] = [{ id: 9, layer: 'IfcDoor', leaves: [{ hinge: [2200, 1200], tip: [1300, 1200], radius: 900, from: 90, to: 180 }] }];
    expect(read(cases[0]![1], { swings }).lines.filter(({ a, b }) => Math.abs(a[0] - b[0]) < 1 && b[1] - a[1] < 1500 && a[0] < 2200)).toEqual([]);
  });

  it('귀 양쪽의 벽에 모두 귀 가까이 개구부가 있어 남은 벽 조각이 칸보다 좁아도, 길이는 문설주가 아니라 귀에서 잰다(81차 검토)', () => {
    // 안쪽이 5860 × 7560인 ㄱ자. 아래벽의 창은 왼쪽 귀에서 60, 왼쪽 벽의 문은 같은 귀에서 45. 벽은 토막마다 다른 요소다
    const [t, w, d] = [180, 6220, 7920];
    const shell: Part[] = [
      box(0, 0, t + 60, t), box(t + 60, 60, 900, 60, 'IfcWindow'), box(t + 960, 0, w - t - 960, t),
      box(0, t, t, 45), box(60, t + 45, 60, 800, 'IfcDoor'), box(0, t + 845, t, d - 2 * t - 845),
      box(0, d - t, w, t), box(w - t, t, t, d - 2 * t),
      // 왼쪽 위를 파낸 방: 벽 두께 100, 바깥 크기 2000 × 3000
      box(t, d - t - 3000, 2000, 100), box(t + 1900, d - t - 2900, 100, 2900),
    ];
    const want = ['2000', '3000', '3860', '4560', '5860', '7560'];
    for (const deg of [0, 27, 55.3, 61]) {
      const { values, counts } = read(shell, { deg });
      expect([deg, want.filter((v) => !values.includes(v)), values.filter((v) => ![...want, '1900', '2900'].includes(v)), counts.vague]).toEqual([deg, [], [], 0]);
    }
    // 안벽의 두 끝에 귀에서 30인 문: 떨어진 거리와 폭이 30과 900, 30과 800이다
    const doors: Part[] = [...ring(5000, 4000), cut(2200, 200, 100, 3600, [30, 930], [2770, 3570]), box(2230, 230, 40, 900, 'IfcDoor'), box(2230, 2970, 40, 800, 'IfcDoor')];
    for (const deg of [0, 27, 61]) expect([deg, read(doors, { deg }).values]).toEqual([deg, ['30', '30', '800', '900', '2000', '2500', '3600', '3600']]);
    // 한쪽 벽이 거의 다 창이고 40 mm씩만 남아도 그 창이 난 직선이 벽면이다
    const blind = [box(0, 0, 6400, 200), box(0, 200, 200, 40), box(60, 240, 60, 2220, 'IfcWindow'), box(0, 2460, 200, 40), box(0, 2500, 3400, 200), box(3200, 2700, 200, 2300), box(3200, 5000, 3200, 200), box(6200, 200, 200, 4800)];
    for (const deg of [0, 27]) expect([deg, read(blind, { deg }).values]).toEqual([deg, ['2300', '2500', '2800', '3200', '4800', '6000']]);
    // 마주 보는 두 벽의 같은 자리에 문이 있으면 치수선은 저마다 제 벽에 더 가깝다
    const pair: Part[] = [...ring(6000, 3000), cut(1500, 200, 100, 2600, [100, 1000]), box(1530, 300, 40, 900, 'IfcDoor'), cut(3500, 200, 100, 2600, [100, 1000]), box(3530, 300, 40, 900, 'IfcDoor')];
    const lines = read(pair).lines.filter(({ a, b }) => Math.abs(a[1] - 300) < 1 && Math.abs(b[1] - 1200) < 1).map(({ a }) => a[0]);
    expect([lines.length, lines.filter((x) => Math.min(Math.abs(x - 1500), Math.abs(x - 1600)) < 950).length, lines.filter((x) => Math.min(Math.abs(x - 3500), Math.abs(x - 3600)) < 950).length]).toEqual([2, 1, 1]);
  });

  it('폭의 줄이 마주 보는 두 문을 지나 다른 방을 가로지르지 않는다', () => {
    // 안쪽 9800 × 5000인 방의 위쪽 가운데에 다른 방(양옆 벽의 같은 높이에 문). 아래쪽은 방의 글이 다 차지한다
    const parts: Part[] = [...ring(10200, 5400), box(2200, 3200, 5400, 100), cut(2200, 3300, 100, 1900, [300, 1500]), cut(7500, 3300, 100, 1900, [300, 1500]), box(2230, 3600, 40, 1200, 'IfcDoor'), box(7530, 3600, 40, 1200, 'IfcDoor')];
    const rooms: RoomText[] = [{ id: 9, layer: 'IfcSpace', lines: [{ text: 'x', x: 5100, y: 1700, width: 9400, height: 2900 }] }];
    const across = read(parts, { rooms }).lines.filter(({ a, b }) => Math.abs(a[1] - b[1]) < 1 && a[1] > 3300 && Math.min(a[0], b[0]) < 2100 && Math.max(a[0], b[0]) > 7700);
    expect([across, read(parts).values.includes('9800')]).toEqual([[], true]);
  });

  it('굽은 벽에 난 안벽의 문은 자리를 적지 못한 것으로 센다', () => {
    const arc = (r: number, a: number, b: number): P2[] => Array.from({ length: 7 }, (_, i): P2 => { const f = ((a + ((b - a) * i) / 6) * Math.PI) / 180; return [2500 + r * Math.cos(f), 200 + r * Math.sin(f)]; });
    const piece = (a: number, b: number): P2[][] => [[...arc(1500, a, b), ...arc(1400, b, a)]];
    // 반지름 1.4 m의 굽은 안벽이 아래벽에서 아래벽까지. 가운데 20°가 문
    const { counts } = read([...ring(5000, 4000), ['IfcWall', piece(0, 80), piece(100, 180)], ['IfcDoor', [[...arc(1470, 80, 100), ...arc(1430, 100, 80)]]]]);
    expect([counts.holes, counts.lost]).toEqual([0, 1]);
  });

  it('ㄱ자 방의 치수선은 제 벽의 두 귀 사이이고 그 벽 바로 앞에 있다. 칸막이의 두 면은 한 번만, 방 안의 문은 그 벽의 길이와 따로 적는다', () => {
    const plain = read([around([[0, 0], [6000, 0], [6000, 2300], [3200, 2300], [3200, 4700], [0, 4700]])]);
    const want: [string, P2, P2, P2][] = [['6000', [0, 0], [6000, 0], [0, 1]], ['2300', [6000, 0], [6000, 2300], [-1, 0]], ['2800', [3200, 2300], [6000, 2300], [0, -1]], ['2400', [3200, 2300], [3200, 4700], [-1, 0]], ['3200', [0, 4700], [3200, 4700], [0, -1]], ['4700', [0, 0], [0, 4700], [1, 0]]];
    // 줄의 두 끝에서 벽으로 곧게 내린 발이 벽의 두 귀다
    const feet = plain.lines.map(({ a, b }, i) => { const w = want.find((x) => x[0] === plain.texts[i]!.text)!; const far = Math.abs((a[0] - w[1][0]) * w[3][0] + (a[1] - w[1][1]) * w[3][1]); return [a, b].flatMap((p) => p.map((v, k) => Math.round(v - w[3][k]! * far))).join() === [...w[1], ...w[2]].join() && far < 1200; });
    expect(feet).toEqual([true, true, true, true, true, true]);
    const stub = read([...ring(6000, 4000), box(3000, 200, 100, 2400)]);
    expect([stub.values, stub.counts.walled]).toEqual([['2400', '2700', '2800', '3600', '5600'], 1]);
    const both = read([...ring(6000, 4700), cut(3100, 2300, 100, 2200, [300, 1200]), box(3130, 2600, 40, 900, 'IfcDoor'), box(3100, 2200, 2700, 100)]);
    expect([both.values, both.counts.holes, both.counts.lost]).toEqual([['300', '900', '2000', '2200', '2300', '2600', '2700', '2900', '4300', '5600'], 1, 0]);
    // 돌린 집도 자리까지 같다
    const deg = 33.3;
    expect(read([around([[0, 0], [6000, 0], [6000, 2300], [3200, 2300], [3200, 4700], [0, 4700]])], { deg }).values).toEqual(plain.values);
    expect(spots(plain)).toHaveLength(6);
  });

  it('긴 복도에서도 줄 하나를 놓을 때 그 앞의 것만 묻고, 막힌 문을 다시 놓을 때 멀리 있는 줄은 걷지 않는다', () => {
    // 길이 200 m인 벽에 폭 2 m인 벽면 100개와, 처음과 끝에 가까운 문 둘(m)
    const asked: number[] = [];
    const face = (a: number, holes: Zone['sides'][number]['holes'] = []): Zone['sides'][number] => ({ n: [0, 1], t: [1, 0], w: 0, a, b: a + 1.9, lean: [0, 0], holes });
    const hole = (at: number): Zone['sides'][number]['holes'][number] => ({ s: at + 0.5, e: at + 1.4, lo: at, hi: at + 1.9, mid: [at + 0.95, -0.1] });
    const zone: Zone = {
      sides: Array.from({ length: 100 }, (_, i) => face(i * 2, i % 99 ? [] : [hole(i * 2)])),
      near: (b) => { asked.push(b[2] - b[0]); return { walls: [], solid: [], sills: [], swings: [], loose: [] }; },
    };
    const tags = new SideTags(PLAIN, (row) => row.map((v) => (v * 1000).toFixed(0)), new Taken());
    const laid = lengthsOf(zone, []).map((runs) => tags.put(runs)!);
    const doors = holesIn([zone]);
    expect([laid.length, doors.length, laid.every(Boolean), asked.length, asked.filter((w) => w > 6)]).toEqual([100, 2, true, 100, []]);
    expect(doors.map((runs) => laid.filter((l) => tags.meets(runs, l)).length <= 5)).toEqual([true, true]);
  });
});
