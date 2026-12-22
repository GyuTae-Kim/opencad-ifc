// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type FileHandleLike, pickType, saveBlob } from '../../src/app/save';
import { until } from './fakes';

describe('save picker type', () => {
  it('follows the file extension (IFC, IFC ZIP, PNG picture, CSV schedule), IFC for anything else', () => {
    expect(pickType('house.ifc').accept).toEqual({ 'application/x-step': ['.ifc'] });
    expect(pickType('house.IFCZIP').accept).toEqual({ 'application/zip': ['.ifczip'] });
    expect(pickType('house.ifc', true).description).toBe('IFC ZIP');
    expect(pickType('house-20261209.png').accept).toEqual({ 'image/png': ['.png'] });
    expect(pickType('schedule.csv').accept).toEqual({ 'text/csv': ['.csv'] });
    expect(pickType('noext').description).toBe('IFC');
  });
});

/**
 * 20차: 만드는 데 5초 넘게 걸린 파일은 누른 지 오래돼 브라우저가 고르기 창을 막는다(SecurityError · navigator.userActivation.isActive = false).
 * 전에는 묻지 않고 내려받기로 저장했다 — 「저장」을 다시 누르게 해 그 누름으로 창을 연다
 */
describe('saving a file that took too long to make', () => {
  const blob = new Blob(['0'], { type: 'image/vnd.dxf' });
  let downloads: string[] = [];
  let written: Blob[] = [];
  let active = false;
  /** 막힌 뒤 다시 부르면 답할 것(고른 파일 · 던질 오류) */
  let answer: () => FileHandleLike;
  const picker = vi.fn(async () => {
    if (!active) throw new DOMException('Must be handling a user gesture to show a file picker.', 'SecurityError');
    return answer();
  });
  const handle: FileHandleLike = { name: 'picked.dxf', createWritable: async () => ({ write: async (b) => void written.push(b), close: async () => undefined }) };
  const dialog = (): HTMLDialogElement | null => document.querySelector('dialog');
  const button = (text: string): HTMLButtonElement => [...dialog()!.querySelectorAll('button')].find((b) => b.textContent === text)!;

  beforeEach(() => {
    downloads = [];
    written = [];
    active = false;
    answer = () => handle;
    picker.mockClear();
    vi.stubGlobal('showSaveFilePicker', picker);
    Object.defineProperty(navigator, 'userActivation', { configurable: true, value: { get isActive() { return active; } } });
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      downloads.push(this.download);
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    Reflect.deleteProperty(navigator, 'userActivation');
    document.body.innerHTML = '';
  });

  it('asks to press Save again and opens the picker with that press instead of downloading without asking', async () => {
    const out = saveBlob(blob, 'big-plan.dxf');
    await until(dialog);
    expect(dialog()!.textContent).toContain('big-plan.dxf');
    expect([picker.mock.calls.length, downloads]).toEqual([1, []]);
    active = true;
    button('저장').click();
    expect(await out).toEqual({ via: 'handle', name: 'picked.dxf', handle });
    expect(picker.mock.calls[1]).toEqual(picker.mock.calls[0]);
    expect([written, downloads, dialog()]).toEqual([[blob], [], null]);
  });

  it('counts closing the question or the picker as cancelled, and downloads only when the picker fails for another reason', async () => {
    for (const close of [() => button('취소').click(), () => dialog()!.dispatchEvent(new Event('cancel', { cancelable: true }))]) {
      const out = saveBlob(blob, 'a.dxf');
      await until(dialog);
      close();
      expect(await out).toEqual({ via: 'cancelled', name: 'a.dxf' });
    }
    const press = async (error: string): Promise<unknown> => {
      active = false;
      const out = saveBlob(blob, 'a.dxf');
      await until(dialog);
      active = true;
      answer = () => {
        throw new DOMException('no', error);
      };
      button('저장').click();
      return out;
    };
    expect(await press('AbortError')).toEqual({ via: 'cancelled', name: 'a.dxf' });
    expect(downloads).toEqual([]);
    expect(await press('NotAllowedError')).toEqual({ via: 'download', name: 'a.dxf' });
    // 누름이 살아 있는데 난 SecurityError(시효가 아닌 까닭)는 묻지 않고 내려받기
    active = true;
    answer = () => {
      throw new DOMException('no', 'SecurityError');
    };
    expect(await saveBlob(blob, 'b.dxf')).toEqual({ via: 'download', name: 'b.dxf' });
    expect([downloads, dialog()]).toEqual([['a.dxf', 'b.dxf'], null]);
  });
});
