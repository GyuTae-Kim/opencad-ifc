// @vitest-environment jsdom
/**
 * IFC CSV 변환 쪽 화면(정적 HTML + mountCsvConverter): 앱 일람표 대화 상자와 같은 고르기, 파일 넣기·실패 글·결과 줄, 설정 오류, 다시 변환·비우기,
 * 내려받기·ZIP. 변환기는 대역(약속을 손으로 푼다)이라 워커를 띄우지 않는다.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LARGE_FILE } from '../../src/app/app';
import { parsePathList, scheduleDialog } from '../../src/app/schedule';
import { COLUMN_PRESETS, DEFAULT_COLUMNS, GROUP_CHOICES, groupLabel, SHAPE_CHOICES } from '../../src/app/schedulespec';
import { SHAPE_NAMES } from '../../src/contracts';
import { type CsvWork, mountCsvConverter } from '../../src/convert/page';
import { BIG_FILE_BYTES, ConvertFailed, type CsvFile, LAPS_NEED_VOLUME, readBytes, type ScheduleTarget } from '../../src/convert/rules';
import { zipEntries, zipEntryData } from '../../src/kernel/archive';
import { until } from '../app/fakes';

const html = readFileSync(join(import.meta.dirname, '../../ifc-csv-converter/index.html'), 'utf8');

/** 쪽 HTML의 몸(스크립트 빼고)을 문서에 넣는다 */
function loadPage(): HTMLElement {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('script').forEach((s) => s.remove());
  document.body.innerHTML = doc.body.innerHTML;
  return document.getElementById('app')!;
}

interface Call {
  file: File;
  target: ScheduleTarget;
  progress: (f: number) => void;
  resolve: (r: CsvFile) => void;
  reject: (e: unknown) => void;
}

/** 변환기 대역: 부를 때마다 calls에 쌓고, 시험이 푼다 */
function fakeMaker() {
  const calls: Call[] = [];
  const work: CsvWork & { cancels: number; releases: number } = {
    cancels: 0,
    releases: 0,
    make: (file, _data, target, progress) => new Promise<CsvFile>((resolve, reject) => calls.push({ file, target, progress, resolve, reject })),
    cancel() {
      work.cancels++;
    },
    release() {
      work.releases++;
    },
  };
  return { calls, work };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

function addFiles(root: HTMLElement, files: File[]): void {
  const input = root.querySelector<HTMLInputElement>('#cv-input')!;
  Object.defineProperty(input, 'files', { value: files, configurable: true });
  input.dispatchEvent(new Event('change'));
}

const csvOf = (name: string, rows = 3, elements = 5, warnings: CsvFile['warnings'] = []): CsvFile => ({ blob: new Blob(['\uFEFFName\r\n'], { type: 'text/csv;charset=utf-8' }), name, rows, elements, warnings });
const row = (root: HTMLElement, i: number) => root.querySelectorAll<HTMLLIElement>('.cv-file')[i]!;

let saved: { name: string; href: string }[] = [];
beforeEach(() => {
  saved = [];
  URL.createObjectURL = vi.fn(() => `blob:${saved.length}`) as typeof URL.createObjectURL;
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    saved.push({ name: this.download, href: this.href });
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('IFC CSV converter page', () => {
  it('offers the same grouping, columns, inputs and defaults as the app schedule dialog', () => {
    const root = loadPage();
    // 앱 대화 상자를 열어 이름·자리 글을 견준다
    scheduleDialog({ schedule: async () => ({ header: [], rows: [], totals: [] }), save: () => undefined, docName: () => 'a.ifc', index: () => ({ classes: [] }) as never }, () => 'x.csv');
    const dlg = document.querySelector('dialog')!;
    const [targetSelect, groupSelect] = [...dlg.querySelectorAll('select')];
    const targets = [...root.querySelectorAll<HTMLInputElement>('input[name="target"]')];
    expect(targets.map((g) => [Number(g.value), g.closest('label')!.querySelector('b')!.textContent, g.checked])).toEqual([...targetSelect!.options].map((o) => [Number(o.value), o.textContent, o.selected]));
    const appGroups = [...groupSelect!.options].map((o) => o.textContent);
    const groups = [...root.querySelectorAll<HTMLInputElement>('input[name="group"]')];
    expect(groups.map((g) => g.closest('label')!.querySelector('b')!.textContent)).toEqual(appGroups);
    expect(groups.map((g) => Number(g.value))).toEqual([...GROUP_CHOICES]);
    expect(GROUP_CHOICES.map(groupLabel)).toEqual(appGroups);
    expect(groups.filter((g) => g.checked).map((g) => g.value)).toEqual(['0']);
    const ticks = [...dlg.querySelectorAll('.checks')].map((c) => [...c.querySelectorAll<HTMLInputElement>('input')]);
    const appCols = ticks[0]!;
    // 53차: 형상에서 셈한 수량도 같은 차례와 이름으로
    const shapes = [...root.querySelectorAll<HTMLInputElement>('input[name="shape"]')];
    expect(shapes.map((c) => [c.closest('label')!.textContent, c.checked])).toEqual(ticks[1]!.map((c) => [c.closest('label')!.textContent, c.checked]));
    expect(shapes.map((c) => [Number(c.value), c.closest('label')!.textContent])).toEqual(SHAPE_CHOICES.map((k, i) => [i, SHAPE_NAMES[k]]));
    const cols = [...root.querySelectorAll<HTMLInputElement>('input[name="column"]')];
    expect(cols.map((c) => c.closest('label')!.textContent)).toEqual(appCols.map((c) => c.closest('label')!.textContent));
    expect(cols.map((c) => c.closest('label')!.textContent)).toEqual(COLUMN_PRESETS.map(([n]) => n));
    expect(cols.map((c) => c.checked)).toEqual(appCols.map((c) => c.checked));
    expect(cols.flatMap((c, i) => (c.checked ? [i] : []))).toEqual([...DEFAULT_COLUMNS]);
    // 영문 이름(Name·GlobalId…)은 번역하지 않는다(앱과 같다)
    expect(cols.map((c) => c.nextElementSibling!.getAttribute('translate'))).toEqual(appCols.map((c) => c.nextElementSibling!.getAttribute('translate')));
    for (const label of ['열 더하기', '합계']) {
      const mine = [...root.querySelectorAll('.cv-field')].find((f) => f.querySelector('span')!.textContent === label)!.querySelector('input')!;
      expect(mine.placeholder).toBe(dlg.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!.placeholder);
      // 22차: 보기 글은 그대로 넣어도 읽히는 경로 하나(둘이면 휴대폰 폭의 칸에서 끝이 잘린다)
      expect(parsePathList(mine.placeholder), label).toEqual({ paths: [expect.anything()], bad: [] });
    }
    expect([...root.querySelectorAll('.cv-formats .cv-hint')].map((e) => e.textContent)).toEqual([...dlg.querySelectorAll('.hint')].map((e) => e.textContent));
    expect(root.querySelector<HTMLInputElement>('#cv-input')!.accept).toBe('.ifc,.ifczip');
    expect(BIG_FILE_BYTES).toBe(LARGE_FILE);
  });

  it('converts each file in turn and shows rows, elements and size; refuses non-IFC and empty files like the app', async () => {
    const root = loadPage();
    const { calls, work } = fakeMaker();
    mountCsvConverter(root, work);
    expect(root.querySelector<HTMLButtonElement>('#cv-pick')!.disabled).toBe(false);
    addFiles(root, [new File(['ISO-10303-21;'], '집.ifc'), new File(['x'], 'drawing.dwg'), new File([], 'empty.ifczip'), new File(['ISO'], 'b.ifczip')]);
    expect(root.querySelector<HTMLElement>('#cv-results')!.hidden).toBe(false);
    expect(root.querySelector('#cv-results-title')!.textContent).toBe('일람표 CSV · 묶기 묶지 않음');
    expect(root.querySelector('#cv-status')!.textContent).toBe('파일 4개를 변환합니다.');
    await until(() => calls.length === 1);
    expect(calls[0]!.target).toEqual({ cls: -1, group: 0, columns: [0, 1, 2], extra: '', sums: '' });
    expect(row(root, 0).dataset.state).toBe('working');
    expect(row(root, 1).dataset.state).toBe('waiting');
    calls[0]!.progress(0.5);
    expect(row(root, 0).querySelector('progress')!.value).toBe(0.5);
    calls[0]!.resolve(csvOf('집-schedule.csv', 1234, 5678));
    await until(() => calls.length === 2);
    expect(row(root, 0).dataset.state).toBe('done');
    expect(row(root, 0).querySelector('.cv-file-meta')!.textContent).toMatch(/^1,234줄 · 요소 5,678개 · \d+ B$/);
    expect(row(root, 1).dataset.state).toBe('failed');
    expect(row(root, 1).querySelector('.cv-file-error')!.textContent).toBe('.ifc·.ifczip 파일만 열 수 있습니다.');
    expect(row(root, 2).querySelector('.cv-file-error')!.textContent).toBe('빈 파일입니다.');
    expect(calls[1]!.file.name).toBe('b.ifczip');
    calls[1]!.reject(new ConvertFailed({ message: '파일을 열지 못했습니다: IFC 파일이 아닙니다.', opened: false, kind: 'parse_error' }));
    await until(() => work.releases === 1);
    expect(row(root, 3).querySelector('.cv-file-error')!.textContent).toBe('파일을 열지 못했습니다: IFC 파일이 아닙니다.');
    expect(root.querySelector('#cv-status')!.textContent).toBe('파일 4개 가운데 1개를 변환했고 3개는 변환하지 못했습니다.');
    // 파일 이름은 번역하지 않는다
    expect(row(root, 0).querySelector('.cv-file-name')!.getAttribute('translate')).toBe('no');
    // 내려받기: 앱 일람표와 같은 이름
    row(root, 0).querySelector<HTMLButtonElement>('.cv-file-action button')!.click();
    expect(saved.map((s) => s.name)).toEqual(['집-schedule.csv']);
  });

  it('겹친 부피는 꺼져 있고, 형상 부피 없이 고르면 까닭을 말하며, 짝의 수는 경고가 아니라 알림으로 적는다(58차)', async () => {
    const root = loadPage();
    const { calls, work } = fakeMaker();
    mountCsvConverter(root, work);
    const tick = (name: string, value: string): void => root.querySelector<HTMLInputElement>(`input[name="${name}"][value="${value}"]`)!.click();
    expect(root.querySelector<HTMLInputElement>('input[name="laps"]')!.checked).toBe(false);
    tick('laps', '1');
    addFiles(root, [new File(['a'], 'a.ifc')]);
    expect([root.querySelector('#cv-spec-msg')!.textContent, calls.length]).toEqual([LAPS_NEED_VOLUME, 0]);
    tick('shape', '0');
    addFiles(root, [new File(['a'], 'a.ifc')]);
    await until(() => calls.length === 1);
    expect(calls[0]!.target).toMatchObject({ shape: [0], laps: true });
    calls[0]!.resolve(csvOf('a-schedule.csv', 2, 5, [{ code: 'lap-pairs', text: '겹친 짝', count: 5, plain: true }]));
    await until(() => work.releases === 1);
    const list = row(root, 0).querySelector('.cv-file-warns')!;
    expect([list.getAttribute('aria-label'), [...list.children].map((li) => li.textContent)]).toEqual([null, ['겹친 짝 5']]);
  });

  it('shows every open warning under a finished row (still 「완료」 with its download), file text untranslated', async () => {
    const root = loadPage();
    const { calls, work } = fakeMaker();
    mountCsvConverter(root, work);
    addFiles(root, [new File(['a'], 'a.ifczip'), new File(['b'], 'b.ifc')]);
    await until(() => calls.length === 1);
    calls[0]!.resolve(
      csvOf('a-schedule.csv', 3, 5, [
        { code: 'zip-multiple', text: 'ZIP 안 IFC 파일 가운데 가장 큰 것을 열었습니다', count: 2, detail: 'models/집.ifc' },
        { code: 'skipped', text: '문법 오류로 건너뛴 문장', count: 1234 },
        { code: 'truncated', text: '파일이 끝까지 오지 않았습니다(잘린 파일)' },
      ]),
    );
    await until(() => calls.length === 2);
    calls[1]!.resolve(csvOf('b-schedule.csv'));
    await until(() => work.releases === 1);
    const warned = row(root, 0);
    expect(warned.dataset.state).toBe('done');
    expect(warned.querySelector('.cv-file-state')!.textContent).toBe('완료');
    expect(warned.querySelector('.cv-file-action button')!.textContent).toBe('내려받기');
    const list = warned.querySelector('.cv-file-warns')!;
    expect(list.getAttribute('aria-label')).toBe('경고');
    expect([...list.querySelectorAll('li')].map((li) => li.textContent)).toEqual([
      '경고 ZIP 안 IFC 파일 가운데 가장 큰 것을 열었습니다 2 models/집.ifc',
      '경고 문법 오류로 건너뛴 문장 1,234',
      '경고 파일이 끝까지 오지 않았습니다(잘린 파일)',
    ]);
    const detail = list.querySelector('.cv-file-warn-detail')!;
    expect(detail.getAttribute('translate')).toBe('no');
    expect(detail.getAttribute('dir')).toBe('auto');
    expect(list.querySelector('.cv-file-warn-count')!.getAttribute('translate')).toBe('no');
    // 경고 없는 파일은 경고 목록이 없다
    expect(row(root, 1).querySelector('.cv-file-warns')).toBeNull();
    // 다시 변환하면(기다리는 중) 앞 결과의 경고를 걷는다
    const byClass = root.querySelector<HTMLInputElement>('input[name="group"][value="1"]')!;
    byClass.checked = true;
    byClass.dispatchEvent(new Event('change'));
    root.querySelector<HTMLButtonElement>('#cv-rerun')!.click();
    expect(row(root, 0).querySelector('.cv-file-warns')).toBeNull();
  });

  it('refuses to start with unreadable paths or no column and shows the app dialog message', async () => {
    const root = loadPage();
    const { calls, work } = fakeMaker();
    mountCsvConverter(root, work);
    const extra = root.querySelector<HTMLInputElement>('#cv-extra')!;
    extra.value = 'Pset_WallCommon.FireRating, nope';
    addFiles(root, [new File(['a'], 'a.ifc')]);
    const msg = root.querySelector('#cv-spec-msg')!;
    expect(msg.getAttribute('role')).toBe('alert');
    expect(msg.textContent).toBe('읽지 못한 경로: nope');
    expect(root.querySelector<HTMLElement>('#cv-results')!.hidden).toBe(true);
    // 고치면 글을 지운다
    extra.value = '';
    extra.dispatchEvent(new Event('input'));
    expect(msg.textContent).toBe('');
    root.querySelectorAll<HTMLInputElement>('input[name="column"]').forEach((c) => (c.checked = false));
    addFiles(root, [new File(['a'], 'a.ifc')]);
    expect(msg.textContent).toBe('열을 하나 이상 골라 주세요');
    await tick();
    expect(calls).toHaveLength(0);
  });

  // 26차: 대상을 고르는 칸이 없어 요소와 공간이 한 표에 섞였고, 더할 수 없는 합계 경로는 알림 없이 빠졌다
  it('converts the spatial structure when picked, and says which totals it leaves out without stopping', async () => {
    const root = loadPage();
    const { calls, work } = fakeMaker();
    mountCsvConverter(root, work);
    root.querySelector<HTMLInputElement>('input[name="target"][value="-2"]')!.checked = true;
    root.querySelector<HTMLInputElement>('#cv-sums')!.value = 'Name, Qto_SpaceBaseQuantities.NetFloorArea';
    addFiles(root, [new File(['a'], 'a.ifc')]);
    await until(() => calls.length === 1);
    expect(root.querySelector('#cv-spec-msg')!.textContent).toBe('합계에서 뺀 경로: Name — 값이 수가 아니라 글이라 더할 수 없습니다');
    expect(calls[0]!.target.cls).toBe(-2);
    expect(root.querySelector('#cv-results-title')!.textContent).toBe('일람표 CSV · 공간 구조 · 묶기 묶지 않음');
    calls[0]!.resolve({ ...csvOf('a-schedule.csv', 7), elements: undefined });
    await until(() => work.releases === 1);
    expect(row(root, 0).querySelector('.cv-file-meta')!.textContent).toMatch(/^7줄 · \d+ B$/);
  });

  it('re-converts the list with new settings only when asked, and clears it', async () => {
    const root = loadPage();
    const { calls, work } = fakeMaker();
    mountCsvConverter(root, work);
    addFiles(root, [new File(['a'], 'a.ifc')]);
    await until(() => calls.length === 1);
    calls[0]!.resolve(csvOf('a-schedule.csv'));
    await until(() => work.releases === 1);
    const box = root.querySelector<HTMLElement>('#cv-rerun-box')!;
    expect(box.hidden).toBe(true);
    const byType = root.querySelector<HTMLInputElement>('input[name="group"][value="3"]')!;
    byType.checked = true;
    byType.dispatchEvent(new Event('change'));
    const sums = root.querySelector<HTMLInputElement>('#cv-sums')!;
    sums.value = 'Qto_WallBaseQuantities.NetVolume';
    sums.dispatchEvent(new Event('input'));
    expect(box.hidden).toBe(false);
    // 다시 변환 전까지 결과는 그대로
    expect(row(root, 0).dataset.state).toBe('done');
    root.querySelector<HTMLButtonElement>('#cv-rerun')!.click();
    expect(work.cancels).toBe(1);
    expect(box.hidden).toBe(true);
    expect(root.querySelector('#cv-results-title')!.textContent).toBe('일람표 CSV · 묶기 형식');
    expect(document.activeElement).toBe(root.querySelector('#cv-change'));
    await until(() => calls.length === 2);
    expect(calls[1]!.target).toEqual({ cls: -1, group: 3, columns: [0, 1, 2], extra: '', sums: 'Qto_WallBaseQuantities.NetVolume' });
    // 설정 바꾸기 → 맨 위 고른 대상 단추로
    root.querySelector<HTMLButtonElement>('#cv-change')!.click();
    expect(document.activeElement).toBe(root.querySelector('input[name="target"][value="-1"]'));
    root.querySelector<HTMLButtonElement>('#cv-clear')!.click();
    expect(work.cancels).toBe(2);
    expect(root.querySelector<HTMLElement>('#cv-results')!.hidden).toBe(true);
    expect(root.querySelectorAll('.cv-file')).toHaveLength(0);
    expect(root.querySelector('#cv-status')!.textContent).toBe('목록을 비웠습니다.');
    expect(document.activeElement).toBe(root.querySelector('#cv-pick'));
    // 버린 차례의 늦은 결과는 목록에 다시 들어오지 않는다
    calls[1]!.resolve(csvOf('late.csv'));
    await tick();
    expect(root.querySelectorAll('.cv-file')).toHaveLength(0);
  });

  it('downloads all finished CSV files as one ZIP after the list is done', async () => {
    const root = loadPage();
    const { calls, work } = fakeMaker();
    mountCsvConverter(root, work);
    const zip = root.querySelector<HTMLButtonElement>('#cv-zip')!;
    addFiles(root, [new File(['a'], 'a.ifc'), new File(['b'], 'A.ifc')]);
    await until(() => calls.length === 1);
    expect(zip.disabled).toBe(true);
    calls[0]!.resolve(csvOf('a-schedule.csv'));
    await until(() => calls.length === 2);
    expect(zip.disabled).toBe(true);
    calls[1]!.resolve(csvOf('A-schedule.csv'));
    await until(() => !zip.disabled);
    zip.click();
    await until(() => saved.length === 1);
    expect(saved[0]!.name).toBe('IFC-schedule.zip');
    expect(root.querySelector('#cv-status')!.textContent).toBe('ZIP 파일을 만들었습니다.');
    // 만든 ZIP을 되읽는다(같은 이름은 「이름(2)」)
    const blob = (URL.createObjectURL as unknown as { mock: { calls: [Blob][] } }).mock.calls.at(-1)![0];
    const bytes = new Uint8Array(await readBytes(blob));
    const entries = zipEntries(bytes);
    expect(entries.map((e) => e.name)).toEqual(['a-schedule.csv', 'A-schedule(2).csv']);
    expect(new TextDecoder().decode(await zipEntryData(bytes, entries[0]!))).toBe('Name\r\n');
  });

  it('warns about big files with the app message while they wait', async () => {
    const root = loadPage();
    const { calls, work } = fakeMaker();
    mountCsvConverter(root, work);
    const big = new File(['ISO'], 'big.ifc');
    Object.defineProperty(big, 'size', { value: 400 * 1024 * 1024 });
    addFiles(root, [new File(['a'], 'a.ifc'), big]);
    await until(() => calls.length === 1);
    expect(row(root, 1).querySelector('.cv-file-note')!.textContent).toBe('큰 파일입니다(400 MB). 브라우저 메모리가 모자라면 열기가 멈출 수 있습니다.');
    expect(row(root, 0).querySelector('.cv-file-note')).toBeNull();
  });
});
