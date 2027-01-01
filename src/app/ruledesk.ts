/**
 * 「규칙을 한 파일로」 칸(129차): 비워 둘 자리 · 닿는 범위 · 행거 · 양중 검토의 창에 함께 놓는다. 넷에 넣은 값을 한 파일로 저장하고, 받은 파일의 것이 내 것과 무엇이 다른지 보인 뒤 고른 갈래만 바꾼다. 담는 것과 견주는 셈은 rulefile.ts.
 *
 * - 파일을 열어도 바꾸지 않는다. 갈래마다 「내 것 그대로」와 「파일의 것으로」 가운데 고르고 단추를 눌러야 바뀐다. 내 것이 빈 갈래만 파일의 것이 먼저 골라져 있다
 * - 저장하는 파일의 이름에 연 파일의 이름을 넣지 않는다
 * - 이 창의 값이 바뀌면 칸들을 새로 만들고 다시 셈한다
 */
import type { Counted } from './cutjobs';
import { data, h } from './dom';
import { fmtCount } from './format';
import { keepHangs, readHangs } from './hangbook';
import { keepLifts, readLifts } from './liftbook';
import { keepReaches, readReaches } from './reachbook';
import { BOOK, filledIn, gapsOf, packRules, parseRules, RULE_KINDS, type RuleGap, type RuleKind, type RuleSets, takenIn } from './rulefile';
import { saveBlob } from './save';
import { uiText } from './screen';
import { keepSpaces, readSpaces } from './spacebook';

interface Shelf {
  read(): RuleSets[RuleKind];
  keep(set: never): boolean;
  /** 창들이 나눠 쓰는 값의 자리(cutjobs.ts Counted) */
  slot: 'spaceSet' | 'reachSet' | 'hangSet' | 'liftSet';
}
const SHELF: Readonly<Record<RuleKind, Shelf>> = {
  space: { read: readSpaces, keep: keepSpaces, slot: 'spaceSet' }, reach: { read: readReaches, keep: keepReaches, slot: 'reachSet' },
  hang: { read: readHangs, keep: keepHangs, slot: 'hangSet' }, lift: { read: readLifts, keep: keepLifts, slot: 'liftSet' },
};
export interface RuleHost<S extends object> {
  kind: RuleKind;
  /** 이 창이 쥔 값. 바꿀 때 이것을 고친다 */
  set: S;
  toMetre: number;
  counted: Pick<Counted, Shelf['slot']>;
  /** 바뀐 값으로 칸들을 새로 만든다 */
  fresh(): HTMLElement;
  /** 다시 셈한다 */
  solve(set: S): void;
}
const row = ({ label, one, gone = [], more = [], moved }: RuleGap): HTMLElement => {
  const line = (word: string, l: readonly string[]): HTMLElement[] => l.map((t) => h('p', { class: 'rule-line' }, h('span', {}, word), ' ', data(t)));
  const blank = (v: string): HTMLElement => (v ? data(v) : h('span', {}, '(비움)'));
  return h('li', {}, h('span', { class: 'rule-name', translate: 'no' }, label), ...(one ? [h('p', { class: 'rule-line' }, h('span', {}, '내 것:'), ' ', blank(one[0])), h('p', { class: 'rule-line' }, h('span', {}, '파일:'), ' ', blank(one[1]))] : []), ...line('내 것에만:', gone), ...line('파일에만:', more), ...(moved ? [h('p', { class: 'hint' }, '같은 줄들의 차례가 다릅니다.')] : []));
};

/** 창의 칸들 밑에 규칙 파일의 칸을 붙인다 */
export function withRules<S extends object>(desk: HTMLElement, host: RuleHost<S>): HTMLElement {
  const { kind: here, counted, toMetre } = host;
  const told = h('div', { class: 'rule-told', role: 'status' });
  const choose = h('div', { class: 'rule-gaps' });
  const mine = (): RuleSets => Object.fromEntries(RULE_KINDS.map((k) => [k, k === here ? host.set : (counted[SHELF[k].slot] ?? SHELF[k].read())]));
  const tell = (...rows: (string | HTMLElement)[]): void => told.replaceChildren(...rows.map((t) => h('p', { class: 'note' }, t)));
  const input = h('input', { type: 'file', accept: '.json,application/json', hidden: true, 'aria-hidden': 'true', tabindex: -1 });
  const button = (label: string, run: () => void): HTMLButtonElement => {
    const b = h('button', { type: 'button', class: 'mini' }, label);
    b.addEventListener('click', run);
    return b;
  };
  const save = button('규칙 파일 저장', () => {
    const sets = mine();
    const kinds = filledIn(sets);
    if (!kinds.length) return tell('넣은 값이 없어 저장할 것이 없습니다.');
    void saveBlob(new Blob([packRules(sets)], { type: 'application/json' }), 'opencad-ifc-rules.json').then(({ via }) => via !== 'cancelled' && tell(h('span', { translate: 'no' }, `${uiText('규칙 파일을 저장했습니다. 담은 것:')} ${kinds.map((k) => uiText(BOOK[k].title)).join(', ')}`)), () => tell('파일을 저장하지 못했습니다.'));
  });
  const open = button('규칙 파일 열기', () => input.click());
  /** 파일을 견주어 고를 칸들을 놓는다 */
  const weigh = (source: string): void => {
    choose.replaceChildren();
    const got = parseRules(source);
    if (!got) return tell('규칙 파일이 아닙니다.');
    const { sets, bad, strange, later } = got;
    const notes = [
      ...(bad ? [`꼴이 아니어서 읽지 않은 줄과 값이 ${fmtCount(bad)}개 있습니다.`] : []),
      ...(strange ? [`이 앱이 모르거나 현장의 것이라 읽지 않은 값이 ${fmtCount(strange)}개 있습니다.`] : []),
      ...(later ? ['더 새로운 앱에서 저장한 파일이라 빠진 것이 있을 수 있습니다.'] : []),
    ];
    const kinds = RULE_KINDS.filter((k) => sets[k]);
    if (!kinds.length) return tell('이 파일에서 읽은 규칙이 없습니다.', ...notes);
    const now = mine();
    const set = filledIn(now);
    const parts = kinds.map((k) => ({ k, gaps: gapsOf(k, now, sets, toMetre, uiText) }));
    const odd = parts.filter((p) => p.gaps.length);
    if (!odd.length) return tell('파일의 규칙이 내 것과 같습니다. 바꿀 것이 없습니다.', ...notes);
    const picks = new Map<RuleKind, HTMLInputElement>();
    choose.append(...parts.map(({ k, gaps }) => {
      const title = h('legend', {}, BOOK[k].title);
      if (!gaps.length) return h('fieldset', {}, title, h('p', { class: 'hint' }, '내 것과 같습니다.'));
      const [stay, take] = [false, true].map((on) => h('input', { type: 'radio', name: `rule-${k}`, checked: on === !set.includes(k) })) as [HTMLInputElement, HTMLInputElement];
      picks.set(k, take);
      return h('fieldset', {}, title, h('div', { class: 'rule-pick' }, h('label', { class: 'inline' }, stay, h('span', {}, '내 것 그대로')), h('label', { class: 'inline' }, take, h('span', {}, '파일의 것으로'))), h('ul', {}, ...gaps.map(row)));
    }), h('div', { class: 'acts' }, button('고른 대로 바꾸기', () => swap(sets, [...picks].flatMap(([k, r]) => (r.checked ? [k] : [])))), button('취소', () => {
      choose.replaceChildren();
      tell('아무것도 바꾸지 않았습니다.');
      open.focus({ preventScroll: true });
    })));
    tell('아직 아무것도 바꾸지 않았습니다. 갈래마다 고른 뒤 「고른 대로 바꾸기」를 누르세요.', ...notes);
  };
  const swap = (sets: RuleSets, kinds: readonly RuleKind[]): void => {
    if (!kinds.length) return tell('파일의 것으로 고른 갈래가 없습니다. 아무것도 바꾸지 않았습니다.');
    const now = mine();
    let kept = true;
    for (const k of kinds) {
      const next = takenIn(k, now, sets);
      kept = SHELF[k].keep(next as never) && kept;
      counted[SHELF[k].slot] = next as never;
    }
    choose.replaceChildren();
    tell(h('span', { translate: 'no' }, `${uiText('파일의 것으로 바꿨습니다:')} ${kinds.map((k) => uiText(BOOK[k].title)).join(', ')}`), ...(kept ? [] : ['값을 이 브라우저에 저장하지 못했습니다. 이 창을 닫으면 사라집니다.']));
    open.focus({ preventScroll: true });
    if (!kinds.includes(here)) return;
    for (const k of Object.keys(host.set)) delete (host.set as Record<string, unknown>)[k];
    Object.assign(host.set, structuredClone(counted[SHELF[here].slot]));
    const next = host.fresh();
    desk.replaceWith(next);
    desk = next;
    host.solve(structuredClone(host.set));
  };
  input.addEventListener('change', () => {
    const f = input.files?.[0];
    input.value = '';
    if (f) void f.arrayBuffer().then((bytes) => weigh(new TextDecoder().decode(bytes)), () => tell('파일을 읽지 못했습니다.'));
  });
  return h('div', {}, desk, h('details', { class: 'groups' }, h('summary', {}, '규칙을 한 파일로'),
    h('p', { class: 'hint' }, '비워 둘 자리 · 닿는 범위 · 덕트·배관 행거 · 양중 검토에 넣은 값을 한 파일로 저장해 다른 컴퓨터에서 엽니다. 이 모형이나 현장의 것(층 · 공정표의 일 · 크레인과 야적장의 자리 · 서는 차례 · 맡길 것 · 놓을 수 있는 데 · 넘어갈 높이)과 사람과 연 파일의 이름은 담지 않습니다. 그것까지 옮기려면 도면 묶음의 틀로 저장하세요.'),
    h('div', { class: 'acts' }, save, open, input), told, choose));
}
