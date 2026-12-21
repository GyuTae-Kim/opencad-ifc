// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { editCommand, inputType, parseInput, propsView, type PropsHost } from '../../src/app/propsview';
import type { EditCommand } from '../../src/contracts';
import { wallInfo } from './fakes';

afterEach(() => {
  document.body.innerHTML = '';
});

function host() {
  return { edit: vi.fn<PropsHost['edit']>(async (_: EditCommand) => undefined), copy: vi.fn<PropsHost['copy']>(), targets: () => [10] } satisfies PropsHost;
}

describe('property panel', () => {
  it('renders the header, every set with its kind, units, type badge and shared count', () => {
    const el = propsView(wallInfo(), host());
    document.body.append(el);
    expect(el.querySelector('.props-title')!.textContent).toBe('벽-01');
    expect(el.querySelector('.props-cls')!.textContent).toBe('IfcWall');
    expect(el.querySelector('.props-guid')!.textContent).toContain('2O2Fr$t4X7Zf8NOew3FLOH');
    expect(el.textContent).toContain('벽 형식 A');
    expect(el.textContent).toContain('1층');
    const sets = [...el.querySelectorAll<HTMLElement>('details.set:not(.classify-add)')];
    // 기본 속성은 이름이 곧 종류라 꼬리표를 다시 붙이지 않는다
    expect(sets.map((s) => s.querySelector('.kind')?.textContent ?? null)).toEqual([null, '속성 세트', '수량', '재질']);
    // 기본 속성 제목은 앱 글이라 번역층이 옮긴다(파일 글 칸 translate=no가 아님)
    expect(sets[0]!.querySelector('.set-name')!.getAttribute('translate')).toBeNull();
    expect(sets[1]!.querySelector('.set-name')!.getAttribute('translate')).toBe('no');
    const pset = sets[1]!;
    expect(pset.querySelector('.badge.type')!.textContent).toBe('형식에서');
    expect(pset.querySelector('.badge.shared')!.textContent).toBe('3개가 함께 씀');
    expect(sets[2]!.querySelector('td.v')!.textContent).toBe('12.5 m³');
    // 참거짓은 화면 글(번역), 파일 값은 translate="no"
    const isExternal = [...pset.querySelectorAll('tr')].find((r) => r.querySelector('th')!.textContent === 'IsExternal')!;
    expect(isExternal.querySelector('td.v')!.textContent).toBe('예');
    expect(isExternal.querySelector('td.v [translate="no"]')).toBeNull();
    expect(pset.querySelector('td.v [translate="no"]')!.textContent).toBe('1HR');
  });

  it('copies the GUID', () => {
    const h = host();
    const el = propsView(wallInfo(), h);
    el.querySelector<HTMLButtonElement>('.props-guid button')!.click();
    expect(h.copy).toHaveBeenCalledWith('2O2Fr$t4X7Zf8NOew3FLOH', 'GUID');
  });

  it('offers edit buttons only for editable props it can turn into commands', () => {
    const el = propsView(wallInfo(), host());
    // Name(속성), FireRating·IsExternal(Pset) — GlobalId·수량·재질은 아님
    expect(el.querySelectorAll('td.act button')).toHaveLength(3);
  });

  it('edits a type-level Pset value in place and sends setProp with scope type', async () => {
    const h = host();
    const el = propsView(wallInfo(), h);
    document.body.append(el);
    const row = [...el.querySelectorAll('tr')].find((r) => r.querySelector('th')?.textContent === 'FireRating')!;
    row.querySelector<HTMLButtonElement>('td.act button')!.click();
    const input = row.querySelector<HTMLInputElement>('input.edit-input')!;
    expect(input.value).toBe('1HR');
    input.value = '2HR';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await Promise.resolve();
    expect(h.edit).toHaveBeenCalledWith({ c: 'setProp', targets: [10], pset: 'Pset_WallCommon', prop: 'FireRating', value: { type: 'IFCLABEL', value: '2HR' }, scope: 'type' });
  });

  it('cancels an edit with Escape and keeps the old value', () => {
    const h = host();
    const el = propsView(wallInfo(), h);
    const row = [...el.querySelectorAll('tr')].find((r) => r.querySelector('th')?.textContent === 'Name')!;
    row.querySelector<HTMLButtonElement>('td.act button')!.click();
    row.querySelector<HTMLInputElement>('input')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(row.querySelector('input')).toBeNull();
    expect(row.querySelector('td.v')!.textContent).toBe('벽-01');
    expect(h.edit).not.toHaveBeenCalled();
  });

  it('builds setAttr, typed numbers and classify commands', async () => {
    const info = wallInfo();
    const attrs = info.sets[0]!;
    expect(editCommand(attrs, attrs.props[0]!, '벽-02', [10, 11])).toEqual({ c: 'setAttr', targets: [10, 11], attr: 'Name', value: '벽-02' });
    expect(editCommand(attrs, attrs.props[0]!, null, [10])).toEqual({ c: 'setAttr', targets: [10], attr: 'Name', value: null });
    const num = { id: 1, name: 'Width', value: { k: 'num' as const, v: 1 }, entity: 'X', valueType: 'IfcLengthMeasure', editable: true };
    expect(inputType(num)).toBe('IFCLENGTHMEASURE');
    expect(parseInput(num, '2,5')).toBe(2.5);
    expect(parseInput(num, 'abc')).toBeUndefined();
    expect(parseInput(num, '')).toBeNull();
    const h = host();
    const el = propsView(info, h);
    const form = el.querySelector('.classify-add')!;
    const [sys, code, name] = [...form.querySelectorAll<HTMLInputElement>('input')];
    sys!.value = 'Uniclass 2015';
    code!.value = 'Pr_20_93';
    name!.value = '벽';
    form.querySelector<HTMLButtonElement>('button')!.click();
    await Promise.resolve();
    expect(h.edit).toHaveBeenCalledWith({ c: 'classify', targets: [10], system: { name: 'Uniclass 2015' }, ref: { identification: 'Pr_20_93', name: '벽' } });
  });

  it('shows table rows in brackets, a range set point row, and no edit button inside a complex property', () => {
    const info = wallInfo();
    const num = (v: number, unit?: string) => (unit ? { k: 'num' as const, v, unit } : { k: 'num' as const, v });
    info.sets.push({
      id: 130,
      name: 'Custom',
      kind: 'pset',
      source: 'occurrence',
      sharedBy: 1,
      props: [
        { id: 135, name: 'Curve', value: { k: 'list', v: [{ k: 'list', v: [num(0, '°C'), num(100, 'W')] }, { k: 'list', v: [num(10, '°C'), num(200, 'W')] }] }, entity: 'IfcPropertyTableValue', editable: false },
        { id: 133, name: 'Temp', value: { k: 'range', lower: -10, upper: 30, unit: '°C' }, entity: 'IfcPropertyBoundedValue', editable: false },
        { id: 133, name: 'Temp.SetPointValue', value: num(21, '°C'), entity: 'IfcPropertyBoundedValue', editable: false },
        { id: 138, name: 'MinOnly', value: { k: 'range', lower: 10, unit: '°C' }, entity: 'IfcPropertyBoundedValue', editable: false },
        { id: 139, name: 'MaxOnly', value: { k: 'range', upper: 30, unit: '°C' }, entity: 'IfcPropertyBoundedValue', editable: false },
        { id: 137, name: 'Hardware.Handle', value: { k: 'text', v: 'Lever' }, entity: 'IfcPropertySingleValue', editable: false },
      ],
    });
    const el = propsView(info, host());
    const rows = [...el.querySelectorAll('details.pset')].at(-1)!.querySelectorAll('tr');
    expect([...rows].map((r) => [r.querySelector('th')!.textContent, r.querySelector('td.v')!.textContent, !!r.querySelector('td.act button')])).toEqual([
      ['Curve', '(0 °C, 100 W), (10 °C, 200 W)', false],
      ['Temp', '-10 ~ 30 °C', false],
      ['Temp.SetPointValue', '21 °C', false],
      // 한쪽만 있는 범위는 단위를 그 수에 붙인다(5차 — 전에는 「10 ~  °C」 빈칸 둘 뒤에 단위가 홀로 남았다)
      ['MinOnly', '10 °C ~', false],
      ['MaxOnly', '~ 30 °C', false],
      ['Hardware.Handle', 'Lever', false],
    ]);
  });

  it('notes a multi-selection', () => {
    const el = propsView(wallInfo(), host(), 3);
    expect(el.querySelector('.note')!.textContent).toContain('3개를 골랐습니다');
  });
});
