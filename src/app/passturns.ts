/**
 * 「관통 자리」와 「구멍 요청」을 앞 결과와 견준 화면(49차): 갈래의 단추와, 갈래마다의 줄·무엇이 어떻게 달라졌는지·까닭. 셈은 passpast.ts.
 * 지금 있는 줄은 목록(passview.ts·askview.ts)이 그리던 그대로 그리고 달라진 것만 더한다. 앞 CSV에만 있는 줄은 여기서 그린다: 누르면 남은 요소를 색으로 가르고 그때의 자리로 간다
 */
import { layerLines, line, mm, pastWho, placeLine, plain, saveSheet, whereLine, type PassKit, type Turned } from './askview';
import { named } from './clash';
import { REASONS } from './clashpast';
import { data, h } from './dom';
import { fmtCount } from './format';
import { gapWord, sizeOf, type AskRow, type PassResult, type PassRow } from './pass';
import { joinSize, joinSpot, joinTurns, movedBy, passTurnsCsv, PASS_GROUPS, stateWord, STATE_WORDS, whatWord, type PassDiff, type PassGroup, type PassPastRow, type What } from './passpast';
import type { Joined } from './passjoin';
import { action, foldRow, longList } from './results';
import { uiText } from './screen';

const TURNS: Record<PassGroup, [chip: (n: string) => string, about: string]> = {
  new: [(n) => `새로 생김 ${n}개`, '앞 CSV에 없던 줄입니다.'],
  moved: [(n) => `달라짐 ${n}개`, '앞에도 있었고 달라진 것이 있는 줄입니다. 크기·두께·깊이는 1 mm, 자리와 구멍 벽까지는 3 mm, 각은 0.5°부터 달라진 것으로 봅니다.'],
  gone: [(n) => `없어짐 ${n}개`, '두 요소가 모두 지금 파일에 있지만 이제 이 자리를 지나거나 걸치지 않는 줄입니다.'],
  removed: [(n) => `요소가 지워짐 ${n}개`, '한쪽이나 두 쪽의 GlobalId가 지금 파일에 없는 짝입니다.'],
  closed: [(n) => `열지 않은 파일 ${n}개`, '지금 열지 않은 파일의 요소가 든 짝입니다. 그 파일을 겹치고 다시 찾으면 견줄 수 있습니다.'],
  unsure: [(n) => `알 수 없음 ${n}개`, '조건이 달라 한쪽에서 볼 수 없던 짝입니다. 까닭은 줄마다 적었습니다.'],
  same: [(n) => `그대로 ${n}개`, '앞과 같은 줄입니다.'],
};
const deg = (v: number): string => `${Number(v.toFixed(1))}°`;
const pastSize = (p: PassPastRow): string => sizeOf({ dia: (p.dia ?? 0) / 1000, w: (p.w ?? 0) / 1000, h: (p.h ?? 0) / 1000 });

export function passTurns(r: PassResult, d: PassDiff, kit: PassKit, keep: { spare: number }, acts: { again: (() => void) | null; leave: HTMLElement }): Turned {
  const { find, rows, name, terms } = d.past;
  const list: readonly (PassRow | AskRow)[] = find === 'ask' ? r.asks : r.list;
  const shift = kit.host.index()?.shift ?? [0, 0, 0];
  const word = (ko: string): HTMLElement => h('span', {}, ko);
  /** 지금 화면의 구멍 여유(m)와 묶은 것(50차) */
  let [spare, joined] = [0, null as Joined | null];

  /** 「크기: Ø 110 mm → Ø 160 mm」 */
  const change = (i: number, k: What): HTMLElement => {
    const [x, p] = [list[i]!, rows[d.was[i]!]!];
    const arrow = (a: Node | string, b: Node | string): (Node | string)[] => [a, ' → ', b];
    const both = (a: string, b: string): (Node | string)[] => [plain(`${a} → ${b}`)];
    const was = (v: number | null): string => mm((v ?? 0) / 1000);
    const cells = ((): (Node | string)[] => {
      switch (k) {
        case 'state':
          return arrow(word(stateWord(find, p.state!)), word(stateWord(find, x.state)));
        case 'fit':
          return arrow(word(STATE_WORDS.fit[p.fit as 'in'][0]), word(STATE_WORDS.fit[(x as PassRow).fit!][0]));
        case 'size':
          return both(pastSize(p), sizeOf(x));
        case 'place':
          return [word(`${Number(movedBy(x, p, shift, d.what.get(i)?.includes('host')).toFixed(1))} mm 옮겨짐`)];
        case 't':
          return both(was(p.t), mm(x.t));
        case 'turn':
          return both(deg(p.turn ?? 0), deg(x.turn));
        case 'angle':
          return both(deg(p.angle ?? 0), deg(x.angle));
        case 'gap':
          return arrow(word(gapWord(p.gap! >= 1000 ? Infinity : p.gap! / 1000, (t) => t)), word(gapWord(x.gap!, (t) => t)));
        case 'depth':
          return both(was(p.depth), mm(x.depth));
        case 'deep':
          return both(was(p.deep), mm((x as AskRow).deep));
        case 'join': {
          const hole = joined!.by.get(x as PassRow)?.hole;
          const [a, b] = [p.kind === 'in' ? `${p.joinW} × ${p.joinH} mm` : null, hole && `${joinSize(hole, spare).join(' × ')} mm`];
          if (a && a === b) return [plain(a), ' ', word(`${Number(movedBy(hole!, joinSpot(p), shift).toFixed(1))} mm 옮겨짐`)];
          return arrow(a ? plain(a) : word('묶지 않음'), b ? plain(b) : word('묶지 않음'));
        }
        case 'runs':
          return both(fmtCount(p.runs!), fmtCount((x as AskRow).runs));
        case 'host': {
          const now = x.part < 0 ? null : named(r, x.part);
          const say = (o: { name: string; cls: string } | null): HTMLElement => (o ? plain(o.name || o.cls) : word('걸친 부재 없음'));
          const [, cls, own] = p.told[1];
          return arrow(say(cls || own ? { name: own!, cls: cls! } : null), say(now));
        }
      }
    })();
    return h('span', { class: 'sub pass-turn' }, word(whatWord(k, find)), ': ', ...cells);
  };
  const reason = (n: number): HTMLElement | null => (n ? h('span', { class: 'sub pass-turn' }, REASONS[n]!) : null);

  /** 앞 CSV에만 있는 줄 */
  const lost = (j: number): HTMLElement => {
    const p = rows[j]!;
    const now = d.at.get(j)!;
    const colorOf = (k: number): PassKit['colors'][number] => kit.colors[find === 'ask' ? (k ? 0 : 2) : k ? 1 : 0];
    const parts = now.flatMap(({ e }, k) => (e < 0 ? [] : [{ e, color: colorOf(k) }]));
    const at = p.x === null || p.y === null || p.z === null ? null : ([p.x - shift[0]!, p.y - shift[1]!, p.z - shift[2]!] as [number, number, number]);
    const size = pastSize(p);
    const go = (): void => {
      if (at) kit.show(r, { parts, title: '앞에 찾은 자리', size, at, radius: Math.max(1, ((p.t ?? 0) / 1000) * 2, (Math.hypot(p.w ?? 0, p.h ?? 0) / 1000) * 1.5) }, li);
    };
    const whom = p.told.flatMap(([file, cls, name, guid], k) => (k && p.sides.length < 2 ? [] : [pastWho({ file: file!, cls: cls!, name: name!, guid: guid! }, now.some(({ e }, n) => e >= 0 && !!n === !!k) ? colorOf(k) : null)]));
    const li = foldRow(
      [
        h('span', { class: 'compare-line' }, h('span', { class: 'badge clash-depth', translate: 'no' }, size), p.state && h('span', { class: 'badge clash-plain' }, stateWord(find, p.state)), p.fit && h('span', { class: 'badge clash-plain' }, STATE_WORDS.fit[p.fit as 'in'][0])),
        ...whom,
        p.floor ? whereLine({ floor: { name: p.floor, z: 0 }, up: (p.up ?? 0) / 1000, axes: [] }) : null,
        reason(d.then[j]!),
      ],
      () =>
        h(
          'div',
          { class: 'compare-detail' },
          h('table', { class: 'set-table rel-table' }, h('tbody', {}, ...p.sides.map((s) => h('tr', {}, h('th', { scope: 'row', translate: 'no' }, 'GlobalId'), h('td', { translate: 'no' }, s.guid || '-'))), p.t ? line('부재 두께', plain(mm(p.t / 1000))) : null, at && placeLine(at, kit.host))),
          at && h('div', { class: 'compare-acts' }, action('다시 보기', go, { title: '지금 파일에 있는 요소를 색으로 가리고 그리로 갑니다' }), kit.host.narrow() ? action('3D에서 보기', () => kit.host.peek()) : null),
        ),
      go,
    );
    return li;
  };

  /** 고른 갈래. 고르기 전이거나 고른 갈래가 비면 줄이 있는 첫 갈래 */
  let group: PassGroup | null = null;
  let draw: Parameters<Turned['show']>[0] = () => h('li');
  const about = h('p', { class: 'note' });
  const unlike = h('p', { class: 'note', role: 'status', hidden: true });
  const long = longList((i: number) => (i < 0 ? lost(~i) : draw(i, [...(d.what.get(i) ?? []).map((k) => change(i, k)), reason(d.now[i]!)])));
  /** 달라진 줄에서 무엇이 몇 개씩 달라졌는지 */
  const tally = (): (Node | string)[] => {
    const by = new Map<What, number>();
    for (const list of d.what.values()) for (const k of list) by.set(k, (by.get(k) ?? 0) + 1);
    return [...by].sort((a, b) => b[1] - a[1]).flatMap(([k, n], i) => [i ? ' · ' : ' ', word(whatWord(k, find)), ` ${fmtCount(n)}`]);
  };
  const pick = (g: PassGroup): void => {
    chips.forEach((c, i) => {
      const k = PASS_GROUPS[i]!;
      c.textContent = TURNS[k][0](fmtCount(d.groups[k].length));
      c.disabled = !d.groups[k].length;
      c.setAttribute('aria-pressed', String(k === g));
    });
    about.replaceChildren(word(d.groups[g].length ? TURNS[g][1] : '두 결과에 모두 줄이 없습니다.'), ...(g === 'moved' ? tally() : []));
    long.show(d.groups[g]);
  };
  const chips = PASS_GROUPS.map((g) =>
    action(
      '',
      () => {
        kit.host.spot(null);
        pick((group = g));
      },
      { 'data-key': g },
    ),
  );
  const save = action('CSV 저장', () => void saveSheet(kit.host, () => passTurnsCsv(d, r, find === 'ask' ? keep.spare : spare, shift, uiText, joined, (list) => layerLines(kit, r, list)), `${uiText(find === 'ask' ? '구멍 요청' : '관통 자리')}-${uiText('견준 결과')}`), {
    title: '견준 결과를 상태·앞의 값·까닭과 함께 CSV 파일에 적습니다. 다음에 이 파일을 골라 이어서 견줄 수 있습니다',
  });
  return {
    find,
    nodes: [
      h('p', { class: 'note' }, data(name), ' ', word(`앞에 저장한 줄 ${fmtCount(rows.length)}개와 견줬습니다.`)),
      ...d.notes.map((t) => h('p', { class: 'note' }, t)),
      unlike,
      h('div', { class: 'compare-acts' }, terms && d.apart && acts.again ? action('앞 조건으로 찾기', acts.again, { title: '파일·요소·값을 앞에 찾을 때와 같게 고르고 다시 찾습니다' }) : null, save, acts.leave),
      h('div', { class: 'compare-acts', role: 'group', 'aria-label': '결과로 거르기' }, ...chips),
      about,
      long.list,
      long.more,
    ],
    show: (row, by = 0, holes = null) => {
      [draw, spare, joined] = [row, by, holes];
      const why = joinTurns(d, r, joined, shift);
      unlike.replaceChildren(...(why ? [word(why)] : []));
      unlike.hidden = !why;
      pick(group && d.groups[group].length ? group : (PASS_GROUPS.find((g) => d.groups[g].length) ?? 'same'));
    },
  };
}
