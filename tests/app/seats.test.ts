// @vitest-environment jsdom
/** 맞춘 자리를 기억하고 되살리기(51차 — seats.ts, overlay.ts). 자리의 답은 처음 맞춘 때의 그물이고, 형상이 바뀐 파일에서는 바뀌지 않은 요소의 자리다 */
import type { Mesh3d } from 'opencad-viewer3d';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '../../site/i18n.mjs';
import { frameOf, into, type P3, type Pose, type Seat } from '../../src/app/align';
import { IfcApp } from '../../src/app/app';
import { between, poseAt, projectOf, Seats, sideOf, type Kept, type Side } from '../../src/app/seats';
import type { ModelIndexData } from '../../src/contracts';
import { until } from './fakes';
import { asViewer, client, file, G, HOUSE, range, Seen3d, type Opts } from './house';

const KEY = 'opencad-ifc.seats';
afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
  localStorage.clear();
});

describe('어느 자리인지', () => {
  const index = (o: Partial<ModelIndexData> = {}): ModelIndexData => ({ shift: [0, 0, 0], ...o }) as ModelIndexData;
  const MAP: ModelIndexData['map'] = { unit: 'm', toMetre: 1, digits: 3, crs: 'EPSG:5186', rows: [[0.8, -0.6, 0, 200000], [0.6, 0.8, 0, 500000], [0, 0, 1, 12]] };
  const side = (o: Partial<Side> = {}): Side => ({ ...sideOf(index({ map: MAP, north: 3 }), [0, 0, 0, 10, 8, 3], G(900), '건축.ifc'), ...o });
  const own = (o: Partial<Side> = {}): Side => side({ project: G(901), name: '설비.ifc', ...o });
  const kept = (first: Side, second: Side, x = 1): Kept => ({ first, own: second, pose: { move: [x, 0, 0], turn: 0, origin: false }, at: [x, 0, 0] });

  it('두 프로젝트가 같을 때만 있고, 이름·지도 변환·진북·놓인 범위 가운데 다른 것을 모두 적는다', () => {
    const s = new Seats();
    expect([s.empty, s.find(side(), own())]).toEqual([true, null]);
    expect(s.set(side(), own(), kept(side(), own()))).toBe(true);
    const odd = (a: Side, b: Side): string[] | undefined => s.find(a, b)?.odd;
    expect([s.empty, odd(side(), own())]).toEqual([false, []]);
    const turned = MAP.rows.map((r, k) => (k ? r : [0.8 + 2e-6, -0.6, 0, 200000])) as typeof MAP.rows;
    const at = (o: Partial<ModelIndexData>): Pick<Side, 'basis' | 'crs'> => {
      const { basis, crs } = sideOf(index({ map: MAP, north: 3, ...o }), null, '', '');
      return { basis, crs };
    };
    // 프로젝트가 다르거나, 없거나, 겹친 차례가 뒤집혔으면 아는 자리가 아니다
    for (const [a, b] of [[side({ project: G(1) }), own()], [side(), own({ project: G(1) })], [side({ project: '' }), own()], [side(), own({ project: '' })], [own(), side()]] as const) expect(odd(a, b)).toBeUndefined();
    const first = ['첫 모형의 지도 좌표 변환이나 진북'];
    expect([
      odd(side({ name: 'A.ifc' }), own()),
      odd(side(), own({ name: '설비_0519.ifc' })),
      ...[{ map: { ...MAP, crs: 'EPSG:5179' } }, { map: undefined }, { map: { ...MAP, toMetre: 0.3048 } }, { map: { ...MAP, rows: turned } }, { north: 3.01 }, { north: undefined }].map((o) => odd(side(at(o)), own())),
      odd(side(), own(at({ north: 183 }))),
      odd(side({ box: [0, 0, 0, 10, 8, 3.002] }), own()),
      odd(side(), own({ box: [] })),
      odd(side({ name: 'A.ifc', box: [1, 0, 0, 10, 8, 3] }), own(at({ map: undefined }))),
    ]).toEqual([
      ['첫 모형의 이름(앞에는 건축.ifc)'],
      ['겹친 파일의 이름(앞에는 설비.ifc)'],
      ...Array(6).fill(first),
      ['겹친 파일의 지도 좌표 변환이나 진북'],
      ['첫 모형이 놓인 범위'],
      ['겹친 파일이 놓인 범위'],
      ['첫 모형의 이름(앞에는 건축.ifc)', '겹친 파일의 지도 좌표 변환이나 진북', '첫 모형이 놓인 범위'],
    ]);
    // 뺀 원점만 다르게 연 같은 파일은 같다
    const shift: P3 = [312345, 4123456, 45];
    const rows = MAP.rows.map((r) => [r[0], r[1], r[2], r[3] + r[0] * shift[0] + r[1] * shift[1] + r[2] * shift[2]]) as typeof MAP.rows;
    expect(odd(sideOf(index({ map: { ...MAP, rows }, north: 3, shift }), [0, 0, 0, 10, 8, 3].map((v, k) => v - shift[k % 3]!), G(900), '건축.ifc'), own())).toEqual([]);
  });

  it('같은 프로젝트의 자리가 여럿이면 다른 것이 적은 것, 그다음 새것이다. 같은 두 이름은 덮어쓰고, 지우는 것도 그 둘만이며, 200개까지 둔다', () => {
    const s = new Seats();
    const names = ['구조.ifc', '설비.ifc', '전기.ifc'];
    names.forEach((name, i) => s.set(side(), own({ name }), kept(side(), own({ name }), i)));
    const x = (name: string): [number, number] => [s.find(side(), own({ name }))!.kept.pose.move[0], s.find(side(), own({ name }))!.odd.length];
    expect([...names.map(x), x('통신.ifc')]).toEqual([[0, 0], [1, 0], [2, 0], [2, 1]]);
    s.set(side(), own(), kept(side(), own(), 7));
    expect([x('설비.ifc'), x('통신.ifc'), JSON.parse(localStorage.getItem(KEY)!).length]).toEqual([[7, 0], [7, 1], 3]);
    s.set(side(), own(), null);
    // 다른 탭에서 지운 것도 바로 안다
    expect([new Seats().find(side(), own())!.odd, x('설비.ifc')]).toEqual([['겹친 파일의 이름(앞에는 전기.ifc)'], [2, 1]]);
    for (let i = 0; i < 205; i++) s.set(side(), own({ name: `${i}.ifc` }), kept(side(), own({ name: `${i}.ifc` }), i));
    expect([JSON.parse(localStorage.getItem(KEY)!).length, x('204.ifc'), x('4.ifc')]).toEqual([200, [204, 0], [204, 1]]);
  });

  it('깨진 것은 버리고, 저장하지 못하면 알리고 그 창에서만 남긴다', () => {
    const good = kept(side(), own());
    const bad = [null, 3, {}, { ...good, at: [1, 2] }, { ...good, at: [1, 2, null] }, { ...good, pose: { ...good.pose, turn: '9' } }, { ...good, first: { ...good.first, box: 'x' } }, { ...good, own: { ...good.own, name: 1 } }];
    for (const text of ['{', '{}', 'null', JSON.stringify(bad)]) {
      localStorage.setItem(KEY, text);
      expect(new Seats().empty).toBe(true);
    }
    localStorage.setItem(KEY, JSON.stringify([...bad, good]));
    const s = new Seats();
    expect(s.find(side(), own())).toEqual({ kept: good, odd: [] });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    expect([s.set(side(), own(), kept(side(), own(), 5)), s.find(side(), own())!.kept.at[0], new Seats().find(side(), own())!.kept.at[0]]).toEqual([false, 5, 1]);
  });

  it('프로젝트의 GlobalId가 없거나 읽지 못하면 빈 글이다', async () => {
    const at = (...ids: number[]): ModelIndexData => ({ tree: { ids: Uint32Array.from(ids) } }) as ModelIndexData;
    const asked: number[][] = [];
    const say = (g: string) => async (ids: Uint32Array): Promise<string[]> => (asked.push([...ids]), [g]);
    expect([await projectOf(at(7, 8), say(G(900))), await projectOf(at(), say(G(900))), await projectOf(at(7), say('P')), await projectOf(at(7), () => Promise.reject(new Error('멈춤')))]).toEqual([G(900), '', '', '']);
    expect(asked).toEqual([[7], [7]]);
  });

  it('형상이 바뀌어 가운데와 뺀 원점이 달라져도 모형 좌표로는 같은 자리에 놓고, 그대로면 넣은 값 그대로다', () => {
    let seed = 51;
    const roll = (): number => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const far = (n: number): P3 => [0, 0, 0].map((_, k) => Math.round((roll() - 0.5) * 2 * (k < 2 ? n : 100))) as P3;
    const seat = (a: P3, b: P3, mid: P3): Seat => ({ d: b.map((v, k) => v - a[k]!) as P3, mid: mid.map((v, k) => v - a[k]!) as P3, zero: a.map((v) => -v) as P3 });
    const tally = { origin: 0, centre: 0, back: 0, over: 0, right: 0 };
    let worst = 0;
    for (let i = 0; i < 60; i++) {
      const n = [0, 1000, 4e6][i % 3]!;
      const turn = [roll() * 360 - 180, -90 * Math.ceil(roll() * 3), 360 + roll() * 360, 180 + roll() * 0.01][i % 4]!;
      const origin = roll() < 0.5;
      const pose: Pose = { move: far(1000).map((v) => v + roll()) as P3, turn, origin };
      tally[origin ? 'origin' : 'centre']++;
      if (Math.abs(turn) > 90) tally.back++;
      if (Math.abs(turn) > 360) tally.over++;
      if (!(turn % 90)) tally.right++;
      const [a, b, mid] = [far(n), far(n), far(n).map((v) => v + roll()) as P3];
      const was = seat(a, b, mid);
      const k: Kept = { first: side(), own: own(), pose, at: between(frameOf(pose, was), a, b) };
      expect(poseAt(k, was, a, b)).toEqual(pose);
      // 고쳐 다시 내보낸 파일: 뺀 원점도 가운데도 다르다
      const [a2, b2] = [a.map((v) => v + Math.round(roll() * 50)) as P3, b.map((v) => v - Math.round(roll() * 50)) as P3];
      const now = seat(a2, b2, mid.map((v) => v + roll() * 20) as P3);
      const next = poseAt(k, now, a2, b2);
      expect([next.turn, next.origin]).toEqual([turn, origin]);
      for (const p of [mid, far(n)]) {
        // 겹친 파일의 모형 좌표 p가 첫 모형의 모형 좌표 어디에 놓이는지
        const put = (q: Pose, s: Seat, x: P3, y: P3): number[] => into(frameOf(q, s), p.map((v, e) => v - y[e]!)).map((v, e) => v + x[e]!);
        const [u, v] = [put(pose, was, a, b), put(next, now, a2, b2)];
        worst = Math.max(worst, ...u.map((c, e) => Math.abs(c - v[e]!)));
      }
    }
    expect(worst).toBeLessThan(1e-7);
    expect(Object.values(tally).every((c) => c >= 10)).toBe(true);
  });
});

describe('다시 겹치면', () => {
  const button = (text: string, at: ParentNode = document): HTMLButtonElement | undefined => [...at.querySelectorAll('button')].find((b) => b.textContent === text);
  const texts = (q: string): string[] => [...document.querySelectorAll(q)].map((x) => x.textContent!);
  const over = (view: Seen3d): Mesh3d[] => view.over();
  const where = (view: Seen3d): unknown[] => over(view).map((m) => [m.origin && [...m.origin], m.matrix && [...m.matrix]]);
  const saved = (): Kept[] => JSON.parse(localStorage.getItem(KEY) ?? '[]');
  const HERE: Opts = { from: 5000 };
  async function start(first = file(HOUSE), name = '건축.ifc') {
    document.body.innerHTML = '<div id="app"></div>';
    const view = new Seen3d();
    const app = new IfcApp(document.getElementById('app')!, { client: client(), otherClient: client, viewer: () => asViewer(view) });
    app.mount();
    await expect(app.openFile(new File([first], name), name)).resolves.toBe(true);
    await until(() => view.ready);
    return { app, view, lay: (text = file(HOUSE, HERE), own = '설비.ifc'): Promise<number> => app.layOver([new File([text], own)]) };
  }
  const align = (...values: string[]): void => {
    button('자리 맞추기')!.click();
    const dlg = document.querySelector('.align-dlg')!;
    dlg.querySelectorAll('input').forEach((x, i) => {
      x.value = values[i]!;
      x.dispatchEvent(new Event('input'));
    });
    button('적용', dlg)!.click();
  };
  const MOVED = '돌리고 옮김: 200.5° · X 1200 mm · Y -300 mm · Z 0 mm';

  it('같은 두 파일은 앞에 맞춘 자리에 놓고 알리며, 목록을 접어도 옮긴 채라고 적는다. 되돌리면 잊는다', async () => {
    const one = await start();
    await one.lay();
    expect([texts('.over .badge'), saved()]).toEqual([[], []]);
    const unmoved = where(one.view);
    align('1200', '-300', '0', '200.5');
    const placed = where(one.view);
    await until(() => saved().length === 1);
    const two = await start();
    await two.lay();
    expect(where(two.view)).toEqual(placed);
    expect([texts('.over-row .note'), texts('.toast-text')]).toEqual([[MOVED], [`"설비.ifc" 파일을 앞에 맞춘 자리에 놓았습니다. ${MOVED}.`]]);
    expect([texts('.over summary .badge'), document.querySelector('.over summary')!.contains(document.querySelector('.over .badge'))]).toEqual([['옮김 1개'], true]);
    document.querySelector<HTMLButtonElement>('.toast-act')!.click();
    expect([texts('.over .badge'), where(two.view)]).toEqual([[], unmoved]);
    await until(() => !saved().length);
    const three = await start();
    await three.lay();
    expect([texts('.over-row .note'), texts('.toast-text')]).toEqual([[], []]);
  });

  it('파일이 달라졌으면 옮기지 않고 무엇이 다른지 묻는다. 고르면 바뀌지 않은 요소가 그때와 같은 자리에 놓이고, 다음부터는 되살린다', async () => {
    const one = await start();
    await one.lay();
    align('1200', '-300', '0', '200.5');
    await until(() => saved().length === 1);
    const box = (v: Seen3d, k: number): number[] => range({ meshes: over(v).filter((m) => m.group!.endsWith(`:${k}`)), lines: [] }, [0, 0, 0]);
    const ids = [...new Set(over(one.view).map((m) => m.group!.split(':')[1]!))];
    const before = ids.map((k) => box(one.view, Number(k)));
    // 멀리 부재 하나를 더 그려 다시 내보냈다. 가운데가 달라진다
    const more = file([...HOUSE, { g: 99, name: '새 벽', at: [40000, 9000, 0], size: [3000, 200, 2500] }], HERE);
    const two = await start();
    await two.lay(more, '설비_0519.ifc');
    const odd = '겹친 파일의 이름(앞에는 설비.ifc) · 겹친 파일이 놓인 범위';
    expect([texts('.over .badge'), texts('.over-row .note'), texts('.toast-text')]).toEqual([[], [], [`"설비_0519.ifc" 파일을 앞에 맞춘 자리가 있지만, 그때와 다른 것이 있어 옮기지 않았습니다: ${odd}.`]]);
    // 알림이 사라진 뒤에도 대화 상자에서 고를 수 있다
    button('자리 맞추기')!.click();
    const dlg = document.querySelector('.align-dlg')!;
    expect([...dlg.querySelectorAll('input')].map((x) => x.value)).toEqual(['0', '0', '0', '0']);
    button('앞에 맞춘 자리로', dlg)!.click();
    expect(texts('.over .badge')).toEqual(['옮김 1개']);
    ids.forEach((k, i) => box(two.view, Number(k)).forEach((v, e) => expect(Math.abs(v - before[i]![e]!)).toBeLessThan(0.2)));
    button('자리 맞추기')!.click();
    expect(button('앞에 맞춘 자리로', document.querySelector('.align-dlg')!)).toBeUndefined();
    await until(() => saved().length === 2);
    const three = await start();
    await three.lay(more, '설비_0519.ifc');
    expect([texts('.toast-text')[0], where(three.view)]).toEqual([expect.stringContaining('앞에 맞춘 자리에 놓았습니다'), where(two.view)]);
  });

  it('프로젝트가 다르면 말하지 않고, 저장할 수 없는 브라우저에서는 알린 뒤 그 창에서만 되살린다', async () => {
    const other = file(HOUSE, HERE).replace(G(900), G(901));
    const one = await start();
    await one.lay();
    align('1200', '-300', '0', '0');
    await until(() => saved().length === 1);
    const two = await start();
    await two.lay(other);
    expect([texts('.over-row .note'), texts('.toast-text')]).toEqual([[], []]);
    localStorage.clear();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    align('500', '0', '0', '0');
    await until(() => texts('.toast-text').some((t) => t.startsWith('맞춘 자리를 이 브라우저에 저장하지 못했습니다')));
    document.querySelector<HTMLButtonElement>('.over-off')!.click();
    expect(over(two.view)).toEqual([]);
    await two.lay(other);
    expect(texts('.over-row .note')).toEqual(['옮김: X 500 mm · Y 0 mm · Z 0 mm']);
  });
});
