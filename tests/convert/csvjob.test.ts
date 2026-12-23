// @vitest-environment jsdom
/**
 * 진짜 처리기: 모델 워커 본체(ModelSession — 해석·모델 색인·일람표)를 같은 스레드에서 돌리는 워커 대역으로 CsvMaker가 만든 CSV가
 * 앱 「일람표」 대화 상자의 「CSV 저장」과 같은 바이트인지, 행·머리·합계·요소 수·실패 글을 예제 집(public/samples)과 쓰기 시험 파일로 본다.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import '../../site/i18n.mjs';
import { ModelClient, type WorkerLike } from '../../src/app/client';
import { exportName } from '../../src/app/csv';
import { TreeModel } from '../../src/app/tree';
import { scheduleDialog } from '../../src/app/schedule';
import { setScreenLanguage } from '../../src/app/screen';
import type { ModelIndexData, ToModel } from '../../src/contracts';
import { DIAGNOSTIC_TEXT } from '../../src/app/panels';
import { CsvMaker, elementCount, OPEN_WARNINGS, openNotes } from '../../src/convert/make';
import { ConvertFailed, type CsvFile, DEFAULT_TARGET, NO_ROWS, readBytes, type ScheduleTarget, targetProblem } from '../../src/convert/rules';
import { zipStored } from '../../src/ifc/write/zip';
import { ModelSession } from '../../src/worker/session';
import { file, type Part } from '../app/house';
import { solidIfc } from '../worker/solidifc';
import { zip } from '../ifc/parse/zip';
import { until } from '../app/fakes';

const root = join(import.meta.dirname, '../..');
const SAMPLE = readFileSync(join(root, 'public/samples/opencad-sample-house.ifc'));
const fixture = (name: string) => readFileSync(join(root, 'tests/ifc/write/fixtures', name));

/** 모델 워커 대역: 메시지를 같은 스레드의 ModelSession에 넘기고(다음 차례에), 답은 다음 시계 차례에 onmessage로 */
class SessionWorker implements WorkerLike {
  onmessage: ((ev: MessageEvent) => unknown) | null = null;
  onerror: ((ev: ErrorEvent) => unknown) | null = null;
  onmessageerror: ((ev: MessageEvent) => unknown) | null = null;
  readonly got: string[] = [];
  terminated = false;
  private readonly session = new ModelSession((data) => {
    setTimeout(() => {
      if (!this.terminated) this.onmessage?.({ data } as MessageEvent);
    }, 0);
  });
  postMessage(message: unknown): void {
    const m = message as ToModel;
    this.got.push(m.t);
    void Promise.resolve().then(() => this.session.receive(m));
  }
  terminate(): void {
    this.terminated = true;
  }
}

function harness() {
  const workers: SessionWorker[] = [];
  const client = new ModelClient({ createModelWorker: () => workers[workers.push(new SessionWorker()) - 1]! });
  return { workers, client, maker: new CsvMaker(client) };
}

/** 딱 맞는 새 ArrayBuffer(작은 Buffer는 node가 공용 덩이에서 잘라 주므로 .buffer를 그대로 쓰지 않는다) */
const bufferOf = (b: Uint8Array): ArrayBuffer => new Uint8Array(b).buffer as ArrayBuffer;
const fileOf = (bytes: Uint8Array, name: string) => new File([bytes as BlobPart], name);
const bytesOf = async (blob: Blob) => new Uint8Array(await readBytes(blob));
const textOf = async (blob: Blob) => new TextDecoder().decode(await bytesOf(blob)); // BOM은 TextDecoder가 뗀다

async function convert(maker: CsvMaker, bytes: Uint8Array, name: string, t: ScheduleTarget = DEFAULT_TARGET): Promise<CsvFile> {
  const seen: number[] = [];
  const r = await maker.make(fileOf(bytes, name), bufferOf(bytes), t, (f) => seen.push(f));
  // 진행은 0~0.9 사이에서 줄지 않고 오른다
  expect(seen.every((f, i) => f >= 0 && f <= (t.shape ? 1 : 0.9) && (i === 0 || f >= seen[i - 1]!))).toBe(true);
  return r;
}

/** 앱 「일람표」 대화 상자로 같은 고르기를 해 「CSV 저장」이 넘기는 파일. count = 상태 막대의 「요소 n개」 */
async function appCsv(bytes: Uint8Array, name: string, t: ScheduleTarget): Promise<{ blob: Blob; name: string; count: number; note: string; foot: string[][] }> {
  const client = new ModelClient({ createModelWorker: () => new SessionWorker() });
  const { done } = client.open(1, name, bufferOf(bytes), { geometry: false });
  const index = (await done).index as ModelIndexData;
  let saved: { blob: Blob; name: string } | undefined;
  scheduleDialog(
    { schedule: (spec) => client.schedule(spec), overlap: async (filter, watch, of) => client.overlap(of?.ids ?? (await client.search(filter)), watch, of?.rows), save: (blob, n) => (saved = { blob, name: n }), docName: () => name, index: () => index },
    (tail, ext) => exportName(name, tail, ext),
  );
  const dlg = document.querySelector('dialog')!;
  const [target, group] = [...dlg.querySelectorAll('select')];
  target!.value = String(t.cls);
  group!.value = t.group ? String(t.group) : '';
  [t.columns, t.shape ?? []].forEach((on, k) => dlg.querySelectorAll('.checks')[k]!.querySelectorAll('input').forEach((c, i) => (c.checked = on.includes(i))));
  dlg.querySelector<HTMLInputElement>('input[aria-label="열 더하기"]')!.value = t.extra;
  dlg.querySelector<HTMLInputElement>('input[aria-label="합계"]')!.value = t.sums;
  const button = (text: string) => [...dlg.querySelectorAll('button')].find((b) => b.textContent === text)!;
  button('미리 보기').click();
  const save = button('CSV 저장');
  await until(() => !save.disabled);
  if (t.laps) {
    button('겹친 곳 재기').click();
    await until(() => !button('겹친 곳 재기') && !button('그만두기'));
  }
  const text = (e: Element): string => e.textContent!;
  const foot = [...dlg.querySelectorAll('tfoot tr')].map((r) => [...r.children].map(text));
  const note = [...dlg.querySelectorAll('[role=status]')].map(text).join(' | ');
  save.click();
  client.dispose();
  dlg.remove();
  return { ...saved!, note, foot, count: new TreeModel(index.tree, index.classes).elementCount() };
}

afterEach(() => {
  setScreenLanguage('ko');
  document.body.innerHTML = '';
});

describe('CSV maker with the real model worker session', () => {
  const choices: [string, ScheduleTarget][] = [
    ['app defaults', DEFAULT_TARGET],
    ['grouped by type with Pset column and Qto totals', { cls: -1, group: 3, columns: [0, 1], extra: 'Pset_WallCommon.IsExternal', sums: 'Qto_WallBaseQuantities.NetVolume, Qto_SpaceBaseQuantities.NetFloorArea' }],
    ['grouped by storey with only an extra column', { cls: -1, group: 2, columns: [], extra: 'GlobalId', sums: '' }],
    ['quantities worked out from the geometry (53차)', { cls: -1, group: 0, columns: [0, 1], extra: '', sums: 'Qto_WallBaseQuantities.NetVolume', shape: [0, 1, 2, 3, 4, 5, 6, 7, 8] }],
    ['the spatial structure by class with the floor area', { cls: -2, group: 1, columns: [2], extra: '', sums: 'Qto_SpaceBaseQuantities.NetFloorArea' }],
  ];

  for (const [label, t] of choices)
    it(`writes the same bytes and name as the app schedule dialog — ${label}`, async () => {
      const { maker } = harness();
      const mine = await convert(maker, SAMPLE, 'opencad-sample-house.ifc', t);
      const app = await appCsv(SAMPLE, 'opencad-sample-house.ifc', t);
      expect(mine.name).toBe(app.name);
      expect(mine.name).toBe('opencad-sample-house-schedule.csv');
      expect(await bytesOf(mine.blob)).toEqual(await bytesOf(app.blob));
      expect(mine.blob.type).toBe('text/csv;charset=utf-8');
      if (t.shape) {
        // 예제 집의 벽은 파일 수량이 형상과 모두 같고, 비운 요소의 수는 결과 줄에 알린다
        const rows = (await textOf(mine.blob)).split('\r\n').filter((l) => l.split(',')[1] === 'IfcWall');
        expect([rows.length > 4, rows.every((l) => l.split(',')[3] === 'TRUE')]).toEqual([true, true]);
        expect(mine.warnings.map((w) => [w.text, w.count! > 0])).toEqual([['형상 수량을 비운 요소', true]]);
      }
      maker.release();
    });

  describe('요소끼리 겹친 부피를 줄마다(58차)', () => {
    // 1층: 모서리에서 겹친 두 벽과 그 자리의 기둥(셋이 겹친 0.2 × 0.2 × 2.8 = 0.112). 기둥은 2층 바닥판(z 3000~3200)까지 오른다. 2층: 바닥판에 반쯤 묻힌 강재 보
    const part = (g: number, at: Part['at'], size: Part['size'], storey: 1 | 2, material = 'C'): Part => ({ g, at, size, storey, material });
    const house = new TextEncoder().encode(file([part(1, [0, 0, 0], [3000, 200, 2800], 1), part(2, [0, 0, 0], [200, 3000, 2800], 1), part(3, [0, 0, 0], [400, 400, 3200], 1), part(4, [0, 0, 0], [4000, 4000, 200], 2), part(5, [1000, 1000, 0], [1000, 200, 400], 2, 'S')]));
    const T = (group: number, more: Partial<ScheduleTarget> = {}): ScheduleTarget => ({ cls: -1, group, columns: [], extra: 'Tag', sums: '', shape: [0], laps: true, ...more });
    const run = async (bytes: Uint8Array, t: ScheduleTarget) => {
      const { maker, client } = harness();
      const mine = await convert(maker, bytes, 'a.ifc', t);
      maker.release();
      client.dispose();
      const app = await appCsv(bytes, 'a.ifc', t);
      expect(await bytesOf(mine.blob)).toEqual(await bytesOf(app.blob));
      return { lines: (await textOf(mine.blob)).trimEnd().split('\r\n'), says: mine.warnings.map((w) => [w.text, w.count]), app };
    };

    it('층마다: 줄에는 그 줄의 요소끼리만, 기둥과 위층 바닥판은 따로 한 줄. 열을 더하면 합계다', async () => {
      const { lines, says, app } = await run(house, T(2));
      expect(lines).toEqual([
        '층,Tag,형상 부피 (m³),개수,겹친 부피 (m³),한 번만 센 부피 (m³)',
        '1층,,3.872,3,0.448,3.424',
        '2층,,3.28,2,0.04,3.24',
        '서로 다른 줄끼리 겹친 부피,,,,0.032,-0.032',
        '합계,,7.152,5,0.52,6.632',
      ]);
      expect(says).toEqual([['겹친 짝', 5]]);
      expect(app.foot).toEqual([['서로 다른 줄끼리 겹친 부피', '', '', '', '0.032', '-0.032'], ['합계', '', '7.152', '5', '0.52', '6.632']]);
      expect(app.note).toContain('겹친 짝 5개 · 같은 재질끼리 0.48 m³(짝 4개) · 다른 재질끼리 0.04 m³(짝 1개) · 서로 다른 줄끼리 겹친 0.032 m³(짝 1개)는 어느 줄에도 넣지 않음');
    });

    it('재질마다, 그리고 묶지 않은 표도 전체는 같은 수다', async () => {
      expect((await run(house, T(4))).lines.slice(1)).toEqual(['C,,7.072,4,0.48,6.592', 'S,,0.08,1,0,0.08', '서로 다른 줄끼리 겹친 부피,,,,0.04,-0.04', '합계,,7.152,5,0.52,6.632']);
      // 서로 다른 줄끼리 겹친 것이 없으면 그 줄도 없다
      expect((await run(house, T(1))).lines.slice(1)).toEqual([expect.stringMatching(/,7\.152,5,0\.52,6\.632$/), '합계,,7.152,5,0.52,6.632']);
      expect((await run(house, T(0))).lines.slice(-3)).toEqual(['합계,7.152', '겹친 부피,0.52', '한 번만 센 부피,6.632']);
    });

    it('재질마다 나눈 표는 한 요소가 여러 줄에 들어 줄마다 적지 않고 까닭을 말한다. 나뉜 요소가 없으면 적는다', async () => {
      const walls = (mat: Parameters<typeof solidIfc>[0][number]['mat']) => new TextEncoder().encode(solidIfc([{ g: 1, mat: mat!, items: [{ box: [3000, 200, 1000] }] }, { g: 2, mat: 'C', at: [0, 0, 0], items: [{ box: [200, 1000, 1000] }] }]));
      const two = await run(walls({ layers: [['C', 150], ['I', 50]] }), T(8));
      expect(two.lines[0]).toBe('나눈 재질,Tag,형상 부피 (m³),개수');
      expect(two.lines.slice(-3)).toEqual(['합계,,0.8,2', '겹친 부피,,0.04,', '한 번만 센 부피,,0.76,']);
      const why = '한 요소가 여러 재질의 줄에 들어, 겹친 부피는 줄마다 적지 않음';
      expect([two.says.some(([t]) => t === why), two.app.note.includes(why)]).toEqual([true, true]);
      const one = await run(walls('C'), T(8));
      expect(one.lines.slice(1)).toEqual(['C,,0.8,2,0.04,0.76', '합계,,0.8,2,0.04,0.76']);
      expect(one.says).toEqual([['겹친 짝', 1]]);
    });

    it('겹친 것이 없거나 보지 못한 요소가 있으면 결과 줄에 말한다', async () => {
      const bytes = new TextEncoder().encode(solidIfc([{ g: 1, items: [{ box: [1000, 200, 1000] }] }, { g: 2, items: [{ shell: [1000, 1000, 1000], skip: 1 }] }]));
      const { lines, says } = await run(bytes, T(1));
      expect(lines[0]).toBe('클래스,Tag,형상 부피 (m³),개수');
      expect(says).toEqual([['형상 수량을 비운 요소', 1], ['겹친 곳 없음', undefined], ['부피를 비워 겹친 곳을 보지 않은 요소', 1]]);
    });
  });

  it('writes storey rows and multi-storey cells from the lowest storey up like the storey list, with the same bytes as the app (13·14차)', async () => {
    // 층 넷(파일 차례 Roof · 1F · B1 · 2F, 층 배치 높이 6 · 0 · −3 · 3 m)에 슬래브가 하나씩. 전에는 층 이름 글자순(1F · 2F · B1 · Roof)
    const g = (n: number) => '0' + String(n).padStart(21, '0');
    const storeys: [string, number][] = [
      ['Roof', 6000],
      ['1F', 0],
      ['B1', -3000],
      ['2F', 3000],
    ];
    const lines = [
      `#1=IFCPROJECT('${g(1)}',$,'Storeys',$,$,$,$,$,#10);`,
      '#10=IFCUNITASSIGNMENT((#11));',
      '#11=IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.);',
      '#21=IFCAXIS2PLACEMENT3D(#22,$,$);',
      '#22=IFCCARTESIANPOINT((0.,0.,0.));',
      `#30=IFCSITE('${g(30)}',$,'Site',$,$,#31,$,$,.ELEMENT.,$,$,$,$,$);`,
      '#31=IFCLOCALPLACEMENT($,#21);',
      `#40=IFCBUILDING('${g(40)}',$,'Building',$,$,#41,$,$,.ELEMENT.,$,$,$);`,
      '#41=IFCLOCALPLACEMENT(#31,#21);',
      `#80=IFCRELAGGREGATES('${g(80)}',$,$,$,#1,(#30));`,
      `#81=IFCRELAGGREGATES('${g(81)}',$,$,$,#30,(#40));`,
      `#82=IFCRELAGGREGATES('${g(82)}',$,$,$,#40,(${storeys.map((_, i) => `#${100 + 10 * i}`).join(',')}));`,
      ...storeys.flatMap(([name, z], i) => {
        const s = 100 + 10 * i;
        return [
          `#${s}=IFCBUILDINGSTOREY('${g(s)}',$,'${name}',$,$,#${s + 1},$,$,.ELEMENT.,${z}.);`,
          `#${s + 1}=IFCLOCALPLACEMENT(#41,#${s + 2});`,
          `#${s + 2}=IFCAXIS2PLACEMENT3D(#${s + 3},$,$);`,
          `#${s + 3}=IFCCARTESIANPOINT((0.,0.,${z}.));`,
          `#${s + 5}=IFCSLAB('${g(s + 5)}',$,'Slab-${name}',$,$,$,$,$,.FLOOR.);`,
          `#${s + 6}=IFCRELCONTAINEDINSPATIALSTRUCTURE('${g(s + 6)}',$,$,$,(#${s + 5}),#${s});`,
        ];
      }),
    ];
    const file = new TextEncoder().encode(
      `ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION((''),'2;1');\nFILE_NAME('storeys.ifc','',(''),(''),'','','');\nFILE_SCHEMA(('IFC4'));\nENDSEC;\nDATA;\n${lines.join('\n')}\nENDSEC;\nEND-ISO-10303-21;\n`,
    );
    const { maker } = harness();
    for (const t of [
      { cls: -1, group: 2, columns: [0], extra: '', sums: '' },
      // 묶지 않고 층을 첫 열로(미리 둔 열은 작은 번호부터라 Name은 「열 더하기」로)
      { cls: -1, group: 0, columns: [2], extra: 'Name', sums: '' },
    ] as ScheduleTarget[]) {
      const mine = await convert(maker, file, 'storeys.ifc', t);
      const app = await appCsv(file, 'storeys.ifc', t);
      expect(await bytesOf(mine.blob)).toEqual(await bytesOf(app.blob));
      // 첫 열(층)이 낮은 층부터(26차부터 프로젝트·대지·건물·층 자신은 「모든 요소」에 없다)
      const first = (await textOf(mine.blob)).split('\r\n').slice(1, 6).map((l) => l.split(',')[0]);
      expect(first, `묶기 ${t.group}`).toEqual(['B1', '1F', '2F', 'Roof', t.group ? '합계' : '']);
    }
    // 14차: 클래스로 묶은 줄의 여러 층을 이은 층 칸도 낮은 층부터(전에는 요소(파일) 차례 「Roof, 1F, B1, …」), 앱과 같은 바이트
    const byClass: ScheduleTarget = { cls: -1, group: 1, columns: [2], extra: '', sums: '' };
    const mine = await convert(maker, file, 'storeys.ifc', byClass);
    expect(await bytesOf(mine.blob)).toEqual(await bytesOf((await appCsv(file, 'storeys.ifc', byClass)).blob));
    expect((await textOf(mine.blob)).split('\r\n').find((l) => l.startsWith('IfcSlab'))).toBe('IfcSlab,"B1, 1F, 2F, …",4');
    maker.release();
  });

  // 26차: 전에는 「모든 요소」에 프로젝트·대지·건물·층·실 일곱도 들어 44줄이었다(상태 막대는 37개)
  it('lists the elements the status bar counts, and the spatial structure as its own table, with the app header, BOM and CRLF', async () => {
    const { maker } = harness();
    const r = await convert(maker, SAMPLE, 'house.ifc');
    const bytes = await bytesOf(r.blob);
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const text = await textOf(r.blob);
    const lines = text.split('\r\n');
    expect(lines.at(-1)).toBe('');
    expect(lines[0]).toBe('Name,클래스,층');
    expect(lines.length - 2).toBe(r.rows);
    expect(r.elements).toBe(r.rows);
    // 예제 집: 벽 8 · 슬래브 3 · 창 12 · 문 1 · 개구부 13 = 상태 막대의 「요소 37개」
    const classes = (csv: string) => {
      const n = new Map<string, number>();
      for (const l of csv.split('\r\n').slice(1, -1)) n.set(l.split(',')[1]!, (n.get(l.split(',')[1]!) ?? 0) + 1);
      return Object.fromEntries(n);
    };
    expect(classes(text)).toEqual({ IfcWall: 8, IfcSlab: 3, IfcWindow: 12, IfcDoor: 1, IfcOpeningElement: 13 });
    expect((await appCsv(SAMPLE, 'house.ifc', DEFAULT_TARGET)).count).toBe(r.elements);
    expect(text).not.toContain('합계');
    // 공간 구조는 대상을 바꾸면 나온다(요소가 아니라서 요소 수는 두지 않는다)
    const spaces = await convert(maker, SAMPLE, 'house.ifc', { ...DEFAULT_TARGET, cls: -2 });
    expect(classes(await textOf(spaces.blob))).toEqual({ IfcProject: 1, IfcSite: 1, IfcBuilding: 1, IfcBuildingStorey: 2, IfcSpace: 2 });
    expect([spaces.rows, spaces.elements]).toEqual([7, undefined]);
    maker.release();
  });

  it('groups by class with counts, unit headers and a totals row (elements = count total)', async () => {
    const { maker } = harness();
    const flat = await convert(maker, SAMPLE, 'house.ifc');
    // 묶은 줄의 클래스 열은 늘 한 값(쉼표로 이은 칸이 생기지 않게)
    const r = await convert(maker, SAMPLE, 'house.ifc', { cls: -1, group: 1, columns: [1], extra: '', sums: 'Qto_WallBaseQuantities.NetVolume' });
    const lines = (await textOf(r.blob)).split('\r\n').slice(0, -1).map((l) => l.split(',').slice(1).join(','));
    expect(lines[0]).toBe('클래스,Qto_WallBaseQuantities.NetVolume (m³),개수');
    const total = lines.at(-1)!.split(',');
    expect((await textOf(r.blob)).split('\r\n').at(-2)!.startsWith('합계,')).toBe(true);
    expect(Number(total[2])).toBe(flat.rows);
    expect(r.elements).toBe(flat.rows);
    expect(r.rows).toBe(lines.length - 2);
    const wall = lines.find((l) => /^IfcWall,/i.test(l))!.split(',');
    expect(Number(wall[1])).toBeGreaterThan(0);
    expect(Number(wall[2])).toBe(8);
    // 합계 줄의 수량 = 줄마다 합의 합
    const sum = lines.slice(1, -1).reduce((s, l) => s + (Number(l.split(',')[1]) || 0), 0);
    expect(Number(total[1])).toBeCloseTo(sum, 9);
    maker.release();
  });

  it('labels the totals row in the screen language like the app', async () => {
    setScreenLanguage('en');
    const t: ScheduleTarget = { cls: -2, group: 2, columns: [1], extra: '', sums: 'Qto_SpaceBaseQuantities.NetFloorArea' };
    const { maker } = harness();
    const mine = await convert(maker, SAMPLE, 'house.ifc', t);
    expect((await textOf(mine.blob)).split('\r\n').at(-2)).toMatch(/^Total,/);
    // 15차: 머리의 화면 낱말(층·클래스·개수)도 화면 언어로(전에는 「층,클래스,…,개수」), 수량 경로·단위는 그대로
    expect((await textOf(mine.blob)).split('\r\n')[0]).toBe('Storey,Class,Qto_SpaceBaseQuantities.NetFloorArea (m²),Count');
    expect(await bytesOf(mine.blob)).toEqual(await bytesOf((await appCsv(SAMPLE, 'house.ifc', t)).blob));
    maker.release();
  });

  // 16차: 경로 이름을 한국어로만 읽어 독일어 화면에서 「Materialdicke」·「Geschoss」를 넣으면 설정 칸이 「Nicht lesbare Pfade」로 막혔고,
  // 형식 머리만 목록 탭 이름(「Typen」 — 다른 머리는 단수 「Material」·「Anzahl」)이었다
  it('takes the path names in the screen language and heads the columns with the picked words like the app (16차)', async () => {
    const g = (n: number) => '0' + String(n).padStart(21, '0');
    const lines = [
      `#1=IFCPROJECT('${g(1)}',$,'P',$,$,$,$,$,#10);`,
      '#10=IFCUNITASSIGNMENT((#11));',
      '#11=IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.);',
      `#40=IFCBUILDING('${g(40)}',$,'B',$,$,$,$,$,.ELEMENT.,$,$,$);`,
      `#60=IFCRELAGGREGATES('${g(60)}',$,$,$,#1,(#40));`,
      `#62=IFCRELAGGREGATES('${g(62)}',$,$,$,#40,(#100));`,
      `#100=IFCBUILDINGSTOREY('${g(100)}',$,'EG',$,$,$,$,$,.ELEMENT.,0.);`,
      `#200=IFCWALL('${g(200)}',$,'W1',$,$,$,$,$,.STANDARD.);`,
      `#201=IFCWALL('${g(201)}',$,'W2',$,$,$,$,$,.STANDARD.);`,
      `#210=IFCWALLTYPE('${g(210)}',$,'Wand 240',$,$,$,$,$,$,.STANDARD.);`,
      `#211=IFCRELDEFINESBYTYPE('${g(211)}',$,$,$,(#200,#201),#210);`,
      `#150=IFCRELCONTAINEDINSPATIALSTRUCTURE('${g(150)}',$,$,$,(#200,#201),#100);`,
      "#700=IFCMATERIAL('Beton',$,$);",
      '#702=IFCMATERIALLAYER(#700,240.,.F.,$,$,$,$);',
      "#704=IFCMATERIALLAYERSET((#702),'Wand',$);",
      '#705=IFCMATERIALLAYERSETUSAGE(#704,.AXIS2.,.POSITIVE.,0.,$);',
      `#706=IFCRELASSOCIATESMATERIAL('${g(706)}',$,$,$,(#200,#201),#705);`,
    ];
    const file = new TextEncoder().encode(
      `ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION((''),'2;1');\nFILE_NAME('w.ifc','',(''),(''),'','','');\nFILE_SCHEMA(('IFC4'));\nENDSEC;\nDATA;\n${lines.join('\n')}\nENDSEC;\nEND-ISO-10303-21;\n`,
    );
    setScreenLanguage('de');
    // 묶기 「Typ」, 열 「Klasse」(미리 둔 열) · 「geschoss」(열 더하기), 합계 「Materialdicke」
    const t: ScheduleTarget = { cls: -1, group: 3, columns: [1], extra: 'geschoss', sums: 'Materialdicke' };
    expect(targetProblem(t)).toBeNull();
    const { maker } = harness();
    const mine = await convert(maker, file, 'w.ifc', t);
    expect((await textOf(mine.blob)).split('\r\n')).toEqual(['Typ,Klasse,Geschoss,Materialdicke (mm),Anzahl', 'Wand 240,IfcWall,EG,480,2', 'Summe,,,480,2', '']);
    // 앱 「일람표」 대화 상자에 같은 글을 넣은 「CSV 저장」과 같은 바이트
    expect(await bytesOf(mine.blob)).toEqual(await bytesOf((await appCsv(file, 'w.ifc', t)).blob));
    // 한국어 화면은 한국어 이름(머리도 고른 「형식」 — 전에는 「타입」)
    setScreenLanguage('ko');
    expect(targetProblem(t)).toBe('읽지 못한 경로: geschoss, Materialdicke');
    const ko = await convert(maker, file, 'w.ifc', { ...t, extra: '층', sums: '재질 두께' });
    expect((await textOf(ko.blob)).split('\r\n')[0]).toBe('형식,클래스,층,재질 두께 (mm),개수');
    maker.release();
  });

  // 25차: 합계 칸은 이름이 Qto_로 시작하는 세트만 받아, IFC2X3의 「BaseQuantities」는 알림 없이 표에서 빠졌다. 묶은 줄의 수 칸은 단위를 바꾼 값의 끝자리 잡음까지 이었다
  it('adds up quantities of an IFC2X3 file whose set is not called Qto_…, and joins numbers without rounding noise', async () => {
    const g = (n: number) => '0' + String(n).padStart(21, '0');
    const wall = (id: number, name: string, volume: string) => [
      `#${id}=IFCWALLSTANDARDCASE('${g(id)}',#5,'${name}',$,$,$,$,$);`,
      `#${id + 1}=IFCQUANTITYVOLUME('NetVolume',$,${volume});`,
      `#${id + 2}=IFCELEMENTQUANTITY('${g(id + 2)}',#5,'BaseQuantities',$,$,(#${id + 1}));`,
      `#${id + 3}=IFCRELDEFINESBYPROPERTIES('${g(id + 3)}',#5,$,$,(#${id}),#${id + 2});`,
    ];
    const lines = [
      "#1=IFCPERSON($,'P',$,$,$,$,$,$);",
      "#2=IFCORGANIZATION($,'O',$,$,$);",
      '#3=IFCPERSONANDORGANIZATION(#1,#2,$);',
      "#4=IFCAPPLICATION(#2,'1','Hand','H');",
      '#5=IFCOWNERHISTORY(#3,#4,$,.ADDED.,$,$,$,1700000000);',
      `#10=IFCPROJECT('${g(10)}',#5,'P',$,$,$,$,$,#11);`,
      '#11=IFCUNITASSIGNMENT((#12,#13));',
      '#12=IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.);',
      '#13=IFCSIUNIT(*,.VOLUMEUNIT.,$,.CUBIC_METRE.);',
      '#14=IFCSIUNIT(*,.VOLUMEUNIT.,.DECI.,.CUBIC_METRE.);',
      `#20=IFCBUILDINGSTOREY('${g(20)}',#5,'EG',$,$,$,$,$,.ELEMENT.,0.);`,
      `#21=IFCRELAGGREGATES('${g(21)}',#5,$,$,#10,(#20));`,
      `#22=IFCRELCONTAINEDINSPATIALSTRUCTURE('${g(22)}',#5,$,$,(#100,#110,#120),#20);`,
      // 3.6 m³ · 2880 dm³ · 3600 dm³
      ...wall(100, 'A', '$,3.6'),
      ...wall(110, 'B', '#14,2880.'),
      ...wall(120, 'C', '#14,3600.'),
    ];
    const file = new TextEncoder().encode(
      `ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION((''),'2;1');\nFILE_NAME('w.ifc','',(''),(''),'','','');\nFILE_SCHEMA(('IFC2X3'));\nENDSEC;\nDATA;\n${lines.join('\n')}\nENDSEC;\nEND-ISO-10303-21;\n`,
    );
    const t: ScheduleTarget = { cls: -1, group: 1, columns: [0], extra: 'BaseQuantities.NetVolume', sums: 'BaseQuantities.NetVolume' };
    const { maker } = harness();
    const mine = await convert(maker, file, 'w.ifc', t);
    expect((await textOf(mine.blob)).split('\r\n').filter((l) => /^(클래스|IfcWall|합계)/.test(l))).toEqual([
      '클래스,Name,BaseQuantities.NetVolume (m³),BaseQuantities.NetVolume (m³),개수',
      'IfcWallStandardCase,"A, B, C","3.6, 2.88",10.08,3',
      '합계,,,10.08,3',
    ]);
    expect(await bytesOf(mine.blob)).toEqual(await bytesOf((await appCsv(file, 'w.ifc', t)).blob));
    maker.release();
  });

  it('reads .ifczip like the app and names the CSV after the document', async () => {
    const { maker } = harness();
    const plain = await convert(maker, SAMPLE, 'house.ifc');
    const parts = zipStored('house.ifc', [SAMPLE]);
    const zip = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    parts.reduce((at, p) => (zip.set(p, at), at + p.length), 0);
    const packed = await convert(maker, zip, 'house.ifczip');
    expect(packed.name).toBe('house-schedule.csv');
    expect(await bytesOf(packed.blob)).toEqual(await bytesOf(plain.blob));
    maker.release();
  });

  it('converts the IFC2X3, IFC4 and IFC4X3 writer fixtures (elements outside the spatial structure too)', async () => {
    const { maker } = harness();
    const ifc4 = await textOf((await convert(maker, fixture('wall-ifc4.ifc'), 'wall-ifc4.ifc', { cls: -1, group: 0, columns: [0, 1, 6], extra: 'Pset_WallCommon.FireRating', sums: '' })).blob);
    expect(ifc4.split('\r\n')[0]).toBe('Name,클래스,Tag,Pset_WallCommon.FireRating');
    expect(ifc4).toContain('Wall-A,IfcWall,A1,EI30');
    expect(ifc4).toContain('Door-2,IfcDoor,D2,');
    const x3 = await convert(maker, fixture('wall-ifc2x3.ifc'), 'wall-ifc2x3.ifc');
    expect(x3.rows).toBeGreaterThan(0);
    const road = await textOf((await convert(maker, fixture('road-ifc4x3.ifc'), 'road-ifc4x3.ifc')).blob);
    expect(road).toContain('벽체,IfcWall');
    maker.release();
  });

  it('closes the document after each file and lets go of the worker when released', async () => {
    const { maker, workers } = harness();
    await convert(maker, SAMPLE, 'a.ifc');
    await convert(maker, fixture('wall-ifc4.ifc'), 'b.ifc');
    expect(workers).toHaveLength(1);
    expect(workers[0]!.got).toEqual(['open', 'query', 'close', 'open', 'query', 'close']);
    maker.release();
    expect(workers[0]!.terminated).toBe(true);
    // 다음 파일은 새 워커
    await convert(maker, SAMPLE, 'c.ifc');
    expect(workers).toHaveLength(2);
    maker.release();
  });

  it('fails with the app open messages and an empty-table message', async () => {
    const { maker } = harness();
    const text = new TextEncoder().encode('hello, not IFC');
    const e = await maker.make(fileOf(text, 'x.ifc'), bufferOf(text), DEFAULT_TARGET, () => undefined).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(ConvertFailed);
    expect((e as ConvertFailed).failure).toMatchObject({ opened: false, kind: 'parse_error' });
    expect((e as ConvertFailed).failure.message).toMatch(/^파일을 열지 못했습니다: IFC 파일이 아닙니다/);
    // 공간 트리가 빈 파일(제품 없음): 앱 대화 상자는 0줄이라 저장을 막는다 — 변환 쪽은 그 파일을 「일람표에 넣을 요소가 없습니다.」로 끝낸다
    const empty = new TextEncoder().encode("ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION((''),'2;1');\nFILE_NAME('e.ifc','',(''),(''),'','','');\nFILE_SCHEMA(('IFC4'));\nENDSEC;\nDATA;\n#1=IFCPERSON($,'Kim',$,$,$,$,$,$);\nENDSEC;\nEND-ISO-10303-21;\n");
    const none = await maker.make(fileOf(empty, 'e.ifc'), bufferOf(empty), DEFAULT_TARGET, () => undefined).catch((x: unknown) => x);
    expect(none).toBeInstanceOf(ConvertFailed);
    expect((none as ConvertFailed).failure).toEqual({ message: NO_ROWS, opened: true, kind: 'empty' });
    maker.release();
  });

  it('says the file reader stopped when the worker stops (not "check that it is an IFC file") and converts the next file with a new worker', async () => {
    const { maker, workers } = harness();
    const making = maker.make(fileOf(SAMPLE, 'big.ifc'), bufferOf(SAMPLE), DEFAULT_TARGET, () => undefined).catch((x: unknown) => x);
    for (let i = 0; i < 10 && !workers[0]?.onerror; i++) await Promise.resolve();
    workers[0]!.onerror!({ message: 'Uncaught RangeError: Array buffer allocation failed', preventDefault() {} } as unknown as ErrorEvent);
    const e = await making;
    expect(e).toBeInstanceOf(ConvertFailed);
    expect((e as ConvertFailed).failure).toEqual({ message: '파일을 열지 못했습니다: 해석 기능이 멈췄습니다(메모리가 모자랄 수 있습니다).', opened: false, kind: 'parse_error' });
    const r = await convert(maker, SAMPLE, 'house.ifc');
    expect(r.rows).toBeGreaterThan(0);
    expect(workers).toHaveLength(2);
    maker.release();
  });

  it('passes every open warning to the result like the app 「진단」 tab (ZIP with several IFC files, schema alias, skipped statements, truncated file)', async () => {
    const { maker } = harness();
    const plain = await convert(maker, SAMPLE, 'house.ifc');
    expect(plain.warnings).toEqual([]);
    const text = new TextDecoder().decode(SAMPLE);
    const enc = (s: string) => new TextEncoder().encode(s);
    // ZIP 안 IFC 둘: 큰 것을 열고 경고(개수 2 · 연 항목 이름)
    const two = await convert(maker, zip([{ name: 'small.ifc', data: fixture('wall-ifc4.ifc') }, { name: 'house.ifc', data: SAMPLE }]), 'two.ifczip');
    expect(two.warnings).toEqual([{ code: 'zip-multiple', text: DIAGNOSTIC_TEXT['zip-multiple'], count: 2, detail: 'house.ifc' }]);
    expect(two.rows).toBe(plain.rows);
    // 정식 판이 아닌 스키마(IFC4X1 → IFC4X3) · 문법 오류로 건너뛴 문장 둘 · 끝 표시 없는(잘린) 파일 — 표는 만들고 경고를 모두
    const odd = text
      .replace("FILE_SCHEMA(('IFC4'));", "FILE_SCHEMA(('IFC4X1'));")
      .replace('DATA;\n', 'DATA;\n#900001 IFCWALL;\n#=;\n')
      .replace(/END-ISO-10303-21;\s*$/, '');
    const r = await convert(maker, enc(odd), 'odd.ifc');
    expect(r.rows).toBe(plain.rows);
    expect(r.warnings).toEqual([
      { code: 'truncated', text: DIAGNOSTIC_TEXT.truncated },
      { code: 'schema-alias', text: DIAGNOSTIC_TEXT['schema-alias'], detail: 'IFC4X1' },
      { code: 'skipped', text: DIAGNOSTIC_TEXT.skipped, count: 2 },
    ]);
    // FILE_SCHEMA가 없는 파일(IFC4로 읽음)
    const bare = await convert(maker, enc(text.replace("FILE_SCHEMA(('IFC4'));", '')), 'bare.ifc');
    expect(bare.warnings).toEqual([{ code: 'schema-missing', text: DIAGNOSTIC_TEXT['schema-missing'] }]);
    maker.release();
  });

  it('passes exactly the open warning codes and leaves model checks to the app', () => {
    // 열기 경고(src/ifc/parse/open.ts OpenWarning)와 같은 코드 — 새 경고가 생기면 결과 줄에도 넘긴다
    const source = readFileSync(join(root, 'src/ifc/parse/open.ts'), 'utf8');
    const union = /export interface OpenWarning \{\s*code: ([^;]+);/.exec(source)![1]!;
    expect([...OPEN_WARNINGS].sort()).toEqual([...union.matchAll(/'([\w-]+)'/g)].map((m) => m[1]!).sort());
    for (const code of OPEN_WARNINGS) expect(DIAGNOSTIC_TEXT[code], code).toBeTruthy();
    expect(
      openNotes([
        { code: 'schema', level: 'info', detail: 'IFC4' },
        { code: 'noUnits', level: 'warn' },
        { code: 'skipped', level: 'warn', count: 3 },
        { code: 'uncontained', level: 'warn', count: 2 },
      ]),
    ).toEqual([{ code: 'skipped', text: DIAGNOSTIC_TEXT.skipped, count: 3 }]);
  });

  it('counts elements from the count column when grouped', () => {
    expect(elementCount({ header: ['클래스', '개수'], rows: [['IfcWall', 2], ['IfcSlab', 3]], totals: [null, 5] }, true)).toBe(5);
    expect(elementCount({ header: ['Name'], rows: [['a'], ['b']], totals: [null] }, false)).toBe(2);
  });
});
