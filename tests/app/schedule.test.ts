// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
// 다섯 언어 사전을 번역기에 넣는다(화면 언어 글 uiText)
import '../../site/i18n.mjs';
import { readBytes } from '../../src/app/app';
import { colorGroups, legendView } from '../../src/app/colorby';
import { csvBlob, csvCell, exportName, toCsv } from '../../src/app/csv';
import { headerWord, scheduleCsv } from '../../src/app/schedulecsv';
import { parsePath, pathLabel, summable } from '../../src/app/format';
import { parsePathList, scheduleDialog, scheduleFilter, scheduleTable } from '../../src/app/schedule';
import { ALL_ELEMENTS, droppedSums, SHAPE_CHOICES, SPATIAL_STRUCTURE } from '../../src/app/schedulespec';
import { setScreenLanguage, uiText } from '../../src/app/screen';
import type { ColorByResult, PropPath, ScheduleResult } from '../../src/contracts';

describe('CSV cells', () => {
  it('quotes commas, quotes and line breaks', () => {
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('line\nbreak')).toBe('"line\nbreak"');
    expect(csvCell('cr\rx')).toBe('"cr\rx"');
    expect(csvCell('plain')).toBe('plain');
  });

  it('neutralizes formula injection from file text but keeps numbers', () => {
    expect(csvCell('=SUM(A1:A9)')).toBe("'=SUM(A1:A9)");
    expect(csvCell('+cmd|calc')).toBe("'+cmd|calc");
    expect(csvCell('@SUM(1)')).toBe("'@SUM(1)");
    expect(csvCell('\tx')).toBe("'\tx");
    expect(csvCell('-=1+1')).toBe("'-=1+1");
    // 수 글은 그대로(음수·지수·빈칸으로 나눈 수)
    expect(csvCell('-5')).toBe('-5');
    expect(csvCell('+1.5e3')).toBe('+1.5e3');
    expect(csvCell('-1 2 3')).toBe('-1 2 3');
    // 수식 막기와 따옴표가 함께
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
  });

  it('leaves texts made of numbers with units alone, and still blocks everything that could be a formula (34차)', () => {
    // 영하 온도의 범위 · 음수 목록 · 묶은 값 · 지하층 이름 — 파일에 없던 '가 붙지 않는다
    for (const [text, cell] of [
      ['-5 ~ 30 °C', '-5 ~ 30 °C'],
      ['-5 °C ~', '-5 °C ~'],
      ['-0.5, 1.2', '"-0.5, 1.2"'],
      ['-50 mm, -25 mm', '"-50 mm, -25 mm"'],
      ['-1.5 m³/s', '-1.5 m³/s'],
      ['-10%', '-10%'],
      ['-1F', '-1F'],
      ['+3.5 kN·m', '+3.5 kN·m'],
      ['-1층', '-1층'],
    ])
      expect(csvCell(text!)).toBe(cell);
    // 함수 · 셀 이름 · 연산 · 다른 프로그램이나 파일을 가리키는 글은 수로 시작해도 막는다
    for (const text of ['-5+SUM(A1)', '-5 (A1)', '+1-1', '-1*A1', '-A1', '-B1F', '-5/A', '-1:3', "-1!A1", '-1|calc', '-5 [x]', '+5;A1', '-1F2', '@1', '=-5', '-5 ~ =1', '-5, @A1', '-5 °C\n=1', '-"5"'])
      expect(csvCell(text).replace(/^"/, '')).toMatch(/^'/);
  });

  it('writes numbers without float noise and empty cells for null', () => {
    expect(csvCell(0.1 + 0.2)).toBe('0.3');
    expect(csvCell(-12.5)).toBe('-12.5');
    expect(csvCell(null)).toBe('');
    expect(csvCell(undefined)).toBe('');
    expect(csvCell(Number.NaN)).toBe('');
  });

  it('joins rows with CRLF', () => {
    expect(toCsv([['a', 1], ['b', null]])).toBe('a,1\r\nb,\r\n');
  });
});

describe('schedule CSV', () => {
  const result: ScheduleResult = {
    header: ['클래스', 'Name', 'NetVolume'],
    rows: [
      ['IfcWall', '=벽', 1.25],
      ['IfcWall', '벽, 외벽', 2],
    ],
    totals: [null, null, 3.25],
  };

  it('adds a totals row labelled in the first empty cell', () => {
    expect(scheduleCsv(result)).toBe('클래스,Name,NetVolume\r\nIfcWall,\'=벽,1.25\r\nIfcWall,"벽, 외벽",2\r\n합계,,3.25\r\n');
    expect(scheduleCsv({ ...result, totals: [null, null, null] })).not.toContain('합계');
  });

  it('prefixes the UTF-8 BOM so spreadsheet programs read Korean', async () => {
    const blob = csvBlob('a\r\n');
    const bytes = new Uint8Array(await readBytes(blob));
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(blob.type).toBe('text/csv;charset=utf-8');
  });

  it('names exports after the document', () => {
    expect(exportName('타워 A.ifczip', 'schedule', 'csv')).toBe('타워 A-schedule.csv');
    expect(exportName('a/b:c.ifc', '', 'png')).toBe('a_b_c.png');
  });

  // 15차: 워커가 쓴 머리 낱말(층·클래스·재질 두께·개수 — 사전 열쇠)은 파일 글 칸이라 다른 언어 화면의 미리 보기·CSV에도 한국어였다
  it('puts the worker header words in the screen language and keeps property names and file values as they are', () => {
    const grouped: ScheduleResult = {
      header: ['층', 'Name', 'Pset_층.높이 (mm)', '재질 두께 (mm)', '개수'],
      rows: [['1층', '벽, 기둥', 3000, 200, 2]],
      totals: [null, null, null, 200, 2],
    };
    expect(headerWord('재질 두께 (mm)')).toEqual({ word: '재질 두께', unit: ' (mm)' });
    expect(headerWord('개수')).toEqual({ word: '개수', unit: '' });
    // 속성 경로 머리(점이 든 「세트.속성」)·IFC 속성 이름은 파일 글
    expect(headerWord('Pset_층.높이 (mm)')).toBeNull();
    expect(headerWord('Name')).toBeNull();
    setScreenLanguage('en');
    try {
      expect(scheduleCsv(grouped, uiText).split('\r\n')).toEqual(['Storey,Name,Pset_층.높이 (mm),Material thickness (mm),Count', '1층,"벽, 기둥",3000,200,2', 'Total,,,200,2', '']);
    } finally {
      setScreenLanguage('ko');
    }
    // 한국어 화면(앱 원문)은 그대로
    expect(scheduleCsv(grouped).split('\r\n')[0]).toBe('층,Name,Pset_층.높이 (mm),재질 두께 (mm),개수');
    // 미리 보기: 화면 낱말은 번역층이 옮기는 칸, 단위 꼬리는 글 그대로, 속성 경로 머리는 파일 글 칸(translate="no")
    const th = [...scheduleTable(grouped).querySelectorAll('thead th')];
    expect(th.map((c) => c.textContent)).toEqual(grouped.header);
    expect(th.map((c) => !!c.querySelector('[translate="no"]'))).toEqual([false, true, true, false, false]);
  });

  // 28차: 미리 보기는 속성 칸과 같은 화면 글, CSV는 화면 언어와 상관없는 TRUE·FALSE 그대로
  it('previews logical columns with the words of the property panel and keeps TRUE and FALSE in the CSV', () => {
    const r: ScheduleResult = { header: ['클래스', 'P.X', 'P.Text'], rows: [['IfcDoor', 'TRUE, FALSE', 'TRUE'], ['IfcWall', 'UNKNOWN', null]], totals: [null, null, null], logical: [1] };
    const cells = [...scheduleTable(r).querySelectorAll('tbody td')];
    expect(cells.map((c) => c.textContent)).toEqual(['IfcDoor', '예, 아니요', 'TRUE', 'IfcWall', '알 수 없음', '']);
    // 화면 글은 낱말마다 번역층이 옮기는 칸, 글 값 「TRUE」는 파일 글 칸
    expect(cells.map((c) => !!c.querySelector('[translate="no"]'))).toEqual([true, false, true, true, false, true]);
    expect([...cells[1]!.querySelectorAll('span span')].map((x) => x.textContent)).toEqual(['예', '아니요']);
    setScreenLanguage('en');
    expect(scheduleCsv(r, uiText)).toBe('Class,P.X,P.Text\r\nIfcDoor,"TRUE, FALSE",TRUE\r\nIfcWall,UNKNOWN,\r\n');
    setScreenLanguage('ko');
  });

  it('previews the table with numbers right-aligned and a totals footer', () => {
    const t = scheduleTable(result);
    expect(t.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(t.querySelector('td.num')!.textContent).toBe('1.25');
    expect(t.querySelector('tfoot')!.textContent).toContain('합계');
  });

  // 31차: 전에는 빈칸이거나(다른 합계가 있을 때) 합계 줄이 통째로 없었다
  it('says in the total cell why a column of mixed units has no total, and leaves columns without values blank', () => {
    const foot = (r: ScheduleResult) => [...scheduleTable(r).querySelectorAll('tfoot td')].map((c) => c.textContent);
    const rows = [['벽', 10, '900 USD', null]];
    const header = ['Name', 'Q.L (ft)', 'P.Cost (EUR)', 'P.X'];
    expect(foot({ header, rows, totals: [null, 10, null, null], mixed: [2] })).toEqual(['합계', '10', '단위가 섞여 더하지 않음', '']);
    expect(foot({ header, rows, totals: [null, null, null, null], mixed: [2] })).toEqual(['합계', '', '단위가 섞여 더하지 않음', '']);
    expect(foot({ header, rows, totals: [null, null, null, null] })).toEqual([]);
  });
});

describe('property paths', () => {
  it('parses attributes, Pset and Qto paths and the Korean presets', () => {
    expect(parsePath('Name')).toEqual({ attr: 'Name' });
    expect(parsePath('Pset_WallCommon.FireRating')).toEqual({ pset: 'Pset_WallCommon', prop: 'FireRating' });
    expect(parsePath('Qto_WallBaseQuantities.NetVolume')).toEqual({ qto: 'Qto_WallBaseQuantities', q: 'NetVolume' });
    expect(parsePath('층')).toEqual({ storey: true });
    expect(parsePath('nonsense')).toBeNull();
    expect(pathLabel({ qto: 'Q', q: 'A' })).toBe('Q.A');
    expect(summable({ qto: 'Q', q: 'A' })).toBe(true);
    // 수량 세트 이름이 Qto_로 시작하지 않는 파일(IFC2X3의 BaseQuantities 등)도 더한다(25차)
    expect(summable({ pset: 'BaseQuantities', prop: 'NetVolume' })).toBe(true);
    expect(summable({ attr: 'Name' })).toBe(false);
    expect(summable({ material: 'name' })).toBe(false);
    expect(parsePathList('Name, Pset_A.B, ???')).toEqual({ paths: [{ attr: 'Name' }, { pset: 'Pset_A', prop: 'B' }], bad: ['???'] });
  });

  // 35차: 이름에 쉼표가 든 속성은 열·합계에 넣을 길이 없었다
  it('keeps a path in double quotes together when a name contains a comma, and reads every other text as before', () => {
    const width = { pset: 'Pset_X', prop: 'Width, nominal' };
    expect(parsePathList('Name, "Pset_X.Width, nominal" ,"Pset_X.Width, nominal"\nPset_A.B')).toEqual({ paths: [{ attr: 'Name' }, width, width, { pset: 'Pset_A', prop: 'B' }], bad: [] });
    expect(parsePathList('"Pset_X.12"" pipe, steel"')).toEqual({ paths: [{ pset: 'Pset_X', prop: '12" pipe, steel' }], bad: [] });
    expect(parsePathList('"nothing, here"')).toEqual({ paths: [], bad: ['nothing, here'] });
    expect(droppedSums('"Pset_X.Width, nominal", Name')).toBe('합계에서 뺀 경로: Name — 값이 수가 아니라 글이라 더할 수 없습니다');
    // 짝이 없거나 이름 속에 든 따옴표는 이름의 글자다
    expect(parsePathList('Pset_X.12" pipe, Pset_X.6" pipe, Name').paths).toEqual([{ pset: 'Pset_X', prop: '12" pipe' }, { pset: 'Pset_X', prop: '6" pipe' }, { attr: 'Name' }]);
    expect(parsePathList('"Pset_X.A, Name')).toEqual({ paths: [{ pset: '"Pset_X', prop: 'A' }, { attr: 'Name' }], bad: [] });
    expect(parsePathList(' ,, \n Name ,\r\n Tag')).toEqual({ paths: [{ attr: 'Name' }, { attr: 'Tag' }], bad: [] });
  });

  // 16차: 경로 이름은 한국어로만 읽어, 다른 언어 화면에서 고르기·범례·머리에 보이는 이름(「Storey」·「Materialdicke」)을 넣으면 「읽지 못한 경로」였다
  it('reads the path names in the screen language as well as in Korean, ignoring case and extra spaces', () => {
    const names: [string, string[]][] = [
      ['en', ['Class', 'storey', 'TYPE', 'Material', 'material  thickness']],
      ['de', ['Klasse', 'Geschoss', 'Typ', 'Material', 'Materialdicke']],
      ['ja', ['クラス', '階', 'タイプ', 'マテリアル', 'マテリアルの厚さ']],
      ['zh-CN', ['类', '楼层', '类型', '材质', '材质厚度']],
    ];
    const paths: PropPath[] = [{ cls: true }, { storey: true }, { type: true }, { material: 'name' }, { material: 'thickness' }];
    try {
      for (const [code, words] of names) {
        setScreenLanguage(code);
        expect(words.map(parsePath), code).toEqual(paths);
        // 고르기·범례에 보이는 이름(pathLabel을 화면 언어로)을 그대로 넣어도 같은 경로
        for (const p of paths) expect(parsePath(uiText(pathLabel(p))), `${code} ${pathLabel(p)}`).toEqual(p);
        // 한국어 이름(목록 탭 이름 「타입」 포함)도 그대로 읽는다
        expect(['클래스', '층', '형식', '재질', '재질 두께'].map(parsePath)).toEqual(paths);
        expect(parsePath('타입')).toEqual({ type: true });
        // 합계 칸: 재질 두께는 수량처럼 더한다
        expect(parsePathList(words.slice(3).join(', ')).paths.filter(summable)).toEqual([{ material: 'thickness' }]);
        // 속성 경로·IFC 속성 이름은 그대로(이름과 겹치지 않는다)
        expect(parsePath('Pset_WallCommon.FireRating')).toEqual({ pset: 'Pset_WallCommon', prop: 'FireRating' });
        expect(parsePath('ObjectType')).toEqual({ attr: 'ObjectType' });
      }
      // 53차: 형상에서 셈한 수량도 다섯 언어의 이름으로. 이름끼리 겹치지 않고, 더할 수 있는 것은 수인 것만
      for (const code of ['ko', ...names.map((n) => n[0])]) {
        setScreenLanguage(code);
        const shown = SHAPE_CHOICES.map((shape) => uiText(pathLabel({ shape })));
        expect([new Set(shown).size, shown.map(parsePath)], code).toEqual([9, SHAPE_CHOICES.map((shape) => ({ shape }))]);
        expect(code === 'ko' || !/[가-힣]/.test(shown.join())).toBe(true);
      }
      expect(SHAPE_CHOICES.filter((shape) => summable({ shape }))).toEqual(['volume', 'surface', 'plan', 'face', 'length', 'height']);
      // 다른 언어의 이름은 그 언어 화면에서만(사전을 받은 화면 언어 하나와 한국어)
      setScreenLanguage('en');
      expect(parsePath('Geschoss')).toBeNull();
    } finally {
      setScreenLanguage('ko');
    }
  });

  it('builds the filter for one class, all elements or the spatial structure', () => {
    expect(scheduleFilter(5)).toEqual({ k: 'class', cls: [5], subtypes: true });
    expect(scheduleFilter(ALL_ELEMENTS)).toEqual({ k: 'tree', spatial: false });
    expect(scheduleFilter(SPATIAL_STRUCTURE)).toEqual({ k: 'tree', spatial: true });
  });

  // 26차: 더할 수 없는 경로를 합계에 넣으면 알림 없이 그 열이 없었다
  it('names the paths it leaves out of the totals and why, in the words typed in', async () => {
    expect(droppedSums('')).toBeNull();
    expect(droppedSums('Qto_A.B, Pset_X.Y, 재질 두께')).toBeNull();
    const ko = '합계에서 뺀 경로: Name, 층 — 값이 수가 아니라 글이라 더할 수 없습니다';
    expect(droppedSums('Name, Qto_A.B, 층')).toBe(ko);
    setScreenLanguage('en');
    try {
      expect(uiText(droppedSums('storey, Qto_A.B')!)).toBe("Left out of the totals: storey — these values are text, not numbers, so they can't be added up");
    } finally {
      setScreenLanguage('ko');
    }
    // 대화 상자: 줄 수 옆에 알리고, 표는 남은 합계로 만든다
    const asked: unknown[] = [];
    scheduleDialog(
      {
        schedule: async (spec) => (asked.push(spec.sum), { header: ['Name', 'Qto_A.B'], rows: [['W', 1]], totals: [null, 1] }),
        save: () => undefined,
        docName: () => 'a.ifc',
        index: () => ({ classes: [] }) as never,
      },
      () => 'x.csv',
    );
    const dlg = document.querySelector('dialog')!;
    const sums = dlg.querySelector<HTMLInputElement>('input[aria-label="합계"]')!;
    const status = dlg.querySelector('[role="status"]')!;
    const preview = async (text: string): Promise<string | null> => {
      sums.value = text;
      [...dlg.querySelectorAll('button')].find((b) => b.textContent === '미리 보기')!.click();
      await new Promise((r) => setTimeout(r, 0));
      return status.textContent;
    };
    expect(await preview('Name, Qto_A.B, 층')).toBe(`1줄 · ${ko}`);
    expect(await preview('Qto_A.B')).toBe('1줄');
    expect(asked).toEqual([[{ qto: 'Qto_A', q: 'B' }], [{ qto: 'Qto_A', q: 'B' }]]);
    dlg.remove();
  });

  // 37차: 존·시스템으로 함께 고른 요소만
  it('offers the picked elements as the scope, only when some are picked', async () => {
    const asked: unknown[] = [];
    const open = (selected?: () => number[]): HTMLElement => {
      document.querySelector('dialog')?.remove();
      scheduleDialog({ schedule: async (spec) => (asked.push(spec.filter), { header: ['Name'], rows: [['W']], totals: [null] }), save: () => undefined, docName: () => 'a.ifc', index: () => ({ classes: [] }) as never, selected }, () => 'x.csv');
      return document.querySelector('dialog')!;
    };
    const names = (d: HTMLElement): (string | null)[] => [...d.querySelector<HTMLSelectElement>('select[aria-label="대상"]')!.options].map((o) => o.textContent);
    const plain = names(open());
    expect(names(open(() => []))).toEqual(plain);
    const dlg = open(() => [12, 10]);
    expect(names(dlg)).toEqual([...plain, '지금 고른 요소 2개']);
    const scope = dlg.querySelector<HTMLSelectElement>('select[aria-label="대상"]')!;
    const preview = [...dlg.querySelectorAll('button')].find((b) => b.textContent === '미리 보기')!;
    preview.click();
    await vi.waitFor(() => expect(asked).toHaveLength(1));
    await vi.waitFor(() => expect(dlg.querySelector('table.sched')).not.toBeNull());
    scope.value = scope.options[scope.options.length - 1]!.value;
    preview.click();
    await vi.waitFor(() => expect(asked).toHaveLength(2));
    expect(asked[0]).not.toEqual(asked[1]);
    expect(asked[1]).toEqual({ k: 'ids', ids: [12, 10] });
    dlg.remove();
  });

  // 31차: 전에는 표를 만드는 동안 「미리 보기」를 꺼서 초점이 문서로 빠졌다
  it('keeps the focus on the preview button while the table is being made and does not ask twice', async () => {
    const answers: ((r: ScheduleResult) => void)[] = [];
    scheduleDialog({ schedule: () => new Promise((r) => answers.push(r)), save: () => undefined, docName: () => 'a.ifc', index: () => ({ classes: [] }) as never }, () => 'x.csv');
    const dlg = document.querySelector('dialog')!;
    const run = [...dlg.querySelectorAll('button')].find((b) => b.textContent === '미리 보기')!;
    run.focus();
    run.click();
    run.click();
    expect([answers.length, run.disabled, document.activeElement === run]).toEqual([1, false, true]);
    answers[0]!({ header: ['Name'], rows: [['W']], totals: [null] });
    await vi.waitFor(() => expect(dlg.querySelector('table.sched')).not.toBeNull());
    run.click();
    expect(answers.length).toBe(2);
    dlg.remove();
  });
});

// 28차: 같은 논리 값이 속성 칸은 「예」, 범례는 「TRUE」(파일 글 칸이라 어느 언어로도 옮기지 않음)였다
describe('logical values in the legend', () => {
  const texts = (r: ColorByResult): [string, boolean][] =>
    [...legendView(r.path, colorGroups(r), { selectIds: () => {}, clear: () => {} }).querySelectorAll('.legend-item')].map((b) => [b.querySelector('.count')!.previousElementSibling!.textContent!, !!b.querySelector('[translate="no"]')]);
  const one = Uint32Array.from([1]);
  const path = { pset: 'Pset_WallCommon', prop: 'LoadBearing' };

  it('uses the screen words of the property panel, and keeps file text such as a label "TRUE" as it is', () => {
    const groups = ['TRUE', 'FALSE', 'UNKNOWN', ''].map((label) => ({ label, ids: one }));
    expect(texts({ path, groups, logical: true })).toEqual([['예', false], ['아니요', false], ['알 수 없음', false], ['(값 없음)', false]]);
    expect(texts({ path, groups })).toEqual([['TRUE', true], ['FALSE', true], ['UNKNOWN', true], ['(값 없음)', false]]);
  });
});
