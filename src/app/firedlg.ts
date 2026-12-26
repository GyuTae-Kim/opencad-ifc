/**
 * 「방화구획도 저장(PDF·DXF·CSV)」의 창(106차). 누를 때 나눠 받는다. 창은 boarddlg.ts, 모으는 것은 firejobs.ts, 셈은 firegauge.ts, 표와 그림은 firesheet.ts, 넣은 값은 firebook.ts.
 * 등급의 글을 어떻게 읽었는지 보이고 고치게 한다. 방에 구획의 이름을 붙이면 그 구획선의 벽에 등급을 파일에 적을 수 있다. 뚫린 데를 누르면 그 층의 평면에서 자리를 보고, 모두 이슈(BCF)로 보낼 수 있다
 * 107차: 구획의 이름을 파일의 존(IfcZone)으로 적고, 뚫린 데를 현장 점검의 표시로 보낸다(firesend.ts)
 */
import type { ExpressId, ModelIndexData } from '../contracts';
import { groupPanel } from './areadlg';
import { nameKey } from './areagroups';
import type { NewIssue } from './bcfview';
import { boardDialog, type BoardApp, type BoardMade } from './boarddlg';
import { lineAt } from './checkdlg';
import type { Counted, CutHost } from './cutjobs';
import { data, h } from './dom';
import { keepFire, readFire, readRating, type FireSet } from './firebook';
import type { Breach } from './firegauge';
import { fireGroups, type FireFound } from './firejobs';
import { FIRE_PEN, FireBoard, type FireLine } from './firesheet';
import { fmtCount, readNumber } from './format';
import { placeBoard } from './joinerydlg';
import { fileOf } from './plancut';
import { uiText } from './screen';
import { projectOf } from './seats';
import { Sheet } from './sheet';

const TAIL = 'fire-compartments';
const EMPTY = '방(IfcSpace)이 없어 방화구획을 지을 수 없습니다.';
const MUTE = '해석 기능이 멈춰 방과 벽의 등급을 묻지 못했습니다. 방화구획도를 만들 수 없습니다.';
const MATH = '도형을 셈하지 못해 방화구획을 짓지 못했습니다.';
const WORDS = { title: '구획을 직접 정하기', hint: '방을 골라 구획의 이름을 붙이면, 이름이 다른 방 사이를 구획선으로 보고 등급이 없는 벽까지 찾습니다. 이름은 이 기기의 이 브라우저에만 저장하고, 같은 파일을 다시 열면 되살립니다.', name: '구획의 이름', eg: '예: A구획, 계단실' };

type Fire = BoardMade & { board: FireBoard };
/** 잰 뒤에 할 말들 */
export function fireText({ counts: c, found }: FireBoard, far: readonly string[] = []): string[] {
  const n = fmtCount;
  return [
    ...(c.breaches ? [`뚫린 데가 ${n(c.breaches)}곳 있습니다. 표의 맨 앞에 모았습니다.`] : c.parts > 1 ? ['뚫린 데를 찾지 못했습니다.'] : []),
    ...(c.parts === 1 && c.rooms > 1 ? ['등급이 적힌 벽으로 나뉜 데가 없어 모든 방이 한 구획입니다. 방에 구획의 이름을 붙이면 구획선의 벽과 문을 찾습니다.'] : []),
    ...(c.loose ? [`등급이 적혔지만 양쪽이 이어진 벽이 ${n(c.loose)}개 있습니다. 어디로 이어지는지 적었습니다.`] : []),
    ...(c.unread ? [`읽지 못한 등급의 글이 ${n(c.unread)}가지 있습니다. 몇 분인지 넣어 주세요.`] : []),
    ...(c.wide ? [`넣은 넓이보다 넓은 구획이 ${n(c.wide)}개 있습니다.`] : []),
    ...(found.site.blind ? [`방을 가리키지 않은 방화구획의 공간 구역(IfcSpatialZone)이 ${n(found.site.blind)}개 있습니다. 어느 방의 것인지 몰라 쓰지 않았습니다.`] : []),
    ...(found.site.mute.length ? [`해석 기능이 멈춰 묻지 못한 겹친 파일: ${found.site.mute.join(' · ')}`] : []),
    ...(far.length ? [`아주 멀리 떨어져 있어 넣지 않은 겹친 파일: ${far.join(' · ')}`] : []),
  ];
}
/** 셈한 것에서 표를. 만들 것이 없으면 그 까닭 */
export function firesMade(found: FireFound | null, unit: ModelIndexData['lengthUnit'], over?: CutHost['over']): Fire | { why: string } {
  if (!found) return { why: MUTE };
  if (!found.site.rooms.length) return { why: EMPTY };
  const seen = new Set([...found.site.rooms.map((r) => fileOf(r.room.id)), ...found.site.solids.map((s) => fileOf(s.id))]);
  const board = new FireBoard(found, unit, (over?.names ?? []).filter((_, i) => seen.has(i + 1)), (text) => readRating(text, found.set));
  const feet = Sheet.feet(unit.toMetre);
  return {
    board,
    pen: FIRE_PEN,
    count: `방 ${fmtCount(board.counts.rooms)}개를 방화구획 ${fmtCount(board.counts.parts)}개로 묶었습니다.`,
    notes: fireText(board, over?.far),
    place: (type, ask) => placeBoard(board, type, ask, feet, feet ? [48, 384, 192] : [50, 400, 200]),
  };
}
/** 도면 묶음에 넣을 표 */
export const firesBound = async (counted: Counted, unit: ModelIndexData['lengthUnit'], over: CutHost['over'], stopped: () => boolean): Promise<Fire | { why: string }> => firesMade(await counted.fires(stopped), unit, over);

/** 뚫린 데를 이슈로: 제목은 번호와 갈래와 층, 설명은 어디와 왜. 상자는 자리의 둘레 1 m(모형 좌표) */
export function issuesOf(board: FireBoard, guids: ReadonlyMap<ExpressId, string>, shift: readonly number[]): NewIssue[] {
  return board.lines.map(({ b, floor }) => {
    const id = b.ids.find((i) => !fileOf(i) && guids.get(i)) ?? 0;
    return {
      title: [uiText('방화구획'), board.kind(b), b.ids[0] ? board.name(b.ids[0]) : '', floor?.name ?? ''].filter(Boolean).join(' · '),
      description: [board.between(b), [board.rated(b), board.why(b)].filter(Boolean).join(' · '), id ? `GlobalId ${guids.get(id)}` : ''].filter(Boolean).join('\n'),
      guid: guids.get(id) ?? '',
      box: [-1, 1].flatMap((s) => b.at.map((v, k) => v + s * 0.5 + (shift[k] ?? 0))),
      image: null,
    };
  });
}

interface Tools {
  solve(set: FireSet): Promise<FireBoard | null>;
  show?: ((l: FireLine) => void) | undefined;
  issue?: (() => Promise<string>) | undefined;
  /** 현장 점검에 적는다 */
  inspect(): Promise<string[]>;
  /** 구획의 이름을 파일에 적는다. left는 파일에 적힌 것과 이름이 다른 방의 수 */
  zone?: { left(): number; run(): Promise<void> } | undefined;
  /** 구획선의 벽들에 등급을 적는다. 적을 벽의 수가 0이면 단추를 끈다 */
  write?: ((text: string, ids: readonly ExpressId[]) => Promise<void>) | undefined;
  groups: HTMLElement;
}
/** 구획선에 있는데 등급이 없는 벽들(처음 연 파일의 것) */
export const bareWalls = ({ found }: FireBoard): ExpressId[] => [...new Set(found.solved.breaches.flatMap((b: Breach) => (b.kind === 'bare' || (b.kind === 'weak' && b.why === 'none') ? b.ids : [])))].filter((id) => !fileOf(id) && found.site.whom(id).cls.startsWith('IfcWall'));

class FireDesk {
  readonly el = h('div', {});
  private readonly told = h('p', { class: 'note', role: 'status' });
  private readonly texts = h('div', { class: 'mold-list' });
  private readonly lines = h('div', { class: 'leaf-list walk-list' });
  private readonly none = h('p', { class: 'hint' }, '뚫린 데를 찾지 못했습니다.');
  private readonly rate = h('input', { type: 'text', autocomplete: 'off', placeholder: 'EI 60', 'aria-label': '적을 등급' });
  private readonly put = h('button', { type: 'button', class: 'mini' });
  private readonly send = h('button', { type: 'button', class: 'mini' }, '뚫린 데를 이슈로 보내기');
  private readonly visit = h('button', { type: 'button', class: 'mini' }, '뚫린 데를 현장 점검으로 보내기');
  private readonly zone = h('button', { type: 'button', class: 'mini' });
  constructor(
    private board: FireBoard,
    private readonly set: FireSet,
    private readonly to: Tools,
  ) {
    const slabs = h('input', { type: 'checkbox' });
    slabs.checked = !set.slabs;
    slabs.addEventListener('change', () => {
      if (slabs.checked) delete this.set.slabs;
      else this.set.slabs = true;
      this.keep();
    });
    this.enter(this.rate, () => this.paint());
    this.rate.addEventListener('input', () => this.paint());
    this.put.addEventListener('click', () => {
      const ids = bareWalls(this.board);
      const text = this.rate.value.trim();
      this.put.disabled = true;
      this.to.write!(text, ids).catch(() => this.paint());
    });
    const sends = (button: HTMLButtonElement, run: () => Promise<string[]>, failed: string): void => button.addEventListener('click', () => {
      button.disabled = true;
      void run().catch(() => [failed]).then((l) => (this.told.replaceChildren(...l.flatMap((s, i) => [...(i ? [' '] : []), h('span', {}, s)])), this.paint()));
    });
    sends(this.send, async () => [await this.to.issue!()], '이슈로 보내지 못했습니다.');
    sends(this.visit, () => this.to.inspect(), '현장 점검으로 보내지 못했습니다.');
    this.zone.addEventListener('click', () => {
      this.zone.disabled = true;
      this.to.zone!.run().catch(() => this.paint());
    });
    this.el.append(
      h('details', { class: 'groups', ...(board.counts.unread ? { open: '' } : {}) }, h('summary', {}, '등급의 글을 읽는 법', ' ', data('min')), h('p', { class: 'hint' }, '파일에 적힌 등급의 글마다 몇 분으로 읽었는지 흐리게 보입니다. 다르면 분을 넣고, 등급이 없다는 글이면 0을 넣으세요. 값은 이 브라우저에만 저장하고, 다른 파일에서도 씁니다.'), this.texts),
      h('details', { class: 'groups' }, h('summary', {}, '견줄 값'), h('p', { class: 'hint' }, '법의 값은 나라와 쓰임마다 달라 앱이 적지 않습니다. 비워 두면 문과 창은 그것이 난 벽의 등급과 견줍니다.'), h('div', { class: 'mold-list' },
        this.field(h('span', {}, '구획선의 벽'), () => set.wall, (v) => this.give('wall', v), 'min'),
        this.field(h('span', {}, '구획선의 문과 창'), () => set.leaf, (v) => this.give('leaf', v), 'min'),
        this.field(h('span', {}, '구획 하나의 넓이(이하)'), () => set.area, (v) => this.give('area', v), 'm²')),
      h('label', { class: 'inline' }, slabs, h('span', {}, '바닥판에 등급이 없어도 층은 나뉜 것으로 보기'))),
      to.groups,
      ...(to.zone ? [h('details', { class: 'groups' }, h('summary', {}, '구획의 이름을 파일에 적기'), h('p', { class: 'hint' }, '이름마다 방화구획의 존(IfcZone)을 두고 방을 넣습니다. 다른 기기와 다른 프로그램에서도 보입니다. 이름을 뗀 방은 존에서 뺍니다. IFC로 저장하면 파일에 들어가고, 「되돌리기」로 무를 수 있습니다.'), h('div', { class: 'acts' }, this.zone))] : []),
      ...(to.write ? [h('details', { class: 'groups' }, h('summary', {}, '구획선의 벽에 등급 적기'), h('p', { class: 'hint' }, '구획선에 있는데 등급이 적히지 않은 벽에 한 번에 적습니다. 벽마다 다른 등급은 「속성 표 내고 넣기」로 넣으세요. IFC로 저장하면 파일에 들어가고, 「되돌리기」로 무를 수 있습니다.'), h('div', { class: 'acts' }, this.rate, this.put))] : []),
      h('details', { class: 'groups', open: '' }, h('summary', {}, '구획의 뚫린 데'), ...(to.show ? [h('p', { class: 'hint' }, '줄을 누르면 이 창을 닫고 그 층의 평면에서 자리를 보입니다.')] : []), this.none, this.lines, h('div', { class: 'acts' }, ...(to.issue ? [this.send] : []), this.visit)),
      this.told,
    );
    this.paint();
  }
  /** 방의 묶음을 고친 뒤 */
  again(): void {
    void this.to.solve({ ...this.set }).then((b) => b && ((this.board = b), this.paint()));
  }
  private keep(): void {
    if (!keepFire(this.set)) this.told.textContent = uiText('값을 이 브라우저에 저장하지 못했습니다. 이 창을 닫으면 사라집니다.');
    this.again();
  }
  private give(key: 'wall' | 'leaf' | 'area', v: number | undefined): void {
    if (v === undefined) delete this.set[key];
    else this.set[key] = v;
  }
  /** Enter는 창의 저장이 아니라 이 칸을 마치는 것이다 */
  private enter(el: HTMLInputElement, done: () => void): void {
    el.addEventListener('change', done);
    el.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing) return;
      e.preventDefault();
      el.dispatchEvent(new Event('change'));
    });
  }
  private field(label: HTMLElement, get: () => number | undefined, put: (v: number | undefined) => void, unit: string, blank = '', least = 1e-9): HTMLElement {
    const el = h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', value: get() === undefined ? '' : String(get()), placeholder: blank });
    this.enter(el, () => {
      const { v, note } = el.value.trim() ? readNumber(el.value, unit === 'min' ? '' : unit) : { v: undefined, note: '' };
      const bad = !el.value.trim() ? '' : v === undefined ? note! : v < least ? (least ? '0보다 큰 값으로 넣어 주세요' : '0 이상으로 넣어 주세요') : '';
      this.told.textContent = bad || (note ?? '');
      bad ? el.setAttribute('aria-invalid', 'true') : el.removeAttribute('aria-invalid');
      if (bad || v === get()) return;
      put(v);
      this.keep();
    });
    return h('label', { class: 'field' }, label, h('span', { class: 'limit' }, el, data(unit)));
  }
  private paint(): void {
    const { board, set, to } = this;
    const keys = [...board.found.site.texts.keys()].sort();
    if (this.texts.dataset.of !== keys.join('\n')) {
      this.texts.dataset.of = keys.join('\n');
      this.texts.replaceChildren(...board.texts.map(({ text, count }) => this.field(h('span', {}, data(text), ' ', h('span', { class: 'sub' }, `${fmtCount(count)}개`)), () => (set.texts && Object.hasOwn(set.texts, text) ? set.texts[text] : undefined), (v) => {
        const { [text]: _, ...rest } = set.texts ?? {};
        const next = v === undefined ? rest : { ...rest, [text]: v };
        if (Object.keys(next).length) set.texts = next;
        else delete set.texts;
      }, 'min', ((v) => (v === undefined ? '?' : fmtCount(v)))(readRating(text, {})), 0)));
    }
    const walls = to.write ? bareWalls(board).length : 0;
    this.put.replaceChildren(`벽 ${fmtCount(walls)}개에 적기`);
    this.put.disabled = !walls || !this.rate.value.trim();
    this.send.disabled = this.visit.disabled = !board.lines.length;
    const left = to.zone?.left() ?? 0;
    this.zone.replaceChildren(left ? `방 ${fmtCount(left)}개의 구획을 적기` : '파일에 적힌 것과 같습니다');
    this.zone.disabled = !left;
    this.none.hidden = board.lines.length > 0;
    this.lines.replaceChildren(...board.lines.map((l) => {
      const { no, b, floor } = l;
      const el = h('button', { type: 'button', class: 'walk-row', ...(to.show ? {} : { disabled: true }) }, data([fmtCount(no), floor?.name ?? '', b.ids[0] ? board.name(b.ids[0]) : ''].filter(Boolean).join(' · ')), h('span', {}, board.kind(b)), h('span', { class: 'sub', translate: 'no' }, [board.between(b), board.rated(b), board.why(b)].filter(Boolean).join(' · ')));
      el.addEventListener('click', () => to.show?.(l));
      return el;
    }));
  }
}

/** 창을 연다 */
export function saveFires(app: BoardApp): void {
  const unit = app.index.lengthUnit;
  boardDialog(app, {
    title: '방화구획도 저장',
    table: '방화구획도',
    which: 'fires',
    tail: TAIL,
    hint: '등급이 적힌 벽을 따라 방(IfcSpace)을 방화구획으로 묶어 층마다 칠하고, 구획선에서 등급이 없거나 낮은 문과 창, 막지 않은 개구부와 관통, 윗바닥에 닿지 않는 벽과 틈을 찾습니다. 숨기거나 격리한 것과 상관없습니다. 법에 맞는지는 판정하지 않습니다.',
    early: '형상을 다 만든 뒤에 방화구획도를 저장할 수 있습니다.',
    busy: '방과 벽의 등급을 모아 방화구획을 짓는 중입니다. 큰 모형은 시간이 걸립니다.',
    saved: { csv: '방화구획도 CSV를 저장했습니다.', dxf: '방화구획도 DXF를 저장했습니다.', pdf: '방화구획도 PDF를 저장했습니다.' },
    scaled: true,
    find: async (host, stopped, counted) => {
      const first = await counted.fires(stopped);
      const made = firesMade(first, unit, host.over);
      if ('why' in made) return made;
      const groups = await fireGroups(host, first!.site);
      const storeys = new Set(app.index.storeys.map((s) => s.id));
      let { board } = made;
      const { zoned } = first!.site;
      /** 파일에 적힌 것과 구획의 이름이 다른 방들(처음 연 파일의 것) */
      const moved = (): { id: ExpressId; name?: string }[] => groups.rooms.flatMap(({ id }) => ((name) => (fileOf(id) || nameKey(name ?? '') === nameKey(zoned.get(id) ?? '') ? [] : [{ id, ...(name ? { name } : {}) }]))(groups.of.get(id)));
      let turn = 0;
      return {
        ...made,
        panel: (redo, close) => {
          const desk: FireDesk = new FireDesk(board, { ...(counted.fireSet ?? readFire()) }, {
            solve: async (set) => {
              const mine = ++turn;
              counted.fireSet = set;
              const found = await counted.fires(() => stopped() || mine !== turn, groups.of);
              if (mine !== turn || stopped()) return null;
              const next = firesMade(found, unit, host.over);
              if ('why' in next) return app.notify('warn', MATH), null;
              board = next.board;
              redo(next);
              return board;
            },
            groups: groupPanel(groups, { symbol: 'm²', toSI: 1 }, () => desk.again(), WORDS),
            show: app.route && (({ b, floor }) => {
              close();
              const own = Number(floor?.key);
              const [p, q] = b.line;
              const [x, y] = [b.at[0], b.at[1]];
              const lo = Math.max(...([b.a, b.b].map((i) => board.found.site.rooms[i]!.lo) as [number, number]));
              app.route!({ label: [floor?.name ?? '', board.kind(b), board.between(b)].filter(Boolean).join(' · '), words: ['방화구획의 자리:', '자리 지우기'], ...(storeys.has(own) ? { storey: own } : {}), line: lineAt([[[p[0], p[1], b.at[2]], [q[0], q[1], b.at[2]]], [[x - 0.25, y - 0.25, b.at[2]], [x + 0.25, y + 0.25, b.at[2]]], [[x - 0.25, y + 0.25, b.at[2]], [x + 0.25, y - 0.25, b.at[2]]]], lo) });
            }),
            issue: app.issues && (async () => {
              const ids = [...new Set(board.lines.flatMap((l) => l.b.ids))].filter((id) => id && !fileOf(id));
              const got = ids.length ? await host.client.query<string[]>({ q: 'guids', ids: Uint32Array.from(ids) }) : [];
              const n = await app.issues!(issuesOf(board, new Map(ids.map((id, i) => [id, got[i] ?? ''])), app.index.shift), '');
              return n ? `뚫린 데 ${fmtCount(n)}곳을 새 이슈로 적었습니다. 「이슈」 탭에서 BCF 파일로 저장하세요.` : '모두 이미 이슈로 적혀 있습니다.';
            }),
            inspect: async () => {
              const [{ sendFires }, { inspectSite }, { Inspection }] = await Promise.all([import('./firesend'), import('./inspectjobs'), import('./inspectwork')]);
              const ask = (ids: Uint32Array): Promise<string[]> => host.client.query<string[]>({ q: 'guids', ids });
              const site = await inspectSite(host, stopped, counted);
              if (!site) throw new Error('inspect');
              const ids = [...new Set(board.lines.flatMap((l) => l.b.ids))].filter((id) => id && !fileOf(id));
              const guids = ids.length ? await ask(Uint32Array.from(ids)) : [];
              const own = await Inspection.open(host, site, await projectOf(host.index, ask), app.name);
              const { put, same, lost, past, saved } = await sendFires(board, own, new Map(ids.map((id, i) => [id, guids[i] ?? ''])));
              return [
                put ? `뚫린 데 ${fmtCount(put)}곳을 현장 점검에 적었습니다. 「현장 점검」에서 부재의 구획으로 보입니다.` : same ? '모두 이미 현장 점검에 적혀 있습니다.' : '현장 점검에 적을 자리가 없습니다.',
                ...(put && same ? [`${fmtCount(same)}곳은 이미 적혀 있습니다.`] : []),
                ...(lost ? [`${fmtCount(lost)}곳은 겹친 파일의 것이거나 붙일 부재가 없어 적지 못했습니다.`] : []),
                ...(past ? [`앞에 보낸 ${fmtCount(past)}곳은 이제 뚫린 데가 아닙니다. 적은 것은 그대로 두었습니다.`] : []),
                ...(saved ? [] : ['이 기기에 저장하지 못했습니다. 「현장 점검」에서 표시를 파일로 저장하세요.']),
              ];
            },
            zone: app.edit && {
              left: () => moved().length,
              run: async () => {
                const rooms = moved();
                await app.edit!({ c: 'zones', targets: rooms.map((r) => r.id), rooms });
                app.notify('info', `방 ${fmtCount(rooms.length)}개의 방화구획을 적었습니다. IFC로 저장하면 파일에 들어가고, 「되돌리기」로 무를 수 있습니다.`);
                close();
              },
            },
            write: app.edit && (async (text, ids) => {
              await app.edit!({ c: 'cells', targets: [...ids], changes: [{ path: { set: 'Pset_WallCommon', prop: 'FireRating' }, value: text, type: 'IFCLABEL', ids: [...ids], at: ids.map(() => 0) }] });
              app.notify('info', `벽 ${fmtCount(ids.length)}개에 등급을 적었습니다. IFC로 저장하면 파일에 들어가고, 「되돌리기」로 무를 수 있습니다.`);
              close();
            }),
          });
          return desk.el;
        },
      };
    },
  });
}
