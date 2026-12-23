// @vitest-environment jsdom
/** 간섭 찾기(43차 — clash.ts·clashview.ts·ties.ts). IFC는 손으로 적어 깊이를 알고, 형상과 관계는 진짜 모델 워커 본체(ModelSession)가 낸다 */
import type { Mesh3d } from 'opencad-viewer3d';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '../../site/i18n.mjs';
import { IfcApp } from '../../src/app/app';
import { clashCsv, depthText, KINDS, named, runClashes, WHYS, type ClashAsk, type ClashFile, type ClashResult } from '../../src/app/clash';
import { pairKey, SeenPairs } from '../../src/app/clashseen';
import { SceneBuilder } from '../../src/app/scene';
import { TreeModel } from '../../src/app/tree';
import { until } from './fakes';
import { asViewer, client, file, G, Seen3d, utf8, type Opts, type Part } from './house';

afterEach(() => {
  document.body.innerHTML = '';
  localStorage.clear();
});

/** 손으로 적은 파일들을 견줄 파일로. 자리는 첫 파일의 원점에서 */
async function sources(...texts: string[]): Promise<ClashFile[]> {
  let first: readonly number[] | undefined;
  const out: ClashFile[] = [];
  for (const [k, text] of texts.entries()) {
    const c = client();
    const b = new SceneBuilder(k + 1);
    const r = await c.open(1, 'a.ifc', utf8(text), { geometry: true }, { onBatch: (batch) => b.add(batch) }).done;
    const own = r.index!.shift;
    first ??= own;
    const d = own.map((v, i) => v - first![i]!);
    const at = (m: Mesh3d): Mesh3d => {
      if (!m.matrix) return { ...m, origin: (m.origin ?? [0, 0, 0]).map((v, i) => v + d[i]!) as [number, number, number] };
      const t = Float64Array.from(m.matrix);
      for (let i = 0; i < 3; i++) t[12 + i]! += d[i]!;
      return { ...m, matrix: t };
    };
    out.push({ k, name: `f${k}.ifc`, client: c, tree: new TreeModel(r.index!.tree, r.index!.classes), meshes: b.meshes.map(at), box: (id) => b.products.get(id)?.bbox.map((v, i) => v + d[i % 3]!), failed: r.failed });
  }
  return out;
}
const find = async (files: ClashFile[], ask: Partial<ClashAsk> = {}): Promise<ClashResult> => (await runClashes(files, { files: files.length > 1 ? 'across' : 'within', classes: ['', ''], least: 0.003, ...ask }, () => undefined, () => false))!;
/** 찾은 짝: 이름 둘과 깊이(mm)·갈래·당연한 까닭 */
const said = (r: ClashResult): string[] => Array.from({ length: r.count }, (_, i) => r.row(i)).map((x) => [`${named(r, x.a).name}↔${named(r, x.b).name}`, depthText(x.depth), KINDS[x.kind], ...(x.why ? [WHYS[x.why]] : [])].join(' '));
const within = async (parts: Part[], o: Opts = {}, ask?: Partial<ClashAsk>): Promise<string[]> => said(await find(await sources(file(parts, o)), ask));

const PIPE = { cls: 'IFCPIPESEGMENT', turn: 90 } as const;
const beam = (g: number, name: string, at: [number, number, number], size: [number, number, number]): Part => ({ g, name, cls: 'IFCBEAM', at, size });

describe('한 파일 안', () => {
  it('벽을 뚫는 배관은 찾고, 구멍 안을 지나는 배관·맞닿은 슬래브와 벽·실은 찾지 않는다', async () => {
    const parts: Part[] = [
      { g: 20, name: '벽', at: [0, 0, 0], size: [6000, 200, 3000], hole: 1000 },
      { g: 21, name: '뚫음', ...PIPE, at: [4000, -500, 1500], round: 50, size: [1200, 0, 0] },
      { g: 22, name: '지나감', ...PIPE, at: [1450, -500, 1000], round: 300, size: [1200, 0, 0] },
      { g: 23, name: '슬래브', cls: 'IFCSLAB', at: [-500, -500, -200], size: [8000, 8000, 200] },
      { g: 24, name: '맞댄 벽', at: [6000, -1000, 0], size: [200, 4000, 3000] },
      { g: 25, name: '실', cls: 'IFCSPACE', at: [0, 200, 0], size: [6000, 3000, 3000], tail: '$,.ELEMENT.,.INTERNAL.,$' },
    ];
    // 반지름 50 mm 원은 현 높이 1 mm 안쪽인 16각형으로 그린다: 안쪽 지름 100·cos(π/16) = 98.08
    const r = await find(await sources(file(parts)));
    expect(said(r)).toEqual(['벽↔뚫음 98.1 mm 파고듦']);
    expect(r.elements).toBe(5);
  });
  it('점을 돌리고 좌표를 m의 셋째~다섯째 자리로 반올림한 파일: 맞닿은 것은 찾지 않고 뚫은 것만 찾는다', async () => {
    const parts: Part[] = [
      { g: 20, name: '벽', at: [0, 0, 0], size: [6000, 200, 3000] },
      { g: 21, name: '뚫음', cls: 'IFCDUCTSEGMENT', at: [4000, -500, 1500], size: [150, 1200, 100] },
      { g: 23, name: '슬래브', cls: 'IFCSLAB', at: [-500, -500, -200], size: [8000, 8000, 200] },
      { g: 24, name: '맞댄 벽', at: [6000, -400, 0], size: [200, 4000, 3000] },
      { g: 25, name: '위 벽', at: [0, 0, 3000], size: [6000, 200, 3000] },
      { g: 26, name: '옆 벽', at: [0, 200, 0], size: [5000, 100, 3000] },
    ];
    for (const digits of [3, 4, 5]) {
      const got = await within(parts, { unit: 'm', digits, spin: 23.7, move: [12345.6, -7654.3, 0], inPoints: true });
      expect(got.map((t) => t.replace(/ [\d.]+ mm/, '')).sort(), `${digits}자리`).toEqual(['뚫음↔옆 벽 파고듦', '벽↔뚫음 파고듦']);
      expect(got.map((t) => Math.abs(Number(/([\d.]+) mm/.exec(t)![1]) - 100) < 1.5)).toEqual([true, true]);
    }
  });
  it('최소 깊이보다 얇은 판도 두 번 넣었으면 찾고, 포개 쌓은 판은 찾지 않는다', async () => {
    const plate = (g: number, name: string, z: number): Part => ({ g, name, cls: 'IFCPLATE', at: [0, 0, z], size: [1000, 600, 2] });
    expect(await within([plate(20, '판', 0), plate(21, '사본', 0), plate(22, '쌓은 판', 2)])).toEqual(['판↔사본 2 mm 같은 자리에 똑같음']);
  });
  it('깊이를 아는 상자: 파고든 보, 통째로 든 것, 똑같이 겹친 것(깊은 것부터)', async () => {
    const parts = [
      beam(20, '보', [0, 0, 0], [5000, 300, 400]),
      beam(21, '걸친 보', [4960, 50, 50], [3000, 200, 200]),
      beam(22, '속 보', [1000, 100, 100], [500, 80, 150]),
      beam(23, '기둥', [20000, 0, 0], [400, 400, 3000]),
      beam(24, '기둥 사본', [20000, 0, 0], [400, 400, 3000]),
    ];
    expect(await within(parts)).toEqual(['기둥↔기둥 사본 400 mm 같은 자리에 똑같음', '보↔속 보 80 mm 2가 1 안에 듦', '보↔걸친 보 40 mm 파고듦']);
    // 끝을 올리면 얕은 것이 빠지고, 클래스를 고르면 그 둘 사이만 본다
    expect((await within(parts, {}, { least: 0.05 })).length).toBe(2);
    expect(await within(parts, {}, { classes: ['IfcBeam', 'IfcWall'] })).toEqual([]);
  });
  it('면만 있는 형상은 뚫고 지나간 것만 찾고 그 요소를 센다', async () => {
    const parts: Part[] = [
      { g: 20, name: '판', cls: 'IFCPLATE', at: [0, 0, 1000], size: [3000, 3000, 0], open: true },
      beam(21, '뚫는 기둥', [500, 500, 0], [200, 200, 3000]),
      beam(22, '받친 기둥', [1500, 1500, 0], [200, 200, 1000]),
    ];
    const r = await find(await sources(file(parts)));
    expect(said(r)).toEqual(['판↔뚫는 기둥 100 mm 면이 뚫음']);
    expect(r.open.map((e) => named(r, e).name)).toEqual(['판']);
  });
});

describe('파일 사이', () => {
  it('단위와 원점이 다른 두 파일, 큰 측량 좌표에서도 같은 깊이다', async () => {
    const walls: Part[] = [{ g: 20, name: '벽', at: [0, 0, 0], size: [6000, 200, 3000], hole: 1000 }];
    const pipes: Part[] = [
      { g: 30, name: '덕트', cls: 'IFCDUCTSEGMENT', at: [3000, 188, 500], size: [2000, 400, 300] },
      { g: 31, name: '닿는 덕트', cls: 'IFCDUCTSEGMENT', at: [100, 200, 500], size: [800, 400, 300] },
      { g: 32, name: '지나는 덕트', cls: 'IFCDUCTSEGMENT', at: [1100, -500, 500], size: [700, 1200, 300] },
    ];
    const want = ['벽↔덕트 12 mm 파고듦'];
    expect(said(await find(await sources(file(walls), file(pipes, { unit: 'm' }))))).toEqual(want);
    expect(said(await find(await sources(file(walls), file(pipes, { unit: 'ft', schema: 'IFC2X3' }).replace(/IFCDUCTSEGMENT/g, 'IFCFLOWSEGMENT'))))).toEqual(want);
    const far: Opts = { move: [312345678.25, 4123456789.5, 45678.125] };
    expect(said(await find(await sources(file(walls, far), file(pipes, { ...far, unit: 'm' }))))).toEqual(want);
  });
  it('파일 고르기: 다른 파일끼리 · 한 파일 안 · 모두 · 두 파일', async () => {
    const at = (x: number): [number, number, number] => [x, 0, 0];
    const f = await sources(
      file([beam(20, 'A1', at(0), [1000, 200, 200]), beam(21, 'A2', at(900), [1000, 200, 200])]),
      file([beam(20, 'B1', at(1800), [1000, 200, 200])]),
      file([beam(20, 'C1', at(2700), [1000, 200, 200])]),
    );
    const pairs = async (files: ClashAsk['files']): Promise<string[]> => said(await find(f, { files })).map((t) => t.split(' ')[0]!).sort();
    expect(await pairs('across')).toEqual(['A2↔B1', 'B1↔C1']);
    expect(await pairs('within')).toEqual(['A1↔A2']);
    expect(await pairs('all')).toEqual(['A1↔A2', 'A2↔B1', 'B1↔C1']);
    expect(await pairs([1, 2])).toEqual(['B1↔C1']);
    expect(await pairs([0, 0])).toEqual(['A1↔A2']);
  });
  it('해석 기능이 멈춘 파일도 견주되 관계를 모른다고 알린다', async () => {
    const f = await sources(file([beam(20, 'A', [0, 0, 0], [1000, 200, 200])]), file([beam(20, 'B', [900, 0, 0], [1000, 200, 200])]));
    f[1]!.client.dispose();
    const r = await find(f);
    expect(said(r)).toEqual(['A↔B 100 mm 파고듦']);
    expect(r.blind).toEqual(['f1.ifc']);
  });
  it('멈추면 결과를 주지 않는다', async () => {
    const f = await sources(file([beam(20, 'A', [0, 0, 0], [1000, 200, 200])]));
    expect(await runClashes(f, { files: 'within', classes: ['', ''], least: 0.003 }, () => undefined, () => true)).toBeNull();
  });
});

describe('당연한 겹침', () => {
  /** 당연한 것은 까닭과 함께, 나머지는 겉모습이 같은 진짜 */
  const sorted = async (parts: Part[], rels: Opts['rels'] = [], o: Opts = {}): Promise<{ usual: string[]; real: string[] }> => {
    const r = await find(await sources(file(parts, { rels, ...o })));
    const all = Array.from({ length: r.count }, (_, k) => r.row(k)).map((x) => ({ pair: [named(r, x.a).name, named(r, x.b).name].sort().join('↔'), why: WHYS[x.why]! }));
    return { usual: all.filter((x) => x.why).map((x) => `${x.pair}: ${x.why}`).sort(), real: all.filter((x) => !x.why).map((x) => x.pair).sort() };
  };
  const wall = (g: number, name: string, y: number, hole?: number): Part => ({ g, name, at: [0, y, 0], size: [5000, 200, 3000], hole });
  const door = (g: number, name: string, at: [number, number, number]): Part => ({ g, name, cls: 'IFCDOOR', at, size: [920, 300, 2110], tail: '$,$,$,$,$,$' });

  it('문은 자기 벽하고만 당연하다: 다른 벽·다른 문·구멍 밖에 놓인 문은 그대로 찾는다', async () => {
    const parts = [wall(20, '벽', 0, 1000), wall(21, '뒤벽', 240), door(30, '문', [990, -50, 0]), door(31, '사본', [1100, -40, 0]), door(32, '떠돌이', [3000, -50, 0])];
    const { usual, real } = await sorted(parts, [['IFCRELFILLSELEMENT', '@520,@30']]);
    expect(usual).toEqual(['문↔벽: 문·창과 그것을 끼운 벽']);
    expect(real).toEqual(['뒤벽↔떠돌이', '뒤벽↔문', '뒤벽↔사본', '떠돌이↔벽', '문↔사본', '벽↔사본']);
  });
  it('한 조립품: 부품끼리는 당연하고, 다른 조립품·설비·똑같이 겹친 부품은 그대로 찾는다', async () => {
    const parts: Part[] = [
      { g: 20, name: '계단', cls: 'IFCELEMENTASSEMBLY', bare: true, tail: '$,$,$' },
      beam(21, '디딤', [0, 0, 0], [1000, 300, 300]),
      beam(22, '옆판', [950, 0, 0], [100, 2000, 300]),
      beam(23, '옆판 사본', [950, 0, 0], [100, 2000, 300]),
      beam(24, '남의 보', [-450, 0, 0], [500, 300, 300]),
      { g: 25, name: '배관', ...PIPE, at: [500, -100, 150], round: 60, size: [600, 0, 0] },
    ];
    const { usual, real } = await sorted(parts, [['IFCRELAGGREGATES', '@20,(@21,@22,@23,@25)']]);
    expect(usual).toEqual(['디딤↔옆판 사본: 한 조립품', '디딤↔옆판: 한 조립품']);
    expect(real).toEqual(['남의 보↔디딤', '디딤↔배관', '옆판↔옆판 사본']);
  });
  it('포트로 이어진 배관과 이음쇠는 당연하고, 이어지지 않은 배관·벽은 그대로 찾는다', async () => {
    const tube = (g: number, name: string, x: number, len: number, cls = 'IFCPIPESEGMENT'): Part => ({ g, name, cls, at: [x, 0, 0], round: 50, size: [len, 0, 0] });
    const port = (g: number): Part => ({ g, cls: 'IFCDISTRIBUTIONPORT', bare: true, storey: 0, tail: '.SOURCEANDSINK.,.PIPE.,$' });
    const parts = [tube(20, '관1', 0, 1000), tube(21, '이음쇠', 960, 80, 'IFCPIPEFITTING'), tube(22, '관2', 1000, 1000), tube(23, '관3', 1950, 1000), { ...wall(24, '벽', -100), at: [2500, -500, -1000] as [number, number, number], size: [200, 1000, 3000] as [number, number, number] }, port(40), port(41), port(42), port(43)];
    const { usual, real } = await sorted(parts, [
      ['IFCRELNESTS', '@20,(@40)'],
      ['IFCRELNESTS', '@21,(@41,@42)'],
      ['IFCRELCONNECTSPORTTOELEMENT', '@43,@22'],
      ['IFCRELCONNECTSPORTS', '@40,@41,$'],
      ['IFCRELCONNECTSPORTS', '@42,@43,$'],
    ]);
    expect(usual).toEqual(['관1↔이음쇠: 포트로 이어진 설비', '관2↔이음쇠: 포트로 이어진 설비']);
    expect(real).toEqual(['관2↔관3', '관3↔벽']);
  });
  it('이어 놓은 벽·마감·덧붙임은 적힌 짝만 당연하다', async () => {
    const parts: Part[] = [
      wall(20, '가로벽', 0),
      { ...wall(21, '세로벽', 0), at: [0, 0, 0], size: [200, 4000, 3000] },
      { ...wall(22, '안 이은 벽', 0), at: [2000, 100, 0], size: [200, 4000, 3000] },
      { g: 23, name: '석고', cls: 'IFCCOVERING', at: [300, 190, 0], size: [1500, 30, 3000] },
      { g: 24, name: '떨어진 석고', cls: 'IFCCOVERING', at: [2100, 190, 0], size: [1500, 30, 3000] },
      { g: 25, name: '돌기', cls: 'IFCPROJECTIONELEMENT', at: [4000, 150, 1000], size: [300, 300, 300] },
    ];
    const { usual, real } = await sorted(parts, [
      ['IFCRELCONNECTSPATHELEMENTS', '$,@20,@21,(),(),.ATSTART.,.ATSTART.'],
      ['IFCRELCOVERSBLDGELEMENTS', '@20,(@23)'],
      ['IFCRELPROJECTSELEMENT', '@20,@25'],
    ]);
    expect(usual).toEqual(['가로벽↔돌기: 덧붙임과 그 주인', '가로벽↔석고: 마감과 그것이 덮은 요소', '가로벽↔세로벽: 이어 놓은 요소']);
    expect(real).toEqual(['가로벽↔떨어진 석고', '가로벽↔안 이은 벽', '떨어진 석고↔안 이은 벽']);
  });
  it('뜻으로 가르는 것(파일 사이에도): 철근과 콘크리트, 볼트와 부재, 땅과 기초. 배관·같은 종류끼리·나무는 그대로 찾는다', async () => {
    const bar = (g: number, name: string, y: number, cls = 'IFCREINFORCINGBAR', tail = '$,$,$,$,$,$,$'): Part => ({ g, name, cls, at: [100, y, 200], round: 10, size: [900, 0, 0], tail });
    const parts: Part[] = [
      beam(20, '보', [0, 0, 0], [3000, 300, 400]),
      bar(21, '철근', 100),
      bar(22, '철근2', 108),
      bar(23, '볼트', 200, 'IFCMECHANICALFASTENER', '$,$,$,$'),
      { g: 24, name: '배관', cls: 'IFCPIPESEGMENT', at: [500, 100, 100], turn: 90, round: 40, size: [180, 0, 0] },
      { g: 25, name: '지형', cls: 'IFCGEOGRAPHICELEMENT', at: [-1000, -1000, -500], size: [5000, 5000, 600], tail: '$,.TERRAIN.' },
      { g: 26, name: '나무', cls: 'IFCGEOGRAPHICELEMENT', at: [2800, 100, 50], size: [500, 100, 3000], tail: '$,.USERDEFINED.' },
    ];
    const { usual, real } = await sorted(parts);
    expect(usual).toEqual(['나무↔지형: 땅과 그 안의 것', '배관↔지형: 땅과 그 안의 것', '보↔볼트: 파스너와 부재', '보↔지형: 땅과 그 안의 것', '보↔철근2: 철근과 콘크리트 부재', '보↔철근: 철근과 콘크리트 부재']);
    expect(real).toEqual(['나무↔보', '배관↔보', '철근↔철근2']);
  });
});

// ───────────────────────── 화면 ─────────────────────────

type Inner = { select(ids: readonly number[]): void; index: { shift: number[] }; builder: { meshes: Mesh3d[] }; vis: { hide(ids: number[]): void } };
const button = (text: string, at: ParentNode = document): HTMLButtonElement => [...at.querySelectorAll('button')].find((b) => b.textContent === text || b.getAttribute('aria-label') === text)!;
const panel = (): HTMLElement => document.getElementById('panel-clash')!;
const rows = (): HTMLElement[] => [...panel().querySelectorAll<HTMLElement>('.compare-row')];
const names = (at: ParentNode): string[] => [...at.querySelectorAll('.name')].map((x) => x.textContent!);
const notes = (): string[] => [...panel().querySelectorAll('.note:not([hidden])')].map((n) => n.textContent!);

async function start(first: string, ...over: string[]) {
  document.body.innerHTML = '<div id="app"></div>';
  const view = new Seen3d();
  const app = new IfcApp(document.getElementById('app')!, { client: client(), otherClient: client, viewer: () => asViewer(view) });
  app.mount();
  await expect(app.openFile(new File([first], '건축.ifc'), '건축.ifc')).resolves.toBe(true);
  await until(() => view.ready);
  if (over.length) expect(await app.layOver(over.map((t, i) => new File([t], `설비${i + 1}.ifc`)))).toBe(over.length);
  document.getElementById('tab-clash')!.click();
  await until(() => !!panel().querySelector('.clash-go'));
  const search = async (): Promise<void> => {
    panel().querySelector<HTMLButtonElement>('.clash-go')!.click();
    await until(() => !panel().querySelector('progress'));
  };
  return { app, view, search, inner: app as unknown as Inner };
}
const WALL: Part = { g: 20, name: '벽', at: [0, 0, 0], size: [6000, 200, 3000], hole: 1000 };
const ARCH = file([WALL, { g: 21, name: '문', cls: 'IFCDOOR', at: [990, -50, 0], size: [920, 300, 2110], tail: '$,$,$,$,$,$' }, { g: 22, name: '먼 벽', at: [0, 9000, 0], size: [500, 200, 500] }], { rels: [['IFCRELFILLSELEMENT', '@520,@21']] });
const MEP = file([{ g: 30, name: '굵은 관', ...PIPE, at: [4000, -500, 1500], round: 50, size: [1200, 0, 0] }, { g: 31, name: '얕은 덕트', cls: 'IFCDUCTSEGMENT', at: [3000, 188, 500], size: [500, 400, 300] }]);

describe('간섭 탭', () => {
  it('겹친 파일과 부딪힌 짝을 깊은 것부터 보이고, 누르면 그 자리로 가서 두 요소만 색으로 남긴다', async () => {
    const { view, search } = await start(ARCH, MEP);
    await search();
    expect(rows().map(names)).toEqual([['벽', '굵은 관'], ['벽', '얕은 덕트']]);
    expect(rows().map((r) => r.querySelector('.clash-depth')!.textContent)).toEqual(['98.1 mm', '12 mm']);
    expect(rows()[1]!.textContent).toContain('설비1.ifc');
    rows()[1]!.click();
    const looks = (): [string, unknown][] => [...view.looks].filter(([, l]) => l).sort();
    const lit = looks().filter(([, l]) => (l as { color?: unknown }).color).map(([id]) => id);
    expect(lit.length).toBe(2);
    expect(lit.filter((id) => id.startsWith('o1:')).length).toBe(1);
    // 나머지는 모두 옅고 눌리지 않는다
    expect(looks().length).toBe(view.scene!.meshes.length);
    expect(looks().filter(([id]) => !lit.includes(id)).every(([, l]) => (l as { opacity: number; pickable: boolean }).opacity < 0.2 && !(l as { pickable: boolean }).pickable)).toBe(true);
    // 다른 줄을 누르면 앞서 옅던 것이 제 진하기로 짚이고, 앞에 짚었던 것은 색 없이 옅어진다
    rows()[0]!.click();
    const [was, now] = [lit, looks().filter(([, l]) => (l as { color?: unknown }).color)];
    expect(now.map(([, l]) => Object.keys(l as object))).toEqual([['color'], ['color']]);
    expect(now.filter(([id]) => was.includes(id)).length).toBe(1);
    expect(looks().length).toBe(view.scene!.meshes.length);
    rows()[1]!.click();
    rows()[1]!.click();
    // 겹친 곳(x 3~3.5 · y 0.188~0.2 · z 0.5~0.8) 안으로 간다
    const [x, y, z] = view.camera.target!;
    expect([x! > 3 && x! < 3.5, y! > 0.188 && y! < 0.2, z! > 0.5 && z! < 0.8]).toEqual([true, true, true]);
    expect(names(document.querySelector('.clash-legend')!)).toEqual(['벽', '얕은 덕트']);
    expect(rows().map((r) => r.classList.contains('on'))).toEqual([false, true]);
    // 끄면 모두 제 모습으로
    button('강조 끄기').click();
    expect(rows().some((r) => r.classList.contains('on'))).toBe(false);
    expect([...view.looks.values()].filter(Boolean)).toEqual([]);
    expect(document.querySelector('.clash-legend')).toBeNull();
    // Esc로도 끈다
    button('다시 보기').click();
    expect(document.querySelector('.clash-legend')).not.toBeNull();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(document.querySelector('.clash-legend')).toBeNull();
    expect([...view.looks.values()].filter(Boolean)).toEqual([]);
  });
  it('숨긴 파일·숨긴 요소라도 짚은 동안은 보이고, 끄면 다시 숨는다', async () => {
    const { view, search, app, inner } = await start(ARCH, MEP);
    await search();
    const wall = inner.builder.meshes.find((m) => m.group!.endsWith(`:${rowId(inner, '벽')}`))!;
    inner.select([Number(wall.group!.split(':')[1])]);
    app.hideSelected();
    document.querySelector<HTMLButtonElement>('.over-row button[aria-label^="보이기"]')!.click();
    const hidden = (): string[] => [...view.shown].filter(([, on]) => !on).map(([id]) => id);
    const was = hidden();
    expect(was).toContain(wall.id);
    expect(was.filter((id) => id.startsWith('o1:')).length).toBe(2);
    rows()[0]!.click();
    expect(hidden()).not.toContain(wall.id);
    expect(hidden().filter((id) => id.startsWith('o1:')).length).toBe(1);
    // 다른 줄을 누르면 앞의 것은 도로 숨는다
    rows()[1]!.click();
    expect(hidden().filter((id) => id.startsWith('o1:')).length).toBe(1);
    button('강조 끄기').click();
    expect(hidden().sort()).toEqual(was.sort());
  });
  it('당연한 겹침은 몇 개를 왜 뺐는지 적고, 켜면 함께 보인다. 요소마다 묶고 갈래로 거른다', async () => {
    const { search } = await start(ARCH);
    // 파일이 하나면 파일 고르기가 없고 그 안을 견준다
    expect(panel().querySelectorAll('select').length).toBe(2);
    await search();
    expect(rows().length).toBe(0);
    expect(notes()).toEqual(['요소 3개에서 부딪힌 짝 0개', '당연한 겹침 1개를 뺐습니다. 문·창과 그것을 끼운 벽 1']);
    button('당연한 겹침도 보기').click();
    expect(document.activeElement!.textContent).toBe('당연한 겹침도 보기');
    expect(rows().map(names)).toEqual([['벽', '문']]);
    button('요소마다 묶기').click();
    expect(rows().map(names)).toEqual([['벽'], ['문']]);
    rows()[0]!.click();
    expect(names(rows()[0]!.parentElement!.querySelector('.compare-detail')!)).toEqual(['벽', '문']);
    expect(button('같은 자리 0개').disabled).toBe(true);
    expect(button('파고듦 1개').disabled).toBe(false);
  });
  it('이슈로 적기는 처음 모형의 요소만 고르고, 두 요소를 글로 적는다', async () => {
    const { search, inner } = await start(ARCH, MEP);
    await search();
    rows()[0]!.click();
    button('이슈로 적기', panel()).click();
    await until(() => !!document.querySelector('dialog.issue-dlg'));
    const [title, about] = [document.querySelector<HTMLInputElement>('dialog input[type="text"]')!.value, document.querySelector<HTMLTextAreaElement>('dialog textarea')!.value];
    expect(title).toBe('간섭: 벽 ↔ 굵은 관');
    expect(about.split('\n')).toEqual(['파고듦 · 98.1 mm', `1. IfcWall · 벽 · 건축.ifc · GlobalId ${G(20)}`, `2. IfcPipeSegment · 굵은 관 · 설비1.ifc · GlobalId ${G(30)}`]);
    expect([...document.querySelectorAll<HTMLInputElement>('dialog input[type="text"]')].map((x) => x.value)).toContain('Clash');
    expect([...(inner as unknown as { selected: Set<number> }).selected]).toEqual([rowId(inner, '벽')]);
  });
  it('겹친 파일을 걷거나 더하면 결과를 비우거나 바뀌었다고 알리고, 최소 깊이은 0.1 mm부터 받는다', async () => {
    const { search, app } = await start(ARCH, MEP);
    await search();
    expect(rows().length).toBe(2);
    await app.layOver([new File([MEP], '설비2.ifc')]);
    expect(notes()).toContain('찾은 뒤에 바뀐 내용은 들어 있지 않습니다. 다시 찾기');
    expect(rows().length).toBe(2);
    // 이미 알린 뒤에는 모형을 고쳐도 목록을 새로 그리지 않아 펼친 줄이 남는다
    rows()[0]!.click();
    const kept = rows()[0]!;
    (app as unknown as { clashPanel: { changed(): void } }).clashPanel.changed();
    expect(rows()[0]).toBe(kept);
    // 고른 것은 겹친 파일이 바뀌어도 남는다
    const side = panel().querySelectorAll('select')[1]!;
    side.value = 'IfcWall';
    side.dispatchEvent(new Event('change', { bubbles: true }));
    // 파일 고르기: 세 갈래 + 짝 셋 + 저마다 셋
    expect(panel().querySelector('select')!.options.length).toBe(9);
    document.querySelector<HTMLButtonElement>('.over-off')!.click();
    expect(rows().length).toBe(0);
    expect(document.querySelector('.clash-legend')).toBeNull();
    expect(panel().querySelectorAll('select')[1]!.value).toBe('IfcWall');
    const least = panel().querySelector<HTMLInputElement>('.clash-least input')!;
    least.value = '0';
    panel().querySelector<HTMLButtonElement>('.clash-go')!.click();
    expect(panel().querySelector('.clash-least [role="status"]')!.textContent).toBe('0.1 이상으로 넣어 주세요');
    least.value = '20';
    await search();
    expect(rows().map(names)).toEqual([['벽', '굵은 관']]);
  });
  it('겹친 파일을 옮기면 앞의 결과가 낡았다고 알리고, 다시 찾으면 새 자리에서 견준다. CSV와 이슈에 얼마나 옮겼는지 적는다', async () => {
    const { app, view, search } = await start(ARCH, MEP);
    const csv = async (): Promise<string[]> => {
      const r = (app as unknown as { clashPanel: { result: ClashResult } }).clashPanel.result;
      return (await clashCsv(r, Array.from({ length: r.count }, (_, i) => i), [0, 0, 0], (ko) => ko)).trim().split('\r\n');
    };
    await search();
    // 옮기지 않은 결과에는 옮긴 만큼의 칸이 없다
    expect((await csv())[0]!.split(',').length).toBe(14);
    const stale = '찾은 뒤에 바뀐 내용은 들어 있지 않습니다. 다시 찾기';
    expect(notes()).not.toContain(stale);
    // 원점 둘레로 180° 돌려 8.5 m · 193 mm 옮긴다: 관은 x 4.5 m에서 벽을 뚫고, 덕트는 x 5 ~ 5.5 m에서 벽의 바깥 면(y 0)에 5 mm 든다
    button('자리 맞추기').click();
    const [x, y, , turn] = document.querySelectorAll<HTMLInputElement>('.align-grid input');
    for (const [el, v] of [[x!, '8500'], [y!, '193'], [turn!, '180'], [document.querySelector<HTMLSelectElement>('.align-grid select')!, '1']] as const) {
      el.value = v;
      el.dispatchEvent(new Event('input'));
    }
    button('적용').click();
    expect(notes()).toContain(stale);
    expect(rows().length).toBe(2);
    await search();
    expect(rows().map((r) => [...names(r), r.querySelector('.clash-depth')!.textContent])).toEqual([['벽', '굵은 관', '98.1 mm'], ['벽', '얕은 덕트', '5 mm']]);
    expect(notes()).not.toContain(stale);
    rows()[1]!.click();
    const at = view.camera.target!;
    expect([at[0]! > 5 && at[0]! < 5.5, at[1]! > 0 && at[1]! < 0.005]).toEqual([true, true]);
    const by = '원점 둘레로 돌리고 옮김: 180° · X 8500 mm · Y 193 mm · Z 0 mm';
    const [head, pipe] = await csv();
    expect([head!.split(',').slice(14), pipe!.split(',').slice(11)]).toEqual([['파일 1을 옮긴 만큼', '파일 2를 옮긴 만큼'], ['4.5', expect.any(String), '1.5', '', by]]);
    button('이슈로 적기', panel()).click();
    await until(() => !!document.querySelector('dialog.issue-dlg'));
    expect(document.querySelector<HTMLTextAreaElement>('dialog textarea')!.value.split('\n').slice(3)).toEqual([`설비1.ifc: ${by}`]);
  });
  describe('살핌(44차)', () => {
    const badges = (i: number): string[] => [...rows()[i]!.querySelectorAll<HTMLElement>('.badge')].filter((b) => !b.hidden).map((b) => b.textContent!);
    const mark = (): HTMLButtonElement => button('살핌', panel());
    const count = (n: number): string => `살핀 짝 ${n}개. 이 표시는 이 기기의 이 브라우저에만 저장합니다.`;
    /** 덕트를 deep(mm)만큼 더 벽 속으로 넣고, 파일의 차례와 이름을 바꿔 다시 내보낸 것 */
    const again = (deep: number): string => file([{ g: 31, name: '덕트-1', cls: 'IFCDUCTSEGMENT', at: [3000, 188 - deep, 500], size: [500, 400, 300] }, { g: 30, name: '관-1', ...PIPE, at: [4000, -500, 1500], round: 50, size: [1200, 0, 0] }], { from: 9000 });

    it('짝에 표시하면 줄·수·저장에 남고, 숨기면 빠진다. 다시 내보낸 파일과 다음에 연 화면에서도 GlobalId로 알아본다', async () => {
      const first = await start(ARCH, MEP);
      await first.search();
      expect([badges(1), notes().some((n) => n.startsWith('살핀 짝')), button('살핀 것 숨기기').hidden]).toEqual([['12 mm', '파고듦'], false, true]);
      rows()[1]!.click();
      mark().click();
      expect([badges(1), badges(0).length, mark().getAttribute('aria-pressed'), notes()]).toEqual([['12 mm', '파고듦', '살핌'], 2, 'true', expect.arrayContaining([count(1)])]);
      expect(Object.values(JSON.parse(localStorage.getItem('opencad-ifc.clash-seen')!) as object)).toEqual([12]);
      button('살핀 것 숨기기').click();
      expect([rows().map(names), document.activeElement!.textContent, button('파고듦 1개').disabled]).toEqual([[['벽', '굵은 관']], '살핀 것 숨기기', false]);
      // 숨긴 채 표시한 줄은 다시 그릴 때까지 그 자리에 있다(초점을 잃지 않는다)
      rows()[0]!.click();
      mark().focus();
      mark().click();
      expect([rows().length, document.activeElement === mark(), notes().includes(count(2))]).toEqual([1, true, true]);
      button('요소마다 묶기').click();
      expect(panel().querySelector('.empty')!.textContent).toBe('살핀 것을 빼면 남은 짝이 없습니다.');
      // 새 화면: 이름·행 번호·차례가 바뀌고 2 mm 깊어진 파일
      const next = await start(ARCH, again(2));
      await next.search();
      expect([rows().map((r) => names(r)[1]), badges(0), badges(1)]).toEqual([['관-1', '덕트-1'], ['98.1 mm', '파고듦', '살핌'], ['14 mm', '파고듦', '살핌']]);
      // 지우면 저장에서도 빠진다
      rows()[0]!.click();
      mark().click();
      expect([badges(0).length, mark().getAttribute('aria-pressed'), Object.values(JSON.parse(localStorage.getItem('opencad-ifc.clash-seen')!) as object)]).toEqual([2, 'false', [12]]);
    });

    it('살핀 뒤 깊어진 짝은 숨기지 않고 따로 적으며, 다시 표시하면 살핀 것이 된다. 묶어 보면 두 요소의 줄이 함께 바뀐다', async () => {
      const first = await start(ARCH, MEP);
      await first.search();
      rows()[1]!.click();
      mark().click();
      const next = await start(ARCH, again(30));
      await next.search();
      expect([badges(1), rows()[1]!.classList.contains('seen'), notes().some((n) => n.startsWith('살핀 짝'))]).toEqual([['42 mm', '파고듦', '살핀 뒤 깊어짐'], false, false]);
      button('요소마다 묶기').click();
      rows()[1]!.click();
      rows()[0]!.click();
      const same = (): string[][] => rows().flatMap((r, i) => (r.textContent!.includes('42 mm') && r.querySelector('.clash-depth') ? [badges(i)] : []));
      expect(same().length).toBeGreaterThan(0);
      const row = rows().find((r) => r.querySelector('.clash-depth')?.textContent === '42 mm')!;
      row.click();
      mark().click();
      expect(same().every((b) => b.at(-1) === '살핌')).toBe(true);
      expect(notes()).toContain(count(1));
    });

    it('GlobalId가 겹친 요소는 표시할 수 없고, 저장하지 못하면 알리되 이 창에서는 남는다', async () => {
      const twin = file([{ g: 30, name: '관 가', ...PIPE, at: [4000, -500, 1500], round: 50, size: [1200, 0, 0] }, { g: 30, name: '관 나', ...PIPE, at: [5000, -500, 1500], round: 50, size: [1200, 0, 0] }, { g: 31, name: '덕트', cls: 'IFCDUCTSEGMENT', at: [3000, 188, 500], size: [500, 400, 300] }]);
      const { search } = await start(ARCH, twin);
      await search();
      expect(rows().map((r) => names(r)[1])).toEqual([expect.stringMatching(/^관 /), expect.stringMatching(/^관 /), '덕트']);
      rows()[0]!.click();
      expect([mark().disabled, mark().title]).toEqual([true, '두 요소를 가릴 GlobalId가 없거나 겹쳐 표시할 수 없습니다']);
      rows()[0]!.click();
      rows()[2]!.click();
      const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new DOMException('full', 'QuotaExceededError');
      });
      try {
        mark().click();
      } finally {
        full.mockRestore();
      }
      expect(badges(2).at(-1)).toBe('살핌');
      expect(document.body.textContent).toContain('살핌 표시를 이 브라우저에 저장하지 못했습니다. 이 창을 닫으면 사라집니다.');
      // 다음 표시가 저장되면 앞의 것도 함께 저장된다
      mark().click();
      mark().click();
      expect(Object.values(JSON.parse(localStorage.getItem('opencad-ifc.clash-seen')!) as object)).toEqual([12]);
    });

    it('깨진 저장 글은 빈 것으로 읽는다', () => {
      for (const bad of ['{', 'null', '[]', '"글"', '{"a b":"12"}']) {
        localStorage.setItem('opencad-ifc.clash-seen', bad);
        expect(new SeenPairs().state('a b', 0.01)).toBeNull();
      }
      localStorage.setItem('opencad-ifc.clash-seen', '{"a b":12}');
      expect([0, 0.012, 0.0149, 0.0151].map((d) => new SeenPairs().state('a b', d))).toEqual(['seen', 'seen', 'seen', 'deeper']);
      expect([pairKey('b', 'a'), pairKey('a', 'b'), pairKey('', 'b'), pairKey('a', undefined)]).toEqual(['a b', 'a b', null, null]);
    });
  });
  it('찾는 동안 겹친 파일을 걷으면 그 결과를 보이지 않고, 취소하면 앞의 폼으로 돌아온다', async () => {
    const { app } = await start(ARCH, MEP);
    const go = (): void => panel().querySelector<HTMLButtonElement>('.clash-go')!.click();
    go();
    expect(document.activeElement!.textContent).toBe('취소');
    document.querySelector<HTMLButtonElement>('.over-off')!.click();
    await until(() => !panel().querySelector('progress'));
    expect(rows().length).toBe(0);
    expect(panel().querySelectorAll('select').length).toBe(2);
    go();
    button('취소', panel()).click();
    expect(document.activeElement).toBe(panel().querySelector('.clash-go'));
    expect(notes()).toEqual([]);
    // 모형을 닫으면 결과도 간다
    go();
    await until(() => notes().length > 0);
    app.closeToStart();
    expect(notes()).toEqual([]);
  });
});
/** 이름으로 찾은 첫 모형 요소의 id */
function rowId(inner: Inner, name: string): number {
  const t = (inner as unknown as { tree: TreeModel }).tree;
  return t.t.ids[t.t.names.indexOf(name)]!;
}
