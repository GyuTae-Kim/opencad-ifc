/**
 * 「벽 나눔도 저장(PDF·DXF·CSV·XLSX)」의 창(109차). 누를 때 나눠 받는다. 창은 boarddlg.ts, 벽을 모아 놓는 것은 coursejobs.ts, 그림과 표는 coursesheet.ts, 넣은 값은 coursebook.ts.
 * 벽 종류마다 무엇으로 나눌지와, 블록 · 스터드 · 보드의 크기와 놓는 법을 이 창에서 넣는다. 값만 바뀌면 벽을 다시 모으지 않는다
 */
import type { ModelIndexData } from '../contracts';
import { boardDialog, type BoardApp, type BoardMade } from './boarddlg';
import { type CourseSet, type CourseUse, keepCourses, readCourses, SIZE_MOST, type SizeKey, SIZES, sizeOk } from './coursebook';
import { type CoursesFound, kindKey } from './coursejobs';
import { COURSE_PEN, CourseBoard, USE_WORDS } from './coursesheet';
import type { Counted } from './cutjobs';
import { data, h } from './dom';
import { fmtCount, fmtNum, readNumber } from './format';
import { placeBoard } from './joinerydlg';
import { uiText } from './screen';
import { Sheet } from './sheet';

const MUTE = '해석 기능이 멈춰 벽을 묻지 못했습니다. 벽 나눔도를 만들 수 없습니다.';
const EMPTY = '벽(IfcWall)이 없어 벽 나눔도를 만들 수 없습니다.';

/** 놓은 뒤에 할 말들 */
export function courseText({ counts: c, found }: CourseBoard): string[] {
  const n = fmtCount;
  const { blank, failed, site, set } = found;
  return [
    ...(c.blocks ? [`블록: 온 장 ${n(c.laid.block.whole)}장과 자른 장 ${n(c.laid.block.cut)}장을 놓았습니다.`] : []),
    ...(c.boards ? [`보드: 온 장 ${n(c.laid.board.whole)}장과 자른 장 ${n(c.laid.board.cut)}장을 놓았습니다.`] : []),
    ...(blank.block ? [`블록의 길이와 높이를 넣으면 블록 벽 ${n(blank.block)}개를 나눕니다.`] : []),
    ...(blank.board ? [`스터드의 간격과 폭, 보드의 두 쪽을 넣으면 보드 벽 ${n(blank.board)}개를 나눕니다.`] : []),
    ...(c.slim ? [`넣은 폭보다 좁은 조각이 ${n(c.slim)}개 있습니다. 시작하는 끝이나 쌓는 법을 바꿔 보세요.`] : []),
    ...(c.moved ? [`벽 ${n(c.moved)}개는 좁은 조각이 줄게 시작하는 자리를 옮겼습니다. 어디서 시작하는지는 비고에 적었습니다.`] : []),
    ...(set.seek && !set.least && c.parts ? ['알릴 좁은 조각의 폭을 넣으면 그보다 좁은 조각이 적은 자리를 찾아 시작합니다.'] : []),
    ...(c.topless ? [`천장을 찾지 못해 벽의 위까지 붙인 보드의 면이 ${n(c.topless)}개 있습니다.`] : []),
    ...(c.loose ? [`스터드에 걸리지 않는 세로 이음이 ${n(c.loose)}곳 있습니다. 그림에 굵게 그었습니다.`] : []),
    ...(site.odd.length ? [`형상이 없거나 기울었거나 두께가 고르지 않은 벽 ${n(site.odd.length)}개는 펴지 못해 넣지 않았습니다.`] : []),
    ...(failed.length ? [`셈하지 못해 넣지 않은 벽이 ${n(failed.length)}개 있습니다.`] : []),
    ...(c.parts && !set.kinds ? ['무엇으로 나눌지는 재료와 타입의 이름으로 골랐습니다. 다르면 벽 종류마다 고쳐 주세요.'] : []),
    ...(site.mute.length ? [`해석 기능이 멈춰 묻지 못한 겹친 파일: ${site.mute.join(' · ')}`] : []),
  ];
}
type Course = BoardMade & { board: CourseBoard };
/** 놓은 것에서 표를. 만들 것이 없으면 그 까닭 */
export function coursesMade(found: CoursesFound | null, unit: ModelIndexData['lengthUnit']): Course | { why: string } {
  if (!found) return { why: MUTE };
  if (!found.site.kinds.length) return { why: EMPTY };
  const board = new CourseBoard(found, unit);
  const feet = Sheet.feet(unit.toMetre);
  const { parts } = board.counts;
  return {
    board,
    pen: COURSE_PEN,
    count: `벽 ${fmtCount(parts)}개를 나눴습니다.`,
    ...(parts ? {} : { empty: [...found.uses.values()].some((x) => x.use !== 'none') ? '크기를 넣으면 벽을 나눕니다.' : '나눌 벽 종류가 없습니다. 벽 종류마다 무엇으로 나눌지 골라 주세요.' }),
    notes: courseText(board),
    place: (type, ask) => placeBoard(board, type, ask, feet, feet ? [24, 96, 48] : [20, 100, 50]),
  };
}
/** 도면 묶음에 넣을 표 */
export const coursesBound = async (counted: Counted, unit: ModelIndexData['lengthUnit'], stopped: () => boolean): Promise<Course | { why: string }> => coursesMade(await counted.courses(stopped), unit);

const BLOCK: readonly (readonly [SizeKey, string])[] = [['bw', '블록의 길이'], ['bh', '블록의 높이'], ['joint', '줄눈'], ['lintel', '인방의 높이'], ['bear', '인방이 한쪽에 물리는 길이']];
const STUD: readonly (readonly [SizeKey, string])[] = [['gap', '스터드의 간격'], ['stud', '스터드의 폭'], ['plate', '위아래 러너의 두께'], ['pw', '보드의 짧은 쪽'], ['ph', '보드의 긴 쪽']];

class CourseDesk {
  readonly el = h('div', {});
  private readonly told = h('p', { class: 'note', role: 'status' });
  constructor(private readonly set: CourseSet, private readonly unit: ModelIndexData['lengthUnit'], found: CoursesFound, private readonly solve: (set: CourseSet) => void) {
    const group = (title: string, hint: string, ...rows: HTMLElement[]): HTMLElement => h('details', { class: 'groups', open: '' }, h('summary', {}, title), h('p', { class: 'hint' }, hint), h('div', { class: 'mold-list' }, ...rows));
    this.el.append(
      group('벽 종류마다 나누는 법', '벽 종류는 「벽 종류표 저장」의 것입니다. 고르지 않은 종류는 재료와 타입의 이름으로 짐작합니다.', ...found.site.kinds.map((k) => {
        const el = this.choice((['block', 'board', 'none'] as const).map((v) => [v, USE_WORDS[v]] as const), found.uses.get(k)!.use, (v) => (set.kinds = { ...set.kinds, [kindKey(k)]: v as CourseUse }));
        return h('label', { class: 'field' }, data([k.mark, k.type].filter(Boolean).join(' ')), el);
      })),
      group('블록', '블록의 길이와 높이를 넣으면 블록 벽에 켜마다 놓습니다. 앱은 제품의 치수를 정하지 않습니다. 값은 이 브라우저에만 저장하고, 다른 파일에서도 씁니다.', ...BLOCK.map(([k, label]) => this.field(k, label)),
        this.pick('쌓는 법', [['', '반 장씩 엇갈림'], ['third', '삼분의 일씩 엇갈림'], ['stack', '통줄눈']], set.bond ?? '', (v) => (v ? (set.bond = v as NonNullable<CourseSet['bond']>) : delete set.bond))),
      group('스터드와 보드', '스터드의 간격과 폭, 보드의 두 쪽을 넣으면 보드 벽에 놓습니다. 간격은 스터드의 가운데 사이입니다.', ...STUD.map(([k, label]) => this.field(k, label)),
        this.pick('보드의 방향', [['', '세워 붙임'], ['lie', '눕혀 붙임']], set.lie ? 'lie' : '', (v) => (v ? (set.lie = true) : delete set.lie)),
        this.pick('붙이는 높이', [['', '벽의 위까지'], ['ceil', '천장까지']], set.ceil ? 'ceil' : '', (v) => (v ? (set.ceil = true) : delete set.ceil)),
        this.field('rise', '천장보다 더 올리는 높이'),
        this.pick('붙이는 면', [['', '두 면'], ['one', '한 면']], set.single ? 'one' : '', (v) => (v ? (set.single = true) : delete set.single)),
        this.pick('겹수', [['1', '1'], ['2', '2'], ['3', '3']], String(set.plies ?? 1), (v) => (v === '1' ? delete set.plies : (set.plies = Number(v) as 2 | 3)))),
      group('모든 벽', '좁은 조각의 폭을 넣으면 그보다 좁게 잘리는 조각을 세어 말합니다. 시작하는 자리를 찾게 하면, 그런 조각이 있는 벽만 다른 끝에서 시작하거나 첫 장을 잘라 시작합니다. 더 살 몫은 넣은 때만 셈합니다.',
        this.pick('시작하는 끝', [['', '왼쪽 끝'], ['right', '오른쪽 끝']], set.right ? 'right' : '', (v) => (v ? (set.right = true) : delete set.right)),
        this.field('least', '알릴 좁은 조각의 폭'),
        this.pick('시작하는 자리', [['', '끝에서 온 장으로'], ['seek', '좁은 조각이 적은 자리 찾기']], set.seek ? 'seek' : '', (v) => (v ? (set.seek = true) : delete set.seek)),
        this.field('more', '더 살 몫')),
      this.told,
    );
  }
  private keep(): void {
    this.told.textContent = keepCourses(this.set) ? '' : uiText('값을 이 브라우저에 저장하지 못했습니다. 이 창을 닫으면 사라집니다.');
    this.solve({ ...this.set });
  }
  private choice(options: readonly (readonly [string, string])[], value: string, put: (v: string) => void): HTMLSelectElement {
    const el = h('select', {}, ...options.map(([v, text]) => h('option', { value: v }, text)));
    el.value = value;
    el.addEventListener('change', () => (put(el.value), this.keep()));
    return el;
  }
  private pick(label: string, options: readonly (readonly [string, string])[], value: string, put: (v: string) => void): HTMLElement {
    return h('label', { class: 'field' }, h('span', {}, label), this.choice(options, value, put));
  }
  /** 길이(파일의 단위)나 %를 넣는 칸. 비우면 넣지 않은 것이다. Enter는 창의 저장이 아니라 이 칸을 마치는 것이다 */
  private field(key: SizeKey | 'more', label: string): HTMLElement {
    const { set } = this;
    const share = key === 'more';
    const name = share ? '%' : this.unit.name;
    const k = share || !(this.unit.toMetre > 0) || !Number.isFinite(this.unit.toMetre) ? 1 : this.unit.toMetre;
    const shown = (v: number | undefined): string => (v === undefined ? '' : String(Number((v / k).toFixed(4))));
    const el = h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', value: shown(set[key]) });
    el.addEventListener('change', () => {
      const none = !el.value.trim();
      const { v, note } = none ? { v: undefined, note: '' } : readNumber(el.value, name);
      const m = v === undefined ? undefined : v * k;
      const [least, most] = share ? [0, 100] : [SIZES[key], SIZE_MOST];
      const range = none || m === undefined || (share ? m >= 0 && m <= 100 : sizeOk(key, m)) ? '' : `${fmtNum(Number((least / k).toPrecision(4)))} ~ ${fmtNum(Number((most / k).toPrecision(6)))} ${name}`;
      const bad = none ? '' : m === undefined ? uiText(note!) : range && uiText(`${range} 안에서 넣어 주세요`);
      bad ? el.setAttribute('aria-invalid', 'true') : el.removeAttribute('aria-invalid');
      this.told.textContent = bad || uiText(note ?? '');
      if (bad || (m || undefined) === set[key]) return;
      // 0은 넣지 않은 것과 같다
      if (!m) delete set[key];
      else set[key] = m;
      this.keep();
    });
    el.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing) return;
      e.preventDefault();
      el.dispatchEvent(new Event('change'));
    });
    return h('label', { class: 'field' }, h('span', {}, label), h('span', { class: 'limit' }, el, data(name)));
  }
}

/** 창을 연다 */
export function saveCourses(app: BoardApp): void {
  const unit = app.index.lengthUnit;
  boardDialog(app, {
    title: '벽 나눔도 저장',
    table: '벽 나눔도',
    which: 'courses',
    tail: 'wall-layout',
    hint: '벽마다 앞에서 본 그림에 블록이나 스터드와 보드를 놓아 온 장과 자른 장의 자리와 크기를 적습니다. 개구부와, 벽을 끊는 기둥과 보와 바닥판은 뺍니다. 숨기거나 격리한 것과 상관없습니다.',
    early: '형상을 다 만든 뒤에 벽 나눔도를 저장할 수 있습니다.',
    busy: '벽을 펴고 나누는 중입니다. 큰 모형은 시간이 걸립니다.',
    saved: { csv: '벽 나눔도 CSV를 저장했습니다.', dxf: '벽 나눔도 DXF를 저장했습니다.', pdf: '벽 나눔도 PDF를 저장했습니다.' },
    scaled: true,
    find: async (_, stopped, counted) => {
      const found = await counted.courses(stopped);
      const made = coursesMade(found, unit);
      if ('why' in made) return made;
      let turn = 0;
      return {
        ...made,
        panel: (redo) =>
          new CourseDesk({ ...(counted.courseSet ?? readCourses()) }, unit, found!, (set) => {
            const mine = ++turn;
            counted.courseSet = set;
            void counted.courses(() => stopped() || mine !== turn).then((next) => {
              if (!next || mine !== turn || stopped()) return;
              const fresh = coursesMade(next, unit);
              if (!('why' in fresh)) redo(fresh);
            });
          }).el,
      };
    },
  });
}
