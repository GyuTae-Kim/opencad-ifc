/**
 * 「방과 방 사이의 소리(PDF·DXF·CSV·XLSX)」의 창(118차). 누를 때 나눠 받는다. 창은 boarddlg.ts, 셈은 soundjobs.ts, 표와 그림은 soundsheet.ts, 넣은 값은 soundbook.ts.
 * 부위마다 막는 값(dB)을 넣고, 방의 갈래끼리 바라는 값을 표로 넣는다. 짝을 누르면 창을 닫고 그 층의 평면에서 자리를 보이고, 모자라거나 틈이 있는 짝을 이슈(BCF)로 보낼 수 있다
 */
import type { ExpressId, ModelIndexData } from '../contracts';
import type { NewIssue } from './bcfview';
import { boardDialog, type BoardApp, type BoardMade } from './boarddlg';
import { lineAt } from './checkdlg';
import type { Counted } from './cutjobs';
import { data, h } from './dom';
import { fmtCount, readNumber } from './format';
import { placeBoard } from './joinerydlg';
import { LOSS_PEN } from './losssheet';
import { loopsIn } from './planarea';
import { fileOf } from './plancut';
import { uiText } from './screen';
import { Sheet } from './sheet';
import { DB_SPAN, keepSound, readSound, type SoundSet, type WantLack, wantRows, wantsText } from './soundbook';
import type { SoundFound, SoundPair } from './soundjobs';
import { SoundBoard, type SoundLine } from './soundsheet';

const MUTE = '해석 기능이 멈춰 방과 벽을 묻지 못했습니다. 방 사이의 소리를 볼 수 없습니다.';
const EMPTY = '방(IfcSpace)이 없어 방과 방 사이의 소리를 볼 수 없습니다.';
const ALONE = '맞닿은 두 방이 없습니다.';
const ROW_LACKS: Readonly<Record<WantLack, string>> = { cells: '방과 맞은쪽 방과 바라는 값의 세 칸이 있어야 합니다', number: '수로 넣어 주세요', range: '바라는 값은 1에서 100까지입니다', twice: '같은 두 방의 줄이 둘입니다' };

/** 셈한 뒤에 할 말들 */
export function soundText(board: SoundBoard): string[] {
  const { counts: c, found } = board;
  const n = fmtCount;
  const { wants } = found.set;
  const [gaps, blind] = [found.pairs.filter((p) => p.joint.gaps.length).length, found.pairs.filter((p) => p.state === 'blind').length];
  return [
    ...(!wants?.length ? ['방의 갈래끼리 바라는 값을 넣으면 모자란 짝을 찾습니다. 앱은 규정의 값을 정하지 않습니다.'] : c.wanted ? [`바라는 값을 넣은 짝 ${n(c.wanted)}개 가운데 모자라거나 틈이 있는 것이 ${n(c.care)}개 있습니다.`] : ['바라는 값의 줄에 맞는 두 방이 없습니다. 방의 이름을 확인하세요.']),
    ...(blind ? [`벽이나 문의 값이 빠져 합치지 못한 짝이 ${n(blind)}개 있습니다. 막는다는 뜻이 아닙니다.`] : []),
    ...(gaps ? [`뚫린 틈이 있는 짝이 ${n(gaps)}개 있습니다. 넣은 값보다 못합니다.`] : []),
  ];
}
type Sounds = BoardMade & { board: SoundBoard };
/** 셈한 것에서 표를. 만들 것이 없으면 그 까닭 */
export function soundsMade(found: SoundFound | null, index: Pick<ModelIndexData, 'lengthUnit' | 'shift'>): Sounds | { why: string } {
  if (!found) return { why: MUTE };
  if (!found.site.loss.rooms.length) return { why: EMPTY };
  if (!found.pairs.length) return { why: ALONE };
  const unit = index.lengthUnit;
  const board = new SoundBoard(found, unit);
  board.shift = [index.shift[0]!, index.shift[1]!, index.shift[2] ?? 0];
  const feet = Sheet.feet(unit.toMetre);
  return {
    board, pen: LOSS_PEN, count: `맞닿은 두 방 ${fmtCount(board.counts.pairs)}짝을 쟀습니다.`,
    notes: soundText(board), place: (type, ask) => placeBoard(board, type, ask, feet, feet ? [48, 192, 96] : [50, 200, 100]),
  };
}
/** 도면 묶음에 넣을 표 */
export const soundBound = async (counted: Counted, index: Pick<ModelIndexData, 'lengthUnit' | 'shift'>, stopped: () => boolean): Promise<Sounds | { why: string }> => soundsMade(await counted.sounds(stopped), index);

/** 번호를 붙인 짝마다의 이슈: 제목은 두 방과 층, 설명은 값과 약한 것과 틈. 상자는 그 사이의 둘레(모형 좌표) */
export function soundIssues(board: SoundBoard, guids: ReadonlyMap<ExpressId, string>, shift: readonly number[]): NewIssue[] {
  return board.lines.filter((l) => l.no).map(({ pair: p }) => {
    const { site } = board.found;
    const own = p.weak ? site.kinds[p.weak.kind]!.ids : p.joint.pieces.flatMap((x) => site.kinds[x.kind]!.ids);
    const guid = own.map((id) => guids.get(id) ?? '').find(Boolean) ?? '';
    const pts = [...p.joint.lines.flat().map(([x, y]) => [x, y, p.joint.at[2]]), ...p.joint.gaps.map((g) => g.at), p.joint.at];
    return {
      title: [uiText('방과 방 사이의 소리'), board.name(p), board.floor(p)?.name ?? ''].filter(Boolean).join(' · '),
      description: [board.answer(p), p.weak ? `${uiText('가장 약한 것')}: ${board.weakText(p)}` : '', board.fix(p) ? `${uiText('그것만 고치면')}: ${board.fix(p)}` : '', ...p.joint.gaps.map((g) => `${uiText('뚫린 틈')}: ${board.gapText(g)}`), board.lacksText(p), guid ? `GlobalId ${guid}` : ''].filter(Boolean).join('\n'),
      guid,
      box: [Math.min, Math.max].flatMap((f, s) => [0, 1, 2].map((k) => pts.reduce((m, q) => f(m, q[k]!), pts[0]![k]!) + (s ? 0.5 : -0.5) + (s && k === 2 ? 1.5 : 0) + (shift[k] ?? 0))),
      image: null,
    };
  });
}

interface Tools {
  solve(): void;
  show?: ((l: SoundLine) => void) | undefined;
  issue?: (() => Promise<string>) | undefined;
}
/** 바라는 값의 표와 부위마다의 값과, 짝의 목록 */
class SoundDesk {
  readonly el = h('div', {});
  private readonly told = h('p', { class: 'note', role: 'status' });
  private readonly kinds = h('div', { class: 'mold-list' });
  private readonly list = h('div', { class: 'leaf-list walk-list' });
  private readonly box: HTMLElement;
  private readonly send = h('button', { type: 'button', class: 'mini' }, '고칠 짝을 이슈로 보내기');
  constructor(private readonly set: SoundSet, board: SoundBoard, private readonly to: Tools) {
    const table = h('textarea', { rows: 4, spellcheck: 'false', autocomplete: 'off', class: 'dew-rooms', placeholder: '침실 | 거실 | 50' });
    table.value = wantsText(set.wants);
    let was = table.value;
    table.addEventListener('change', () => {
      if (table.value === was) return;
      const got = wantRows(table.value);
      const bad = !Array.isArray(got);
      bad ? table.setAttribute('aria-invalid', 'true') : table.removeAttribute('aria-invalid');
      if (bad) return void this.told.replaceChildren(data(`${uiText('읽지 못한 줄')} ${fmtCount(got.line)}: ${uiText(ROW_LACKS[got.why])}`));
      this.told.textContent = '';
      was = table.value;
      if (got.length) set.wants = got;
      else delete set.wants;
      this.keep();
    });
    this.send.addEventListener('click', () => {
      this.send.disabled = true;
      void to.issue!().catch(() => '이슈로 보내지 못했습니다.').then((s) => {
        this.told.replaceChildren(h('span', {}, s));
        this.send.disabled = false;
      });
    });
    this.box = h('details', { class: 'groups', open: '' }, h('summary', {}, '방 짝마다의 결과'), ...(to.show ? [h('p', { class: 'hint' }, '줄을 누르면 이 창을 닫고 그 층의 평면에서 자리를 보입니다.')] : []), this.list, h('div', { class: 'acts' }, ...(to.issue ? [this.send] : [])));
    this.el.append(
      h('details', { class: 'groups', open: '' }, h('summary', {}, '방의 갈래끼리 바라는 값'),
        h('p', { class: 'hint' }, '한 줄에 방의 이름이나 번호, 맞은쪽 방, 바라는 값(dB)을 넣으세요. 표 계산에서 붙여 넣어도 됩니다. 이름의 일부만 적어도 되고, 나머지 방은 *로 적습니다. 두 방의 차례는 상관없습니다.'),
        h('label', { class: 'field tall' }, h('span', {}, '바라는 값'), table)),
      h('details', { class: 'groups', open: '' }, h('summary', {}, '부위마다 막는 값'),
        h('p', { class: 'hint' }, '벽과 바닥과 문과 창의 종류마다 소리를 막는 값(dB)을 시험 성적서에서 찾아 넣으세요. 파일에 수로 적혀 있으면 그것을 씁니다. 앱은 두께나 무게에서 짐작하지 않습니다. 값은 이 브라우저에만 저장하고, 다른 파일에서도 씁니다.'),
        this.kinds),
      this.told,
      this.box,
    );
    this.kinds.append(...board.found.site.kinds.map((k) => {
      const el = h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: valueHint(board, k), value: set.given?.[k.key] === undefined ? '' : String(set.given[k.key]) });
      let last = el.value;
      el.addEventListener('change', () => {
        const text = el.value.trim();
        if (text === last) return;
        const { v, note } = text ? readNumber(text, 'dB') : { v: undefined, note: '' };
        const bad = text && v === undefined ? (note ?? '수로 넣어 주세요') : v !== undefined && (v < DB_SPAN[0] || v > DB_SPAN[1]) ? '1에서 100까지의 수로 넣어 주세요' : '';
        this.told.textContent = uiText(bad);
        bad ? el.setAttribute('aria-invalid', 'true') : el.removeAttribute('aria-invalid');
        if (bad) return;
        last = text;
        const given = { ...set.given };
        if (v === undefined) delete given[k.key];
        else given[k.key] = v;
        if (Object.keys(given).length) set.given = given;
        else delete set.given;
        this.keep();
      });
      // Enter는 창의 저장이 아니라 이 칸을 마치는 것이다
      el.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' || e.isComposing) return;
        e.preventDefault();
        el.dispatchEvent(new Event('change'));
      });
      // 번호만으로는 어느 벽인지 알기 어렵다: 요소의 이름을 곁에
      const name = k.many || k.part === 'glass' ? '' : board.found.site.whom(k.ids[0]!);
      return h('label', { class: 'field' }, h('span', { translate: 'no' }, board.kindName(k), ...(name ? [' ', h('span', { class: 'sub' }, name.length > 24 ? `${name.slice(0, 23)}…` : name)] : [])), h('span', { class: 'limit' }, el, data('dB')));
    }));
    this.show(board);
  }
  private keep(): void {
    if (!keepSound(this.set)) this.told.textContent = uiText('값을 이 브라우저에 저장하지 못했습니다. 이 창을 닫으면 사라집니다.');
    this.to.solve();
  }
  show(board: SoundBoard): void {
    this.send.disabled = !board.counts.care;
    this.list.replaceChildren(...board.lines.map((l) => {
      const { pair: p } = l;
      const row = h('button', { type: 'button', class: 'walk-row', ...(this.to.show ? {} : { disabled: true }) }, data([l.no, board.floor(p)?.name ?? '', board.name(p)].filter(Boolean).join(' · ')), h('span', { translate: 'no' }, board.answer(p)), h('span', { class: 'sub', translate: 'no' }, [p.weak && (p.state === 'low' || p.state === 'gap') ? board.weakText(p) : '', board.fix(p) ? `${uiText('그것만 고치면')} ${board.fix(p)}` : '', board.gapsText(p), board.lacksText(p)].filter(Boolean).join(' · ')));
      row.addEventListener('click', () => this.to.show?.(l));
      return row;
    }));
  }
}
/** 파일에서 읽은 값을 빈 칸에 흐리게 보인다 */
const valueHint = (board: SoundBoard, k: SoundFound['site']['kinds'][number]): string => new SoundBoard({ ...board.found, set: {} }, { name: 'm', toMetre: 1 } as ModelIndexData['lengthUnit']).kindValue(k) || k.told.join(' · ').slice(0, 20);

/** 창을 연다 */
export function saveSounds(app: BoardApp): void {
  const { index } = app;
  boardDialog(app, {
    title: '방과 방 사이의 소리',
    table: '방과 방 사이의 소리',
    which: 'sounds',
    tail: 'room-sound',
    hint: '맞닿은 두 방(IfcSpace)마다 그 사이의 벽과 바닥과 문과 창이 막는 값을 넓이로 합쳐 바라는 값과 견줍니다. 가장 약한 것과 그것만 고치면 되는 값, 천장 속에서 이어지거나 틈으로 뚫린 데를 찾습니다. 숨기거나 격리한 것과 상관없습니다. 돌아가는 소리와 규정에 맞는지는 말하지 않습니다.',
    early: '형상을 다 만든 뒤에 방 사이의 소리를 볼 수 있습니다.',
    busy: '두 방 사이의 면과 뚫린 틈을 재는 중입니다. 큰 모형은 시간이 걸립니다.',
    saved: { csv: '방과 방 사이의 소리 CSV를 저장했습니다.', dxf: '방과 방 사이의 소리 DXF를 저장했습니다.', pdf: '방과 방 사이의 소리 PDF를 저장했습니다.' },
    scaled: true,
    find: async (host, stopped, counted) => {
      const made = soundsMade(await counted.sounds(stopped), index);
      if ('why' in made) return made;
      const set = structuredClone(counted.soundSet ?? readSound());
      const storeys = new Set(index.storeys.map((s) => s.id));
      let turn = 0;
      let board = made.board;
      return {
        ...made,
        panel: (redo, close) => {
          const desk: SoundDesk = new SoundDesk(set, board, {
            solve: () => {
              const mine = ++turn;
              counted.soundSet = structuredClone(set);
              void counted.sounds(() => stopped() || mine !== turn).then((next) => {
                if (!next || mine !== turn || stopped()) return;
                const fresh = soundsMade(next, index);
                if ('why' in fresh) return;
                board = fresh.board;
                redo(fresh);
                desk.show(board);
              });
            },
            show: app.route && (({ no, pair }) => {
              close();
              const floor = board.floor(pair);
              const own = Number(floor?.key);
              const z = pair.joint.at[2];
              app.route!({ label: [no, floor?.name ?? '', board.name(pair), board.answer(pair)].filter(Boolean).join(' · '), words: ['두 방의 사이:', '자리 지우기'], ...(storeys.has(own) ? { storey: own } : {}), line: lineAt(linesOf(board, pair, z), z) });
            }),
            issue: app.issues && (async () => {
              const { kinds } = board.found.site;
              const ids = [...new Set(kinds.flatMap((k) => k.ids))].filter((id) => !fileOf(id));
              const got = ids.length ? await host.client.query<string[]>({ q: 'guids', ids: Uint32Array.from(ids) }) : [];
              const n = await app.issues!(soundIssues(board, new Map(ids.map((id, i) => [id, got[i] ?? ''])), index.shift), '');
              return n ? `두 방의 짝 ${fmtCount(n)}개를 새 이슈로 적었습니다. 「이슈」 탭에서 BCF 파일로 저장하세요.` : '모두 이미 이슈로 적혀 있습니다.';
            }),
          });
          return desk.el;
        },
      };
    },
  });
}
/** 평면에 보일 선들: 벽을 두른 네모(가운데 선은 잘린 벽에 가린다)와 틈의 자리. 위아래의 방이면 위의 방의 둘레 */
function linesOf(board: SoundBoard, { joint }: SoundPair, z: number): [number, number, number][][] {
  const lines = joint.rims.map((l) => l.map(([x, y]): [number, number, number] => [x, y, z]));
  const marks = joint.gaps.flatMap(({ at: [x, y] }): [number, number, number][][] => [[[x - 0.3, y - 0.3, z], [x + 0.3, y + 0.3, z]], [[x - 0.3, y + 0.3, z], [x + 0.3, y - 0.3, z]]]);
  const rim = joint.way === 'stack' ? loopsIn(board.found.site.loss.rooms[joint.b]!.segs).map((l) => Array.from({ length: l.length / 2 + 1 }, (_, i): [number, number, number] => [l[(i * 2) % l.length]!, l[(i * 2 + 1) % l.length]!, z])) : [];
  return [...lines, ...rim, ...marks];
}
