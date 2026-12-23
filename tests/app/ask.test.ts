/**
 * 구멍 요청(48차): 어떤 표시를 요청으로 보는지, 「겹친 곳」에서 무엇을 당연하다고 보는지, 실제 IFC 글에서 요청과 부재·설비·관통 자리를 맞추는 일. 하나씩의 셈은 askgeom.test.ts.
 */
import { describe, expect, it, vi } from 'vitest';
import type { TieData } from '../../src/contracts';
import { TIE } from '../../src/contracts';
import { named, WHYS } from '../../src/app/clash';
import { askSheet, FITS, passSheet, PLOTS, runPasses, sizeOf, type PassAsk, type PassResult } from '../../src/app/pass';
import { find, sources } from './clashes';
import { file, G, type Opts, type Part } from './house';

vi.mock('../../src/ifc/geom/jobs', async (load) => (await import('./roomy')).roomy(await load()));

const passes = async (files: Awaited<ReturnType<typeof sources>>, ask: Partial<PassAsk> = {}): Promise<PassResult> => (await runPasses(files, { files: files.length > 1 ? 'across' : 'within', classes: ['', ''], ...ask }, () => undefined, () => false))!;
const mm = (m: number): number => Math.round(m * 1e4) / 10 + 0;
const PFV = { cls: 'IFCBUILDINGELEMENTPROXY', tail: '$,.PROVISIONFORVOID.' } as const;
const ask = (g: number, name: string, at: [number, number, number], size: [number, number, number], o: Partial<Part> = {}): Part => ({ g, name, at, size, ...PFV, ...o });
const pipe = (g: number, name: string, at: [number, number, number], length = 1200, o: Partial<Part> = {}): Part => ({ g, name, cls: 'IFCPIPESEGMENT', at, turn: 90, round: 55, size: [length, 1, 1], ...o });
const UP: Part['axes'] = [[0, 0, 1], [0, 1, 0]];
/** 줄마다 관 → 부재, 구멍의 상태, 요청 */
const said = (r: PassResult): string[] => r.list.map((x) => `${[x.run, ...(x.also < 0 ? [] : [x.also])].map((e) => named(r, e).name).sort().join('+')}→${named(r, x.part).name} ${x.doubt ?? x.state}${x.fit ? ` · ${FITS[x.fit]}` : ''}${x.ask < 0 ? '' : ` ${named(r, x.ask).name}`}`).sort();
const told = (r: PassResult): string[] => r.asks.map((x) => `${named(r, x.ask).name}→${x.part < 0 ? '' : named(r, x.part).name} ${PLOTS[x.state]} ${sizeOf(x)} 깊이 ${mm(x.deep)} 설비 ${x.runs}`).sort();

const BUILDING: Part[] = [
  { g: 20, name: '벽', at: [0, 0, 0], size: [6000, 200, 3000], cuts: [{ g: 520, at: [2900, -50, 900], size: [300, 300, 400] }] },
  { g: 21, name: '바닥', cls: 'IFCSLAB', storey: 2, at: [0, 200, -150], size: [6000, 5000, 150] },
];
const PIPES: Part[] = [
  pipe(30, '막힘', [1000, -500, 1000]),
  pipe(31, '빔', [3050, -500, 1100]),
  pipe(32, '비낌', [4000, -500, 1000]),
  pipe(33, '요청 없는 관', [5000, -500, 2000]),
  pipe(34, '입상관', [2000, 3000, 500], 4000, { axes: UP, round: 50 }),
];
const ASKS: Part[] = [
  ask(40, 'A', [900, 0, 900], [200, 200, 200]),
  ask(41, 'B', [2900, -20, 900], [300, 240, 400]),
  ask(42, 'C', [3980, 0, 900], [200, 200, 200]),
  ask(43, 'D', [5000, 0, 1000], [200, 100, 200]),
  ask(44, 'E', [3000, 2000, 1000], [300, 200, 100]),
  ask(45, 'F', [2000, 3000, 2800], [250, 1, 1], { axes: UP, round: 100 }),
  ask(46, 'G', [1500, 0, 2900], [200, 200, 200]),
];
const PASSED = ['막힘→벽 none · 요청에 담김 A', '비낌→벽 none · 요청을 벗어남 C', '빔→벽 hole · 요청에 담김 B', '요청 없는 관→벽 none · 요청 없음', '입상관→바닥 none · 요청에 담김 F'];
const ASKED = [
  'A→벽 개구부 없음 200 × 200 mm 깊이 200 설비 1',
  'B→벽 개구부 있음 300 × 400 mm 깊이 240 설비 1',
  'C→벽 개구부 없음 200 × 200 mm 깊이 200 설비 1',
  'D→벽 두 면을 다 지나지 않음 200 × 200 mm 깊이 100 설비 0',
  'E→ 걸친 부재 없음 300 × 200 mm 깊이 100 설비 0',
  'F→바닥 개구부 없음 Ø 200 mm 깊이 250 설비 1',
  'G→벽 가장자리에 걸침 200 × 200 mm 깊이 200 설비 0',
];

describe('무엇을 구멍 요청으로 보는지', () => {
  const kinds = async (parts: Part[], schema: Opts['schema']): Promise<string[]> => {
    const [f] = await sources(file(parts, { schema }));
    const ids = [...f!.tree.t.ids].filter((_, i) => parts.some((p) => p.name === f!.tree.t.names[i]));
    const { kind } = await f!.client.query<TieData>({ q: 'ties', ids: Uint32Array.from(ids) });
    return ids.flatMap((id, i) => (kind[i]! & TIE.ASK ? [`${f!.tree.t.names[f!.tree.nodeOf(id)]}${kind[i]! & TIE.SKIP ? ' (겹친 곳에서 빼기)' : ''}`] : [])).sort();
  };
  const at: Pick<Part, 'at' | 'size'> = { at: [0, 0, 0], size: [200, 200, 200] };
  const proxy = (g: number, name: string, tail: string, o: Partial<Part> = {}): Part => ({ g, name, cls: 'IFCBUILDINGELEMENTPROXY', tail, ...at, ...o });
  const type = (g: number, kind: string): string => `IFCBUILDINGELEMENTPROXYTYPE('${G(g)}',$,'형식',$,$,$,$,$,$,.${kind}.)`;

  it('IFC4: 프록시의 PredefinedType. 형식이 정했으면 형식의 것이다', async () => {
    const list = [
      proxy(1, '요소가 정함', '$,.PROVISIONFORVOID.'),
      proxy(2, '형식이 정함', '$,$', { typed: type(60, 'PROVISIONFORVOID') }),
      proxy(3, '형식이 비워 둠', '$,.PROVISIONFORVOID.', { typed: type(61, 'NOTDEFINED') }),
      proxy(4, '형식이 다르게 정함', '$,.PROVISIONFORVOID.', { typed: type(62, 'ELEMENT') }),
      // 겉모습이 같아도 요청이라는 표시가 아니다
      proxy(5, 'ProvisionForVoid', '$,.NOTDEFINED.'),
      proxy(6, '구멍 요청', '$,.USERDEFINED.', { object: 'ProvisionForVoid' }),
      { g: 7, name: '벽', object: 'ProvisionForVoid', ...at },
      { g: 8, name: '가상 요소', cls: 'IFCVIRTUALELEMENT', tail: '$', object: 'ProvisionForVoid', ...at },
    ];
    expect(await kinds(list, 'IFC4')).toEqual(['요소가 정함', '형식이 비워 둠', '형식이 정함']);
  });
  it('IFC2X3: 프록시의 ObjectType(구현 합의 CV-2x3-157)', async () => {
    const list = [proxy(1, '요청', '$,$', { object: 'ProvisionForVoid' }), proxy(2, '대문자', '$,$', { object: 'PROVISIONFORVOID' }), proxy(3, 'ProvisionForVoid', '$,$'), proxy(4, '비슷한 글', '$,$', { object: 'Provision' }), proxy(5, '조립', '$,.ELEMENT.')];
    expect(await kinds(list, 'IFC2X3')).toEqual(['대문자', '요청']);
  });
  it('IFC4X3: 프록시와 가상 요소의 PredefinedType', async () => {
    const list = [proxy(1, '프록시', '$,.PROVISIONFORVOID.'), ...(['PROVISIONFORVOID', 'CLEARANCE', 'BOUNDARY'] as const).map((k, i): Part => ({ g: 2 + i, name: k, cls: 'IFCVIRTUALELEMENT', tail: `$,.${k}.`, ...at }))];
    expect(await kinds(list, 'IFC4X3_ADD2')).toEqual(['PROVISIONFORVOID (겹친 곳에서 빼기)', '프록시']);
  });
});

describe('겹친 곳에서', () => {
  it('요청과 그 자리의 부재·마감·설비는 당연하고, 겉모습이 같은 나머지는 그대로 찾는다', async () => {
    const r = await find(
      await sources(
        file([
          { g: 20, name: '벽', at: [0, 0, 0], size: [6000, 200, 3000] },
          { g: 21, name: '마감', cls: 'IFCCOVERING', at: [0, 200, 0], size: [6000, 20, 3000] },
          pipe(30, '관', [1000, -500, 1000]),
          { g: 31, name: '철근', cls: 'IFCREINFORCINGBAR', at: [950, 100, 0], size: [20, 20, 3000], tail: '$,$,$,$,$,$,$,$' },
          { g: 32, name: '가구', cls: 'IFCFURNITURE', at: [800, 190, 1050], size: [200, 400, 500] },
          { g: 33, name: '프록시', cls: 'IFCBUILDINGELEMENTPROXY', at: [2000, 50, 900], size: [200, 100, 200] },
          ask(40, '요청', [900, 0, 900], [200, 220, 200]),
          ask(41, '겹친 요청', [1050, 0, 900], [200, 200, 200]),
          ask(42, '두 번 넣은 요청', [900, 0, 900], [200, 220, 200]),
        ]),
      ),
    );
    const pairs = Array.from({ length: r.count }, (_, i) => r.row(i)).map((x) => `${[x.a, x.b].map((e) => named(r, e).name).join('↔')}${x.why ? ` [${WHYS[x.why]}]` : ''}`);
    const usual = '구멍 요청과 그 자리의 부재·설비';
    expect(pairs.filter((x) => x.includes(usual)).sort()).toEqual(['요청', '겹친 요청', '두 번 넣은 요청'].flatMap((n) => (n === '겹친 요청' ? ['벽', '관'] : ['벽', '마감', '관']).map((m) => `${m}↔${n} [${usual}]`)).sort());
    expect(pairs.filter((x) => !x.includes('[')).sort()).toEqual(
      ['벽↔프록시', '가구↔요청', '가구↔두 번 넣은 요청', '벽↔가구', '마감↔가구', '벽↔관', '마감↔관', '철근↔요청', '철근↔두 번 넣은 요청', '관↔철근', '관↔가구', '요청↔겹친 요청', '요청↔두 번 넣은 요청', '겹친 요청↔두 번 넣은 요청'].filter((x) => pairs.includes(x)).sort(),
    );
    // 요청이 든 짝 가운데 당연하지 않은 것: 철근·가구·다른 요청
    expect(pairs.filter((x) => /요청/.test(x) && !x.includes(usual)).sort()).toEqual(['가구↔두 번 넣은 요청', '가구↔요청', '겹친 요청↔두 번 넣은 요청', '요청↔겹친 요청', '요청↔두 번 넣은 요청', '철근↔두 번 넣은 요청', '철근↔요청']);
  });
});

describe('요청과 맞추기', () => {
  it('켜로 나뉘고 떨어진 두 장이고 몇 켜에만 구멍이 난 벽들에서, 아무 데서나 둘로 나뉜 관도 나뉘지 않은 관과 같은 자리에서 요청과 맞는다', async () => {
    let seed = 48;
    const roll = (n: number): number => (seed = (seed * 48271) % 2147483647) % n;
    const [walls, whole, halves, rels]: [Part[], Part[], Part[], [string, string][]] = [[], [], [], []];
    for (let i = 0; i < 40; i++) {
      const o: Partial<Part> = { turn: 0 };
      const x = i * 3000;
      walls.push({ g: 1000 + i * 10, name: `벽${i}`, bare: true });
      let y = 0;
      const n = 1 + roll(4);
      const bounds = [0];
      for (let k = 0; k < n; k++) {
        const t = 30 + roll(150);
        const cuts = roll(3) ? undefined : [{ g: 5000 + i * 10 + k, at: [850, -50, 850] as [number, number, number], size: [300, t + 100, 300] as [number, number, number] }];
        walls.push({ g: 1001 + i * 10 + k, name: `켜${i}-${k}`, cls: 'IFCBUILDINGELEMENTPART', storey: 0, at: [x, y, 0], size: [2000, t, 2500], cuts, ...o });
        bounds.push(y + t);
        y += t + [0, 0, 1, 2, 40 + roll(80)][roll(5)]!;
        bounds.push(y);
      }
      const end = bounds.at(-2)!;
      rels.push(['IFCRELAGGREGATES', `@${1000 + i * 10},(${Array.from({ length: n }, (_, k) => `@${1001 + i * 10 + k}`)})`]);
      whole.push(pipe(3000 + i, `관${i}`, [x + 1000, -300, 1000], end + 600));
      // 켜의 경계나 아무 데서나 나뉜다
      const at = i % 2 ? bounds[1 + roll(bounds.length - 2)]! : 1 + roll(end - 1);
      halves.push(pipe(3000 + i, `관${i}`, [x + 1000, -300, 1000], at + 300), pipe(4000 + i, `뒤${i}`, [x + 1000, at, 1000], end + 300 - at));
      walls.push(ask(2000 + i, `요청${i}`, [x + 900, 0, 900], [200, end, 200]));
    }
    const [a, b] = [await passes(await sources(file([...walls, ...whole], { rels }))), await passes(await sources(file([...walls, ...halves], { rels })))];
    const spots = (r: PassResult): string[] => r.list.map((x) => `${named(r, x.part).name} ${mm(x.t)} ${x.at.map((v) => v.toFixed(3))} ${x.fit}`).sort();
    expect(spots(b)).toEqual(spots(a));
    expect(b.asks.map((x) => [named(b, x.ask).name, x.state, mm(x.t)])).toEqual(a.asks.map((x) => [named(a, x.ask).name, x.state, mm(x.t)]));
    expect([a.list.every((x) => x.fit === 'in'), a.asks.every((x) => x.runs === 1), b.asks.every((x) => x.runs > 0)]).toEqual([true, true, true]);
    expect([a.list.length, b.list.filter((x) => x.also >= 0).length, a.asks.length]).toEqual([57, 16, 57]);
  });

  it('한 파일이든 셋으로 나눈 파일이든 같고, 돌리거나 옮기거나 단위를 바꿔도 같다', async () => {
    const one = await passes(await sources(file([...BUILDING, ...PIPES, ...ASKS])));
    expect([said(one), told(one), one.asked, one.mep]).toEqual([PASSED, ASKED, 7, 5]);
    const at = one.asks.find((x) => named(one, x.ask).name === 'F')!;
    expect([at.floor?.name, mm(at.up), mm(at.t)]).toEqual(['2층', -75, 150]);
    const three = await passes(await sources(file(BUILDING), file(PIPES, { unit: 'm' }), file(ASKS)));
    expect([said(three), told(three)]).toEqual([PASSED, ASKED]);
    for (const o of [{ spin: 33.3 }, { spin: 90, move: [4e5, -2e5, 1000] }, { spin: 12, tilt: 20 }, { unit: 'ft' }] as Opts[]) {
      const r = await passes(await sources(file([...BUILDING, ...PIPES, ...ASKS], o)));
      expect([said(r), r.asks.map((x) => [named(r, x.ask).name, x.state, x.runs]).sort()], JSON.stringify(o)).toEqual([PASSED, one.asks.map((x) => [named(one, x.ask).name, x.state, x.runs]).sort()]);
    }
  });

  it('요청은 고른 파일의 것이면 고른 짝에 매이지 않는다: 관의 클래스만 골라도 덕트가 닿은 요청을 알고, 부재 클래스를 좁혀도 걸친 부재를 안다', async () => {
    const parts = [...BUILDING, ...PIPES, ...ASKS, { g: 35, name: '덕트', cls: 'IFCDUCTSEGMENT', at: [5000, -500, 1000], size: [150, 1200, 150] } as Part];
    const r = await passes(await sources(file(parts)), { classes: ['IfcPipeSegment', 'IfcSlab'] });
    expect([said(r), r.runs, r.parts]).toEqual([['입상관→바닥 none · 요청에 담김 F'], 5, 1]);
    expect(told(r)).toEqual(ASKED.map((x) => (x.startsWith('D') ? x.replace('설비 0', '설비 1') : x)));
    // 요청을 부재나 관으로 세지 않는다: 프록시를 직접 골라도 요청이 아닌 프록시만
    const p = await passes(await sources(file([...parts, { g: 50, name: '프록시 관', cls: 'IFCBUILDINGELEMENTPROXY', at: [500, -500, 500], size: [100, 1200, 100] }])), { classes: ['IfcWall', 'IfcBuildingElementProxy'] });
    expect([said(p), p.runs]).toEqual([['프록시 관→벽 none · 요청 없음'], 1]);
    // 요청이 없으면 앞 차수와 같다
    const none = await passes(await sources(file([...BUILDING, ...PIPES])));
    expect([none.asked, none.asks, none.mep, none.list.map((x) => [x.fit, x.ask])]).toEqual([0, [], 0, Array(5).fill([null, -1])]);
    expect([none.id.length, r.id.length]).toEqual([7, 15]);
  });

  it('IFC2X3의 ObjectType, IFC4X3의 가상 요소로 적은 요청도 같은 자리에서 맞는다', async () => {
    const old = await passes(await sources(file([BUILDING[0]!, pipe(30, '막힘', [1000, -500, 1000], 1200, { cls: 'IFCFLOWSEGMENT' }), ask(40, 'A', [900, 0, 900], [200, 200, 200], { tail: '$,$', object: 'ProvisionForVoid' })], { schema: 'IFC2X3' })));
    const now = await passes(await sources(file([BUILDING[0]!, PIPES[0]!, ask(40, 'A', [900, 0, 900], [200, 200, 200], { cls: 'IFCVIRTUALELEMENT' })], { schema: 'IFC4X3_ADD2' })));
    for (const r of [old, now]) expect([said(r), told(r)]).toEqual([PASSED.slice(0, 1), ASKED.slice(0, 1)]);
  });

  it('부재 속에서 이어진 두 관, 요청 둘에 나뉘어 걸친 관, 켜로 나뉜 벽, 두 번 넣은 요청', async () => {
    const layers = [[0, 100], [100, 50], [150, 20]].map(([y, t], i): Part => ({ g: 21 + i, name: `켜${i}`, cls: 'IFCBUILDINGELEMENTPART', storey: 0, at: [0, y!, 0], size: [4000, t!, 3000] }));
    const files = await sources(
      file(
        [
          { g: 20, name: '벽', bare: true },
          ...layers,
          pipe(30, '앞', [1000, -500, 1000], 580),
          pipe(31, '뒤', [1000, 80, 1000], 590),
          pipe(32, '사이', [2000, -500, 1000]),
          ask(40, '이은 자리', [900, 0, 900], [200, 170, 200]),
          ask(41, '같은 자리', [900, 0, 900], [200, 170, 200]),
          ask(42, '왼쪽', [1880, 0, 900], [120, 170, 200]),
          ask(43, '오른쪽', [2000, 0, 900], [120, 170, 200]),
          ask(44, '켜 하나', [3000, 0, 900], [200, 100, 200]),
        ],
        { rels: [['IFCRELAGGREGATES', '@20,(@21,@22,@23)']] },
      ),
    );
    const r = await passes(files);
    expect(said(r)).toEqual(['뒤+앞→벽 joined · 요청에 담김 이은 자리', '사이→벽 none · 요청 확인 필요 왼쪽']);
    expect(told(r)).toEqual(['같은 자리→벽 개구부 없음 200 × 200 mm 깊이 170 설비 2', '오른쪽→벽 개구부 없음 120 × 200 mm 깊이 170 설비 1', '왼쪽→벽 개구부 없음 120 × 200 mm 깊이 170 설비 1', '이은 자리→벽 개구부 없음 200 × 200 mm 깊이 170 설비 2', '켜 하나→벽 두 면을 다 지나지 않음 200 × 200 mm 깊이 100 설비 0']);
    // 켜마다 보면 그 켜는 다 지난다
    const own = await passes(files, { classes: ['IfcBuildingElementPart', '@mep'] });
    expect(told(own).filter((x) => x.startsWith('켜 하나'))).toEqual(['켜 하나→켜0 개구부 없음 200 × 200 mm 깊이 100 설비 0']);
  });

  it('판이 1 mm인 속 빈 덕트도 요청에 닿은 설비로 세고, 요청만 든 파일이면 설비를 묻지 않는다', async () => {
    const thin = [[0, 0, 400, 1], [0, 299, 400, 1], [0, 1, 1, 298], [399, 1, 1, 298]].map(([x, z, w, h], i): Part => ({ g: 60 + i, name: `판${i}`, cls: 'IFCDUCTSEGMENT', at: [1000 + x!, -500, 1000 + z!], size: [w!, 1200, h!] }));
    const r = await passes(await sources(file([BUILDING[0]!, ...thin, ask(40, 'A', [950, 0, 950], [500, 200, 400])])));
    expect(told(r)).toEqual(['A→벽 개구부 없음 500 × 400 mm 깊이 200 설비 4']);
    const bare = await passes(await sources(file([BUILDING[0]!, ASKS[0]!])));
    expect([bare.mep, bare.list.length, told(bare)]).toEqual([0, 0, ['A→벽 개구부 없음 200 × 200 mm 깊이 200 설비 0']]);
  });

  it('CSV: 관통 자리에는 요청 칸이 옮긴 만큼의 앞에 붙고, 요청의 표는 걸친 부재마다 한 줄이다', async () => {
    const files = await sources(file(BUILDING, { axes: [['A', 0, 100, 6000, 100]] }), file(PIPES), file(ASKS));
    const r = await passes(files);
    const shift = files[0]!.place!().index.shift;
    const table = ([head, ...lines]: (string | number)[][], by: string, name: string): Record<string, string | number> => {
      expect(lines.every((l) => l.length === head!.length)).toBe(true);
      return Object.fromEntries(lines.find((l) => l[head!.indexOf(by)] === name)!.map((v, i) => [head![i]!, v]));
    };
    const sheet = await passSheet(r, r.list, 0, shift, (t) => t);
    expect([sheet[0]!.length, sheet[0]!.slice(31)]).toEqual([35, ['구멍 요청', '요청 파일', '요청 이름', '요청 GlobalId']]);
    expect(Object.values(table(sheet, '설비 이름', '비낌')).slice(31)).toEqual(['요청을 벗어남', 'f2.ifc', 'C', G(42)]);
    expect(Object.values(table(sheet, '설비 이름', '요청 없는 관')).slice(31)).toEqual(['요청 없음', '', '', '']);
    const moved = { ...r, files: r.files.map((f, i) => (i === 2 ? { ...f, moved: '옮김' } : f)) };
    const [wide, line] = await passSheet(moved, r.list.slice(0, 1), 0, shift, (t) => t);
    expect([wide!.slice(35), line!.slice(35)]).toEqual([['요청 파일을 옮긴 만큼', '부재 파일을 옮긴 만큼', '설비 파일을 옮긴 만큼'], ['옮김', '', '']]);
    const asks = await askSheet(r, r.asks, shift, (t) => t);
    expect([asks.length, asks[0]!.length]).toEqual([8, 29]);
    expect(table(asks, '요청 이름', 'B')).toMatchObject({ '요청 상태': '개구부 있음', '닿은 설비 수': 1, 층: '1층', '격자 축 1': 'A', '요청 GlobalId': G(41), '부재 파일': 'f0.ifc', '부재 이름': '벽', '지름 (mm)': '', '폭 (mm)': 300, '높이 (mm)': 400, '요청 깊이 (mm)': 240, '부재 두께 (mm)': 200, '구멍 벽까지 (mm)': 0, 'X (m)': 3.05, 'Y (m)': 0.1, 'Z (m)': 1.1 });
    expect(table(asks, '요청 이름', 'E')).toMatchObject({ '요청 상태': '걸친 부재 없음', '닿은 설비 수': 0, '부재 파일': '', '부재 GlobalId': '', '부재 두께 (mm)': '', '비스듬한 각 (°)': '' });
    expect((await askSheet(moved, r.asks, shift, (t) => t))[0]!.slice(29)).toEqual(['요청 파일을 옮긴 만큼', '부재 파일을 옮긴 만큼']);
  });
});
