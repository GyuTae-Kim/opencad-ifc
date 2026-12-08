// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { readBytes } from '../../src/app/app';
import { csvBlob, csvCell, exportName, scheduleCsv, toCsv } from '../../src/app/csv';
import { parsePath, pathLabel, summable } from '../../src/app/format';
import { parsePathList, scheduleFilter, scheduleTable } from '../../src/app/schedule';
import type { ScheduleResult } from '../../src/contracts';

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

  it('previews the table with numbers right-aligned and a totals footer', () => {
    const t = scheduleTable(result);
    expect(t.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(t.querySelector('td.num')!.textContent).toBe('1.25');
    expect(t.querySelector('tfoot')!.textContent).toContain('합계');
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
    expect(summable({ attr: 'Name' })).toBe(false);
    expect(parsePathList('Name, Pset_A.B, ???')).toEqual({ paths: [{ attr: 'Name' }, { pset: 'Pset_A', prop: 'B' }], bad: ['???'] });
  });

  it('builds the class filter for one class or all classes', () => {
    const classes = [
      { cls: 5, name: 'IfcWall', count: 3 },
      { cls: 8, name: 'IfcSlab', count: 1 },
    ];
    expect(scheduleFilter(5, classes)).toEqual({ k: 'class', cls: [5], subtypes: true });
    expect(scheduleFilter(-1, classes)).toEqual({ k: 'class', cls: [5, 8], subtypes: false });
  });
});
