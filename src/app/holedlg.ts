/**
 * 「구멍 도면 저장(PDF·DXF·CSV)」의 창(100차). 누를 때 나눠 받는다. 창은 boarddlg.ts, 자리를 모으는 것은 holejobs.ts, 재는 것은 holegauge.ts, 종이에 놓는 것은 holesheet.ts, 넣은 값을 기억하는 것은 holebook.ts.
 * 여유와 묶는 거리와 한계는 이 창에서 넣는다. 자리를 다시 찾지 않고 크기와 묶음만 새로 셈한다
 */
import type { ModelIndexData } from '../contracts';
import { boardDialog, type BoardApp, type BoardMade } from './boarddlg';
import { inTurns } from './clash';
import type { Counted, CutHost } from './cutjobs';
import { data, h } from './dom';
import { pacer, roughText } from './dxf';
import { fmtCount, readNumber } from './format';
import { HOLE_KINDS, keepHoles, LEVELS, readHoles, type HoleKind, type HoleSet, type Level, type SpareRule } from './holebook';
import { gaugeHoles, sparesIn } from './holegauge';
import type { HolesFound } from './holejobs';
import { HOLE_PEN, HoleBoard, KIND_WORDS, LEVEL_WORDS } from './holesheet';
import { placeBoard } from './joinerydlg';
import { joinPasses } from './passjoin';
import { fileOf } from './plancut';
import { Sheet } from './sheet';

/** 파일 이름의 꼬리 */
const TAIL = 'opening-drawing';
const EMPTY = '배관이나 덕트가 벽, 바닥, 보의 두 면을 다 지나는 자리가 없어 구멍 도면을 만들 수 없습니다.';
const MUTE = '해석 기능이 멈춰 설비와 부재를 묻지 못했습니다. 구멍 도면을 만들 수 없습니다.';

function holesText({ counts: c, found }: HoleBoard, far: readonly string[] = []): string[] {
  const n = fmtCount;
  const { missed, failed, unmade } = found.r;
  return [
    ...(c.plain === c.holes ? ['구멍의 여유를 넣지 않았습니다. 구멍의 크기는 관과 보온의 바깥 그대로입니다.'] : c.plain ? [`구멍 ${n(c.plain)}개에는 여유를 더하지 않았습니다. 크기는 관과 보온의 바깥 그대로입니다.`] : []),
    ...(c.done ? [`이미 맞게 나 있는 구멍은 ${n(c.done)}개입니다. 난 구멍의 크기를 함께 적습니다.`] : []),
    ...(c.short ? [`구멍 ${n(c.short)}개는 이미 난 개구부가 모자랍니다. 어느 쪽으로 얼마나 모자라는지 표에 적습니다.`] : []),
    ...(c.past ? [`보의 구멍 ${n(c.past)}개는 남는 춤이나 끝에서의 거리가 넣은 한계보다 작습니다.`] : []),
    ...(c.unsure ? [`구멍 ${n(c.unsure)}개는 확실하지 않습니다. 까닭은 그림 밑에 있습니다.`] : []),
    ...(c.blind ? [`굽은 벽을 지나는 구멍 ${n(c.blind)}개는 크기와 벽의 그림을 내지 못했습니다. 평면에 자리만 있습니다.`] : []),
    ...(c.tight ? [`구멍 ${n(c.tight)}개는 여유까지 더하면 맞춘 구멍 요청보다 큽니다. 어느 쪽으로 얼마나 큰지 표에 적습니다.`] : []),
    ...(c.idle ? [`구멍 요청 ${n(c.idle)}개에는 지나는 관이 없어 그림에 넣지 않았습니다. 이름은 표 위에 있습니다.`] : []),
    ...(c.bare ? [`구멍 ${n(c.bare)}개는 관을 덮은 보온이 그 부재를 지나지 않아 관만의 크기입니다.`] : []),
    ...(found.twins ? [`같은 자리에 두 번 적힌 구멍 ${n(found.twins)}개는 한 번만 셌습니다.`] : []),
    ...(missed.end + missed.along + missed.edge ? [`겹쳤지만 두 면을 다 지나지 않은 짝 ${n(missed.end + missed.along + missed.edge)}개는 넣지 않았습니다. 간섭 탭의 「관통 자리」에서 볼 수 있습니다.`] : []),
    ...(failed.size ? [`메모리가 모자라 견주지 못한 요소 ${n(failed.size)}개`] : []),
    ...(unmade ? [`형상을 만들지 못해 견주지 못한 요소 ${n(unmade)}개`] : []),
    ...(c.rough ? [roughText(c.rough)] : []),
    ...(found.mute.length ? [`해석 기능이 멈춰 구멍을 찾지 못한 겹친 파일: ${found.mute.join(' · ')}`] : []),
    ...(far.length ? [`아주 멀리 떨어져 있어 넣지 않은 겹친 파일: ${far.join(' · ')}`] : []),
  ];
}

/** 모은 자리에서 구멍 도면을. 만들 것이 없으면 그 까닭, 그만두었으면 null */
export async function holesMade(found: HolesFound | null, unit: ModelIndexData['lengthUnit'], set: HoleSet, over: CutHost['over'], stopped: () => boolean): Promise<(BoardMade & { board: HoleBoard }) | { why: string } | null> {
  if (!found) return { why: MUTE };
  if (!found.r.list.length) return { why: EMPTY };
  const joined = set.join === undefined ? null : await inTurns(joinPasses(found.r, set.join, sparesIn(found, set)), () => undefined, stopped);
  if (stopped()) return null;
  const made = await pacer(() => !stopped())(gaugeHoles(found, joined?.holes ?? found.r.list, set));
  if (!made || stopped()) return null;
  const seen = new Set(found.r.list.flatMap((x) => [x.part, x.run]).map((e) => fileOf(found.whom(e).id)));
  const board = new HoleBoard(found, made, unit, set, (over?.names ?? []).filter((_, i) => seen.has(i + 1)));
  const feet = Sheet.feet(unit.toMetre);
  return {
    board,
    pen: HOLE_PEN,
    count: `구멍 ${fmtCount(board.counts.holes)}개를 평면 ${fmtCount(made.plans.length)}개와 벽·보의 그림 ${fmtCount(made.views.length)}개로 그립니다.`,
    notes: holesText(board, over?.far),
    place: (type, ask) => placeBoard(board, type, ask, feet, feet ? [24, 48, 48] : [20, 50, 50]),
  };
}
/** 도면 묶음에 넣을 것: 틀의 값이 있으면 그것, 없으면 기억해 둔 값으로 */
export async function holesBound(counted: Counted, unit: ModelIndexData['lengthUnit'], over: CutHost['over'], stopped: () => boolean): Promise<BoardMade | { why: string }> {
  return (await holesMade(await counted.holes(stopped), unit, counted.holeSet ?? readHoles(), over, stopped)) ?? { why: MUTE };
}

const FIELDS = { spare: '구멍의 여유', join: '묶는 거리', rest: '보에 남길 춤', end: '보의 끝에서' } as const;
const BLANKS = { spare: '더하지 않음', join: '묶지 않음', rest: '견주지 않음', end: '견주지 않음' } as const;

/** 값을 넣는 칸들. 고칠 때마다 새 표를 짓는다 */
function holePanel(solve: (set: HoleSet) => Promise<void>, inches: boolean): HTMLElement {
  const set = readHoles();
  const [name, by] = inches ? (['in', 0.0254] as const) : (['mm', 1e-3] as const);
  const told = h('p', { class: 'note', role: 'status' });
  const keep = (): void => {
    if (!keepHoles(set)) told.textContent = '값을 이 브라우저에 저장하지 못했습니다. 이 창을 닫으면 사라집니다.';
    void solve({ ...set });
  };
  const field = (key: keyof typeof FIELDS): HTMLElement => {
    const was = set[key];
    const el = h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', value: was === undefined || (key === 'spare' && !was) ? '' : String(Number((was / by).toFixed(3))), placeholder: BLANKS[key] });
    const apply = (done: boolean): void => {
      const blank = !el.value.trim();
      const { v, note } = blank ? { v: undefined, note: '' } : readNumber(el.value, name);
      const bad = blank ? '' : v === undefined ? note! : v < 0 ? '0 이상으로 넣어 주세요' : '';
      if (done || !bad) {
        told.textContent = bad || (note ?? '');
        bad ? el.setAttribute('aria-invalid', 'true') : el.removeAttribute('aria-invalid');
      }
      if (bad) return;
      // 0은 「닿거나 겹치면 묶음」이고, 한계의 0은 견주지 않는 것이다
      const next = v === undefined ? (key === 'spare' ? 0 : undefined) : v || key === 'spare' || key === 'join' ? v * by : undefined;
      if (next === set[key]) return;
      if (next === undefined) delete set[key as Exclude<typeof key, 'spare'>];
      else set[key] = next;
      keep();
    };
    el.addEventListener('input', () => apply(false));
    el.addEventListener('change', () => apply(true));
    el.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing) return;
      e.preventDefault();
      apply(true);
    });
    return h('label', { class: 'field' }, h('span', {}, FIELDS[key]), h('span', { class: 'limit' }, el, data(name)));
  };
  // 갈래와 크기마다 다른 여유(101차). 다 넣지 않은 줄은 쓰지 않는다
  const rules: { rule: Partial<SpareRule>; el: HTMLElement }[] = [];
  const list = h('div', { class: 'spares' });
  const ruled = (): void => {
    const by = rules.flatMap(({ rule: { spare, ...rest } }) => (spare === undefined ? [] : [{ ...rest, spare }]));
    if (JSON.stringify(by) === JSON.stringify(set.by ?? [])) return;
    if (by.length) set.by = by;
    else delete set.by;
    keep();
  };
  const addRule = (rule: Partial<SpareRule>): HTMLElement => {
    const kind = h('select', { 'aria-label': '여유를 다르게 넣을 관' }, h('option', { value: '' }, '모든 관'), ...HOLE_KINDS.map((k) => h('option', { value: k }, KIND_WORDS[k])));
    kind.value = rule.kind ?? '';
    kind.addEventListener('change', () => {
      if (kind.value) rule.kind = kind.value as HoleKind;
      else delete rule.kind;
      ruled();
    });
    const input = (key: 'to' | 'spare', label: string, blank: string): HTMLElement => {
      const el = h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', 'aria-label': label, value: rule[key] === undefined ? '' : String(Number((rule[key] / by).toFixed(3))), placeholder: blank });
      el.addEventListener('change', () => {
        const { v, note } = el.value.trim() ? readNumber(el.value, name) : { v: undefined, note: '' };
        const bad = !el.value.trim() ? '' : v === undefined ? note! : v < 0 || (key === 'to' && !v) ? '0보다 큰 값으로 넣어 주세요' : '';
        told.textContent = bad || (note ?? '');
        bad ? el.setAttribute('aria-invalid', 'true') : el.removeAttribute('aria-invalid');
        if (bad) return;
        if (v === undefined) delete rule[key];
        else rule[key] = v * by;
        ruled();
      });
      el.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' || e.isComposing) return;
        e.preventDefault();
        el.dispatchEvent(new Event('change'));
      });
      return h('span', { class: 'limit' }, el, data(name));
    };
    const out = h('button', { type: 'button', class: 'mini', 'aria-label': '이 여유 빼기' }, '빼기');
    const el = h('div', { class: 'spare', role: 'group', 'aria-label': '갈래와 크기마다 다른 여유' }, kind, input('to', '지름이나 긴 변이 얼마까지', '크기 상관없이'), input('spare', '그 관의 여유', '여유'), out);
    out.addEventListener('click', () => {
      const i = rules.findIndex((r) => r.el === el);
      rules.splice(i, 1);
      el.remove();
      ruled();
      (rules[Math.min(i, rules.length - 1)]?.el.querySelector('button') ?? more).focus({ preventScroll: true });
    });
    rules.push({ rule, el });
    list.append(el);
    return kind;
  };
  const more = h('button', { type: 'button', class: 'mini' }, '갈래와 크기마다 다른 여유 더하기');
  more.addEventListener('click', () => addRule({}).focus({ preventScroll: true }));
  for (const r of set.by ?? []) addRule({ ...r });
  const level = h('select', { 'aria-label': '높이를 잴 데' }, ...LEVELS.map((l) => h('option', { value: l }, LEVEL_WORDS[l])));
  level.value = set.level;
  level.addEventListener('change', () => {
    set.level = level.value as Level;
    keep();
  });
  return h('details', { class: 'groups', open: '' },
    h('summary', {}, '여유와 묶음과 높이'),
    h('p', { class: 'hint' }, '여유는 구멍의 사방에 더합니다. 묶는 거리는 두 구멍 사이에 남을 살의 폭이고, 그보다 가까운 구멍은 네모 하나로 묶습니다. 남길 춤과 보의 끝에서의 거리는 넣으면 견줘 말합니다. 어떤 값이 맞는지는 앱이 정하지 않습니다. 값은 이 브라우저에만 저장합니다.'),
    field('spare'), list, more, h('p', { class: 'hint' }, '갈래를 고른 줄을 모든 관의 줄보다 먼저 쓰고, 크기가 맞는 줄 가운데 가장 작은 것을 씁니다. 맞는 줄이 없으면 위의 여유입니다. 크기는 보온을 뺀 지름이나 긴 변입니다.'), field('join'),
    h('label', { class: 'field' }, h('span', {}, '높이를 잴 데'), level),
    field('rest'), field('end'), told,
  );
}

/** 창을 연다 */
export function saveHoles(app: BoardApp): void {
  const unit = app.index.lengthUnit;
  boardDialog(app, {
    title: '구멍 도면 저장',
    table: '구멍 도면',
    which: 'holes',
    tail: TAIL,
    hint: '배관과 덕트가 벽, 바닥, 보의 두 면을 다 지나는 자리마다 구멍의 크기와 자리를 표와 평면과 벽의 그림으로 그립니다. 숨기거나 격리한 것과 상관없고, 화면에 보이는 겹친 파일의 것도 봅니다. 구멍을 내도 되는지는 말하지 않습니다.',
    early: '형상을 다 만든 뒤에 구멍 도면을 저장할 수 있습니다.',
    busy: '배관과 덕트가 지나는 자리를 찾는 중입니다. 큰 모형은 시간이 걸립니다.',
    saved: { csv: '구멍의 표 CSV를 저장했습니다.', dxf: '구멍 도면 DXF를 저장했습니다.', pdf: '구멍 도면 PDF를 저장했습니다.' },
    scaled: true,
    find: async (host, stopped, counted) => {
      const found = await counted.holes(stopped);
      const made = await holesMade(found, unit, readHoles(), host.over, stopped);
      if (!made || 'why' in made) return made ?? { why: MUTE };
      let turn = 0;
      return {
        ...made,
        panel: (redo) =>
          holePanel(async (set) => {
            const mine = ++turn;
            counted.holeSet = set;
            const next = await holesMade(found, unit, set, host.over, () => stopped() || mine !== turn);
            if (next && !('why' in next) && mine === turn) redo(next);
          }, Sheet.feet(unit.toMetre)),
      };
    },
  });
}
