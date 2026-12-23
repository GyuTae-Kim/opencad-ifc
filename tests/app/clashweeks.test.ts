// @vitest-environment jsdom
/** 간섭 결과를 다음 회의까지 이어 쓰기(46차 — clashview.ts): 견준 결과의 CSV, 「살핌」 표시를 CSV로 주고받기, 이슈로 적은 짝. 갈래의 셈은 clashturns.test.ts에서 본다 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import '../../site/i18n.mjs';
import { finish } from '../../src/app/clashgeom';
import { GROUPS, HEADS, STATES, type Past } from '../../src/app/clashpast';
import { SeenPairs } from '../../src/app/clashseen';
import { plainHead } from '../../src/app/pastcsv';
import { readPast } from '../../src/app/pasts';
import de from '../../site/locales/de.json';
import en from '../../site/locales/en.json';
import ja from '../../site/locales/ja.json';
import zh from '../../site/locales/zh-CN.json';
import { until } from './fakes';
import { ARCH, button, groups, lines, mep, notes, panel, pick, rows, save, start } from './clashes';
import { file, G, utf8 } from './house';

afterEach(() => {
  document.body.innerHTML = '';
  localStorage.clear();
  vi.unstubAllGlobals();
});

const read = (text: string): Past => finish(readPast('앞.csv', utf8(text))) as Past;
/** 표의 칸(쌍따옴표로 묶은 것은 조건 칸뿐이다)과, 이름이 name인 칸들 */
const table = (csv: string): string[][] => csv.trim().split('\r\n').map((l) => l.replace(/,"찾은 조건.*$/, ',조건').split(','));
const cols = (csv: string, ...names: string[]): string[][] => {
  const [head, ...body] = table(csv.replace(/^\ufeff/, ''));
  return body.map((r) => names.map((n) => r[head!.indexOf(n)]!));
};

describe('견준 결과의 CSV', () => {
  it('상태·지금 값·앞의 값·까닭을 적고, 다음에 그것을 고르면 풀린 짝은 앞에 있던 짝으로 보지 않는다', async () => {
    const first = await start(ARCH, mep([[31, 50], [32, 40], [33, 30], [35, 20]]));
    await first.search();
    const one = await save();
    // 둘째 주: 32는 깊어지고 33은 떨어지고 34가 생기고 35는 지워졌다
    const second = await start(ARCH, mep([[31, 50], [32, 65], [33, -100], [34, 15]]));
    await second.search();
    await pick(one);
    expect(groups()).toEqual(['*새로 생김 1개', '달라짐 1개', '풀림 1개', '요소가 지워짐 1개', '그대로 1개']);
    const named: string[] = [];
    const two = await save(named);
    expect(named).toEqual([expect.stringMatching(/간섭-견준 결과.*\.csv$/)]);
    expect(table(two.replace(/^\ufeff/, ''))[0]).toEqual(['상태', '깊이 (mm)', '앞의 깊이 (mm)', '까닭', '겹친 꼴', '당연한 겹침', '파일 1', '클래스 1', '이름 1', 'GlobalId 1', '파일 2', '클래스 2', '이름 2', 'GlobalId 2', 'X (m)', 'Y (m)', 'Z (m)', '살핀 깊이 (mm)', '조건']);
    expect(cols(two, '상태', '깊이 (mm)', '앞의 깊이 (mm)', '겹친 꼴', '이름 1', '이름 2', 'GlobalId 2', '파일 2')).toEqual([
      ['새로 생김', '15', '', '파고듦', '벽', '덕트34', G(34), '설비1.ifc'],
      ['달라짐', '65', '40', '파고듦', '벽', '덕트32', G(32), '설비1.ifc'],
      ['풀림', '', '30', '', '벽', '덕트33', G(33), '설비1.ifc'],
      ['요소가 지워짐', '', '20', '', '벽', '덕트35', G(35), '설비1.ifc'],
      ['그대로', '50', '50', '파고듦', '벽', '덕트31', G(31), '설비1.ifc'],
    ]);
    // 줄마다 칸의 수가 같다
    expect(new Set(table(two).map((r) => r.length)).size).toBe(1);
    expect(read(two)).toMatchObject({ out: 2, rows: [{ mm: 15 }, { mm: 65 }, { mm: 50 }], terms: { mm: 3, only: null } });
    // 셋째 주: 33이 다시 부딪혔다
    const third = await start(ARCH, mep([[31, 50], [32, 65], [33, 30], [34, 15]]));
    await third.search();
    await pick(two);
    expect([groups(), lines()]).toEqual([['*새로 생김 1개', '그대로 3개'], [['벽', '덕트33', '30 mm', '앞 CSV에 풀렸거나 요소가 지워진 것으로 적힌 짝입니다.']]]);
    expect(notes()).toEqual(expect.arrayContaining(['앞.csv 앞에 저장한 짝 3개와 견줬습니다.', '앞 CSV에 풀렸거나 요소가 지워진 것으로 적힌 짝 2개는 앞에 있던 짝으로 보지 않습니다.']));
    expect(cols(await save(), '상태', '까닭', '이름 2')[0]).toEqual(['새로 생김', '앞 CSV에 풀렸거나 요소가 지워진 것으로 적힌 짝입니다.', '덕트33']);
  });

  it('열지 않은 파일의 짝은 마지막 값으로 이어 가서, 몇 주 뒤에 그 파일을 열면 그 값과 견준다', async () => {
    const [one, two] = [mep([[31, 50]]), mep([[41, 40], [42, 30]])];
    const first = await start(ARCH, one, two);
    await first.search();
    let csv = await save();
    for (let week = 0; week < 2; week++) {
      await start(ARCH, one);
      await pick(csv);
      expect(groups()).toEqual(['*열지 않은 파일 2개', '그대로 1개']);
      csv = await save();
      expect(cols(csv, '상태', '깊이 (mm)', '앞의 깊이 (mm)')).toEqual([['열지 않은 파일', '', '40'], ['열지 않은 파일', '', '30'], ['그대로', '50', '50']]);
    }
    await start(ARCH, one, mep([[41, 40], [42, 45]]));
    await pick(csv);
    expect(groups()).toEqual(['*달라짐 1개', '그대로 2개']);
    expect(lines()).toEqual([['벽', '덕트42', '45 mm', '앞에는 30 mm']]);
  });

  it('상태와 새 칸의 이름을 다섯 화면 언어로 읽는다(사전의 번역과 같다). 모르는 상태는 풀렸다고 보지 않는다', () => {
    const head = ['상태', '깊이 (mm)', '앞의 깊이 (mm)', 'GlobalId 1', 'GlobalId 2', '살핀 깊이 (mm)'];
    const near = ['상태', '떨어진 거리 (mm)', '앞의 거리 (mm)', 'GlobalId 1', 'GlobalId 2', '살핀 거리 (mm)'];
    let n = 0;
    for (const [lang, d] of Object.entries({ ko: {}, en, de, ja, zh }) as [string, Record<string, string>][])
      for (const names of [head, near])
        for (const g of GROUPS) {
          const say = (t: string): string => d[t] ?? t;
          const past = read([names.map(say), [say(STATES[g][0]!), g === 'new' || g === 'moved' || g === 'same' ? '12' : '', '34', G(20), G(30), '7']].map((r) => r.join(',')).join('\r\n'));
          const gone = g === 'solved' || g === 'removed';
          expect([past.out, past.rows.map((x) => x.mm), [...past.seen.values()]], `${lang} ${g}`).toEqual([gone ? 1 : 0, gone ? [] : [g === 'lapped' ? 0 : ['new', 'moved', 'same'].includes(g) ? 12 : 34], [names === near ? -7 : 7]]);
          n++;
        }
    expect(n).toBe(80);
    expect(read(`상태,깊이 (mm),앞의 깊이 (mm),GlobalId 1,GlobalId 2\r\n검토 끝,,34,${G(20)},${G(30)}`)).toMatchObject({ out: 0, rows: [{ mm: 34 }] });
    for (const list of [STATES, HEADS]) expect(new Set(Object.values(list).flat().map(plainHead)).size).toBe(Object.values(list).flat().length);
  });
});

describe('살핌 표시를 CSV로 주고받기', () => {
  const kept = (key: string): Record<string, number> => JSON.parse(localStorage.getItem(`opencad-ifc.${key}`) ?? '{}') as Record<string, number>;
  const badges = (i: number): string[] => [...rows()[i]!.querySelectorAll<HTMLElement>('.badge')].filter((b) => !b.hidden).map((b) => b.textContent!);
  const mark = (i: number): void => {
    rows()[i]!.click();
    button('살핌', panel()).click();
    rows()[i]!.click();
  };
  const OFFER = '이 CSV에는 이 브라우저에 없는 살핌 표시가';

  it('CSV에 살핀 때의 값을 적고, 다른 브라우저에서는 눌러야 가져온다. 이미 있는 표시가 이긴다', async () => {
    const model = mep([[31, 50], [32, 40], [33, 30]]);
    const { search } = await start(ARCH, model);
    await search();
    mark(0);
    mark(1);
    const csv = await save();
    expect(cols(csv, '이름 2', '살핀 깊이 (mm)')).toEqual([['덕트31', '50'], ['덕트32', '40'], ['덕트33', '']]);
    // 같은 브라우저에서는 물을 것이 없다
    await pick(csv);
    expect(notes().some((n) => n.startsWith(OFFER))).toBe(false);
    // 다른 브라우저: 32는 10 mm일 때 살핀 것으로 적혀 있다
    const key = `${G(20)} ${G(32)}`;
    localStorage.clear();
    localStorage.setItem('opencad-ifc.clash-seen', JSON.stringify({ [key]: 10 }));
    const next = await start(ARCH, model);
    await next.search();
    await pick(csv);
    expect(notes()).toContain(`${OFFER} 1개 있습니다. 살핌 가져오기`);
    expect([kept('clash-seen'), badges(0), badges(1)]).toEqual([{ [key]: 10 }, ['50 mm', '파고듦'], ['40 mm', '파고듦', '살핀 뒤 깊어짐']]);
    button('살핌 가져오기').click();
    expect([{ ...kept('clash-seen'), ...kept('clash-seen-full') }, badges(0), badges(1)]).toEqual([{ [key]: 10, [`${G(20)} ${G(31)}`]: 50 }, ['50 mm', '파고듦', '살핌'], ['40 mm', '파고듦', '살핀 뒤 깊어짐']]);
    expect([notes().some((n) => n.startsWith(OFFER)), document.activeElement!.textContent, kept('near-seen')]).toEqual([false, '그대로 3개', {}]);
  });

  it('가까운 곳의 표시는 가까운 곳에만 더한다. 견준 결과에도, 지금 없는 짝의 줄에도 적는다', async () => {
    const { search } = await start(ARCH, mep([[31, -10], [32, -20]]));
    button('가까운 곳').click();
    await search();
    mark(0);
    mark(1);
    const csv = await save();
    expect(cols(csv, '이름 2', '떨어진 거리 (mm)', '살핀 거리 (mm)')).toEqual([['덕트31', '10', '10'], ['덕트32', '20', '20']]);
    // 32가 벽에서 멀어졌다
    await start(ARCH, mep([[31, -10], [32, -200]]));
    await pick(csv);
    const turned = await save();
    expect(cols(turned, '상태', '이름 2', '떨어진 거리 (mm)', '앞의 거리 (mm)', '살핀 거리 (mm)')).toEqual([['풀림', '덕트32', '', '20', '20'], ['그대로', '덕트31', '10', '10', '10']]);
    localStorage.clear();
    const { search: again } = await start(ARCH, mep([[31, -10], [32, -20]]));
    button('가까운 곳').click();
    await again();
    await pick(turned);
    expect(notes()).toContain(`${OFFER} 2개 있습니다. 살핌 가져오기`);
    button('살핌 가져오기').click();
    expect([kept('near-seen'), kept('clash-seen')]).toEqual([{ [`${G(20)} ${G(31)}`]: -10, [`${G(20)} ${G(32)}`]: -20 }, {}]);
  });
});

describe('속 빈 설비를 살핀 것(52차)', () => {
  it('살의 두께로 적은 옛 살핌 표시는 셈이 바뀐 것만으로 깊어진 것이 되지 않고, 새 표시는 속이 찬 것의 깊이로 견준다', () => {
    localStorage.setItem('opencad-ifc.clash-seen', '{"옛":5.9,"참":20}');
    const at = (key: string, depth: number, raw?: number) => new SeenPairs().state(key, depth / 1000, raw === undefined ? undefined : raw / 1000);
    // 살이 그대로 · 살이 두꺼워짐 · 살의 두께가 아니던 표시 · 속이 찬 것
    expect([at('옛', 200, 5.9), at('옛', 200, 10.5), at('참', 200, 5.9), at('참', 20, 5.9), at('참', 22)]).toEqual(['seen', 'deeper', 'deeper', 'seen', 'seen']);
    const store = new SeenPairs();
    expect([store.at('옛'), store.at('옛', 0.2, 0.0059)]).toEqual([5.9, 200]);
    // 새 앱에서 6 mm 겹쳤을 때 살핀 것이 살의 두께와 비슷해도, 200 mm가 되면 깊어진 것이다
    store.set('옛', 0.006, true);
    expect([at('옛', 6, 5.9), at('옛', 200, 5.9), localStorage.getItem('opencad-ifc.clash-seen')]).toEqual(['seen', 'deeper', '{"참":20}']);
    // 가까운 곳의 표시를 적어도 겹친 곳의 것은 그대로다
    const near = new SeenPairs('opencad-ifc.near-seen');
    near.take(new Map([['a', -5]]), true);
    expect([near.at('a'), at('옛', 6, 5.9)]).toEqual([-5, 'seen']);
    store.set('옛', null);
    expect([store.at('옛'), localStorage.getItem('opencad-ifc.clash-seen-full')]).toEqual([undefined, '{}']);
    // 옛 CSV의 표시와 지금 CSV의 표시
    store.take(new Map([['ㄱ', 5.9], ['참', 1]]));
    store.take(new Map([['ㄴ', 5.9]]), true);
    expect([at('ㄱ', 200, 5.9), at('ㄴ', 200, 5.9), store.at('참')]).toEqual(['seen', 'deeper', 20]);
  });

  it('살의 두께로 살핀 옛 표시가 살핀 것으로 남고, 펼친 줄에 깊이를 무엇으로 쟀는지 적는다. CSV의 살핀 깊이는 지금 셈이다', async () => {
    const key = `${G(20)} ${G(31)}`;
    localStorage.setItem('opencad-ifc.clash-seen', JSON.stringify({ [key]: 5.9 }));
    const duct = file([{ g: 31, name: '덕트31', cls: 'IFCDUCTSEGMENT', at: [1000, -800, 1000], size: [400, 250, 1600], axes: [[1, 0, 0], [0, 1, 0]], wall: 5 }]);
    const { search } = await start(ARCH, duct);
    await search();
    const badges = (): string[] => [...rows()[0]!.querySelectorAll<HTMLElement>('.badge')].filter((b) => !b.hidden).map((b) => b.textContent!);
    expect(badges()).toEqual(['200 mm', '파고듦', '살핌']);
    rows()[0]!.click();
    expect(panel().textContent).toContain('속이 빈 설비입니다. 깊이는 속이 찬 것으로 보고 쟀습니다. 살만 재면 5.9 mm');
    const csv = await save();
    expect(cols(csv, '깊이 (mm)', '살핀 깊이 (mm)')).toEqual([['200', '200']]);
    // 표시를 지웠다 다시 하면 지금 셈의 깊이로 적는다
    for (const _ of [0, 1]) button('살핌', panel()).click();
    expect([localStorage.getItem('opencad-ifc.clash-seen'), JSON.parse(localStorage.getItem('opencad-ifc.clash-seen-full')!)]).toEqual(['{}', { [key]: 200 }]);
    // 살의 두께로 적던 앱의 CSV와 견주면 그대로이고, 살이 바뀌었으면 그때처럼 잰 값을 함께 보인다
    const old = (mm: number): string => csv.replace(/""shell"":3/, '""shell"":2').replace(/^200,/m, `${mm},`);
    await pick(old(5.9));
    expect([groups(), notes().filter((n) => n.includes('그때처럼'))]).toEqual([['*그대로 1개'], ['앞의 앱은 속이 빈 설비의 깊이를 살의 두께로 적기도 했습니다. 그런 짝 1개는 그때처럼 재어 견줬습니다.']]);
    button('견주기 끝내기').click();
    await pick(old(10.5));
    expect([groups(), lines()]).toEqual([['*달라짐 1개'], [['벽', '덕트31', '200 mm', '앞에는 10.5 mm · 그때처럼 재면 5.9 mm']]]);
  });
});

describe('이슈로 적은 짝', () => {
  const badge = (i: number): boolean => [...rows()[i]!.querySelectorAll<HTMLElement>('.badge')].some((b) => !b.hidden && b.textContent === '이슈로 적음');

  it('이슈 설명의 두 GlobalId로 알아보고, 누르면 그 이슈로 간다. 풀린 짝에서도 보이고, 설명에서 GlobalId를 지우면 사라진다', async () => {
    const { search, app } = await start(ARCH, mep([[31, 50], [32, 40]]));
    await search();
    const csv = await save();
    expect([badge(0), badge(1)]).toEqual([false, false]);
    rows()[1]!.click();
    button('이슈로 적기', panel()).click();
    await until(() => !!document.querySelector('dialog.issue-dlg'));
    const box = document.querySelector<HTMLElement>('dialog.issue-dlg')!;
    [...box.querySelectorAll('label')].find((l) => l.textContent!.startsWith('작성자'))!.querySelector('input')!.value = 'a@a.test';
    button('이슈 만들기', box).click();
    await until(() => !document.querySelector('dialog.issue-dlg'));
    expect([badge(0), badge(1)]).toEqual([false, true]);
    const go = (): HTMLButtonElement | undefined => [...panel().querySelectorAll<HTMLButtonElement>('.rel-go')].find((b) => b.title === '이 이슈로 가기');
    // 펼쳐 둔 줄에도 곧바로 보인다
    expect(go()!.textContent).toBe('간섭: 벽 ↔ 덕트32');
    go()!.click();
    expect(document.getElementById('tab-issues')!.getAttribute('aria-selected')).toBe('true');
    expect(document.getElementById('panel-issues')!.textContent).toContain('간섭: 벽 ↔ 덕트32');
    // 다시 받은 파일에서는 풀렸다. 이슈는 그대로 연 채다
    document.getElementById('tab-clash')!.click();
    document.querySelector<HTMLButtonElement>('.over-off')!.click();
    await app.layOver([new File([mep([[31, 50], [32, -300]])], '설비1.ifc')]);
    await search();
    await pick(csv);
    expect([groups(), badge(0)]).toEqual([['*풀림 1개', '그대로 1개'], true]);
    rows()[0]!.click();
    go()!.click();
    button('이슈 고치기').click();
    document.querySelector<HTMLTextAreaElement>('dialog.issue-dlg textarea')!.value = '다시 볼 것';
    button('적용', document.querySelector('dialog.issue-dlg')!).click();
    expect([badge(0), go()]).toEqual([false, undefined]);
  });
});
