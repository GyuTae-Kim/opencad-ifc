// @vitest-environment jsdom
/** 간섭 탭의 「관통 자리」(47차 — passview.ts): 찾기, 목록과 거르기, 구멍의 여유, 3D에서 짚기, CSV·이슈, 겹친 곳으로 잇기 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import '../../site/i18n.mjs';
import { readBytes } from '../../src/app/app';
import { Cancelled, ModelClient } from '../../src/app/client';
import type { LapSolid } from '../../src/contracts';
import { until } from './fakes';
import { button, groups, notes, panel, pick, rowId, rows, save, start } from './clashes';
import { file, type Part } from './house';

vi.mock('../../src/ifc/geom/jobs', async (load) => (await import('./roomy')).roomy(await load()));

afterEach(() => {
  document.body.innerHTML = '';
  localStorage.clear();
  vi.unstubAllGlobals();
});

const ARCH = file(
  [
    { g: 20, name: '벽', at: [0, 0, 0], size: [6000, 200, 3000], cuts: [{ g: 520, at: [2900, -50, 900], size: [300, 300, 400] }, { g: 521, at: [4900, -50, 0], size: [900, 300, 2100] }] },
    { g: 21, name: '바닥', cls: 'IFCSLAB', storey: 2, at: [0, 200, -150], size: [6000, 5000, 150] },
  ],
  { axes: [['A', 0, 100, 6000, 100], ['1', 0, 0, 0, 6000]] },
);
const pipe = (g: number, name: string, x: number, z: number, length = 1200, o: Partial<Part> = {}): Part => ({ g, name, cls: 'IFCPIPESEGMENT', at: [x, -500, z], turn: 90, round: 55, size: [length, 1, 1], ...o });
const MEP = file([
  pipe(30, '막힘', 1000, 1000),
  pipe(31, '빔', 3050, 1100),
  pipe(32, '걸림', 3180, 1100),
  { g: 33, name: '덕트', cls: 'IFCDUCTSEGMENT', at: [1500, -500, 2200], size: [400, 1200, 300] },
  pipe(34, '빗금', 4200, 1500, 1700, { turn: 60 }),
  pipe(35, '문 자리', 5300, 1000),
  pipe(36, '입상관', 2000, 500, 4000, { axes: [[0, 0, 1], [0, 1, 0]], at: [2000, 3000, 500], round: 50 }),
  pipe(38, '박힌 관', 2500, 500, 600),
]);

/** 줄마다 크기·상태·부재·설비 */
const lines = (): string[] => rows().map((r) => [...r.querySelectorAll('.badge'), ...r.querySelectorAll('.name')].map((x) => x.textContent).join(' '));
const row = (name: string): HTMLElement => rows().find((r) => r.textContent!.includes(name))!;
/** 줄을 펼친다 */
const open = (name: string): HTMLElement => {
  const li = row(name).closest('li')!;
  if (!li.querySelector('.compare-detail')) row(name).click();
  return li;
};
const cells = (at: ParentNode): Record<string, string> => Object.fromEntries([...at.querySelectorAll('tr')].map((r) => [r.querySelector('th')!.textContent!, r.querySelector('td')!.textContent!]));
const spare = (): HTMLInputElement => panel().querySelector<HTMLInputElement>('[aria-describedby="pass-said"]')!;
const slack = (v: string): void => {
  spare().value = v;
  spare().dispatchEvent(new Event('change', { bubbles: true }));
};
async function through() {
  const got = await start(ARCH, MEP);
  button('관통 자리').click();
  await got.search();
  return got;
}

describe('관통 자리', () => {
  it('찾으면 층의 차례로 크기·상태·부재·설비·높이·격자를 적고, 지나지 않은 짝은 수만 적는다', async () => {
    await through();
    expect(notes()).toEqual(['설비 8개와 부재 2개에서 관통 자리 7곳', '겹쳤지만 두 면을 다 지나지 않은 짝 1개는 넣지 않았습니다. 끝이 속에 있음: 1개 겹친 곳 찾기']);
    expect(lines()).toEqual([
      'Ø 110 mm 구멍 없음 벽 막힘',
      '400 × 300 mm 구멍 없음 벽 덕트',
      'Ø 110 mm 구멍 있음 벽 빔',
      'Ø 110 mm 구멍 모자람 벽 걸림',
      'Ø 110 mm 구멍 없음 벽 빗금',
      'Ø 110 mm 확실하지 않음 벽 문 자리',
      'Ø 100 mm 구멍 없음 바닥 입상관',
    ]);
    const where = (name: string): string[] => [...row(name).querySelectorAll('.sub')].map((x) => x.textContent!);
    expect([where('덕트'), where('입상관'), where('문 자리')]).toEqual([
      ['1층 · 바닥에서 2350 mm · 격자 축 A (0 mm), 1 (1700 mm)'],
      ['2층 · 바닥에서 -75 mm · 격자 축 1 (2000 mm), A (2900 mm)'],
      ['1층 · 바닥에서 1000 mm · 격자 축 A (0 mm), 1 (5300 mm)', '가장자리까지 트인 개구부나 문 자리를 지남'],
    ]);
    expect(groups()).toEqual(['구멍 없음 4개', '구멍 모자람 1개', '구멍 있음 1개', '확실하지 않음 1개']);
  });

  it('여유를 넣으면 다시 찾지 않고 필요한 구멍과 「여유 모자람」을 새로 셈하며, 다시 찾아도 남는다', async () => {
    const { search } = await through();
    expect(spare().value).toBe('0');
    expect(cells(open('빗금'))).toMatchObject({ '필요한 구멍': 'Ø 242.5 mm', '면에서 자른 크기': '127 × 110 mm', '부재 두께': '200 mm', '비스듬한 각': '30°' });
    slack('100');
    expect(cells(open('빗금'))['필요한 구멍']).toBe('Ø 442.5 mm');
    expect(cells(open('덕트'))).toEqual({ '필요한 구멍': '600 × 500 mm', '부재 두께': '200 mm', '겹친 깊이': '200 mm', '가운데 자리': '1.700, 0.100, 2.350 m' });
    expect([lines()[2], cells(open('빔'))['구멍 벽까지']]).toEqual(['Ø 110 mm 여유 모자람 벽 빔', '95 mm']);
    expect(groups()).toEqual(['구멍 없음 4개', '구멍 모자람 1개', '여유 모자람 1개', '확실하지 않음 1개']);
    // 읽지 못하면 까닭을 적고 앞의 값으로 둔다
    slack('-3');
    expect([spare().getAttribute('aria-invalid'), document.getElementById('pass-said')!.textContent, cells(open('덕트'))['필요한 구멍']]).toEqual(['true', '0 이상으로 넣어 주세요', '600 × 500 mm']);
    slack('95');
    expect([spare().hasAttribute('aria-invalid'), document.getElementById('pass-said')!.textContent, lines()[2]]).toEqual([false, '', 'Ø 110 mm 구멍 있음 벽 빔']);
    await search();
    expect(spare().value).toBe('95');
    // 거르기는 다시 누르면 풀리고, 고른 갈래가 비면 모두 보인다
    button('구멍 있음 1개').click();
    expect([lines().length, groups()[2]]).toEqual([1, '*구멍 있음 1개']);
    slack('96');
    expect([lines().length, groups()[2]]).toEqual([7, '여유 모자람 1개']);
    button('여유 모자람 1개').click();
    button('여유 모자람 1개').click();
    expect(lines()).toHaveLength(7);
  });

  it('줄을 누르면 부재와 설비를 색으로 가르고 그 자리에 크기를 띄운 뒤 다가간다', async () => {
    const { view, inner } = await through();
    row('덕트').click();
    const at = [1700, 100, 2350].map((v, k) => expect.closeTo(v / 1000 - inner.index.shift[k]!, 6));
    expect([view.notes, view.camera.target]).toEqual([[{ kind: 'point', a: at, label: '400 × 300 mm' }], at]);
    const legend = document.querySelector<HTMLElement>('.clash-legend')!;
    expect([legend.querySelector('.name')?.textContent, legend.textContent]).toEqual(['벽', expect.stringMatching(/^관통 자리400 × 300 mm.*벽.*덕트/)]);
    expect(row('덕트').classList.contains('on')).toBe(true);
    // 여유를 바꾸면 목록을 새로 그리므로 짚은 것도 거둔다
    slack('10');
    expect([document.querySelector('.clash-legend'), view.notes]).toEqual([null, []]);
  });

  it('CSV로 저장하고, 그 파일을 고르면 앞 결과와 견준다(passturns.test.ts)', async () => {
    await through();
    const files: string[] = [];
    button('구멍 없음 4개').click();
    const csv = await save(files);
    expect(files).toEqual(['건축-관통 자리.csv']);
    const [head, ...body] = csv.trim().split('\r\n');
    expect([head!.startsWith('\ufeff구멍 상태,확실하지 않은 까닭,층,') || head!.startsWith('구멍 상태,확실하지 않은 까닭,층,'), body.length]).toEqual([true, 4]);
    // 관통 자리의 갈래에서 고르지 않아도 된다
    button('겹친 곳').click();
    await pick(csv);
    expect([lines().length, groups()]).toEqual([3, ['*알 수 없음 3개', '그대로 4개']]);
  });

  it('이슈로 적으면 크기·필요한 구멍·자리와 두 요소를 적고, 가리키는 요소는 처음 연 파일의 것만이다', async () => {
    const { inner } = await through();
    button('이슈로 적기', open('덕트')).click();
    await until(() => !!document.querySelector('dialog.issue-dlg'));
    const [title, text] = [document.querySelector<HTMLInputElement>('dialog input[type="text"]')!, document.querySelector<HTMLTextAreaElement>('dialog textarea')!];
    expect(title.value).toBe('관통 자리: 덕트 → 벽');
    expect(text.value.split('\n')).toEqual([
      '구멍 없음 · 400 × 300 mm',
      '필요한 구멍: 400 × 300 mm · 부재 두께: 200 mm',
      '1층 · 바닥에서 2350 mm · 격자 축 A (0 mm), 1 (1700 mm)',
      '가운데 자리: 1.700, 0.100, 2.350 m',
      '1. IfcWall · 벽 · 건축.ifc · GlobalId 0000000000000000000020',
      '2. IfcDuctSegment · 덕트 · 설비1.ifc · GlobalId 0000000000000000000033',
    ]);
    expect([...(inner as unknown as { selected: Set<number> }).selected]).toEqual([rowId(inner, '벽')]);
  });

  it('CSV를 만드는 동안 진행을 보이고 그만둘 수 있으며, 그사이 거르거나 다시 눌러도 누른 때의 것 하나만 저장한다(69차)', async () => {
    const { search } = await through();
    const files: Blob[] = [];
    vi.stubGlobal('showSaveFilePicker', async () => ({ createWritable: async () => ({ write: async (b: Blob) => void files.push(b), close: async () => {} }) }));
    // 부재의 켜를 읽는 워커의 답을 시험이 붙들었다가 놓는다
    const waits: { tell: (f: number) => void; stopped: () => boolean; free: () => void }[] = [];
    const spy = vi.spyOn(ModelClient.prototype, 'solids').mockImplementation((ids, watch) => new Promise((ok, no) => waits.push({ tell: watch!.progress!, stopped: watch!.stopped!, free: () => (watch!.stopped!() ? no(new Cancelled()) : ok(Array.from(ids, () => ({ why: '', solids: [], at: [0, 0, 0] }) as unknown as LapSolid))) })));
    const acts = (): HTMLElement => panel().querySelector<HTMLElement>('.compare-acts:has([role="status"])')!;
    const said = (): string => acts().textContent!;
    const save = acts().querySelector('button')!;
    const slow = (): Promise<unknown> => vi.waitFor(() => expect(save.textContent).toBe('그만두기'));
    try {
      expect(said()).toBe('CSV 저장');
      save.click();
      // 곧바로 한 번 더 누른 것은 듣지 않는다
      save.click();
      await vi.waitFor(() => expect(waits).toHaveLength(1));
      await slow();
      expect(said()).toBe('그만두기만드는 중… 0%');
      waits[0]!.tell(0.428);
      expect(said()).toBe('그만두기만드는 중… 42%');
      button('구멍 없음 4개').click();
      expect(lines()).toHaveLength(4);
      waits[0]!.free();
      await vi.waitFor(() => expect(files).toHaveLength(1));
      expect(said()).toBe('CSV 저장');
      const [head, ...rest] = new TextDecoder().decode(await readBytes(files[0]!)).trimEnd().split('\r\n');
      expect([rest.length, head!.includes('""only"":null')]).toEqual([7, true]);
      // 읽은 부재는 다시 묻지 않으므로 새로 찾은 결과에서 그만둔다. 알림도 파일도 없다
      await search();
      const again = acts().querySelector('button')!;
      again.click();
      await vi.waitFor(() => expect(again.textContent).toBe('그만두기'));
      again.click();
      expect([said(), waits[1]!.stopped()]).toEqual(['CSV 저장', true]);
      waits[1]!.free();
      // 만드는 동안 다시 찾으면 앞 결과는 저장하지 않는다
      acts().querySelector('button')!.click();
      await vi.waitFor(() => expect(waits).toHaveLength(3));
      await search();
      expect(waits[2]!.stopped()).toBe(true);
      waits[2]!.free();
      acts().querySelector('button')!.click();
      await vi.waitFor(() => expect(waits).toHaveLength(4));
      waits[3]!.free();
      await vi.waitFor(() => expect(files).toHaveLength(2));
      expect([...document.querySelectorAll('.toast')].map((t) => t.textContent)).toEqual([]);
    } finally {
      spy.mockRestore();
    }
  });

  it('건축을 겹치고 옮겨도 층과 격자는 옮긴 자리에서 재고, CSV에 옮긴 만큼을 적는다', async () => {
    const { search } = await start(MEP, ARCH);
    button('자리 맞추기').click();
    const [x, , z, turn] = document.querySelectorAll<HTMLInputElement>('.align-grid input');
    // 원점 둘레로 180° 돌려 6 m · 100 mm 올린다: 벽이 y -200 ~ 0에 놓이고 관은 x를 뒤집은 자리를 지난다
    for (const [el, v] of [[x!, '6000'], [z!, '100'], [turn!, '180'], [document.querySelector<HTMLSelectElement>('.align-grid select')!, '1']] as const) {
      el.value = v;
      el.dispatchEvent(new Event('input'));
    }
    button('적용').click();
    button('관통 자리').click();
    await search();
    expect(row('막힘').querySelector('.sub')!.textContent).toBe('1층 · 바닥에서 900 mm · 격자 축 A (0 mm), 1 (5000 mm)');
    expect(cells(open('막힘'))['가운데 자리']).toBe('1.000, -0.100, 1.000 m');
    const [head, ...body] = (await save()).trim().split('\r\n');
    // 맨 끝은 찾은 조건의 칸이다(47차까지는 없었다)
    const last = head!.split(',').findIndex((c) => c.includes('찾은 조건'));
    expect([head!.split(',').slice(last - 2, last), body[0]!.split(',').slice(last - 2)]).toEqual([['부재 파일을 옮긴 만큼', '설비 파일을 옮긴 만큼'], ['원점 둘레로 돌리고 옮김: 180° · X 6000 mm · Y 0 mm · Z 100 mm', '', '']]);
  });

  it('이 갈래에서는 깊이·거리 칸을 감추고, 「겹친 곳 찾기」로 같은 요소의 겹친 짝을 본다', async () => {
    await through();
    const hidden = (): (boolean | string)[] => [panel().querySelector<HTMLElement>('label.clash-least')!.hidden, button('앞 결과와 견주기').hidden, button('거리 더하기').hidden];
    expect([hidden(), panel().querySelector('.clash-go')!.textContent, button('관통 자리').getAttribute('aria-pressed')]).toEqual([[true, false, true], '관통 자리 찾기', 'true']);
    button('겹친 곳 찾기').click();
    await until(() => !panel().querySelector('progress'));
    expect([hidden(), panel().querySelector('.clash-go')!.textContent, button('관통 자리').getAttribute('aria-pressed')]).toEqual([[false, false, true], '간섭 찾기', 'false']);
    // 구멍 없는 넷과 걸린 하나, 끝이 박힌 하나
    expect(notes()).toContain('요소 10개에서 부딪힌 짝 6개');
    expect(rows()).toHaveLength(6);
  });

  it('겹친 파일을 걷으면 목록을 거두고, 고치면 낡았다고 알린다', async () => {
    const { app } = await through();
    await app.layOver([new File([MEP], '설비2.ifc')]);
    expect([notes(), rows().length]).toEqual([expect.arrayContaining(['찾은 뒤에 바뀐 내용은 들어 있지 않습니다. 다시 찾기']), 7]);
    [...document.querySelectorAll<HTMLButtonElement>('.over button')].find((b) => /걷|빼|지우/.test(`${b.textContent} ${b.getAttribute('aria-label')} ${b.title}`))!.click();
    await until(() => !rows().length);
    expect([panel().querySelector('.empty') !== null, panel().querySelector('.clash-go')!.textContent]).toEqual([true, '관통 자리 찾기']);
  });

  it('지나는 것이 없으면 없다고 하고 여유 칸을 두지 않는다', async () => {
    const { search } = await start(ARCH);
    button('관통 자리').click();
    await search();
    expect([panel().querySelector('.empty')!.textContent, spare()]).toEqual(['관이나 덕트가 부재의 두 면을 다 지나는 자리를 찾지 못했습니다.', null]);
  });
});
