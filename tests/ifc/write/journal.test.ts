import { describe, expect, it } from 'vitest';
import { EditError, EditJournal, FileBase, type JournalChange } from '../../../src/ifc/write';
import { FakeStore } from './fakestore';
import { load } from './helpers';

function setup(limit?: number) {
  const bytes = load('wall-ifc4.ifc');
  const store = new FakeStore(bytes);
  const base = new FileBase(store, bytes);
  const j = new EditJournal(base, limit);
  const changes: JournalChange['dir'][] = [];
  j.onChange = (c) => changes.push(c.dir);
  return { base, j, changes };
}

describe('EditJournal', () => {
  it('원본 인자 원문을 저장소 자리로 잘라 온다', () => {
    const { base } = setup();
    expect(base.baseType(10)).toBe('IFCWALL');
    expect(base.baseArgs(10)).toEqual(["'18$JkHExbA9x6oTCSShz2D'", '$', "'Wall-A'", '$', '$', '$', '$', "'A1'", '.STANDARD.']);
    expect(base.baseHeader('FILE_NAME')?.[0]).toBe("'house.ifc'");
    expect(base.isOriginal(10)).toBe(true);
    expect(base.isOriginal(9999)).toBe(false);
  });

  it('확정·되돌리기·다시 하기와 고침 표시', () => {
    const { j, changes } = setup();
    expect(j.dirty).toBe(false);
    j.commit({ label: '이름', ops: [{ k: 'arg', id: 10, arg: 2, before: "'Wall-A'", after: "'X'" }], elements: [10] });
    expect(j.overlay.patched.get(10)?.args[2]).toBe("'X'");
    expect(j.dirty).toBe(true);
    expect(j.canUndo()).toBe(true);
    j.markSaved();
    expect(j.dirty).toBe(false);
    j.undo();
    expect(j.overlay.empty).toBe(true);
    expect(j.dirty).toBe(true);
    expect(j.canRedo()).toBe(true);
    j.redo();
    expect(j.dirty).toBe(false);
    expect(j.overlay.patched.get(10)?.args[2]).toBe("'X'");
    expect(changes).toEqual(['do', 'undo', 'redo']);
  });

  it('저장한 상태는 되돌리기 깊이가 아니라 그 상태로 견준다(24차)', () => {
    const { j } = setup(2);
    const name = (from: string, to: string) => j.commit({ label: to, ops: [{ k: 'arg', id: 10, arg: 2, before: `'${from}'`, after: `'${to}'` }], elements: [] });
    name('Wall-A', 'A');
    j.markSaved();
    j.undo();
    name('Wall-A', 'C'); // 깊이는 저장한 때와 같지만 다른 고침이다
    expect(j.dirty).toBe(true);
    // 상한(2)을 넘겨 오래된 거래를 버린 뒤: 맨 아래가 저장한 상태면 거기까지 되돌렸을 때만 고친 것이 없다
    j.markSaved();
    name('C', 'D');
    name('D', 'E');
    j.undo();
    expect(j.dirty).toBe(true);
    j.undo();
    expect([j.canUndo(), j.dirty]).toEqual([false, false]);
    // 저장한 상태를 버렸으면 다 되돌려도 고친 채다
    name('C', 'F');
    name('F', 'G');
    name('G', 'H');
    while (j.canUndo()) j.undo();
    expect(j.dirty).toBe(true);
  });

  it('원본과 같아지면 덧층에서 빠진다', () => {
    const { j } = setup();
    j.commit({ label: 'a', ops: [{ k: 'arg', id: 10, arg: 2, before: "'Wall-A'", after: "'X'" }], elements: [] });
    j.commit({ label: 'b', ops: [{ k: 'arg', id: 10, arg: 2, before: "'X'", after: "'Wall-A'" }], elements: [] });
    expect(j.overlay.empty).toBe(true);
    expect(j.dirty).toBe(true);
  });

  it('하나라도 어긋나면 아무것도 바꾸지 않는다(원자적)', () => {
    const { j, changes } = setup();
    const bad = {
      label: 'bad',
      ops: [
        { k: 'arg' as const, id: 10, arg: 2, before: "'Wall-A'", after: "'X'" },
        { k: 'arg' as const, id: 11, arg: 2, before: "'틀린 앞 상태'", after: "'Y'" },
      ],
      elements: [],
    };
    expect(j.validate(bad.ops)?.code).toBe('op.conflict');
    expect(() => j.commit(bad)).toThrow(EditError);
    expect(j.overlay.empty).toBe(true);
    expect(j.canUndo()).toBe(false);
    expect(changes).toEqual([]);
    expect(() => j.commit({ label: 'x', ops: [{ k: 'arg', id: 10, arg: 99, before: '$', after: '$' }], elements: [] })).toThrow(/범위/);
    expect(() => j.commit({ label: 'x', ops: [{ k: 'arg', id: 777, arg: 0, before: '$', after: '$' }], elements: [] })).toThrow(EditError);
  });

  it('만들기·지우기와 되돌리기', () => {
    const { j } = setup();
    j.commit({
      label: 'c',
      ops: [
        { k: 'create', id: 31, type: 'IFCPROPERTYSINGLEVALUE', args: ["'A'", '$', "IFCLABEL('x')", '$'] },
        { k: 'delete', id: 20, type: 'IFCPROPERTYSINGLEVALUE', args: ["'FireRating'", '$', "IFCLABEL('EI30')", '$'] },
      ],
      elements: [],
    });
    expect(j.overlay.patched.get(31)?.created).toBe(true);
    expect(j.overlay.deleted.has(20)).toBe(true);
    expect(j.overlay.maxCreated()).toBe(31);
    // 있는 번호는 다시 만들 수 없다
    expect(() => j.commit({ label: 'd', ops: [{ k: 'create', id: 10, type: 'IFCWALL', args: [] }], elements: [] })).toThrow(/이미/);
    // 지운 상태가 다르면 지우기 거절
    expect(() => j.commit({ label: 'd', ops: [{ k: 'delete', id: 31, type: 'IFCPROPERTYSINGLEVALUE', args: ["'B'", '$', '$', '$'] }], elements: [] })).toThrow(/상태/);
    j.undo();
    expect(j.overlay.empty).toBe(true);
  });

  it('지운 원본을 고친 인자로 되살리면 고친 개체로 남는다', () => {
    const { j } = setup();
    const before = ["'FireRating'", '$', "IFCLABEL('EI30')", '$'];
    const after = ["'FireRating'", '$', "IFCLABEL('EI90')", '$'];
    j.commit({ label: 'x', ops: [{ k: 'arg', id: 20, arg: 2, before: before[2]!, after: after[2]! }], elements: [] });
    j.commit({ label: 'y', ops: [{ k: 'delete', id: 20, type: 'IFCPROPERTYSINGLEVALUE', args: after }], elements: [] });
    expect(j.overlay.patched.has(20)).toBe(false);
    j.undo();
    expect(j.overlay.patched.get(20)).toEqual({ type: 'IFCPROPERTYSINGLEVALUE', args: after, created: false });
    j.undo();
    expect(j.overlay.empty).toBe(true);
  });

  it('머리 작업', () => {
    const { j, base } = setup();
    const b = base.baseHeader('FILE_NAME')!.slice();
    const a = b.slice();
    a[0] = "'new.ifc'";
    j.commit({ label: 'h', ops: [{ k: 'header', field: 'FILE_NAME', before: b, after: a }], elements: [] });
    expect(j.overlay.header.get('FILE_NAME')?.[0]).toBe("'new.ifc'");
    j.undo();
    expect(j.overlay.header.size).toBe(0);
  });
});
