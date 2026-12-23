import { describe, expect, it } from 'vitest';
import { COLUMN_PRESETS, DEFAULT_COLUMNS, GROUP_CHOICES, groupLabel, scheduleSpec } from '../../src/app/schedulespec';
import { lazyWork } from '../../src/convert/page';
import {
  admitFile,
  BIG_FILE_BYTES,
  bigFileNote,
  ConvertFailed,
  convertFailure,
  csvSummary,
  DEFAULT_TARGET,
  emptyFailure,
  ifcKind,
  LAPS_NEED_VOLUME,
  LOAD_FAILED,
  MakerGone,
  noRowsFailure,
  OPEN_FAILED,
  readFailure,
  sameTarget,
  scheduleTarget,
  targetProblem,
  ZIP_NAME,
  ZIP_TOO_LARGE,
  zipEntryNames,
} from '../../src/convert/rules';
import { buildZip } from '../../src/convert/zip';
import { zipEntries, zipEntryData } from '../../src/kernel/archive';

describe('schedule choice (same names and defaults as the app dialog)', () => {
  it('starts like the app: no grouping, Name · 클래스 · 층, no extra paths', () => {
    expect(DEFAULT_TARGET).toEqual({ cls: -1, group: 0, columns: [0, 1, 2], extra: '', sums: '' });
    expect(DEFAULT_COLUMNS.map((i) => COLUMN_PRESETS[i]![0])).toEqual(['Name', '클래스', '층']);
    expect(GROUP_CHOICES.map(groupLabel)).toEqual(['묶지 않음', '클래스', '층', '형식', '재질', '나눈 재질']);
  });

  it('reads the form values defensively', () => {
    expect(scheduleTarget('-2', '3', ['2', '0', '0', '99', 'x'], '  Pset_A.B ', ' Qto_X.Y ')).toEqual({ cls: -2, group: 3, columns: [0, 2], extra: 'Pset_A.B', sums: 'Qto_X.Y' });
    expect(scheduleTarget('5', '7', [], '', '')).toMatchObject({ cls: -1, group: 0 });
    expect(scheduleTarget(undefined, undefined, ['1'], '', '')).toMatchObject({ cls: -1, group: 0 });
    // 53차: 형상 수량은 고른 것만(고르지 않으면 칸이 없다)
    expect(scheduleTarget('-1', '0', [], '', '', ['8', '0', '0', '9', '-1', 'x'])).toEqual({ cls: -1, group: 0, columns: [], extra: '', sums: '', shape: [0, 8] });
    expect(scheduleTarget('-1', '0', [], '', '', [])).not.toHaveProperty('shape');
    // 58차: 겹친 부피는 켰을 때만
    expect(scheduleTarget('-1', '0', [], '', '', ['0'], true)).toMatchObject({ shape: [0], laps: true });
    expect(scheduleTarget('-1', '0', [], '', '', ['0'], false)).not.toHaveProperty('laps');
  });

  it('compares settings by the table they make', () => {
    const a = scheduleTarget('-1', '1', ['0', '1'], 'Tag', '');
    expect(sameTarget(a, scheduleTarget('-1', '1', ['1', '0'], ' Tag ', ''))).toBe(true);
    expect(sameTarget(a, scheduleTarget('-1', '2', ['0', '1'], 'Tag', ''))).toBe(false);
    expect(sameTarget(a, scheduleTarget('-2', '1', ['0', '1'], 'Tag', ''))).toBe(false);
    expect(sameTarget(a, scheduleTarget('-1', '1', ['0'], 'Tag', ''))).toBe(false);
    expect(sameTarget(a, scheduleTarget('-1', '1', ['0', '1'], 'Tag', 'Qto_A.B'))).toBe(false);
    expect(sameTarget(a, scheduleTarget('-1', '1', ['0', '1'], 'Tag', '', ['0']))).toBe(false);
    const b = scheduleTarget('-1', '1', ['0'], '', '', ['0'], true);
    expect([sameTarget(b, { ...b }), sameTarget(b, scheduleTarget('-1', '1', ['0'], '', '', ['0']))]).toEqual([true, false]);
  });

  it('reports the app dialog messages for unreadable paths and an empty column list', () => {
    expect(targetProblem(DEFAULT_TARGET)).toBeNull();
    expect(targetProblem({ ...DEFAULT_TARGET, extra: 'Name, ???', sums: 'nope' })).toBe('읽지 못한 경로: ???, nope');
    expect(targetProblem({ cls: -1, group: 0, columns: [], extra: '', sums: '' })).toBe('열을 하나 이상 골라 주세요');
    // 겹친 부피는 형상 부피의 합계가 있어야 잰다(58차)
    expect([['1'], [], ['0', '1']].map((s) => targetProblem(scheduleTarget('-1', '2', ['0'], '', '', s, true)))).toEqual([LAPS_NEED_VOLUME, LAPS_NEED_VOLUME, null]);
    // 열 더하기만 있어도 된다
    expect(targetProblem({ cls: -1, group: 0, columns: [], extra: 'GlobalId', sums: '' })).toBeNull();
  });

  it('builds the worker query for all elements, keeping only paths that can hold a number as totals', () => {
    const spec = scheduleSpec({ cls: -1, group: 3, columns: [0], extra: 'Pset_WallCommon.FireRating', sums: 'Qto_WallBaseQuantities.NetVolume, BaseQuantities.NetVolume, Name, 재질' });
    expect(spec).toEqual({
      filter: { k: 'tree', spatial: false },
      groupBy: [{ type: true }],
      columns: [{ attr: 'Name' }, { pset: 'Pset_WallCommon', prop: 'FireRating' }],
      sum: [{ qto: 'Qto_WallBaseQuantities', q: 'NetVolume' }, { pset: 'BaseQuantities', prop: 'NetVolume' }],
    });
  });
});

describe('names, summary and failures', () => {
  it('accepts the extensions the app opens', () => {
    expect(ifcKind('a.IFC')).toBe('ifc');
    expect(ifcKind('a.ifczip')).toBe('ifczip');
    expect(ifcKind('a.ifc.txt')).toBe('');
    expect(admitFile({ name: 'model.ifc' })).toBeNull();
    expect(admitFile({ name: 'drawing.dwg' })).toEqual({ message: '.ifc·.ifczip 파일만 열 수 있습니다.', opened: false, kind: 'unsupported' });
  });

  it('uses the app open messages', () => {
    expect(readFailure()).toEqual({ message: '파일을 읽지 못했습니다.', opened: false, kind: 'read_error' });
    // 큰 파일이나 할당 실패면 앱 열기처럼 메모리 까닭을 함께(6차)
    const memory = { message: '파일을 읽지 못했습니다(브라우저 메모리가 모자랄 수 있습니다).', opened: false, kind: 'read_error' };
    expect(readFailure(new DOMException('x', 'NotReadableError'), BIG_FILE_BYTES + 1)).toEqual(memory);
    expect(readFailure(new RangeError('Array buffer allocation failed'), 10)).toEqual(memory);
    expect(readFailure(new DOMException('x', 'NotReadableError'), BIG_FILE_BYTES)).toEqual({ message: '파일을 읽지 못했습니다.', opened: false, kind: 'read_error' });
    expect(emptyFailure()).toEqual({ message: '빈 파일입니다.', opened: false, kind: 'empty' });
    expect(noRowsFailure()).toMatchObject({ opened: true, kind: 'empty' });
    expect(convertFailure(new ConvertFailed({ message: 'x', opened: false, kind: 'unsupported' }))).toEqual({ message: 'x', opened: false, kind: 'unsupported' });
    expect(convertFailure(new MakerGone(new Error('net')))).toEqual({ message: LOAD_FAILED, opened: false, kind: 'parse_error' });
    expect(convertFailure(new Error('?'))).toEqual({ message: OPEN_FAILED, opened: false, kind: 'parse_error' });
    expect(BIG_FILE_BYTES).toBe(300 * 1024 * 1024);
    expect(bigFileNote(400 * 1024 * 1024)).toBe('큰 파일입니다(400 MB). 브라우저 메모리가 모자라면 열기가 멈출 수 있습니다.');
  });

  it('summarises rows and elements like the app (thousands separators)', () => {
    expect(csvSummary({ rows: 1234, elements: 56789 })).toBe('1,234줄 · 요소 56,789개');
  });

  it('keeps ZIP entry names unique and flat', () => {
    expect(zipEntryNames(['a-schedule.csv', 'A-schedule.csv', 'a-schedule.csv', 'x/y.csv', ''])).toEqual(['a-schedule.csv', 'A-schedule(2).csv', 'a-schedule(3).csv', 'x_y.csv', 'model']);
    expect(ZIP_NAME).toBe('IFC-schedule.zip');
  });
});

describe('ZIP writer', () => {
  it('writes entries that the .ifczip reader reads back (deflate or stored, UTF-8 names)', async () => {
    const enc = new TextEncoder();
    const big = enc.encode('﻿Name,클래스,층\r\n' + 'Wall-01,IfcWall,1F\r\n'.repeat(200));
    const blob = await buildZip([
      { name: '집-schedule.csv', data: big, modified: new Date(2026, 11, 9, 12, 30, 10) },
      { name: 'empty.csv', data: new Uint8Array(0) },
    ]);
    expect(blob.type).toBe('application/zip');
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const entries = zipEntries(bytes);
    expect(entries.map((e) => e.name)).toEqual(['집-schedule.csv', 'empty.csv']);
    expect(entries[0]!.method).toBe(8);
    expect(entries[0]!.compressedSize).toBeLessThan(big.length);
    expect(new Uint8Array(await zipEntryData(bytes, entries[0]!))).toEqual(big);
    expect((await zipEntryData(bytes, entries[1]!)).length).toBe(0);
  });

  it('refuses more than 65,535 entries with the 4 GB message', async () => {
    const many = Array.from({ length: 0x10000 }, (_, i) => ({ name: `${i}.csv`, data: new Uint8Array(0) }));
    await expect(buildZip(many)).rejects.toThrow(ZIP_TOO_LARGE);
  });
});

describe('lazy converter loading', () => {
  it('reports a failed chunk load as MakerGone and retries on the next file', async () => {
    let loads = 0;
    const made: string[] = [];
    const work = lazyWork(async () => {
      loads++;
      if (loads === 1) throw new Error('offline');
      return {
        make: async (file: File) => {
          made.push(file.name);
          return { blob: new Blob(['x']), name: 'x.csv', rows: 1, elements: 1, warnings: [] };
        },
        cancel: () => undefined,
        release: () => undefined,
      };
    });
    const file = new File(['a'], 'a.ifc');
    await expect(work.make(file, new ArrayBuffer(1), DEFAULT_TARGET, () => undefined)).rejects.toBeInstanceOf(MakerGone);
    await expect(work.make(file, new ArrayBuffer(1), DEFAULT_TARGET, () => undefined)).resolves.toMatchObject({ name: 'x.csv' });
    expect(loads).toBe(2);
    expect(made).toEqual(['a.ifc']);
    // 받기 전 멈추기·놓기는 할 일이 없다
    lazyWork(async () => {
      throw new Error('never');
    }).cancel();
  });
});
