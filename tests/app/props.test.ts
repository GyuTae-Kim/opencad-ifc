// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
// 다섯 언어 사전을 번역기에 넣는다(화면 언어의 수 꼴과 글)
import '../../site/i18n.mjs';
import { IfcApp, readBytes } from '../../src/app/app';
import { ModelClient, type WorkerLike } from '../../src/app/client';
import { scheduleCsv } from '../../src/app/csv';
import { editCommand, fixedWhy, inputType, parseBounds, parseInput, propsView, replaceProps, withSameType, type PropsHost } from '../../src/app/propsview';
import { fmtCount, fmtValue, readNumber } from '../../src/app/format';
import { relationsView } from '../../src/app/relationsview';
import { setScreenLanguage, uiText } from '../../src/app/screen';
import type { EditCommand, PropertyView, PropPath, RelationItem, ScheduleResult, ToModel } from '../../src/contracts';
import { ModelSession } from '../../src/worker/session';
import { wallInfo, until } from './fakes';

afterEach(() => {
  setScreenLanguage('ko');
  document.body.innerHTML = '';
});

function host() {
  return { edit: vi.fn<PropsHost['edit']>(async (_: EditCommand) => undefined), copy: vi.fn<PropsHost['copy']>(), targets: () => [10], reach: () => 3 } satisfies PropsHost;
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

  // 31차: 전에는 휴대폰 폭에서 「ThermalTransmittanc / e」처럼 낱말 가운데서 꺾였다
  it('offers line breaks before the words of a run-together name without changing its text', () => {
    const info = wallInfo();
    const names = ['ThermalTransmittance', 'IsExternal', 'GUIDValue', 'U-Value', 'fire rating', '열관류율'];
    info.sets[1]!.props = names.map((name) => ({ ...info.sets[1]!.props[0]!, name }));
    const el = propsView(info, host());
    const th = [...el.querySelectorAll('details.set')][1]!.querySelectorAll('th');
    expect([...th].map((x) => x.textContent)).toEqual(names);
    const pieces = [...th].map((x) => [...x.querySelector('.ftext')!.childNodes].map((n) => (n.nodeName === 'WBR' ? '|' : n.textContent)).join(''));
    expect(pieces).toEqual(['Thermal|Transmittance', 'Is|External', 'GUID|Value', 'U-|Value', 'fire rating', '열관류율']);
    expect(el.querySelectorAll('th [translate="no"], .set-name[translate="no"]').length).toBeGreaterThan(names.length);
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
    expect(h.edit).toHaveBeenCalledWith({ c: 'setProp', targets: [10], pset: 'Pset_WallCommon', prop: 'FireRating', value: { type: 'IFCLABEL', value: '2HR' }, scope: 'type', set: 30 });
  });

  // 36차: 열거·목록 값, 고칠 수 없는 까닭
  describe('values that are not a single one', () => {
    const show = (p: Partial<PropertyView>) => {
      const info = wallInfo();
      info.sets[1]!.props = [{ id: 31, name: 'P', value: { k: 'none' }, entity: 'IfcPropertyEnumeratedValue', editable: false, ...p }];
      const h = host();
      const el = propsView(info, h);
      document.body.append(el);
      const cell = el.querySelector<HTMLElement>('details.pset td.v')!;
      const button = el.querySelector<HTMLButtonElement>('details.pset td.act button')!;
      return { h, cell, button };
    };
    const choices = ['NEW', 'EXISTING', 'DEMOLISH'].map((v) => ({ label: v, value: v, on: v === 'NEW' }));

    it('offers the listed values as checkboxes and writes the ticked ones with Enter', async () => {
      const { h, cell, button } = show({ value: { k: 'enum', v: ['NEW'] }, valueType: 'IFCLABEL', editable: true, choices });
      button.click();
      const group = cell.querySelector('[role="group"]')!;
      expect(group.getAttribute('aria-label')).toBe('P');
      const boxes = [...group.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];
      expect(boxes.map((b) => [b.closest('label')!.textContent, b.checked])).toEqual([['NEW', true], ['EXISTING', false], ['DEMOLISH', false]]);
      expect(document.activeElement).toBe(boxes[0]);
      expect(cell.querySelector('.edit-input')).toBeNull();
      boxes[0]!.click();
      boxes[2]!.click();
      boxes[2]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      await vi.waitFor(() => expect(h.edit).toHaveBeenCalledTimes(1));
      expect(h.edit.mock.calls[0]![0]).toMatchObject({ c: 'setProp', prop: 'P', value: { type: 'IFCLABEL', value: ['DEMOLISH'], of: 'enum' } });
    });

    it('says which current values are not in the list, since applying drops them', () => {
      const { cell, button } = show({ value: { k: 'enum', v: ['NEW', 'OTHER'] }, valueType: 'IFCLABEL', editable: true, choices });
      button.click();
      expect(cell.querySelector('.note')!.textContent).toBe('지금 값 가운데 고를 값 목록에 없는 것: OTHER');
    });

    it('edits a list one value per line', async () => {
      const { h, cell, button } = show({ value: { k: 'list', v: [{ k: 'num', v: 1, unit: 'mm' }, { k: 'num', v: 2.5, unit: 'mm' }] }, valueType: 'IFCLENGTHMEASURE', entity: 'IfcPropertyListValue', editable: true });
      button.click();
      const area = cell.querySelector<HTMLTextAreaElement>('textarea')!;
      expect([area.value, cell.querySelector('.note')!.textContent]).toEqual(['1\n2.5', '한 줄에 값 하나씩 넣습니다']);
      area.value = '1\n3\n4.5\n';
      area.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true }));
      await vi.waitFor(() => expect(h.edit).toHaveBeenCalledTimes(1));
      expect(h.edit.mock.calls[0]![0]).toMatchObject({ value: { type: 'IFCLENGTHMEASURE', value: [1, 3, 4.5], of: 'list' } });
    });

    it('opens and closes the reason why a value cannot be edited, for each kind', () => {
      const { cell, button } = show({ entity: 'IfcPropertyBoundedValue' });
      expect([button.title, button.getAttribute('aria-expanded')]).toEqual(['고칠 수 없는 까닭', 'false']);
      button.click();
      expect([cell.querySelector('.why')!.textContent, button.getAttribute('aria-expanded')]).toEqual(['하한·상한이 비었거나 한 줄로 적을 수 없거나 형이 섞인 범위 값이라 고칠 수 없습니다.', 'true']);
      button.click();
      expect([cell.querySelector('.why')!.textContent, button.getAttribute('aria-expanded')]).toEqual(['', 'false']);
      const kinds = ['IfcPropertyEnumeratedValue', 'IfcPropertyListValue', 'IfcPropertyTableValue', 'IfcPropertyReferenceValue', 'IfcPropertySingleValue', 'IfcDoorLiningProperties'];
      const why = kinds.map((entity) => fixedWhy({ id: 1, name: 'P', value: { k: 'none' }, entity, editable: false }));
      expect(new Set(why).size).toBe(kinds.length);
      setScreenLanguage('en');
      for (const w of why) expect(uiText(w), w).not.toBe(w);
    });

    // 37차
    const range: Partial<PropertyView> = { value: { k: 'range', lower: 18, upper: 26, unit: '°C' }, valueType: 'IFCREAL', entity: 'IfcPropertyBoundedValue', editable: true, bounds: [18, 26, null] };
    it('edits the bounds and the set point of a range in one field each, with the unit, and keeps an empty one empty', async () => {
      const { h, cell, button } = show(range);
      button.click();
      const group = cell.querySelector('[role="group"]')!;
      const fields = [...group.querySelectorAll('input')];
      expect(fields.map((x) => [x.closest('label')!.textContent, x.value])).toEqual([['하한°C', '18'], ['상한°C', '26'], ['설정값°C', '']]);
      expect([group.getAttribute('aria-label'), document.activeElement]).toEqual(['P', fields[0]]);
      fields[0]!.value = '27';
      fields[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      await vi.waitFor(() => expect(cell.querySelector('.edit-err')!.textContent).toBe('하한이 상한보다 큽니다'));
      expect(h.edit).not.toHaveBeenCalled();
      fields[0]!.value = '-5 °C';
      fields[0]!.dispatchEvent(new Event('input'));
      expect(cell.querySelector('.edit-err')!.textContent).toBe('');
      fields[1]!.value = '';
      fields[2]!.value = '20.5';
      fields[2]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      await vi.waitFor(() => expect(h.edit).toHaveBeenCalledTimes(1));
      expect(h.edit.mock.calls[0]![0]).toMatchObject({ c: 'setProp', prop: 'P', value: { type: 'IFCREAL', value: [-5, null, 20.5], of: 'range' } });
    });

    it('shows only the two bounds of an IFC2X3 range, and the set point row points to the range row', () => {
      const { cell, button } = show({ ...range, bounds: [18, 26] });
      button.click();
      expect([...cell.querySelectorAll('label')].map((x) => x.firstChild!.textContent)).toEqual(['하한', '상한']);
      expect(parseBounds(['', ' '])).toEqual({ note: '이 속성은 값이 하나 이상 있어야 합니다' });
      expect(parseBounds(['3', 'x', '1']).value).toBeUndefined();
      expect(parseBounds(['3', '3']).value).toEqual([3, 3]);
      expect(fixedWhy({ id: 1, name: 'P.SetPointValue', value: { k: 'num', v: 1 }, entity: 'IfcPropertyBoundedValue', editable: false, bounds: [] })).toBe('설정값은 위의 범위 줄에서 함께 고칩니다.');
    });

    // 38차
    const enter = (e: Element): void => void e.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    it('edits a range of dates as written, and keeps the order rule to numbers', async () => {
      const { h, cell, button } = show({ value: { k: 'text', v: '2026-01-01 ~ 2026-12-31' }, valueType: 'IFCDATE', entity: 'IfcPropertyBoundedValue', editable: true, bounds: ['2026-01-01', '2026-12-31', null] });
      button.click();
      const fields = [...cell.querySelectorAll('input')];
      expect(fields.map((x) => x.value)).toEqual(['2026-01-01', '2026-12-31', '']);
      fields[1]!.value = ' 2027-06-30 ';
      enter(fields[1]!);
      await vi.waitFor(() => expect(h.edit).toHaveBeenCalledTimes(1));
      expect(h.edit.mock.calls[0]![0]).toMatchObject({ value: { type: 'IFCDATE', value: ['2026-01-01', '2027-06-30', null], of: 'range' } });
      // 자정을 넘는 시간, 숫자처럼 보이는 이름
      expect(parseBounds(['22:00:00', '06:00:00'], undefined, true).value).toEqual(['22:00:00', '06:00:00']);
      expect([parseBounds(['10', '9'], undefined, true).value, parseBounds(['10', '9']).note]).toEqual([['10', '9'], '하한이 상한보다 큽니다']);
    });

    it('edits a table row by row: changes, adds and drops rows, and refuses half rows and repeated keys', async () => {
      const { h, cell, button } = show({ value: { k: 'list', v: [] }, entity: 'IfcPropertyTableValue', editable: true, table: { types: ['IFCLABEL', 'IFCLENGTHMEASURE'], units: ['', 'mm'], rows: [['A', 10], ['B', 20.5]] } });
      button.click();
      const fields = (): HTMLInputElement[] => [...cell.querySelectorAll('input')];
      expect(fields().map((x) => [x.getAttribute('aria-label'), x.value])).toEqual([['정의하는 값 1', 'A'], ['정의된 값 1', '10'], ['정의하는 값 2', 'B'], ['정의된 값 2', '20.5']]);
      expect([...cell.querySelectorAll('.edit-table > .sub')].map((x) => x.textContent)).toEqual(['정의하는 값', '정의된 값 (mm)']);
      expect([cell.querySelector('.note')!.textContent, document.activeElement]).toEqual(['줄을 지우려면 두 칸을 모두 비웁니다', fields()[0]]);
      const add = [...cell.querySelectorAll('button')].find((b) => b.textContent === '줄 추가')!;
      add.click();
      // 새 줄은 단추 앞에 붙고 초점이 간다
      expect([fields().length, document.activeElement === fields()[4], add.previousElementSibling === fields()[5]]).toEqual([6, true, true]);
      const err = (): string => cell.querySelector('.edit-err')!.textContent!;
      fields()[4]!.value = 'B';
      enter(fields()[4]!);
      await vi.waitFor(() => expect(err()).toBe('한 줄의 두 칸을 모두 채워 주세요'));
      fields()[5]!.value = '30 mm';
      enter(fields()[5]!);
      await vi.waitFor(() => expect(err()).toBe('정의하는 값이 겹칩니다'));
      fields()[4]!.value = 'C';
      fields()[2]!.value = '';
      fields()[3]!.value = '';
      enter(fields()[5]!);
      await vi.waitFor(() => expect(h.edit).toHaveBeenCalledTimes(1));
      expect(h.edit.mock.calls[0]![0]).toMatchObject({ c: 'setProp', prop: 'P', value: { type: 'IFCLABEL', defined: 'IFCLENGTHMEASURE', value: ['A', 10, 'C', 30], of: 'table' } });
    });
  });

  // 37차
  describe('relationships of the element', () => {
    const wall: RelationItem = { id: 20, name: '벽 <b>', cls: 'IfcWall', go: true };
    const view = (list: Parameters<typeof relationsView>[0]) => {
      const to = { select: vi.fn<(ids: readonly number[]) => void>(), selectGroup: vi.fn<(id: number) => void>() };
      const el = relationsView(list, to);
      document.body.append(el);
      const row = (kind: string) => el.querySelector<HTMLElement>(`tr[data-at="relations/${kind}"]`)!;
      const button = (text: string) => [...el.querySelectorAll('button')].find((b) => b.textContent === text)!;
      return { to, el, row, button };
    };

    it('puts them after the sets, and leaves the panel of an element without any as it was', () => {
      const { el } = view([{ kind: 'host', items: [wall] }]);
      const panel = propsView(wallInfo(), host(), 1, el);
      expect([...panel.querySelectorAll('details.set')].slice(-2).map((s) => s.querySelector('summary')!.textContent)).toEqual(['관계', '분류 추가']);
      el.remove();
      expect(propsView(wallInfo(), host(), 1, undefined).outerHTML).toBe(propsView(wallInfo(), host()).outerHTML);
    });

    it('goes to an element, shows names of the file untranslated, and says which one is missing or has no name', () => {
      const { to, row, button } = view([
        { kind: 'host', items: [wall] },
        { kind: 'fillers', items: [{ id: 30, name: '', cls: 'IfcDoor', go: true }, { id: 99, name: '', cls: '' }] },
      ]);
      expect(row('host').querySelector('th')!.textContent).toBe('구멍이 난 요소');
      expect(row('host').querySelector('[translate="no"]')!.textContent).toBe('벽 <b>');
      expect([...row('fillers').querySelectorAll('li')].map((x) => x.textContent)).toEqual(['#30IfcDoor', '없는 개체 #99']);
      expect(row('fillers').querySelectorAll('button')).toHaveLength(1);
      button('#30').click();
      expect(to.select.mock.calls).toEqual([[[30]]]);
    });

    it('selects the elements of a zone, also of the group around it, and shows documents with their number and place', () => {
      const { to, row, button } = view([
        { kind: 'zone', items: [{ id: 40, name: '임대 A', cls: 'IfcZone', members: 1200 }, { id: 41, name: '빈 존', cls: 'IfcZone', members: 0 }] },
        { kind: 'group', items: [{ id: 42, name: '묶음', cls: 'IfcGroup', members: 3, outer: true }] },
        { kind: 'document', items: [{ id: 50, name: '상세', cls: 'IfcDocumentReference', typed: true, detail: 'A-101 · https://a.b/c.pdf' }] },
      ]);
      expect([...row('zone').querySelectorAll('button')].map((b) => b.textContent)).toEqual([`요소 ${fmtCount(1200)}개 함께 고르기`]);
      expect(row('group').querySelector('.badge')!.textContent).toBe('상위');
      expect([row('document').querySelector('.badge')!.textContent, row('document').querySelector('.rel-detail')!.textContent, row('document').querySelector('button')]).toEqual(['형식에서', 'A-101 · https://a.b/c.pdf', null]);
      button('요소 3개 함께 고르기').click();
      expect(to.selectGroup.mock.calls).toEqual([[42]]);
    });

    it('shows ten of many parts first, the others with a button that keeps the focus in the list, and selects them all', () => {
      const items = Array.from({ length: 26 }, (_, i): RelationItem => ({ id: 100 + i, name: `켜 ${i + 1}`, cls: 'IfcBuildingElementPart', go: true }));
      const { to, row, button } = view([{ kind: 'parts', items }]);
      expect(row('parts').querySelectorAll('li')).toHaveLength(10);
      const all = button('26개 모두 보기');
      all.focus();
      all.click();
      expect([row('parts').querySelectorAll('li').length, document.activeElement!.textContent, all.isConnected]).toEqual([26, '켜 11', false]);
      button('26개 모두 고르기').click();
      expect(to.select.mock.calls).toEqual([[items.map((x) => x.id)]]);
    });
  });

  // 33차: 값이 빈 속성은 파일에 형이 없어 수와 예·아니요도 IFCLABEL로 적혔다
  describe('a property without a value', () => {
    const open = (name: string, likely?: string, likelyUnit?: string) => {
      const info = wallInfo();
      const p = info.sets[1]!.props[0]!;
      info.sets[1]!.props = [{ id: p.id, name, value: { k: 'none' }, entity: p.entity, editable: true, ...(likely ? { likely } : {}), ...(likelyUnit ? { likelyUnit } : {}) }];
      const h = host();
      const el = propsView(info, h);
      document.body.append(el);
      el.querySelector<HTMLButtonElement>('details.pset td.act button')!.click();
      const cell = el.querySelector('details.pset td.v')!;
      const kind = cell.querySelector<HTMLSelectElement>('select[aria-label="값 형식"]')!;
      const field = () => cell.querySelector<HTMLInputElement | HTMLSelectElement>(`[aria-label="${name}"]`)!;
      const pick = (type: string) => { kind.value = type; kind.dispatchEvent(new Event('change', { bubbles: true })); };
      const apply = async (value: string) => { field().value = value; field().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await Promise.resolve(); return h.edit.mock.calls.at(-1)?.[0]; };
      return { cell, kind, field, pick, apply };
    };

    it('asks for the type: text by default, and writes the value with the chosen one', async () => {
      const e = open('Empty A');
      expect(document.activeElement).toBe(e.field());
      expect([...e.kind.options].map((o) => o.textContent)).toEqual(['글', '예/아니요', '수', '정수']);
      expect(await e.apply('0.3')).toMatchObject({ value: { type: 'IFCLABEL', value: '0.3' } });
      const real = open('Empty D');
      real.field().value = '0.3';
      real.pick('IFCREAL');
      expect(real.field().value).toBe('0.3'); // 넣던 글은 남는다
      expect(await real.apply('0.3')).toMatchObject({ value: { type: 'IFCREAL', value: 0.3 } });
      const yes = open('Empty E');
      yes.pick('IFCBOOLEAN');
      expect([...(yes.field() as HTMLSelectElement).options].map((o) => o.textContent)).toEqual(['예', '아니요', '(값 없음)']);
      expect(yes.field().value).toBe(''); // 고르기 전에는 값이 없다
      expect(await yes.apply('false')).toMatchObject({ value: { type: 'IFCBOOLEAN', value: false } });
    });

    it('starts with the type the same property has elsewhere in the file, then with the last one chosen for it', async () => {
      const e = open('Empty B', 'IFCTHERMALTRANSMITTANCEMEASURE');
      expect(e.kind.value).toBe('IFCTHERMALTRANSMITTANCEMEASURE');
      expect(e.kind.selectedOptions[0]!.getAttribute('translate')).toBe('no');
      expect(await e.apply('0.24')).toMatchObject({ value: { type: 'IFCTHERMALTRANSMITTANCEMEASURE', value: 0.24 } });
      open('Empty C').pick('IFCINTEGER');
      expect(open('Empty C').kind.value).toBe('IFCINTEGER');
      expect(open('Empty C', 'IFCBOOLEAN').kind.value).toBe('IFCBOOLEAN');
    });

    it('puts the unit of the number in front of the type, where a narrow phone field still shows it (36차)', () => {
      const e = open('Empty F', 'IFCTHERMALTRANSMITTANCEMEASURE', 'W/(m²·K)');
      expect([...e.kind.options].map((o) => o.textContent)).toEqual(['W/(m²·K) · IFCTHERMALTRANSMITTANCEMEASURE', '글', '예/아니요', '수', '정수']);
      expect(e.kind.value).toBe('IFCTHERMALTRANSMITTANCEMEASURE');
    });

    it('leaves values that have a type, and the attributes of the element, as they were', () => {
      const info = wallInfo();
      const el = propsView(info, host());
      document.body.append(el);
      for (const b of el.querySelectorAll<HTMLButtonElement>('td.act button')) b.click();
      expect(el.querySelectorAll('.edit').length).toBe(3);
      expect(el.querySelector('select[aria-label="값 형식"]')).toBeNull();
    });
  });

  // 28차: 형식의 값을 고치면 고르지 않은 요소까지 바뀌는데 고치는 자리에는 알림이 없었다
  it('says before applying that a type value changes every element of the type, and nothing for a value of the element', () => {
    const el = propsView(wallInfo(), host());
    document.body.append(el);
    const open = (name: string): HTMLElement => {
      const row = [...el.querySelectorAll('tr')].find((r) => r.querySelector('th')?.textContent === name)!;
      row.querySelector<HTMLButtonElement>('td.act button')!.click();
      return row;
    };
    expect(open('FireRating').querySelector('td.v')!.textContent).toContain('형식의 값이라 같은 형식을 쓰는 요소 3개가 모두 바뀝니다(고르지 않은 요소에 따로 적은 값은 그대로)');
    expect(open('Name').querySelector('td.v')!.textContent).not.toContain('형식의 값');
  });

  // 28차: 한 줄 칸은 줄바꿈을 지우므로(HTML input 값 다듬기) 한 글자만 고쳐도 모든 줄이 붙은 글이 저장되었다
  // 29차: 가로로 든 휴대폰에서 안내가 패널 아래로 가려졌고, 초점이 칸으로 바로 가 화면 읽기에는 들리지 않았다
  it('scrolls the buttons and the translated note on a type value into view, and ties the note to the field', async () => {
    const el = propsView(wallInfo(), host());
    document.body.append(el);
    // 번역층처럼 붙은 뒤에 글을 바꾼다 — 굴릴 때는 바뀐 글의 높이여야 한다
    const translator = new MutationObserver(() => {
      const note = el.querySelector('td.v .note');
      if (note && !note.textContent!.startsWith('Dies')) note.textContent = 'Dies ist ein Wert des Typs.';
    });
    translator.observe(el, { subtree: true, childList: true });
    const log: string[] = [];
    const cell = el.querySelectorAll<HTMLElement>('details.pset td.v')[0]!;
    cell.scrollIntoView = (o) => void log.push(`${JSON.stringify(o)} ${cell.querySelectorAll('button').length} ${cell.querySelector('.note')!.textContent}`);
    el.querySelector<HTMLButtonElement>('details.pset td.act button')!.click();
    const input = cell.querySelector('input')!;
    expect(document.activeElement).toBe(input);
    expect(document.getElementById(input.getAttribute('aria-describedby')!)!.textContent).toBe('형식의 값이라 같은 형식을 쓰는 요소 3개가 모두 바뀝니다(고르지 않은 요소에 따로 적은 값은 그대로)');
    input.scrollIntoView = () => void log.push('넣는 칸');
    await Promise.resolve();
    translator.disconnect();
    expect(log).toEqual(['{"block":"nearest"} 2 Dies ist ein Wert des Typs.', '넣는 칸']);
  });

  // 30차: 안내의 id가 하나라, 칸 둘을 함께 열면 둘째 칸의 설명이 첫 칸의 안내를 가리켰다. 연 칸의 연필을 다시 누르면 넣던 글이 사라졌다
  it('ties each open field to its own note, and keeps the typed text when the pencil of an open field is pressed again', () => {
    const el = propsView(wallInfo(), host());
    document.body.append(el);
    const rows = [...el.querySelectorAll<HTMLElement>('details.pset tr')].filter((r) => r.querySelector('td.act button'));
    expect(rows.length).toBeGreaterThan(1);
    for (const r of rows) r.querySelector<HTMLButtonElement>('td.act button')!.click();
    const field = (r: HTMLElement) => r.querySelector<HTMLInputElement | HTMLSelectElement>('td.v input, td.v select')!;
    for (const r of rows) expect(r.contains(document.getElementById(field(r).getAttribute('aria-describedby')!))).toBe(true);
    const [first, last] = [rows[0]!, rows.at(-1)!];
    const input = field(first);
    input.value = '90';
    field(last).focus();
    first.querySelector<HTMLButtonElement>('td.act button')!.click();
    expect(field(first)).toBe(input);
    expect(input.value).toBe('90');
    expect(document.activeElement).toBe(input);
    // Esc 한 번이면 처음 값으로
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(first.querySelector('td.v')!.textContent).toBe('1HR');
  });

  // 29차: 두 세트의 열쇠가 같아, 둘째 세트를 고치면 접어 둔 첫 세트가 펼쳐지고 초점이 첫 세트로 갔다
  it('keeps the fold and the focus of two sets with the same name apart when the panel is drawn again', () => {
    const info = wallInfo();
    info.sets.splice(2, 0, { ...info.sets[1]!, id: 60, props: info.sets[1]!.props.map((p) => ({ ...p, id: p.id + 30 })) });
    const box = document.createElement('div');
    document.body.append(box);
    box.append(propsView(info, host()));
    const sets = () => [...box.querySelectorAll<HTMLDetailsElement>('details.pset')];
    expect(sets()).toHaveLength(2);
    for (const [fold, focus] of [[0, 1], [1, 0]] as const) {
      sets()[fold]!.open = false;
      sets()[focus]!.open = true;
      sets()[focus]!.querySelector<HTMLButtonElement>('td.act button')!.focus();
      replaceProps(box, propsView(info, host()));
      expect(sets().map((d) => d.open)).toEqual(fold === 0 ? [false, true] : [true, false]);
      expect(sets()[focus]!.contains(document.activeElement)).toBe(true);
    }
  });

  it('edits a text with line breaks in a multi-line field: Enter adds a line, Ctrl+Enter applies, CR LF stays CR LF', async () => {
    const info = wallInfo();
    info.sets[1]!.props[0]!.value = { k: 'text', v: '첫 줄\r\n둘째 줄' };
    const h = host();
    const el = propsView(info, h);
    document.body.append(el);
    const row = [...el.querySelectorAll('tr')].find((r) => r.querySelector('th')?.textContent === 'FireRating')!;
    row.querySelector<HTMLButtonElement>('td.act button')!.click();
    const area = row.querySelector<HTMLTextAreaElement>('textarea.edit-input')!;
    expect(area.value).toBe('첫 줄\n둘째 줄');
    area.value = '첫 줄\n셋째 줄';
    area.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(h.edit).not.toHaveBeenCalled();
    area.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true }));
    await Promise.resolve();
    expect(h.edit.mock.calls[0]![0]).toMatchObject({ c: 'setProp', prop: 'FireRating', value: { type: 'IFCLABEL', value: '첫 줄\r\n셋째 줄' } });
  });

  // 28차: 둘 다 「알 수 없음」이고 값을 비워($), IfcLogical의 알 수 없음(.U.)을 그대로 적용해도 값과 형식이 사라졌다
  it('keeps UNKNOWN as a value of IfcLogical and clears IfcBoolean, naming the empty choice accordingly', () => {
    const bool = (valueType: string) => ({ id: 9, name: 'X', value: { k: 'bool', v: null }, entity: 'IFCPROPERTYSINGLEVALUE', valueType, editable: true }) as const;
    expect(parseInput(bool('IFCLOGICAL'), '')).toEqual({ value: 'U' });
    expect(parseInput(bool('IFCBOOLEAN'), '')).toEqual({ value: null });
    for (const [type, text] of [['IFCLOGICAL', '알 수 없음'], ['IFCBOOLEAN', '(값 없음)']] as const) {
      const info = wallInfo();
      info.sets[1]!.props[1] = bool(type);
      const el = propsView(info, host());
      const row = [...el.querySelectorAll('tr')].find((r) => r.querySelector('th')?.textContent === 'X')!;
      row.querySelector<HTMLButtonElement>('td.act button')!.click();
      expect([...row.querySelectorAll('option')].map((o) => o.textContent)).toEqual(['예', '아니요', text]);
    }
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
    expect(parseInput(num, '2.5')).toEqual({ value: 2.5 });
    expect(parseInput(num, 'abc')).toEqual({ note: '수를 넣어 주세요' });
    expect(parseInput(num, '')).toEqual({ value: null });
    // 글로 적는 형은 이름에 MEASURE가 들어도 글(26차 — 전에는 수만 받았다)
    expect(parseInput({ ...num, value: { k: 'text', v: '약 30 mm' }, valueType: 'IfcDescriptiveMeasure' }, '약 1,200 mm')).toEqual({ value: '약 1,200 mm' });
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
    expect([...rows].map((r) => [r.querySelector('th')!.textContent, r.querySelector('td.v')!.textContent, !!r.querySelector('td.act button[title="값 고치기"]')])).toEqual([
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
    // 25차: 「첫 요소」라고 적었는데 보이는 것은 마지막에 고른 요소(IfcApp.select의 primary)다
    expect(el.querySelector('.note')!.textContent).toContain('3개를 골랐습니다. 마지막에 고른 요소의 속성을 보입니다');
    // 35차: 함께 고른 층·실은 고치는 대상이 아닌데도 「모두에 적용」이라 했다
    expect(el.querySelector('.note')!.textContent).toContain('고친 값은 함께 고른 층·실 같은 공간 구조를 뺀 1개에 적용됩니다');
    const all = propsView(wallInfo(), { ...host(), targets: () => [10, 11, 12] }, 3);
    expect(all.querySelector('.note')!.textContent).toContain('고친 값은 고른 요소 모두에 적용됩니다');
  });

  // 35차: 고른 요소의 형식이 여럿이면 보인 요소의 형식을 쓰는 수만 알렸다
  it('counts the elements of every type in the selection for a type value, and says nothing when no other element changes', () => {
    const types = [
      { id: 50, cls: 1, name: 'T1', instances: Uint32Array.of(10, 11, 12) },
      { id: 54, cls: 1, name: 'T2', instances: Uint32Array.of(13, 14) },
      { id: 56, cls: 1, name: 'T3', instances: Uint32Array.of(20) },
    ];
    expect([[10], [10, 13], [10, 13, 15], [20], [15], []].map((ids) => withSameType(types, ids))).toEqual([3, 5, 6, 1, 1, 0]);
    const note = (targets: number[]): string | undefined => {
      const el = propsView(wallInfo(), { ...host(), targets: () => targets, reach: () => withSameType(types, targets) }, targets.length);
      const row = [...el.querySelectorAll('tr')].find((r) => r.querySelector('th')?.textContent === 'FireRating')!;
      row.querySelector<HTMLButtonElement>('td.act button')!.click();
      return /요소 (\d+)개가/.exec(row.querySelector('td.v')!.textContent!)?.[1];
    };
    expect([note([10]), note([13, 10]), note([10, 11, 12])]).toEqual(['3', '5', undefined]);
  });
});

/** 모델 워커 대역: 메시지를 같은 스레드의 ModelSession(실제 해석·모델 색인·질의)에 넘긴다(답은 다음 시계 차례에) */
class SessionWorker implements WorkerLike {
  onmessage: ((ev: MessageEvent) => unknown) | null = null;
  onerror: ((ev: ErrorEvent) => unknown) | null = null;
  onmessageerror: ((ev: MessageEvent) => unknown) | null = null;
  terminated = false;
  private readonly session = new ModelSession((data) => {
    setTimeout(() => {
      if (!this.terminated) this.onmessage?.({ data } as MessageEvent);
    }, 0);
  });
  postMessage(message: unknown): void {
    void Promise.resolve().then(() => this.session.receive(message as ToModel));
  }
  terminate(): void {
    this.terminated = true;
  }
}

const gid = (n: number) => '0' + String(n).padStart(21, '0');
/** 각도 단위가 도(IfcConversionBasedUnit DEGREE)인 IFC4: 형상 있는 벽 둘에 각도·범위·큰 정수·큰 길이 속성과 길이 수량 */
const NUMBERS_IFC = `ISO-10303-21;
HEADER;
FILE_DESCRIPTION(('ViewDefinition [ReferenceView]'),'2;1');
FILE_NAME('numbers.ifc','2026-12-21T00:00:00',(''),(''),'OpenCAD','OpenCAD','');
FILE_SCHEMA(('IFC4'));
ENDSEC;
DATA;
#1=IFCPROJECT('${gid(1)}',$,'P',$,$,$,$,(#20),#10);
#10=IFCUNITASSIGNMENT((#11,#13));
#11=IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.);
#12=IFCSIUNIT(*,.PLANEANGLEUNIT.,$,.RADIAN.);
#13=IFCCONVERSIONBASEDUNIT(#14,.PLANEANGLEUNIT.,'DEGREE',#15);
#14=IFCDIMENSIONALEXPONENTS(0,0,0,0,0,0,0);
#15=IFCMEASUREWITHUNIT(IFCPLANEANGLEMEASURE(0.0174532925199433),#12);
#20=IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,#21,$);
#21=IFCAXIS2PLACEMENT3D(#22,$,$);
#22=IFCCARTESIANPOINT((0.,0.,0.));
#23=IFCGEOMETRICREPRESENTATIONSUBCONTEXT('Body','Model',*,*,*,*,#20,$,.MODEL_VIEW.,$);
#24=IFCDIRECTION((0.,0.,1.));
#30=IFCSITE('${gid(30)}',$,'Site',$,$,$,$,$,.ELEMENT.,$,$,$,$,$);
#40=IFCBUILDING('${gid(40)}',$,'B',$,$,$,$,$,.ELEMENT.,$,$,$);
#50=IFCBUILDINGSTOREY('${gid(50)}',$,'1F',$,$,$,$,$,.ELEMENT.,0.);
#60=IFCRELAGGREGATES('${gid(60)}',$,$,$,#1,(#30));
#61=IFCRELAGGREGATES('${gid(61)}',$,$,$,#30,(#40));
#62=IFCRELAGGREGATES('${gid(62)}',$,$,$,#40,(#50));
#100=IFCWALL('${gid(100)}',$,'W1',$,$,#102,#103,$,.STANDARD.);
#101=IFCWALL('${gid(101)}',$,'W2',$,$,#102,#104,$,.STANDARD.);
#102=IFCLOCALPLACEMENT($,#21);
#103=IFCPRODUCTDEFINITIONSHAPE($,$,(#111));
#104=IFCPRODUCTDEFINITIONSHAPE($,$,(#111));
#111=IFCSHAPEREPRESENTATION(#23,'Body','SweptSolid',(#112));
#112=IFCEXTRUDEDAREASOLID(#113,#21,#24,3000.);
#113=IFCRECTANGLEPROFILEDEF(.AREA.,$,$,5000.,200.);
#120=IFCRELCONTAINEDINSPATIALSTRUCTURE('${gid(120)}',$,$,$,(#100,#101),#50);
#130=IFCPROPERTYSET('${gid(130)}',$,'Pset_X',$,(#131,#133,#134,#135,#136));
#131=IFCPROPERTYSINGLEVALUE('PitchAngle',$,IFCPLANEANGLEMEASURE(30.),$);
#133=IFCPROPERTYSINGLEVALUE('Count',$,IFCINTEGER(1234567),$);
#134=IFCPROPERTYSINGLEVALUE('Len',$,IFCLENGTHMEASURE(1234567.8),$);
#135=IFCPROPERTYSINGLEVALUE('Huge',$,IFCLENGTHMEASURE(2.5E9),$);
#136=IFCPROPERTYBOUNDEDVALUE('Range',$,IFCPLANEANGLEMEASURE(40.),IFCPLANEANGLEMEASURE(10.),$,$);
#132=IFCRELDEFINESBYPROPERTIES('${gid(132)}',$,$,$,(#100,#101),#130);
#140=IFCELEMENTQUANTITY('${gid(140)}',$,'Qto_WallBaseQuantities',$,$,(#141));
#141=IFCQUANTITYLENGTH('Length',$,$,1234567.,$);
#142=IFCRELDEFINESBYPROPERTIES('${gid(142)}',$,$,$,(#100,#101),#140);
ENDSEC;
END-ISO-10303-21;
`;

describe('numbers typed in (26차)', () => {
  // 전에는 첫 쉼표를 언어와 상관없이 소수점으로 바꿔 「1,200」이 알림 없이 1.2였다
  it('reads commas the way the screen language writes numbers, and says how it read them', () => {
    const thousand = '쉼표를 천 단위로 읽음: ';
    const odd = '쉼표는 천 단위에만 쓰고 소수점은 마침표로 넣어 주세요(예: 1,200.5)';
    for (const code of ['ko', 'en', 'ja', 'zh-CN']) {
      setScreenLanguage(code);
      const got = Object.fromEntries(['1200', '1.2', '1,200', '-1,234,567.5', '1,2', '0,200', '1,20', '1.200,5', '１，２００', '−3'].map((t) => [t, readNumber(t)]));
      expect(got, code).toEqual({
        '1200': { v: 1200 },
        '1.2': { v: 1.2 },
        '1,200': { v: 1200, note: `${thousand}1200` },
        '-1,234,567.5': { v: -1234567.5, note: `${thousand}-1234567.5` },
        '1,2': { note: odd },
        '0,200': { note: odd },
        '1,20': { note: odd },
        '1.200,5': { note: odd },
        '１，２００': { v: 1200, note: `${thousand}1200` },
        '−3': { v: -3 },
      });
    }
    setScreenLanguage('de');
    const wrong = '소수점은 쉼표나 마침표 하나로 넣어 주세요(예: 1200,5)';
    expect(Object.fromEntries(['1200', '1.2', '1,2', '1,200', '1.200', '1.200,5', '1.200.000', '1,200.5', '1,200,000'].map((t) => [t, readNumber(t)]))).toEqual({
      '1200': { v: 1200 },
      '1.2': { v: 1.2 },
      '1,2': { v: 1.2, note: '쉼표를 소수점으로 읽음: 1.2' },
      '1,200': { v: 1.2, note: '쉼표를 소수점으로 읽음: 1.2' },
      // 화면이 소수점을 마침표로 보이므로(「1.234 m」) 마침표 하나는 소수점이고, 달리 읽힐 수 있어 알린다
      '1.200': { v: 1.2, note: '마침표를 소수점으로 읽음: 1.2' },
      '1.200,5': { v: 1200.5, note: '쉼표를 소수점으로 읽음: 1200.5' },
      '1.200.000': { v: 1200000, note: '마침표를 천 단위로 읽음: 1200000' },
      '1,200.5': { note: wrong },
      '1,200,000': { note: wrong },
    });
    expect(uiText(readNumber('1.200').note!)).toBe('Punkt als Dezimaltrennzeichen gelesen: 1.2');
  });

  it('reads back every text the app shows for a number in every language', () => {
    for (const code of ['ko', 'en', 'ja', 'zh-CN', 'de']) {
      setScreenLanguage(code);
      for (const v of [0, 5, -12.5, 1.234, 1200, 1234567, 2.5e9, 1e-7, 1.5e21]) expect(readNumber(String(v)).v, `${code} ${v}`).toBe(v);
      // 값 칸의 글(수와 단위)도 그대로
      for (const [v, unit] of [[1200, 'mm'], [1.234, 'm'], [30, '°'], [2.88, 'm³'], [21, '°C']] as const) expect(readNumber(fmtValue({ k: 'num', v, unit }), unit).v, `${code} ${v} ${unit}`).toBe(v);
      // 다른 단위는 넘겨짚지 않는다
      expect(readNumber('3 cm', 'm')).toEqual({ note: '수를 넣어 주세요' });
    }
  });
});

describe('number and angle text with the real model session', () => {
  it('shows how it reads a typed comma before applying, refuses what it cannot read, and writes that value into the IFC', async () => {
    document.body.innerHTML = '<div id="app"></div>';
    const root = document.getElementById('app')!;
    const app = new IfcApp(root, { client: new ModelClient({ createModelWorker: () => new SessionWorker() }), noViewer: true });
    app.mount();
    await expect(app.openFile(new Blob([NUMBERS_IFC]), 'numbers.ifc')).resolves.toBe(true);
    app.select([100, 101]);
    const shown = (prop: string) => [...root.querySelectorAll('.props tr')].find((r) => r.querySelector('th')?.textContent === prop)!;
    await until(() => root.querySelector('.props-title'));
    const typed = (prop: string, text: string): { cell: Element; enter: () => void } => {
      const cell = shown(prop);
      if (!cell.querySelector('input')) cell.querySelector<HTMLButtonElement>('td.act button')!.click();
      const input = cell.querySelector('input')!;
      input.value = text;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      return { cell, enter: () => void input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })) };
    };
    const note = (cell: Element) => cell.querySelector('.edit [role="status"]')!.textContent;
    const error = (cell: Element) => cell.querySelector('.edit [role="alert"]')!.textContent;
    const odd = typed('Len', '1,2');
    expect([note(odd.cell), error(odd.cell)]).toEqual(['', '']);
    odd.enter();
    expect(error(odd.cell)).toBe('쉼표는 천 단위에만 쓰고 소수점은 마침표로 넣어 주세요(예: 1,200.5)');
    const len = typed('Len', '1,200 mm');
    expect([note(len.cell), error(len.cell)]).toEqual(['쉼표를 천 단위로 읽음: 1200', '']);
    len.enter();
    await until(() => shown('Len').querySelector('td.v')!.textContent === '1200 mm');
    typed('Count', '12,345').enter();
    await until(() => shown('Count').querySelector('td.v')!.textContent === '12345');
    const { file } = await app.client.save({ zip: false, touchHeader: false }, () => undefined);
    const text = new TextDecoder().decode(await readBytes(file));
    expect(text).toContain("IFCPROPERTYSINGLEVALUE('Len',$,IFCLENGTHMEASURE(1200.),$)");
    expect(text).toContain("IFCPROPERTYSINGLEVALUE('Count',$,IFCINTEGER(12345),$)");
    app.closeToStart();
  });

  it('compares with the number typed in a search, not with the digits before its comma', async () => {
    document.body.innerHTML = '<div id="app"></div>';
    const root = document.getElementById('app')!;
    const app = new IfcApp(root, { client: new ModelClient({ createModelWorker: () => new SessionWorker() }), noViewer: true });
    app.mount();
    await expect(app.openFile(new Blob([NUMBERS_IFC]), 'numbers.ifc')).resolves.toBe(true);
    const panel = root.querySelector('.search')!;
    const kind = panel.querySelector<HTMLSelectElement>('select[aria-label="조건 종류"]')!;
    kind.value = 'prop';
    kind.dispatchEvent(new Event('change'));
    const field = (name: string) => panel.querySelector<HTMLInputElement | HTMLSelectElement>(`[aria-label="${name}"]`)!;
    field('속성 세트').value = 'Pset_X';
    field('속성 이름').value = 'Count';
    const status = panel.querySelector('[role="status"]')!;
    const find = async (op: string, value: string): Promise<string> => {
      field('비교').value = op;
      field('값').value = value;
      [...panel.querySelectorAll('button')].find((b) => b.textContent === '찾기')!.click();
      await until(() => status.textContent !== '찾는 중…');
      return status.textContent!;
    };
    // 벽 둘의 Count는 1234567. 전에는 「1,500,000」을 1로 읽어 둘 다 찾았다
    expect(await find('>', '1,200,000')).toBe('2개를 찾았습니다');
    expect(await find('>', '1,500,000')).toBe('맞는 요소가 없습니다');
    expect(await find('=', '1,234,567')).toBe('2개를 찾았습니다');
    expect(await find('!=', '1,234,567')).toBe('맞는 요소가 없습니다');
    expect(await find('>', '1,2')).toBe('쉼표는 천 단위에만 쓰고 소수점은 마침표로 넣어 주세요(예: 1,200.5)');
    // 27차: 채우다 만 줄은 빼고 찾지 않고 알린다(전에는 나머지 조건의 결과가 나왔다)
    const half = '속성 조건 줄에 빈칸이 있습니다. 채우거나 그 줄을 빼 주세요';
    expect(await find('=', '')).toBe(half);
    field('속성 세트').value = '';
    expect(await find('=', '3')).toBe(half);
    [...panel.querySelectorAll('button')].find((b) => b.textContent === '조건 더하기')!.click();
    [...panel.querySelectorAll<HTMLInputElement>('[aria-label="찾을 글"]')].at(-1)!.value = 'wall';
    expect(await find('=', '3')).toBe(half);
    // 손대지 않은 줄은 그대로 넘어간다
    field('속성 이름').value = '';
    expect(await find('=', '')).toMatch(/개를 찾았습니다|맞는 요소가 없습니다/);
    app.closeToStart();
  });

  it('shows the same numbers and angle text in the property panel as the colour legend, the schedule preview and its CSV', async () => {
    document.body.innerHTML = '<div id="app"></div>';
    const root = document.getElementById('app')!;
    const app = new IfcApp(root, { client: new ModelClient({ createModelWorker: () => new SessionWorker() }), noViewer: true });
    app.mount();
    await expect(app.openFile(new Blob([NUMBERS_IFC]), 'numbers.ifc')).resolves.toBe(true);
    app.select([100]);
    await until(() => root.querySelector('.props-title'));
    const panel = new Map([...root.querySelectorAll('.props tr')].map((r) => [r.querySelector('th')?.textContent, r.querySelector('td.v')?.textContent]));
    // 6차: 전에는 각도만 「30 °」로 띄우고(범례·일람표 「30°」), 유효 숫자 6자리로 줄여 정수 자리를 바꿨다(1234567 → 1234570, 25억 → 2.500e+9)
    const props = { PitchAngle: '30°', Range: '10 ~ 40°', Count: '1234567', Len: '1234568 mm', Huge: '2500000000 mm', Length: '1234567 mm' };
    expect(Object.fromEntries(Object.keys(props).map((k) => [k, panel.get(k)]))).toEqual(props);
    // 색칠 범례는 같은 값을 같은 글로 보인다(벽 둘이 한 무리)
    const legend = async (path: PropPath): Promise<string[]> => {
      await (app as unknown as { colorBy(p: PropPath): Promise<void> }).colorBy(path);
      return [...root.querySelectorAll('.legend-item .ftext')].map((e) => e.textContent!);
    };
    for (const prop of ['PitchAngle', 'Range', 'Count', 'Len', 'Huge'] as const) expect(await legend({ pset: 'Pset_X', prop }), prop).toEqual([props[prop]]);
    expect(await legend({ qto: 'Qto_WallBaseQuantities', q: 'Length' })).toEqual([props.Length]);
    // 일람표 미리 보기의 수와 합계도 CSV처럼 정수 자리를 지킨다(전에는 합계 2469134가 미리 보기에서 2469130)
    await (app as unknown as { openSchedule(): Promise<void> }).openSchedule();
    const dlg = document.querySelector('dialog')!;
    dlg.querySelectorAll<HTMLInputElement>('.checks input').forEach((c) => (c.checked = false));
    dlg.querySelector<HTMLInputElement>('input[aria-label="열 더하기"]')!.value = 'Name, Pset_X.PitchAngle, Pset_X.Count, Pset_X.Len, Pset_X.Huge';
    dlg.querySelector<HTMLInputElement>('input[aria-label="합계"]')!.value = 'Qto_WallBaseQuantities.Length';
    const result = { value: null as ScheduleResult | null };
    const ask = app.client.schedule.bind(app.client);
    app.client.schedule = async (spec) => (result.value = await ask(spec));
    [...dlg.querySelectorAll('button')].find((b) => b.textContent === '미리 보기')!.click();
    await until(() => dlg.querySelector('table'));
    const cells = (sel: string) => [...dlg.querySelectorAll(sel)].map((r) => [...r.children].map((c) => c.textContent));
    expect(cells('thead tr')).toEqual([['Name', 'Pset_X.PitchAngle (°)', 'Pset_X.Count', 'Pset_X.Len (mm)', 'Pset_X.Huge (mm)', 'Qto_WallBaseQuantities.Length (mm)']]);
    expect(cells('tbody tr').filter((r) => r[0]?.startsWith('W'))).toEqual([
      ['W1', '30', '1234567', '1234568', '2500000000', '1234567'],
      ['W2', '30', '1234567', '1234568', '2500000000', '1234567'],
    ]);
    expect(cells('tfoot tr')).toEqual([['합계', '', '', '', '', '2469134']]);
    const csv = scheduleCsv(result.value!).split('\r\n');
    expect(csv.filter((l) => l.startsWith('W1') || l.startsWith('합계'))).toEqual(['W1,30,1234567,1234567.8,2500000000,1234567', '합계,,,,,2469134']);
  });
});

/**
 * 층 다섯(파일 차례 1F · 2F · B1 · Roof · Annex — 높이 0 · 3 · −3 · 6 m · 모름)에 형상 있는 벽 3 · 2 · 2 · 1 · 1과 층 없는 벽 하나.
 * 벽 둘에 내화 등급, 벽 둘에 같은 개수의 길이(1000 mm · 200 mm)
 */
function legendIfc(): string {
  const storeys: [string, string, number][] = [
    ['1F', '0.', 3],
    ['2F', '3000.', 2],
    ['B1', '-3000.', 2],
    ['Roof', '6000.', 1],
    ['Annex', '$', 1],
  ];
  const lines = [
    `#1=IFCPROJECT('${gid(1)}',$,'P',$,$,$,$,(#20),#10);`,
    '#10=IFCUNITASSIGNMENT((#11));',
    '#11=IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.);',
    "#20=IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,#21,$);",
    '#21=IFCAXIS2PLACEMENT3D(#22,$,$);',
    '#22=IFCCARTESIANPOINT((0.,0.,0.));',
    "#23=IFCGEOMETRICREPRESENTATIONSUBCONTEXT('Body','Model',*,*,*,*,#20,$,.MODEL_VIEW.,$);",
    '#24=IFCDIRECTION((0.,0.,1.));',
    `#30=IFCSITE('${gid(30)}',$,'Site',$,$,$,$,$,.ELEMENT.,$,$,$,$,$);`,
    `#40=IFCBUILDING('${gid(40)}',$,'B',$,$,$,$,$,.ELEMENT.,$,$,$);`,
    `#60=IFCRELAGGREGATES('${gid(60)}',$,$,$,#1,(#30));`,
    `#61=IFCRELAGGREGATES('${gid(61)}',$,$,$,#30,(#40));`,
    `#62=IFCRELAGGREGATES('${gid(62)}',$,$,$,#40,(${storeys.map((_, i) => `#${1000 + 100 * i}`).join(',')}));`,
    '#102=IFCLOCALPLACEMENT($,#21);',
    '#103=IFCPRODUCTDEFINITIONSHAPE($,$,(#111));',
    "#111=IFCSHAPEREPRESENTATION(#23,'Body','SweptSolid',(#112));",
    '#112=IFCEXTRUDEDAREASOLID(#113,#21,#24,3000.);',
    '#113=IFCRECTANGLEPROFILEDEF(.AREA.,$,$,5000.,200.);',
    `#900=IFCWALL('${gid(900)}',$,'W-Site',$,$,#102,#103,$,.STANDARD.);`,
    `#901=IFCRELCONTAINEDINSPATIALSTRUCTURE('${gid(901)}',$,$,$,(#900),#40);`,
    `#3000=IFCPROPERTYSET('${gid(3000)}',$,'Pset_WallCommon',$,(#3001));`,
    "#3001=IFCPROPERTYSINGLEVALUE('FireRating',$,IFCLABEL('2HR'),$);",
    `#3002=IFCRELDEFINESBYPROPERTIES('${gid(3002)}',$,$,$,(#1010,#1110),#3000);`,
    `#3010=IFCPROPERTYSET('${gid(3010)}',$,'Pset_X',$,(#3011));`,
    "#3011=IFCPROPERTYSINGLEVALUE('Len',$,IFCLENGTHMEASURE(1000.),$);",
    `#3012=IFCRELDEFINESBYPROPERTIES('${gid(3012)}',$,$,$,(#1010),#3010);`,
    `#3020=IFCPROPERTYSET('${gid(3020)}',$,'Pset_X',$,(#3021));`,
    "#3021=IFCPROPERTYSINGLEVALUE('Len',$,IFCLENGTHMEASURE(200.),$);",
    `#3022=IFCRELDEFINESBYPROPERTIES('${gid(3022)}',$,$,$,(#1011),#3020);`,
  ];
  storeys.forEach(([name, elev, n], i) => {
    const s = 1000 + 100 * i;
    lines.push(`#${s}=IFCBUILDINGSTOREY('${gid(s)}',$,'${name}',$,$,$,$,$,.ELEMENT.,${elev});`);
    const walls = Array.from({ length: n }, (_, k) => s + 10 + k);
    for (const w of walls) lines.push(`#${w}=IFCWALL('${gid(w)}',$,'W-${name}-${w - s - 10}',$,$,#102,#103,$,.STANDARD.);`);
    lines.push(`#${s + 50}=IFCRELCONTAINEDINSPATIALSTRUCTURE('${gid(s + 50)}',$,$,$,(${walls.map((w) => `#${w}`).join(',')}),#${s});`);
  });
  return `ISO-10303-21;
HEADER;
FILE_DESCRIPTION(('ViewDefinition [ReferenceView]'),'2;1');
FILE_NAME('legend.ifc','2026-12-21T00:00:00',(''),(''),'OpenCAD','OpenCAD','');
FILE_SCHEMA(('IFC4'));
ENDSEC;
DATA;
${lines.join('\n')}
ENDSEC;
END-ISO-10303-21;
`;
}

describe('colour legend order with the real model session (14차)', () => {
  it('lists storeys from the lowest up like the schedule, keeps the worker order and puts elements without a value last as 「(값 없음)」', async () => {
    document.body.innerHTML = '<div id="app"></div>';
    const root = document.getElementById('app')!;
    const app = new IfcApp(root, { client: new ModelClient({ createModelWorker: () => new SessionWorker() }), noViewer: true });
    app.mount();
    await expect(app.openFile(new Blob([legendIfc()]), 'legend.ifc')).resolves.toBe(true);
    const legend = async (path: PropPath): Promise<string[]> => {
      await (app as unknown as { colorBy(p: PropPath): Promise<void> }).colorBy(path);
      return [...root.querySelectorAll('.legend-item')].map((b) => `${b.querySelector('.ftext, .dim')!.textContent} ${b.querySelector('.count')!.textContent}`);
    };
    // 전에는 개수 · 글자순 [1F 3, 2F 2, B1 2, Annex 1, Roof 1, 값 없음 1] — 층 목록·일람표 층 줄(B1 · 1F · 2F · Roof · Annex)과 달랐다
    expect(await legend({ storey: true })).toEqual(['B1 2', '1F 3', '2F 2', 'Roof 1', 'Annex 1', '(값 없음) 1']);
    // 값 없는 요소는 개수가 많아도 맨 끝(전에는 [값 없음 8, 2HR 2] — 워커의 「값 없음」 글을 앱이 빈 값으로 알아보지 못해 팔레트 색·개수 차례로 섞임)
    expect(await legend({ pset: 'Pset_WallCommon', prop: 'FireRating' })).toEqual(['2HR 2', '(값 없음) 8']);
    // 같은 개수인 수는 작은 것부터(워커 차례 — 전에는 앱이 글자순으로 다시 늘어놓아 [1000 mm, 200 mm])
    expect(await legend({ pset: 'Pset_X', prop: 'Len' })).toEqual(['200 mm 1', '1000 mm 1', '(값 없음) 8']);
    // 「(값 없음)」은 화면 글(번역층이 옮김 — 파일 글 칸 translate="no" 밖)
    const none = root.querySelector('.legend-item .dim')!;
    expect(none.closest('[translate="no"]')).toBeNull();
    expect(root.querySelectorAll('.legend-item .ftext')).toHaveLength(2);
  });
});
