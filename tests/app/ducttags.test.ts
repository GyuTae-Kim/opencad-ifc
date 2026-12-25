/**
 * 천장의 덕트와 관에 적는 크기와 높이(79차 — ductgauge.ts · ducttags.ts · ceiling.ts hangsIn). IFC는 손으로 적었고 형상과 클래스는 진짜 모델 워커가 낸다. 답은 표의 크기(mm)에서 손으로 셈했다.
 * 끝이 얇아진 것처럼 손으로 적기 어려운 꼴은 그물을 바로 짓는다. 화면에서 켜는 길은 planmore.test.ts, 겹친 파일은 drawfiles.test.ts
 */
import { afterAll, describe, expect, it } from 'vitest';
import { Levels } from '../../src/app/beyond';
import { hangsIn } from '../../src/app/ceiling';
import { jobDxf, type CutHost } from '../../src/app/cutjobs';
import { gauge } from '../../src/app/ductgauge';
import { planJob, storeyAbove, tagsText, type DrawingCounts } from '../../src/app/dxf';
import { toEnd, type CutElement } from '../../src/app/plancut';
import { planCutZ } from '../../src/app/section';
import { Visibility } from '../../src/app/visibility';
import { file, type Opts, type Part } from './house';
import { opened, type Opened } from './modelcheck';

const all: Opened[] = [];
afterAll(() => all.forEach((o) => o.c.dispose()));
type V3 = [number, number, number];
type P2 = [number, number];
const WALL: Part = { g: 1, at: [-400, 0, 0], size: [200, 20_000, 3000] };
const duct = (g: number, at: V3, size: V3, more: Partial<Part> = {}): Part => ({ g, cls: 'IFCDUCTSEGMENT', at, size, ...more });
const pipe = (g: number, at: V3, long: number, round: number, more: Partial<Part> = {}): Part => ({ ...duct(g, at, [long, 0, 0], more), cls: 'IFCPIPESEGMENT', round });

interface Drawn { texts: { layer: string; text: string; at: P2; h: number }[]; lines: { layer: string; p: P2[] }[]; counts: DrawingCounts; text: string }
/** 층 하나를 켜고 저장해 되읽는다(좌표는 mm) */
async function draw(parts: Part[], { opts, turn = 0, storey = 0 }: { opts?: Opts; turn?: number; storey?: number } = {}): Promise<Drawn> {
  const o = await opened(file([WALL, ...parts], opts));
  all.push(o);
  const d = o.index;
  const s = d.storeys[storey]!;
  const vis = new Visibility(o.tree);
  vis.isolate(o.tree.subtreeIds(s.node), s.name);
  const host: CutHost = { index: d, tree: o.tree, builder: o.b, vis, client: o.c };
  const out = (await jobDxf(host, planJob(planCutZ(s, d.shift), s.name, d.shift, d.lengthUnit.toMetre, storeyAbove(d, o.tree, s.id), undefined, turn), false, false, () => false, { tags: true }))!;
  const [texts, lines]: [Drawn['texts'], Drawn['lines']] = [[], []];
  const k = d.lengthUnit.toMetre * 1000;
  for (const part of out.text.slice(out.text.indexOf('ENTITIES')).split(/\r\n +0\r\n/).slice(1)) {
    const l = part.split('\r\n');
    const got = (c: number): string[] => l.flatMap((v, i) => (i % 2 && Number(v) === c ? [l[i + 1]!] : []));
    const nums = (c: number): number[] => got(c).map((v) => Number(v) * k);
    if (l[0] === 'TEXT') texts.push({ layer: got(8)[0]!, text: got(1)[0]!.replace(/\\U\+([0-9A-F]{4})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16))), at: [nums(11)[0]!, nums(21)[0]!], h: nums(40)[0]! });
    if (l[0] === 'LWPOLYLINE') lines.push({ layer: got(8)[0]!, p: nums(10).map((x, i): P2 => [x, nums(20)[i]!]) });
  }
  return { texts, lines, counts: out.counts, text: out.text };
}
const said = ({ texts }: Drawn): string[] => texts.filter((t) => /Segment-DIMS$/.test(t.layer)).map((t) => t.text).sort();

describe('곧은 덕트와 관의 크기와 높이', () => {
  it('폭×높이나 지름과, 바닥에서 밑면까지를 적는다. 이어진 토막은 한 번이고, 재지 못한 것은 센다', async () => {
    const lane = (n: number): number => n * 1000;
    const out = await draw([
      // 이어진 셋, 크기가 바뀐 이웃, 1° 꺾인 이웃
      ...[0, 1, 2].map((n) => duct(11 + n, [n * 1500, lane(0), 2650], [1500, 500, 250])),
      duct(21, [0, lane(1), 2600], [2400, 400, 300]), duct(22, [2400, lane(1) + 50, 2600], [2400, 300, 300]),
      duct(31, [0, lane(3), 2600], [3000, 350, 250]), duct(32, [3000, lane(3), 2600], [3000, 350, 250], { turn: 1 }),
      // 폭이 길이보다 긴 토막: 넷이 이어지면 알고, 하나면 모른다. 긴 쪽에 이음쇠가 맞닿으면 길어 보여도 모른다
      ...[0, 1, 2, 3].map((n) => duct(41 + n, [n * 1200, lane(5), 2650], [1200, 1000, 300])),
      duct(51, [0, lane(7), 2650], [300, 1000, 300]),
      duct(55, [1500, lane(7), 2650], [200, 1000, 120]), { ...duct(56, [1700, lane(7), 2650], [300, 1000, 120]), cls: 'IFCDUCTFITTING' },
      // 둥근 관: 곧은 것, 1/50로 기운 것
      pipe(61, [0, lane(9), 2800], 3000, 60), pipe(62, [0, lane(10), 2900], 3000.6, 50, { axes: [[50, 0, -1], [1, 0, 50]] }),
      // 축을 따라 돌린 네모, 절단 높이 위에 곧게 선 것
      duct(71, [0, lane(11), 2600], [4000, 400, 300], { axes: [[1, 0, 0], [0, 1, 2]] }), duct(72, [0, lane(13), 1500], [300, 300, 1400]),
      // 천장에 그리지 않는 것: 바닥의 관, 단면선으로만 보이는 입상관과 절단 높이에 걸친 덕트
      pipe(81, [0, lane(14), 300], 3000, 50), duct(82, [0, lane(15), 0], [300, 300, 3000]), duct(83, [0, lane(16), 1100], [3000, 300, 300]),
    ]);
    expect(said(out)).toEqual(['1000×300 +2650', '300×300 +2600', '350×250 +2600', '350×250 +2600', '400×300 +2600', '500×250 +2650', 'Ø100 +2850 → +2790', 'Ø120 +2740']);
    expect(out.counts.tags).toEqual({ said: 8, odd: 5, tight: 0 });
    expect(out.texts.filter((t) => t.layer === 'IfcDistributionElement-DIMS').map((t) => t.text)).toEqual(['Ø · 폭×높이: 형상의 바깥을 잰 값', '+ : 이 층의 바닥(±0)에서 밑면까지', '→ : 기울어진 것의 두 끝']);
    // 안에 들어가는 글은 그 안에: 폭 1000인 덕트의 가운데
    expect(out.texts.find((t) => t.text.startsWith('1000'))!.at.map((v) => Math.round(v))).toEqual([2400, 5500]);
  });

  it('피트 파일은 피트-인치이고 떨어지지 않으면 ~를 붙인다. 돌린 건물과 돌린 도면에서도 같다', async () => {
    const out = await draw([duct(11, [0, 2000, 102 * 25.4], [4000, 16 * 25.4, 10 * 25.4]), duct(12, [0, 4000, 102 * 25.4], [4000, 401, 301])], { opts: { unit: 'ft', spin: 33 }, turn: 27.4 });
    expect(said(out)).toEqual([`1'-4"×10" +8'-6"`, `~1'-3 25/32"×~11 27/32" +8'-6"`]);
    expect(out.counts.rough).toBe(1);
  });

  it('60 mm 사이로 나란한 관 다섯: 가운데 것들은 지시선이 제 옆선에 닿고, 글은 서로 겹치지 않는다', async () => {
    const sizes = [20, 25, 32, 40, 50];
    const y = (n: number): number => 1000 + n * 60;
    const out = await draw(sizes.map((d, n) => pipe(11 + n, [0, y(n), 2600], 5000, d / 2)));
    expect(said(out)).toEqual(sizes.map((d) => `Ø${d} +${2600 - d / 2}`));
    const tags = out.texts.filter((t) => t.text.startsWith('Ø') && t.text.includes('+'));
    // 지시선의 밑줄 바로 위에 놓인 글이 그 끝이 닿은 관의 것이다. 곁의 글은 바깥의 두 관뿐이다
    const own = tags.map((t) => {
      const lead = out.lines.find((l) => /-DIMS$/.test(l.layer) && Math.abs(t.at[1] - l.p[1]![1] - t.h * 0.8) < 1 && Math.abs(t.at[0] - (l.p[1]![0] + l.p[2]![0]) / 2) < 1);
      const n = sizes.indexOf(Number(/Ø(\d+)/.exec(t.text)![1]));
      return lead ? Math.abs(Math.abs(lead.p[0]![1] - y(n)) - sizes[n]! / 2) < 0.1 : n === 0 ? t.at[1] < y(0) : n === 4 && t.at[1] > y(4);
    });
    expect(own).toEqual([true, true, true, true, true]);
    const wide = (t: (typeof tags)[number]): number => (t.text.length * 0.85 * t.h) / 2;
    expect(tags.flatMap((a, i) => tags.slice(i + 1).filter((b) => Math.abs(a.at[0] - b.at[0]) < wide(a) + wide(b) && Math.abs(a.at[1] - b.at[1]) < (a.h + b.h) / 2))).toEqual([]);
  });

  it('재지 못한 기기와 옆선이 겹친 덕트의 크기는 그 기기의 것으로 읽히므로 적지 않고 센다. 위아래로 겹친 두 관은 저마다 적는다', async () => {
    // 폭 1002의 기기와 폭 100의 덕트: 옆선이 1 mm 차이로 겹친 것과, 기기가 0.2 m 물러난 것
    const near = (gap: number): Part[] => [duct(11, [0, 4810, 2650], [5000, 100, 200]), { ...duct(12, [0, 3909 - gap, 2700], [5000, 1002, 100]), cls: 'IFCUNITARYEQUIPMENT' }];
    const [on, off, two] = [await draw(near(0)), await draw(near(200)), await draw([pipe(21, [0, 1000, 2800], 3000, 50), pipe(22, [0, 1000, 2600], 3000, 50)])];
    expect([said(on), on.counts.tags!.tight, said(off), said(two)]).toEqual([[], 1, ['100×200 +2650'], ['Ø100 +2550', 'Ø100 +2750']]);
  });

  it('위층에 적힌 배수관은 바로 아래층의 천장에 한 번 나오고, 높이는 그 층의 바닥에서 잰다', async () => {
    const parts = [
      { ...pipe(11, [0, 1000, -400], 3000, 50), storey: 2 as const }, { ...pipe(12, [0, 2000, 2600], 3000, 40), storey: 2 as const },
      // 위층의 바닥에 놓인 관과, 바닥을 뚫고 위층의 천장까지 선 관은 옮기지 않는다
      { ...pipe(13, [0, 3000, 100], 3000, 30), storey: 2 as const }, { ...duct(14, [0, 4000, -500], [200, 200, 3000]), storey: 2 as const }, { ...duct(15, [-400, 0, 0], [200, 6000, 2500]), cls: 'IFCWALL', storey: 2 as const },
    ];
    const [low, high] = [await draw(parts), await draw(parts, { storey: 1 })];
    expect([said(low), low.counts.ceiling]).toEqual([['Ø100 +2550'], { drawn: 1, same: 0, hung: 1 }]);
    expect([said(high), high.counts.ceiling]).toEqual([['Ø80 +2560'], { drawn: 1, same: 0 }]);
    expect(high.texts.map((t) => t.text)).toContain('+ : 이 층의 바닥(+3000)에서 밑면까지');
  });

  it('적은 곳 · 적지 않은 것 · 자리가 없던 곳의 수를 말한다', () => {
    const brief = (c: Parameters<typeof tagsText>[0]): string[] => tagsText(c).map(([kind, t]) => `${kind} ${/\d+(곳|개)/.exec(t)?.[0] ?? '없음'}`);
    expect([brief({ said: 3, odd: 0, tight: 0 }), brief({ said: 0, odd: 2, tight: 1 })]).toEqual([['info 3곳'], ['info 없음', 'info 2개', 'warn 1곳']]);
  });
});

/** 단면(옆 · 위 좌표의 고리, m)을 x를 따라 민 요소. 끝의 단면을 달리 줄 수 있고, 속이 빈 것은 안쪽 고리를 준다 */
function bar(id: number, ring: P2[], { x = 0, long = 3, end = ring, hole, layer = 'IfcDuctSegment' }: { x?: number; long?: number; end?: P2[]; hole?: P2[]; layer?: string } = {}): CutElement {
  const out: number[] = [];
  const quad = (a: V3, b: V3, c: V3, d: V3): void => void out.push(...a, ...b, ...c, ...a, ...c, ...d);
  const at = (p: P2, s: number): V3 => [x + s, p[0], p[1]];
  const n = ring.length;
  ring.forEach((p, i) => {
    const j = (i + 1) % n;
    quad(at(p, 0), at(ring[j]!, 0), at(end[j]!, long), at(end[i]!, long));
    if (hole) quad(at(hole[i]!, 0), at(hole[j]!, 0), at(hole[j]!, long), at(hole[i]!, long));
    for (const [s, r] of [[0, ring], [long, end]] as const) {
      if (hole) quad(at(r[i]!, s), at(r[j]!, s), at(hole[j]!, s), at(hole[i]!, s));
      else if (i && j) out.push(...at(r[0]!, s), ...at(r[i]!, s), ...at(r[j]!, s));
    }
  });
  const box = [0, 1, 2].flatMap((k) => [out.filter((_, i) => i % 3 === k)]);
  return { id, layer, meshes: [{ positions: Float32Array.from(out) }], bbox: [...box.map((l) => l.reduce((m, v) => Math.min(m, v))), ...box.map((l) => l.reduce((m, v) => Math.max(m, v)))] };
}
const rect = (w: number, h: number, y = 0): P2[] => [[y - w / 2, 2], [y + w / 2, 2], [y + w / 2, 2 + h], [y - w / 2, 2 + h]];
const ngon = (n: number, r: number): P2[] => Array.from({ length: n }, (_, i) => [r * Math.cos((2 * Math.PI * i) / n), 2 + r * Math.sin((2 * Math.PI * i) / n)]);
const sizes = (list: CutElement[], near?: CutElement[]): string[] => toEnd(gauge(list, near)).runs.map((r) => `${r.round ? 'Ø' : ''}${Math.round(r.w * 1e4) / 10}×${Math.round(r.h * 1e4) / 10}`);

describe('형상에서 재기', () => {
  it('끝이 1 mm 얇아졌거나, 위가 트였거나, 변이 열둘보다 적은 것은 말하지 않는다. 면이 나뉘어도, 속이 비어도 잰다', () => {
    const thin = rect(0.4, 0.3).map(([y, z]): P2 => [y, z > 2.1 ? z - 0.001 : z]);
    const split: P2[] = [...rect(0.4, 0.3).slice(0, 2), [0.2, 2.15], [0.2, 2.3], [0.05, 2.3], [-0.2, 2.3]];
    const tray: P2[] = [[-0.2, 2], [0.2, 2], [0.2, 2.1], [0.195, 2.1], [0.195, 2.005], [-0.195, 2.005], [-0.195, 2.1], [-0.2, 2.1]];
    expect([bar(1, rect(0.4, 0.3), { end: thin }), bar(2, tray), bar(3, ngon(8, 0.1)), bar(4, split), bar(5, ngon(12, 0.1)), bar(6, ngon(24, 0.1), { hole: ngon(24, 0.098) })].map((e) => sizes([e]).join())).toEqual(['', '', '', '400×300', 'Ø200×200', 'Ø200×200']);
  });

  it('속이 빈 것은 폭보다 짧아도 안다. 찬 상자는 끝에 맞닿은 이음쇠나 이어진 토막으로 알고, 다른 쪽에 맞닿은 것이 있으면(숨겼어도) 모른다', () => {
    const stub = bar(1, rect(1, 0.2), { long: 0.3 });
    const fit = (x: number): CutElement => bar(9, rect(1, 0.2), { x, long: 0.4, layer: 'IfcDuctFitting' });
    expect(sizes([bar(1, rect(1, 0.2), { long: 0.3, hole: rect(0.99, 0.19).map(([y, z]): P2 => [y, z + 0.005]) })])).toEqual(['1000×200']);
    // 옆으로 1 m인 토막을 길이 1 m인 300×200으로 읽지 않는다. 이음쇠가 5 mm 어긋나게 맞닿아도
    expect([sizes([stub]), sizes([stub, fit(0.3)]), sizes([stub], [fit(0.3)]), sizes([bar(1, rect(1.7, 0.2), { long: 0.3 })], [bar(9, rect(1.7, 0.2, 0.005), { x: 0.3, layer: 'IfcDuctFitting' })])]).toEqual([[], [], [], []]);
    // 길이 900에 폭 400: 끝에 이음쇠가 맞닿으면 안다
    const mid = bar(1, rect(0.4, 0.2), { long: 0.9 });
    expect([sizes([mid]), sizes([mid, bar(9, rect(0.4, 0.2), { x: 0.9, long: 0.4, layer: 'IfcDuctFitting' })])]).toEqual([[], ['400×200']]);
    expect(toEnd(gauge([stub, fit(0.3)])).mute).toEqual([1, 9]);
  });

  it('두 파일에 꼭 같은 자리로 적힌 덕트는 하나이고, 5 mm 떨어지거나 2 mm 굵은 이웃은 따로다', () => {
    const one = bar(1, rect(0.4, 0.3));
    expect([[one, bar(2, rect(0.4, 0.3))], [one, bar(2, rect(0.4, 0.3), { x: 3 })], [one, bar(2, rect(0.4, 0.3), { x: 3.005 })], [one, bar(2, rect(0.402, 0.3), { x: 3 })]].map((l) => sizes(l).length)).toEqual([1, 1, 2, 2]);
  });
});

it('다른 층의 설비를 맡는 층은 하나다: 제 층의 천장에 있거나 제 층의 바닥 위에 있는 것, 아래층에 적힌 것은 맡지 않는다', () => {
  const at = (low: number, high: number, own?: number): boolean => hangsIn([0, 0, low, 1, 1, high], own, 0, 1.2, 4.2);
  // 바로 위층(바닥 3 m)에 적힌 것: 매달린 것, 바닥 위의 것, 위층의 천장까지 선 것, 이 층의 절단 높이 아래의 것
  expect([at(2.5, 2.7, 3), at(3.1, 3.3, 3), at(2.5, 5, 3), at(0.5, 1, 3)]).toEqual([true, false, false, false]);
  // 두 층 위에 적힌 것, 이 층이나 아래층에 적힌 것, 건물에 바로 든 것
  expect([at(2.5, 2.7, 6), at(2.5, 2.7, 0), at(2.5, 2.7, -3), at(2.5, 2.7)]).toEqual([true, false, false, true]);
});

it('길쭉한 층에서도 한 자리에서 보는 선의 수는 층의 길이를 따라 늘지 않는다', () => {
  const looked = (n: number): number => {
    const [w, h] = [n / 4, 10];
    const at = new Levels(0, 0, w, h, n * 4);
    for (let i = 0; i < n * 4; i++) at.add(i, (i >> 4) + 0.1, ((i % 16) * h) / 16, (i >> 4) + 0.9, ((i % 16) * h) / 16);
    const lists: (readonly number[])[] = [];
    at.along(w / 2 + 0.1, 5, w / 2 + 0.9, 5, lists);
    return lists.reduce((s, l) => s + l.length, 0);
  };
  const [small, large] = [looked(400), looked(6400)];
  expect(small).toBeGreaterThan(0);
  expect(large).toBeLessThanOrEqual(small * 2);
});
