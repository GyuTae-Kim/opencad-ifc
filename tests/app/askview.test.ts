// @vitest-environment jsdom
/** 간섭 탭의 「관통 자리」에서 보는 구멍 요청(48차 — askview.ts, passview.ts): 두 목록을 바꿔 보기, 거르기, 3D에서 짚기, CSV, 이슈 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import '../../site/i18n.mjs';
import { until } from './fakes';
import { button, names, notes, panel, pick, rows, save, start } from './clashes';
import { file, G, type Part } from './house';

vi.mock('../../src/ifc/geom/jobs', async (load) => (await import('./roomy')).roomy(await load()));

afterEach(() => {
  document.body.innerHTML = '';
  localStorage.clear();
  vi.unstubAllGlobals();
});

const ARCH = file([{ g: 20, name: '벽', at: [0, 0, 0], size: [6000, 200, 3000], cuts: [{ g: 520, at: [2900, -50, 900], size: [300, 300, 400] }] }], { axes: [['A', 0, 100, 6000, 100]] });
const pipe = (g: number, name: string, x: number): Part => ({ g, name, cls: 'IFCPIPESEGMENT', at: [x, -500, 1000], turn: 90, round: 55, size: [1200, 1, 1] });
const MEP = file([pipe(30, '막힘', 1000), pipe(31, '빔', 3050), pipe(32, '비낌', 4000), pipe(33, '남은 관', 5000)]);
const ask = (g: number, name: string, at: [number, number, number], size: [number, number, number]): Part => ({ g, name, cls: 'IFCBUILDINGELEMENTPROXY', tail: '$,.PROVISIONFORVOID.', at, size });
const ASKS = file([ask(40, '가', [900, 0, 900], [200, 200, 200]), ask(41, '나', [2900, 0, 900], [300, 200, 400]), ask(42, '다', [3980, 0, 900], [200, 200, 200]), ask(43, '라', [2000, 0, 2000], [200, 100, 300]), ask(44, '마', [1000, 3000, 1000], [200, 100, 300])]);

/** 줄마다 배지와 이름 */
const lines = (): string[] => rows().map((r) => [...[...r.querySelectorAll('.badge')].map((x) => x.textContent), ...names(r)].join(' '));
const row = (name: string): HTMLElement => rows().find((r) => names(r).includes(name))!;
const chips = (label: string): string[] => [...panel().querySelectorAll<HTMLButtonElement>(`[role="group"][aria-label="${label}"] button`)].filter((b) => !b.disabled).map((b) => `${b.getAttribute('aria-pressed') === 'true' ? '*' : ''}${b.textContent}`);
async function through(...over: string[]) {
  const got = await start(ARCH, ...over);
  button('관통 자리').click();
  await got.search();
  return got;
}

describe('구멍 요청이 든 파일을 함께 열면', () => {
  it('관통 자리의 줄마다 요청에 담기는지를 적고, 결과와 요청으로 함께 거른다', async () => {
    await through(MEP, ASKS);
    expect(notes().slice(0, 2)).toEqual(['설비 4개와 부재 1개에서 관통 자리 4곳', '구멍 요청 5개 가운데 닿은 설비가 없는 것 2개']);
    expect([chips('볼 목록'), chips('결과로 거르기'), chips('요청으로 거르기')]).toEqual([['*관통 자리 4곳', '구멍 요청 5개'], ['구멍 없음 3개', '구멍 있음 1개'], ['요청에 담김 2개', '요청을 벗어남 1개', '요청 없음 1개']]);
    expect(lines()).toEqual(['Ø 110 mm 구멍 없음 요청에 담김 벽 막힘 가', 'Ø 110 mm 구멍 있음 요청에 담김 벽 빔 나', 'Ø 110 mm 구멍 없음 요청을 벗어남 벽 비낌 다', 'Ø 110 mm 구멍 없음 요청 없음 벽 남은 관']);
    button('요청에 담김 2개').click();
    expect([lines().length, chips('결과로 거르기'), chips('요청으로 거르기')]).toEqual([2, ['구멍 없음 1개', '구멍 있음 1개'], ['*요청에 담김 2개', '요청을 벗어남 1개', '요청 없음 1개']]);
    button('구멍 없음 1개').click();
    expect([lines(), chips('요청으로 거르기')]).toEqual([['Ø 110 mm 구멍 없음 요청에 담김 벽 막힘 가'], ['*요청에 담김 1개', '요청을 벗어남 1개', '요청 없음 1개']]);
    const [head, ...body] = (await save()).trim().split('\r\n');
    // 요청의 칸 뒤에는 찾은 조건의 칸뿐이다
    const last = head!.split(',').findIndex((c) => c.includes('찾은 조건'));
    expect([head!.split(',').slice(last - 4, last), body.map((l) => l.split(',').slice(last - 4, last))]).toEqual([['구멍 요청', '요청 파일', '요청 이름', '요청 GlobalId'], [['요청에 담김', '설비2.ifc', '가', G(40)]]]);
  });

  it('요청의 목록: 상태와 닿은 설비로 거르고, 보이는 것만 CSV로 저장하고, 다시 찾아도 그 목록이다', async () => {
    const { search } = await through(MEP, ASKS);
    button('구멍 요청 5개').click();
    expect([chips('볼 목록'), chips('결과로 거르기'), chips('설비로 거르기')]).toEqual([['관통 자리 4곳', '*구멍 요청 5개'], ['개구부 없음 2개', '개구부 있음 1개', '두 면을 다 지나지 않음 1개', '걸친 부재 없음 1개'], ['닿은 설비 없음 2개']]);
    expect(lines()).toEqual([
      '200 × 200 mm 개구부 없음 가 벽',
      '300 × 400 mm 개구부 있음 나 벽',
      '200 × 200 mm 개구부 없음 다 벽',
      '200 × 300 mm 두 면을 다 지나지 않음 닿은 설비 없음 라 벽',
      '200 × 300 mm 걸친 부재 없음 닿은 설비 없음 마',
    ]);
    button('닿은 설비 없음 2개').click();
    expect([lines().length, chips('결과로 거르기')]).toEqual([2, ['두 면을 다 지나지 않음 1개', '걸친 부재 없음 1개']]);
    const files: string[] = [];
    const [head, ...body] = (await save(files)).trim().split('\r\n');
    expect([files, head!.replace('\ufeff', '').split(',').slice(0, 3), body.map((l) => l.split(',')[0])]).toEqual([['건축-구멍 요청.csv'], expect.arrayContaining(['요청 상태']), ['두 면을 다 지나지 않음', '걸친 부재 없음']]);
    await search();
    expect([chips('볼 목록'), lines().length]).toEqual([['관통 자리 4곳', '*구멍 요청 5개'], 5]);
    button('관통 자리 4곳').click();
    expect(lines()[0]).toBe('Ø 110 mm 구멍 없음 요청에 담김 벽 막힘 가');
  });

  it('누르면 그 자리로 가서 요청은 비치는 초록, 부재는 주황, 설비는 파랑으로 가르고, 목록을 바꾸면 거둔다', async () => {
    const { view, inner } = await through(MEP, ASKS);
    row('막힘').click();
    const legend = (): string[] => [...document.querySelectorAll('.clash-legend .name')].map((x) => x.textContent!);
    expect(legend()).toEqual(['벽', '막힘', '가']);
    button('구멍 요청 5개').click();
    expect([document.querySelector('.clash-legend'), view.notes]).toEqual([null, []]);
    row('라').click();
    const at = [2100, 50, 2150].map((v, k) => expect.closeTo(v / 1000 - inner.index.shift[k]!, 6));
    expect([legend(), view.notes, view.camera.target]).toEqual([['라', '벽'], [{ kind: 'point', a: at, label: '200 × 300 mm' }], at]);
    row('마').click();
    expect(legend()).toEqual(['마']);
    expect(row('마').classList.contains('on')).toBe(true);
  });

  it('이슈: 요청의 줄은 요청과 부재를, 관통 자리의 줄은 요청의 이름을 적는다', async () => {
    await through(MEP, ASKS);
    const issue = async (name: string): Promise<[string, string[]]> => {
      if (!row(name).closest('li')!.querySelector('.compare-detail')) row(name).click();
      button('이슈로 적기', row(name).closest('li')!).click();
      await until(() => !!document.querySelector('dialog.issue-dlg'));
      const got: [string, string[]] = [document.querySelector<HTMLInputElement>('dialog input[type="text"]')!.value, document.querySelector<HTMLTextAreaElement>('dialog textarea')!.value.split('\n')];
      document.querySelector<HTMLDialogElement>('dialog.issue-dlg')!.remove();
      return got;
    };
    expect(await issue('비낌')).toEqual([
      '관통 자리: 비낌 → 벽',
      ['구멍 없음 · Ø 110 mm', '구멍 요청: 요청을 벗어남 · 다', '필요한 구멍: Ø 110 mm · 부재 두께: 200 mm', '1층 · 바닥에서 1000 mm · 격자 축 A (0 mm)', '가운데 자리: 4.000, 0.100, 1.000 m', `1. IfcWall · 벽 · 건축.ifc · GlobalId ${G(20)}`, `2. IfcPipeSegment · 비낌 · 설비1.ifc · GlobalId ${G(32)}`],
    ]);
    button('구멍 요청 5개').click();
    expect(await issue('라')).toEqual([
      '구멍 요청: 라 → 벽',
      ['두 면을 다 지나지 않음 · 200 × 300 mm · 닿은 설비 없음', '요청 깊이: 100 mm', '1층 · 바닥에서 2150 mm · 격자 축 A (50 mm)', '가운데 자리: 2.100, 0.050, 2.150 m', `1. IfcBuildingElementProxy · 라 · 설비2.ifc · GlobalId ${G(43)}`, `2. IfcWall · 벽 · 건축.ifc · GlobalId ${G(20)}`],
    ]);
  });

  it('요청이 부딪힌 짝으로 적힌 앞 차수의 CSV와 견주면, 그 짝은 풀린 것도 새로 생긴 것도 아니라 당연한 겹침이라는 표시와 함께 그대로다', async () => {
    // 47차까지는 요청을 보통의 프록시로 보았다
    const old = await start(ARCH, ASKS.replaceAll('.PROVISIONFORVOID.', '.NOTDEFINED.'));
    await old.search();
    const before = lines();
    const csv = await save();
    const now = await start(ARCH, ASKS);
    await now.search();
    expect([before.length, lines().length]).toEqual([3, 0]);
    await pick(csv);
    expect(chips('결과로 거르기').map((x) => x.replace('*', ''))).toEqual(['그대로 3개']);
    expect(lines().every((x) => x.includes('당연한 겹침'))).toBe(true);
  });

  it('설비가 없으면 요청의 목록부터 보이고 설비를 묻지 않으며, 요청이 없으면 앞 차수의 화면 그대로다', async () => {
    await through(ASKS);
    expect([notes().slice(0, 2), chips('볼 목록'), chips('설비로 거르기')]).toEqual([['설비 0개와 부재 1개에서 관통 자리 0곳', '설비가 든 파일이 없어, 구멍 요청에 닿는 설비는 보지 못했습니다.'], ['관통 자리 0곳', '*구멍 요청 5개'], []]);
    expect(lines().some((x) => x.includes('닿은 설비'))).toBe(false);
    button('관통 자리 0곳').click();
    expect(panel().querySelector('.empty')!.textContent).toBe('관이나 덕트가 부재의 두 면을 다 지나는 자리를 찾지 못했습니다.');
    document.body.innerHTML = '';
    await through(MEP);
    expect([notes(), chips('볼 목록'), chips('요청으로 거르기'), lines()[0]]).toEqual([['설비 4개와 부재 1개에서 관통 자리 4곳'], [], [], 'Ø 110 mm 구멍 없음 벽 막힘']);
  });
});
