/**
 * 층 평면에 절단 높이 위의 설비(78차 — ceiling.ts · plansymbols.ts). IFC는 손으로 적었고 형상과 클래스는 진짜 모델 워커가 낸다. 답은 상자의 크기(mm)에서 손으로 셈한 겉선의 길이다.
 * 겹친 파일의 것은 drawfiles.test.ts, 화면에서 켜고 저장하는 길은 planmore.test.ts
 */
import { afterAll, describe, expect, it } from 'vitest';
import { jobDxf, servicesIn, type CutHost } from '../../src/app/cutjobs';
import { ceilingText, planJob, type DrawingCounts, type DxfJob } from '../../src/app/dxf';
import { planCutZ } from '../../src/app/section';
import { Visibility } from '../../src/app/visibility';
import { file, type Opts, type Part } from './house';
import { opened, type Opened } from './modelcheck';

const all: Opened[] = [];
afterAll(() => all.forEach((o) => o.c.dispose()));
type V3 = [number, number, number];
/** 서쪽 벽 하나. 층 바닥 + 1.2 m에서 잘린다 */
const WALL: Part = { g: 1, at: [-400, 0, 0], size: [200, 6000, 3000] };
const box = (g: number, cls: string, at: V3, size: V3): Part => ({ g, cls, at, size });
const duct = (g: number, at: V3, size: V3): Part => box(g, 'IFCDUCTSEGMENT', at, size);

interface Seen { solid: Record<string, number>; dashed: Record<string, number>; counts: DrawingCounts; text: string }
async function draw(parts: Part[], { opts, turn = 0, ceiling = true }: { opts?: Opts; turn?: number; ceiling?: boolean } = {}): Promise<Seen | null> {
  const o = await opened(file(parts, opts));
  all.push(o);
  const d = o.index;
  const vis = new Visibility(o.tree);
  vis.isolate(o.tree.subtreeIds(d.storeys[0]!.node), '1층');
  const job: DxfJob = planJob(planCutZ(d.storeys[0]!, d.shift), '1층', d.shift, d.lengthUnit.toMetre, undefined, undefined, turn);
  const host: CutHost = { index: d, tree: o.tree, builder: o.b, vis, client: o.c };
  expect(await servicesIn(host, job)).toBe(parts.some((p) => /DUCT|PIPE|LIGHT|FLOW|CONTROL/.test(p.cls ?? '')));
  const out = await jobDxf(host, job, false, false, () => false, { ceiling });
  if (!out) return null;
  // 도면층마다 선의 길이의 합(mm)
  const l = out.text.slice(out.text.indexOf('ENTITIES')).split('\r\n').slice(1);
  const sums = new Map<string, number>();
  let e: [number, string][] = [];
  const done = (): void => {
    const nums = (c: number): number[] => e.filter(([k]) => k === c).map(([, v]) => Number(v));
    const type = e[0]?.[1];
    if (type !== 'LINE' && type !== 'LWPOLYLINE') return;
    const pts = type === 'LINE' ? [[...nums(10), ...nums(20)], [...nums(11), ...nums(21)]] : nums(10).map((x, i) => [x, nums(20)[i]!]);
    const long = pts.reduce((s, p, i) => { const q = i ? pts[i - 1]! : nums(70)[0] === 1 && type === 'LWPOLYLINE' ? pts[pts.length - 1]! : p; return s + Math.hypot(p[0]! - q[0]!, p[1]! - q[1]!); }, 0);
    const layer = e.find(([k]) => k === 8)![1];
    sums.set(layer, (sums.get(layer) ?? 0) + long * d.lengthUnit.toMetre * 1000);
  };
  for (let i = 0; i + 1 < l.length; i += 2) {
    if (Number(l[i]) === 0) (done(), (e = []));
    e.push([Number(l[i]), l[i + 1]!]);
  }
  const of = (tail: string): Record<string, number> => Object.fromEntries([...sums].flatMap(([k, v]) => (k.endsWith(tail) ? [[k.slice(3, -tail.length), Math.round(v)]] : [])));
  return { solid: of('-CLNG'), dashed: of('-CLNG-HIDN'), counts: out.counts, text: out.text };
}

describe('절단 높이 위의 설비', () => {
  it('위에서 본 겉선은 실선이고 다른 설비에 가려진 데는 파선이다. 보와 바닥판은 가리지 않고, 설비가 아닌 것은 넣지 않는다', async () => {
    const parts = [
      WALL,
      duct(11, [0, 2000, 2800], [4000, 400, 300]),
      // 그 밑을 가로지르는 덕트, 통째로 가린 전등, 겉선이 꼭 겹친 덕트
      duct(12, [1500, 500, 2400], [400, 4000, 300]),
      box(13, 'IFCLIGHTFIXTURE', [2500, 2100, 2500], [1000, 200, 50]),
      duct(14, [0, 2000, 2600], [4000, 400, 100]),
      box(15, 'IFCBEAM', [0, 2100, 3100], [4000, 300, 400]),
      box(16, 'IFCSLAB', [0, 0, 3500], [6000, 6000, 200]),
      box(17, 'IFCBUILDINGELEMENTPROXY', [100, 5000, 2600], [500, 500, 100]),
      // 바닥의 관과, 절단 높이에 걸친 조절기는 천장의 것이 아니다. 벽에 붙은 1.5 m의 것은 절단 높이 위다
      box(18, 'IFCPIPESEGMENT', [0, 5500, 100], [3000, 100, 100]),
      box(19, 'IFCUNITARYCONTROLELEMENT', [5000, 0, 1150], [100, 30, 120]),
      box(20, 'IFCUNITARYCONTROLELEMENT', [5500, 0, 1500], [100, 30, 120]),
      // 다른 층에 든 것
      { ...duct(21, [0, 0, 0], [300, 300, 300]), storey: 2 as const },
    ];
    const { solid, dashed, counts, text } = (await draw(parts))!;
    // 위의 덕트 둘레 8800 + 밑의 덕트 둘레 8800에서 가려진 400 × 2를 뺀 것
    expect([solid, dashed]).toEqual([{ DuctSegment: 16800, UnitaryControlElement: 260 }, { DuctSegment: 800, LightFixture: 2400 }]);
    expect(counts.ceiling).toEqual({ drawn: 4, same: 1 });
    expect(ceilingText(counts.ceiling!).map(([kind, t]) => [kind, t.replace(/\..*/, '')])).toEqual([['info', '절단 높이 위의 설비 4개를 위에서 본 모양으로 그렸습니다'], ['info', '설비 1개는 윤곽이 다른 설비와 꼭 겹쳐 따로 보이지 않습니다']]);
    // 실선 파랑과 회색 파선
    const layer = (name: string): string[] => new RegExp(`\\r\\n${name}\\r\\n +70\\r\\n0\\r\\n +62\\r\\n(\\d+)\\r\\n +6\\r\\n(\\w+)`).exec(text)!.slice(1);
    expect(['IfcDuctSegment-CLNG', 'IfcDuctSegment-CLNG-HIDN'].map(layer)).toEqual([['5', 'Continuous'], ['8', 'DASHED']]);
    expect((await draw(parts, { ceiling: false }))!.text.includes('CLNG')).toBe(false);
  });

  it('곧게 선 입상관은 단면선과 겹쳐 다시 긋지 않고, 거기서 꺾인 덕트는 나머지만 긋는다. 이어진 두 덕트의 맞닿은 끝은 한 번이다', async () => {
    const riser = await draw([WALL, duct(11, [0, 0, 0], [500, 300, 3000])]);
    expect([riser!.solid, riser!.dashed, riser!.counts.ceiling]).toEqual([{}, {}, { drawn: 0, same: 0 }]);
    expect(ceilingText(riser!.counts.ceiling!)).toEqual([['info', '이 층에는 절단 높이 위에 따로 그릴 설비가 없습니다.']]);
    const bent = await draw([WALL, duct(11, [0, 0, 0], [500, 300, 2700]), duct(12, [0, 0, 2700], [3000, 300, 300]), duct(13, [3000, 0, 2700], [1000, 300, 300])]);
    // 둘레 6600 − 단면선과 겹친 1300, 이어진 덕트의 세 변
    expect([bent!.solid, bent!.dashed]).toEqual([{ DuctSegment: 5300 + 2300 }, {}]);
  });

  it('둥근 관은 옆 윤곽과 두 끝이고, 그 위를 가로지르는 관에 가려진 데만 파선이다. 측량 좌표를 쓰는 파일에서도 같다(79차)', async () => {
    const pipe = (g: number, at: V3, turn: number): Part => ({ ...box(g, 'IFCPIPESEGMENT', at, [3000, 0, 0]), round: 60, turn });
    const parts = [WALL, pipe(11, [0, 1000, 2800], 0), pipe(12, [1500, -500, 2500], 90)];
    const seen = [await draw(parts), await draw(parts, { opts: { move: [203_456_780, 451_234_560, 38_000] } })];
    // 관마다 3000 × 120의 둘레 6240. 아래 관은 옆 윤곽 둘이 120씩 가려진다
    expect(seen.map((s) => [s!.solid, s!.dashed])).toEqual([0, 1].map(() => [{ PipeSegment: 6240 * 2 - 240 }, { PipeSegment: 240 }]));
  });

  it('설비만 든 층은 켜야 도면이 되고, 단위 · 돌린 건물 · 돌린 도면 · IFC2X3에서도 같다', async () => {
    const parts = [{ ...box(11, 'IFCFLOWSEGMENT', [0, 2000, 2800], [4000, 400, 300]), tail: '$' }, { ...box(12, 'IFCFLOWTERMINAL', [1500, 500, 2400], [400, 4000, 300]), tail: '$' }];
    const opts: Opts = { schema: 'IFC2X3', unit: 'ft', spin: 33 };
    expect(await draw(parts, { opts, ceiling: false })).toBeNull();
    const { solid, dashed } = (await draw(parts, { opts, turn: 27.4 }))!;
    expect([solid, dashed]).toEqual([{ FlowSegment: 8800, FlowTerminal: 8000 }, { FlowTerminal: 800 }]);
    expect(ceilingText(null).map(([kind]) => kind)).toEqual(['warn']);
  });
});
