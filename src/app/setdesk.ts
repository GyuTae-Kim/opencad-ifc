/**
 * 도면 묶음의 창에 더 놓는 칸들(95차): 틀을 고르고 저장하고 주고받는 칸, 표제란과 번호의 규칙(titlepanel.ts), 쪽마다의 작은 그림에서 번호를 고치고 빼고 옮기는 칸. drawset.ts와 함께 받는다. 창은 sheetdlg.ts.
 *
 * - 틀을 고르면 창의 칸들을 그대로 바꿔 놓는다. 그 뒤에는 전처럼 하나씩 고칠 수 있다. 이 파일에 쓰지 못한 것은 틀을 다시 고를 때까지 보인다
 * - 틀에 든 단가 · 한계 값 · 방의 묶음은 이 묶음에만 쓰고, 저마다의 창에서 넣어 이 브라우저에 기억해 둔 값은 바꾸지 않는다
 * - 그림은 놓은 뒤에 보이는 쪽부터 하나씩 그린다. 그리는 것이 저장할 때와 같은 일이라, 그린 쪽들에 걸린 시간으로 저장이 얼마쯤 걸릴지 어림한다. 고르기를 바꾸면 그만둔다
 * - 도면을 빼면 위의 목록에서 꺼지고, 여러 쪽인 표는 그 쪽만 빠진다. 옮기면 표의 쪽들은 함께 움직인다
 * - 일의 양: 보이는 쪽마다 저장할 때와 같은 일 한 번. 고르기를 바꿀 때마다 보이는 쪽을 다시 그린다
 */
import { keptGroups } from './areagroups';
import { readPrices } from './billprices';
import type { Counted, CutHost, CutView, SheetPick } from './cutjobs';
import { exportName } from './csv';
import { sheetPicks } from './cutjobs';
import { Cancelled } from './client';
import { data, h } from './dom';
import { LISTS, orderOf, printOf, TABLES, type DrawSet, type SetAsk, type SetPlaced } from './drawset';
import { sectionJob, type DxfJob } from './dxf';
import { fmtCount } from './format';
import { paintPage } from './pagethumb';
import type { Which } from './revise';
import { readFire } from './firebook';
import { readTherm } from './thermbook';
import { readCeiling, tileInMetres } from './ceilingbook';
import { tileRooms } from './ceilingjobs';
import { readCourses } from './coursebook';
import { readDew } from './dewbook';
import { readFalls } from './fallbook';
import { readRoomDew } from './roomdewbook';
import { readDrains } from './drainbook';
import { readSpaces } from './spacebook';
import { readReaches } from './reachbook';
import { readMoves } from './movebook';
import { readFlows } from './flowbook';
import { readLights } from './lightbook';
import { readHangs } from './hangbook';
import { readLifts } from './liftbook';
import { readPours } from './pourbook';
import { readScafs } from './scafbook';
import { readDigs } from './digbook';
import { readDrives } from './drivebook';
import { readBays } from './baybook';
import { readSound } from './soundbook';
import { readWheels } from './wheelbook';
import { readRain } from './rainbook';
import { readLoss } from './lossbook';
import { roomValues } from './lossjobs';
import { saveBlob } from './save';
import { projectOf } from './seats';
import { cutName, fit, keysOf, remember, type Missing, type SetDoc, type SetState } from './setfit';
import { bookOf, freshName, hasPrices, keepForms, listOf, packForms, parseForms, PRESETS, readForms, TICKS, type SetForm } from './setform';
import { scaleText, Sheet } from './sheet';
import { LOST, today, type SetDeskLike, type SheetPanel } from './sheetdlg';
import { drive, type SheetSet, type Watch } from './sheetset';
import { readLimits } from './stairlimits';
import { readChecks } from './checkbook';
import { readHoles } from './holebook';
import { readMolds } from './moldbook';
import { readWalk } from './walkbook';
import { TitleBook } from './titleblock';
import { titlePanel } from './titlepanel';
import { uiText } from './screen';
import './setdesk.css';

/** 작은 그림의 너비(화면의 점) */
const WIDE = 220;
const SIDES = ['앞쪽 입면도', '오른쪽 입면도', '뒤쪽 입면도', '왼쪽 입면도'];
/** 화면의 낱말, 또는 파일의 글(앞에 화면의 낱말이 붙기도 한다) */
type Says = (string | { label?: string; data: string })[];

/** 틀에 무엇이 들었는지: 줄마다 이름과 낱말들 */
export function describe(form: SetForm, feet: boolean): [label: string, words: Says][] {
  const n = fmtCount;
  const { plans, sides, cuts, tables, ticks, sheet, seq, drop, prices, limits, walk, checks, holes, molds, therm, dew, rain, fall, wheel, roomDew, sound, drain, space, reach, move, flow, light, hang, lift, pour, scaffold, dig, drive, bay, fire, groups, compartments, loss, temps, airs, ceiling, tiles, courses } = form;
  const named = (label: string, l: readonly string[]): { label: string; data: string } => ({ label, data: l.join(', ') });
  const kept: Says = [
    ...(prices ? [`단가 ${n(prices.list.length)}가지`] : []),
    ...(prices?.cash ? ['화폐와 끝수'] : []),
    ...(limits ? [`계단의 한계 값 ${n(Object.keys(limits).length)}개`] : []),
    ...(walk ? [`나가는 길의 값 ${n(Object.keys(walk).length)}개`] : []),
    ...(checks ? [`설계 점검의 한계 ${n(checks.rules.length)}개`] : []),
    ...(holes ? ['구멍 도면의 여유와 한계'] : []),
    ...(molds ? ['거푸집을 세는 규칙'] : []),
    ...(therm ? ['열전도율과 열저항과 ψ'] : []),
    ...(dew ? ['결로를 셈하는 온도와 습도와 재료의 값'] : []),
    ...(rain ? ['물매와 틈과 비의 세기'] : []),
    ...(fall ? ['떨어지는 높이와 막는 높이'] : []),
    ...(wheel ? ['바퀴의 폭과 돌 때 드는 지름과 턱'] : []),
    ...(roomDew ? ['방마다의 온도와 습도'] : []),
    ...(sound ? ['방 사이의 소리의 값'] : []),
    ...(drain ? ['배수관의 물매와 견줄 계통'] : []),
    ...(space ? ['비워 둘 자리의 규칙'] : []),
    ...(reach ? ['닿는 범위의 규칙'] : []),
    ...(move ? ['옮길 설비와 여유와 끄는 높이'] : []),
    ...(flow ? ['끝의 풍량과 손실 계수와 넘지 말 빠르기'] : []),
    ...(light ? ['창의 바라는 몫과 열린 것으로 셀 몫'] : []),
    ...(hang ? ['행거의 간격과 다는 데'] : []),
    ...(lift ? ['양중의 크레인과 정격 표'] : []),
    ...(pour ? ['콘크리트를 치는 구획의 묶음과 선'] : []),
    ...(scaffold ? ['비계의 치수와 세우지 않을 면'] : []),
    ...(dig ? ['터파기의 흙과 비탈과 두께'] : []),
    ...(drive ? ['차의 크기와 지나갈 점'] : []),
    ...(bay ? ['주차 칸과 대는 법'] : []),
    ...(fire ? ['방화구획의 등급'] : []),
    ...(groups ? [`묶음을 붙인 방 ${n(groups.length)}개`] : []),
    ...(loss ? ['열손실의 온도와 환기'] : []),
    ...(ceiling ? ['천장판의 크기와 놓는 법, 기구를 그리는 법'] : []),
    ...(tiles ? [`천장판의 크기를 붙인 방 ${n(tiles.length)}개`] : []),
    ...(courses ? ['벽을 나누는 크기와 놓는 법'] : []),
    ...(temps || airs ? [`온도나 환기 횟수를 붙인 방 ${n(new Set([...(temps ?? []), ...(airs ?? [])].map(([s]) => s)).size)}개`] : []),
    ...(compartments ? [`방화구획의 이름을 붙인 방 ${n(compartments.length)}개`] : []),
    ...(seq ? ['옮긴 차례'] : []),
    ...(drop ? [`뺀 표의 쪽 ${n(drop.reduce((s, [, l]) => s + l.length, 0))}개`] : []),
  ];
  return [
    ['도면', [
      ...(plans === 'all' ? ['모든 층의 평면'] : plans.length ? [named('층 평면', plans.map((p) => p.storey || `#${p.id}`))] : []),
      ...(sides.length === 4 ? ['입면도 네 방향'] : sides.map((i) => SIDES[i]!)),
      ...(cuts === 'now' ? ['화면에 켜 둔 단면'] : cuts.length ? [named('단면', cuts.map(cutName))] : []),
    ]],
    ['표', TABLES.filter((t) => tables.includes(t.which)).map((t) => t.name)],
    ['넣을 것', ticks.map((t) => TICKS[t])],
    ['용지', sheet ? [{ data: sheet.paper }, sheet.way === 'wide' ? '가로' : sheet.way === 'tall' ? '세로' : '도면이 더 크게 들어가는 쪽', sheet.scale ? { data: scaleText(sheet.scale, feet) } : '용지에 맞춤', { data: sheet.form.toUpperCase() }] : ['지금 고른 용지와 축척']],
    ...(kept.length ? [['함께 담은 것', kept] as [string, Says]] : []),
  ];
}

interface DeskHost {
  host: CutHost;
  counted: Counted;
  view: CutView;
  job: DxfJob | null;
  set: DrawSet;
  project: string;
  /** 파일의 바이트(app.ts readBytes) */
  read: (file: Blob) => Promise<ArrayBuffer>;
}
export class SetDesk implements SetDeskLike {
  readonly top: HTMLElement;
  readonly title: HTMLElement;
  readonly low: HTMLElement;
  private readonly book: TitleBook;
  private readonly doc: SetDoc;
  private forms = readForms();
  private seq: string[] = [];
  private drop = new Map<Which, Map<string, string>>();
  private missing: Missing[] | null = null;
  private pack: SetPlaced | null = null;
  /** 고른 틀(p는 앱의 것, u는 저장한 것과 그 이름) */
  private readonly pick = h('select', { 'aria-label': '틀' });
  private readonly says = h('div', { class: 'form-says' });
  private readonly lack = h('div', { class: 'form-lack', role: 'status' });
  private readonly told = h('p', { class: 'note', role: 'status' });
  private readonly list = h('ol', { class: 'pages' });
  private readonly guess = h('p', { class: 'note' });
  private readonly back = h('div', { class: 'acts' });

  constructor(
    private readonly panel: SheetPanel,
    private readonly own: DeskHost,
  ) {
    const { host, view, counted, project } = own;
    const { index } = host;
    this.book = new TitleBook(project);
    const grids = index.storeys.some((s) => view.grids(s).length) ? index.grids : own.job?.cut.grids;
    this.doc = {
      index,
      project,
      picks: panel.picks,
      feet: Sheet.feet(index.lengthUnit.toMetre),
      cut: (planes): SheetPick | null => {
        const job = sectionJob(planes, null, index.shift, index.lengthUnit.toMetre, grids, view.turn);
        const made = job && sheetPicks(host, view, job, false, counted).picks.at(-1);
        return made ? { ...made, on: true } : null;
      },
    };
    this.title = titlePanel(this.book, () => panel.redo());
    this.top = this.shelf();
    this.low = h('details', { class: 'groups preview', open: '' }, h('summary', {}, '쪽마다 미리 보기'), this.guess, this.back, this.list, h('p', { class: 'hint' }, '저장할 쪽을 작게 보인 것입니다. 작은 글은 회색 띠로 보입니다. 번호를 고치고, 쪽을 빼고, 앞뒤로 옮길 수 있습니다. 뺀 도면은 위의 「넣을 도면」에서 다시 고릅니다. 여러 쪽인 표는 함께 움직입니다.'));
    this.low.addEventListener('toggle', () => this.paint());
  }

  /** 틀을 고르고 저장하고 주고받는 칸 */
  private shelf(): HTMLElement {
    const { pick } = this;
    const name = h('input', { type: 'text', autocomplete: 'off', 'aria-label': '틀의 이름', placeholder: '틀의 이름' });
    const save = h('button', { type: 'button', class: 'mini' }, '지금 고른 것을 저장');
    const gone = h('button', { type: 'button', class: 'mini' }, '틀 지우기');
    const out = h('button', { type: 'button', class: 'mini' }, '파일로 내보내기');
    const into = h('button', { type: 'button', class: 'mini' }, '파일에서 가져오기');
    const file = h('input', { type: 'file', accept: '.json,application/json', hidden: true, 'aria-hidden': 'true', tabindex: -1 });
    /** 번역층은 묶음의 이름(label)을 옮기지 않는다 */
    const fill = (value: string): void => {
      pick.replaceChildren(h('option', { value: '' }, '고르지 않음'), h('optgroup', { label: uiText('앱이 정해 둔 것') }, ...PRESETS.map((f, i) => h('option', { value: `p${i}` }, f.name))), ...(this.forms.length ? [h('optgroup', { label: uiText('저장한 것') }, ...this.forms.map((f) => h('option', { value: `u${f.name}`, translate: 'no' }, f.name)))] : []));
      pick.value = value;
      ready();
    };
    const ready = (): void => {
      const now = this.chosen;
      gone.disabled = !pick.value.startsWith('u');
      out.disabled = !now;
      const typed = name.value.trim();
      save.disabled = !typed;
      save.textContent = this.forms.some((f) => f.name === typed) ? '같은 이름의 틀을 바꿔 저장' : '지금 고른 것을 저장';
      this.says.replaceChildren(...(now ? describe(now, this.doc.feet).map(([label, words]) => h('p', {}, h('b', {}, label), ' ', ...words.flatMap((w, i) => [...(i ? [' · '] : []), ...(typeof w === 'string' ? [h('span', {}, w)] : [...(w.label ? [h('span', {}, w.label), ' '] : []), data(w.data)])]), ...(words.length ? [] : [h('span', {}, '없음')]))) : []));
    };
    const tell = (...parts: (string | HTMLElement)[]): void => this.told.replaceChildren(...parts.flatMap((p, i) => [...(i ? [' '] : []), typeof p === 'string' ? h('span', {}, p) : p]));
    /** 저장한 틀들을 간직한다 */
    const keep = (): boolean => {
      const kept = keepForms(this.forms);
      if (!kept) tell('틀을 이 브라우저에 저장하지 못했습니다. 이 창을 닫으면 사라집니다. 파일로 내보내 두세요.');
      return kept;
    };
    pick.addEventListener('change', () => {
      tell();
      name.value = pick.value.startsWith('u') ? this.chosen!.name : '';
      ready();
      this.apply(this.chosen);
    });
    name.addEventListener('input', ready);
    const store = async (): Promise<void> => {
      const typed = name.value.trim();
      const { form, left } = await this.gather(typed);
      const at = this.forms.findIndex((f) => f.name === typed);
      this.forms = at < 0 ? [...this.forms, form] : this.forms.map((f, i) => (i === at ? form : f));
      fill(`u${typed}`);
      if (keep()) tell('틀을 저장했습니다:', data(typed));
      this.missing = left.length ? left : null;
      this.lacking();
    };
    save.addEventListener('click', () => void store());
    name.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing) return;
      e.preventDefault();
      if (!save.disabled) void store();
    });
    gone.addEventListener('click', () => {
      const was = this.chosen!;
      this.forms = this.forms.filter((f) => f !== was);
      name.value = '';
      fill('');
      if (keep()) tell('틀을 지웠습니다. 고른 것은 그대로입니다:', data(was.name));
    });
    out.addEventListener('click', () => {
      const now = this.chosen!;
      const own = pick.value.startsWith('p') ? { ...now, name: uiText(now.name) } : now;
      void saveBlob(new Blob([packForms([own])], { type: 'application/json' }), exportName(own.name, 'drawing-set', 'json')).then((r) => r.via !== 'cancelled' && tell('틀을 파일로 저장했습니다. 다른 브라우저에서 「파일에서 가져오기」로 읽습니다.', ...(own.prices ? ['단가가 들어 있습니다.'] : [])));
    });
    into.addEventListener('click', () => file.click());
    file.addEventListener('change', () => {
      const f = file.files?.[0];
      file.value = '';
      if (!f) return;
      void this.own.read(f).then((bytes) => {
        const got = parseForms(new TextDecoder().decode(bytes));
        if (!got?.sets.length) return tell('도면 묶음의 틀이 든 파일이 아닙니다:', data(f.name));
        const added = got.sets.map((s) => {
          const own = { ...s, name: freshName(s.name, this.forms.map((x) => x.name)) };
          this.forms = [...this.forms, own];
          return own.name;
        });
        fill(pick.value);
        if (!keep()) return;
        tell(`틀 ${fmtCount(added.length)}개를 가져왔습니다. 위에서 고르면 이 파일에 씁니다:`, data(added.join(', ')), ...(got.bad ? [`읽지 못한 틀 ${fmtCount(got.bad)}개는 뺐습니다.`] : []), ...(got.strange.length ? ['이 앱이 모르는 것은 뺐습니다:', data(got.strange.join(', '))] : []), ...(got.later ? ['더 새 판의 앱에서 저장한 틀입니다. 빠진 것이 있을 수 있습니다.'] : []));
      });
    });
    fill('');
    return h('fieldset', { class: 'leaves' }, h('legend', {}, '틀'), h('p', { class: 'hint' }, '고른 도면과 표, 넣을 것, 용지와 축척, 차례를 이름 붙여 두고 다른 파일에도 씁니다. 틀은 이 브라우저에만 저장하고, 파일로 주고받을 수 있습니다. 어느 도면을 내야 하는지는 내는 곳에 확인하세요.'), h('div', { class: 'acts' }, pick, gone, out, into, file), this.says, this.lack, h('div', { class: 'acts' }, name, save), this.told);
  }
  private get chosen(): SetForm | null {
    const { value } = this.pick;
    return value.startsWith('p') ? PRESETS[Number(value.slice(1))]! : (this.forms.find((f) => value === `u${f.name}`) ?? null);
  }

  /** 고른 틀을 이 파일에 쓴다. null이면 틀의 값과 차례만 되돌리고 고른 것은 둔다 */
  private apply(form: SetForm | null): void {
    const { panel, own } = this;
    this.seq = [...(form?.seq ?? [])];
    this.drop = new Map((form?.drop ?? []).map(([w, l]) => [w, new Map(l.map((p) => [p, '']))]));
    own.set.use(form ? { ...(form.prices ? { prices: bookOf(form.prices) } : {}), ...(form.limits ? { limits: form.limits } : {}), ...(form.walk ? { walk: form.walk } : {}), ...(form.checks ? { checks: form.checks } : {}), ...(form.holes ? { holes: form.holes } : {}), ...(form.molds ? { molds: form.molds } : {}), ...(form.therm ? { therm: form.therm } : {}), ...(form.dew ? { dew: form.dew } : {}), ...(form.rain ? { rain: form.rain } : {}), ...(form.fall ? { fall: form.fall } : {}), ...(form.wheel ? { wheel: form.wheel } : {}), ...(form.roomDew ? { roomDew: form.roomDew } : {}), ...(form.sound ? { sound: form.sound } : {}), ...(form.drain ? { drain: form.drain } : {}), ...(form.space ? { space: form.space } : {}), ...(form.reach ? { reach: form.reach } : {}), ...(form.move ? { move: form.move } : {}), ...(form.flow ? { flow: form.flow } : {}), ...(form.light ? { light: form.light } : {}), ...(form.hang ? { hang: form.hang } : {}), ...(form.lift ? { lift: form.lift } : {}), ...(form.pour ? { pour: form.pour } : {}), ...(form.scaffold ? { scaffold: form.scaffold } : {}), ...(form.dig ? { dig: form.dig } : {}), ...(form.drive ? { drive: form.drive } : {}), ...(form.bay ? { bay: form.bay } : {}), ...(form.fire ? { fire: form.fire } : {}), ...(form.groups ? { groups: form.groups } : {}), ...(form.compartments ? { compartments: form.compartments } : {}), ...(form.loss ? { loss: form.loss } : {}), ...(form.ceiling ? { ceiling: form.ceiling } : {}), ...(form.tiles ? { tiles: form.tiles } : {}), ...(form.courses ? { courses: form.courses } : {}), ...(form.temps ? { temps: form.temps } : {}), ...(form.airs ? { airs: form.airs } : {}) } : {});
    this.missing = null;
    if (form) {
      const got = fit(form, this.doc);
      for (const p of got.add) panel.add(p);
      this.missing = got.missing;
      panel.write({ on: got.on, tables: form.tables, ticks: form.ticks, ...(got.sheet ? { sheet: got.sheet } : {}) });
    }
    this.lacking();
    panel.redo();
  }
  /** 이 파일에 쓰지 못한 것(표를 만든 뒤에야 아는 것까지) */
  private lacking(): void {
    const { missing, own, pack } = this;
    if (!missing) return void this.lack.replaceChildren();
    const { prices, rooms, twice } = pack ? own.set.missed(pack.tables.map((t) => t.which)) : { prices: [], rooms: [], twice: [] };
    const all: Missing[] = [
      ...missing,
      ...(prices.length ? [{ text: '이 파일에 없는 재료나 품목의 단가:', names: prices }] : []),
      ...(rooms.length ? [{ text: '묶음을 붙였지만 이 파일에 없는 방:', names: rooms }] : []),
      ...(pack?.lost.length ? [{ text: LOST, names: pack.lost.map((l) => l.name) }] : []),
      ...(twice.length ? [{ text: '층과 번호와 이름이 같은 방이 여럿이라 묶음을 붙이지 못한 방:', names: twice }] : []),
    ];
    this.lack.replaceChildren(...(all.length ? all.map(({ text, names }) => h('p', { class: 'note' }, h('span', {}, text), ...(names ? [' ', data(names.join(', '))] : []))) : [h('p', { class: 'note' }, '틀에 든 것을 이 파일에 모두 그대로 썼습니다.')]));
  }
  /** 지금 고른 것을 틀로 */
  private async gather(name: string): Promise<{ form: SetForm; left: Missing[] }> {
    const { own, seq } = this;
    const { values } = own.set;
    const state: SetState = { ...this.panel.read(), seq, drop: new Map([...this.drop].map(([w, m]) => [w, new Set(m.keys())])) };
    const { form, left } = remember(name, state, this.doc);
    const has = (...l: Which[]): boolean => l.some((w) => state.tables.includes(w));
    const prices = listOf(values.prices ?? readPrices());
    const limits = values.limits ?? readLimits();
    const walk = values.walk ?? readWalk();
    const checks = values.checks ?? readChecks();
    const holes = values.holes ?? readHoles();
    const molds = values.molds ?? readMolds();
    const therm = values.therm ?? readTherm();
    const fire = values.fire ?? readFire();
    const groups = has('areas') ? [...new Map([...(await keptGroups(own.host)), ...(values.groups ?? [])])] : [];
    const loss = values.loss ?? readLoss();
    const dew = values.dew ?? readDew();
    const rain = values.rain ?? readRain();
    const fall = values.fall ?? readFalls();
    const wheel = values.wheel ?? readWheels();
    const roomDew = values.roomDew ?? readRoomDew();
    const sound = values.sound ?? readSound();
    const drain = values.drain ?? readDrains();
    const space = values.space ?? readSpaces();
    const reach = values.reach ?? readReaches();
    const move = values.move ?? readMoves();
    const flow = values.flow ?? readFlows();
    const light = values.light ?? readLights();
    const hang = values.hang ?? readHangs();
    const lift = values.lift ?? readLifts();
    const pour = values.pour ?? readPours();
    const scaffold = values.scaffold ?? readScafs();
    const dig = values.dig ?? readDigs();
    const drive = values.drive ?? readDrives();
    const bay = values.bay ?? readBays();
    const ceiling = values.ceiling ?? readCeiling();
    const rooms = has('losses') ? await this.roomsKept() : { temps: [], airs: [] };
    const courses = values.courses ?? readCourses();
    const tiles = has('ceilings') ? await this.tilesKept() : [];
    const compartments = has('fires') ? (values.compartments ? [...values.compartments.map(([s, g]): [string, string] => [s, g])] : ((await own.counted.fireRooms(() => false).catch(() => null))?.spots() ?? [])) : [];
    return { form: { ...form, ...(has('bill', 'services', 'molds', 'plan', 'progress') && hasPrices(prices) ? { prices } : {}), ...(has('stairs') && Object.keys(limits).length ? { limits } : {}), ...((has('walks') || form.ticks.includes('ways')) && Object.keys(walk).length ? { walk } : {}), ...(has('checks') && (checks.rules.length || checks.through) ? { checks } : {}), ...(has('holes') ? { holes } : {}), ...(has('molds') || (has('bill') && molds.bill) ? { molds } : {}), ...(has('therm', 'losses', 'dews', 'roomdews') && Object.keys(therm).length ? { therm } : {}), ...(has('dews', 'roomdews') && Object.keys(dew).length ? { dew } : {}), ...(has('rains') && Object.keys(rain).length ? { rain } : {}), ...(has('falls') && Object.keys(fall).length ? { fall } : {}), ...(has('wheels') && Object.keys(wheel).length ? { wheel } : {}), ...(has('roomdews') && Object.keys(roomDew).length ? { roomDew } : {}), ...(has('sounds') && Object.keys(sound).length ? { sound } : {}), ...(has('drains') && Object.keys(drain).length ? { drain } : {}), ...(has('spaces') && Object.keys(space).length ? { space } : {}), ...(has('reaches') && Object.keys(reach).length ? { reach } : {}), ...(has('moves') && Object.keys(move).length ? { move } : {}), ...(has('flows') && Object.keys(flow).length ? { flow } : {}), ...(has('lights') && Object.keys(light).length ? { light } : {}), ...((has('hangs') || (has('ceilings') && ceiling.hangs)) && Object.keys(hang).length ? { hang } : {}), ...(has('lifts') && Object.keys(lift).length ? { lift } : {}), ...(has('pours') && Object.keys(pour).length ? { pour } : {}), ...(has('scaffolds') && Object.keys(scaffold).length ? { scaffold } : {}), ...((has('digs') || (has('bill') && dig.bill)) && Object.keys(dig).length ? { dig } : {}), ...(has('drives', 'bays') && Object.keys(drive).length ? { drive } : {}), ...(has('bays') && Object.keys(bay).length ? { bay } : {}), ...(has('losses') && Object.keys(loss).length ? { loss } : {}), ...(has('ceilings') && Object.keys(ceiling).length ? { ceiling } : {}), ...(tiles.length ? { tiles } : {}), ...(has('courses') && Object.keys(courses).length ? { courses } : {}), ...(rooms.temps.length ? { temps: rooms.temps } : {}), ...(rooms.airs.length ? { airs: rooms.airs } : {}), ...(has('fires') && Object.keys(fire).length ? { fire } : {}), ...(groups.length ? { groups } : {}), ...(compartments.length ? { compartments } : {}) }, left };
  }

  /** 방에 붙인 온도와 환기 횟수: 틀에서 온 것, 없으면 이 브라우저의 것 */
  private async roomsKept(): Promise<{ temps: [string, string][]; airs: [string, string][] }> {
    const { host, counted, set } = this.own;
    const { temps, airs } = set.values;
    const copy = (l: typeof temps = []): [string, string][] => l.map(([s, g]) => [s, g]);
    if (temps || airs) return { temps: copy(temps), airs: copy(airs) };
    const found = await counted.losses(() => false).catch(() => null);
    const own = found && (await roomValues(host, found.parts));
    return { temps: own?.temps.spots() ?? [], airs: own?.changes.spots() ?? [] };
  }
  /** 방에 붙인 판의 크기(109차 — m로): 틀에서 온 것, 없으면 이 브라우저의 것 */
  private async tilesKept(): Promise<[string, string][]> {
    const { host, counted, set } = this.own;
    if (set.values.tiles) return set.values.tiles.map(([s, g]) => [s, g]);
    const found = await counted.ceilings(() => false).catch(() => null);
    return found ? (await tileRooms(host, found.site)).groups.spots().map(([s, g]) => [s, tileInMetres(g, host.index.lengthUnit)]) : [];
  }
  /** 도면들의 열쇠(차례대로) */
  private get keys(): string[] {
    return keysOf(this.doc);
  }
  /** 모든 도면과 표의 차례. 켜지 않은 것까지 놓아 본다: 새로 생긴 층의 자리가 무엇을 켰는지에 따라 달라지지 않는다 */
  private get full(): string[] {
    const all = [...this.keys, ...TABLES.map((t) => t.which as string)];
    return orderOf(all, this.seq).map((i) => all[i]!);
  }
  /** 고른 도면들을 옮긴 차례로 */
  sorted(on: readonly number[]): number[] {
    const { keys, seq, full } = this;
    return seq.length ? full.flatMap((k) => ((i) => (on.includes(i) ? [i] : []))(keys.indexOf(k))) : [...on];
  }
  ask(on: readonly number[]): Pick<SetAsk, 'keys' | 'seq' | 'drop' | 'number' | 'more'> {
    const { keys, book, seq, drop } = this;
    const { more } = book;
    return { keys: on.map((i) => keys[i]!), seq: seq.length ? this.full : [], drop: new Map([...drop].map(([w, m]) => [w, new Set(m.keys())])), number: (list) => book.number(list), ...(more ? { more } : {}) };
  }

  /** 놓은 묶음의 쪽들을 보인다. 놓지 못했으면 null */
  show(pack: SetPlaced | null, set?: SheetSet, watch?: Watch): void {
    this.pack = pack;
    this.lacking();
    this.pages = null;
    this.low.hidden = !pack;
    if (!pack) return void this.list.replaceChildren();
    const { laid, tables, order, starts, nos, index, past } = pack;
    const held = document.activeElement instanceof HTMLElement && this.list.contains(document.activeElement) ? document.activeElement : null;
    const back = held && { unit: held.closest('li')?.dataset.unit, act: held.dataset.act, at: held instanceof HTMLInputElement ? held.selectionStart : null };
    const cards: HTMLElement[] = [];
    const canvases: HTMLCanvasElement[] = [];
    /** 규칙대로 매긴 번호: 비우면 돌아갈 것 */
    const { keys } = this;
    const defaults = this.book.ruled([{ no: 'A-001' }, ...(past ? [{ no: 'A-002' }] : []), ...order.map((u) => ({ no: u < laid.leaves.length ? this.panel.nos[keys.indexOf(pack.keys[u]!)]! : TABLES.find((t) => t.which === pack.keys[u])!.no }))]);
    const papers = Array.from({ length: pack.total }, () => laid.paper);
    tables.forEach(({ placed }, k) => papers.fill(placed.paper, starts[laid.leaves.length + k]!, starts[laid.leaves.length + k]! + placed.pages.length));
    const card = (n: number, key: string, no: string, ruled: string, title: string, part: string, first: boolean, move?: { at: number; cut: () => void }): void => {
      const size = papers[n]!;
      const canvas = h('canvas', { width: Math.round((WIDE * size.w) / Math.max(size.w, size.h)), height: Math.round((WIDE * size.h) / Math.max(size.w, size.h)), 'aria-hidden': 'true' });
      canvases.push(canvas);
      const input = h('input', { type: 'text', autocomplete: 'off', value: no, 'data-act': 'no', 'aria-label': `도면 번호: ${title}`, placeholder: ruled });
      input.addEventListener('change', () => {
        this.book.rename(key, input.value, ruled);
        if (!this.book.keep()) this.told.textContent = '고친 번호를 이 브라우저에 저장하지 못했습니다. 이 창을 닫으면 사라집니다.';
        this.panel.redo();
      });
      input.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' || e.isComposing) return;
        e.preventDefault();
        input.dispatchEvent(new Event('change'));
      });
      const whole = `${title}${part}`;
      const act = (label: string, word: string, act: string, run: () => void, off = false): HTMLButtonElement => {
        const b = h('button', { type: 'button', class: 'mini', 'data-act': act, 'aria-label': label, disabled: off }, word);
        b.addEventListener('click', run);
        return b;
      };
      cards.push(
        h('li', { 'data-unit': key, 'data-page': n }, canvas, h('div', { class: 'cap' }, first ? input : data(no, 'no'), data(whole), h('span', { class: 'sub', translate: 'no' }, `${n + 1}/${pack.total}`)), ...(move ? [h('div', { class: 'acts' }, act(`앞으로 옮기기: ${whole}`, '앞으로', 'up', () => this.move(key, -1), !move.at), act(`뒤로 옮기기: ${whole}`, '뒤로', 'down', () => this.move(key, 1), move.at === order.length - 1), act(`묶음에서 빼기: ${whole}`, '빼기', 'cut', move.cut))] : [])),
      );
    };
    const part = (i: number, of: number): string => (of > 1 ? ` (${i + 1}/${of})` : '');
    index.pages.forEach((_, i, l) => card(i, LISTS.index, nos.index, defaults[0]!, uiText('도면 목록'), part(i, l.length), !i));
    past?.sheet.pages.forEach((_, i, l) => card(index.pages.length + i, LISTS.changes, nos.changes, defaults[1]!, uiText('바뀐 곳의 목록'), part(i, l.length), !i));
    const lead = past ? 2 : 1;
    for (const [at, u] of order.entries()) {
      const leaf = laid.leaves[u];
      if (leaf) {
        const key = pack.keys[u]!;
        card(starts[u]!, key, nos.leaves[u]!, defaults[lead + at]!, leaf.name, '', true, { at, cut: () => this.without({ off: keys.indexOf(key) }) });
        continue;
      }
      const { which, no, name, placed, parts, of } = tables[u - laid.leaves.length]!;
      parts.forEach((own, i) =>
        card(starts[u]! + i, which, no, defaults[lead + at]!, uiText(name), part(own, of), !i, {
          at,
          cut: () => {
            // 마지막 쪽을 빼면 표를 끄는 것이다
            if (parts.length === 1) return (this.drop.delete(which), this.without({ without: which }));
            const mine = this.drop.get(which) ?? new Map<string, string>();
            this.drop.set(which, mine.set(printOf(placed.pages[i]!), `${uiText(name)}${part(own, of)}`));
            this.panel.redo();
          },
        }),
      );
    }
    this.list.replaceChildren(...cards);
    if (back) {
      const same = [...this.list.querySelectorAll<HTMLElement>('[data-act]')].filter((el) => el.closest('li')!.dataset.unit === back.unit);
      const to = same.find((el) => el.dataset.act === back.act && !(el as HTMLButtonElement).disabled) ?? same.find((el) => !(el as HTMLButtonElement).disabled);
      to?.focus({ preventScroll: true });
      if (to instanceof HTMLInputElement && back.at !== null) to.setSelectionRange(back.at, back.at);
    }
    const dropped = [...this.drop].flatMap(([which, m]) => (tables.some((t) => t.which === which && t.parts.length < t.of) ? [...m].map(([print, label]) => ({ which, print, label: label || `${uiText(TABLES.find((t) => t.which === which)!.name)}` })) : []));
    this.back.replaceChildren(
      ...(dropped.length ? [h('span', {}, '뺀 표의 쪽(누르면 다시 넣기):')] : []),
      ...dropped.map(({ which, print, label }) => {
        const b = h('button', { type: 'button', class: 'mini', 'aria-label': `다시 넣기: ${label}` }, data(label));
        b.addEventListener('click', () => {
          this.drop.get(which)!.delete(print);
          this.panel.redo();
        });
        return b;
      }),
    );
    this.guess.textContent = '';
    this.watching?.disconnect();
    this.pages = { pack, set: set!, watch: watch!, canvases, wanted: new Set(), spent: new Map(), busy: false };
    this.paint();
  }
  private without(what: { off: number } | { without: Which }): void {
    this.panel.write(what);
    this.panel.redo();
  }
  /** 넣은 것들 가운데 이웃한 것과 자리를 바꾼다. 다시 놓이기 전에 잇달아 눌러도 되게 지금의 차례에서 찾는다. 지금 넣지 않은 것의 자리도 그대로 기억한다 */
  private move(key: string, by: 1 | -1): void {
    const { full } = this;
    const a = full.indexOf(key);
    let b = a + by;
    while (full[b] !== undefined && !this.pack!.keys.includes(full[b]!)) b += by;
    if (full[b] === undefined) return;
    [full[a], full[b]] = [full[b]!, full[a]!];
    // 처음의 차례로 돌아왔으면 옮기지 않은 것이다
    this.seq = [];
    if (this.full.some((k, i) => k !== full[i])) this.seq = full;
    this.panel.redo();
  }

  /** 그리는 중인 것: 그릴 쪽들과, 그린 쪽마다 걸린 시간(ms) */
  private pages: { pack: SetPlaced; set: SheetSet; watch: Watch; canvases: HTMLCanvasElement[]; wanted: Set<number>; spent: Map<number, number>; busy: boolean } | null = null;
  private watching?: IntersectionObserver;
  /** 보이는 쪽부터 그린다. 보이는지 알 수 없는 브라우저에서는 모두 */
  private paint(): void {
    const { pages, low, list } = this;
    if (!pages || !(low as HTMLDetailsElement).open) return;
    const want = (n: number): void => {
      if (!pages.spent.has(n)) pages.wanted.add(n);
      void this.draw(pages);
    };
    if (typeof IntersectionObserver !== 'function') return pages.canvases.forEach((_, n) => want(n));
    this.watching?.disconnect();
    this.watching = new IntersectionObserver((seen) => seen.forEach((e) => e.isIntersecting && want(Number((e.target as HTMLElement).dataset.page))), { rootMargin: '200px' });
    for (const li of list.children) this.watching.observe(li);
  }
  private async draw(pages: NonNullable<SetDesk['pages']>): Promise<void> {
    if (pages.busy) return;
    pages.busy = true;
    const { pack, set, watch, canvases, wanted, spent } = pages;
    const quiet: Watch = { stopped: watch.stopped, tell: () => undefined };
    try {
      // 함께 보이게 된 쪽들을 한 번에
      await null;
      while (wanted.size && !watch.stopped()) {
        const now = new Set(wanted);
        let from = performance.now();
        const put: Parameters<DrawSet['each']>[4] = ({ sheet, at, among, list }, n) => {
          const [body, w, high] = set.type.hush(() => {
            const page = sheet.page(at, among);
            list?.(page);
            return [page.body(), page.w, page.h] as const;
          });
          spent.set(n, performance.now() - from);
          const canvas = canvases[n]!;
          const ctx = canvas.getContext('2d');
          if (ctx) paintPage(ctx, body, w, high, canvas.width / w);
          canvas.dataset.done = '';
          from = performance.now();
        };
        await drive(this.own.set.each(pack, set, today(), quiet, put, (n) => now.has(n)), watch.stopped);
        for (const n of now) wanted.delete(n);
        const each = [...spent.values()].reduce((s, v) => s + v, 0) / spent.size;
        const secs = Math.round((each * pack.total) / 1000);
        const [n, m] = [fmtCount(pack.total), fmtCount(spent.size)];
        this.guess.textContent = secs < 1 ? `모두 ${n}쪽이고, 저장하는 데 1초가 걸리지 않습니다(그려 본 ${m}쪽으로 어림한 것).` : `모두 ${n}쪽이고, 저장하는 데 ${fmtCount(secs)}초쯤 걸립니다(그려 본 ${m}쪽으로 어림한 것).`;
      }
    } catch (e) {
      if (!(e instanceof Cancelled)) throw e;
    } finally {
      pages.busy = false;
    }
  }
}

/** 창에 놓을 칸들을 짓는 것. 어느 파일인지를 먼저 묻는다 */
export async function deskFor(own: Omit<DeskHost, 'project'>): Promise<(panel: SheetPanel) => SetDesk> {
  const { guids } = own.host.client as { guids?: (ids: Uint32Array) => Promise<string[]> };
  const project = guids ? await projectOf(own.host.index, (ids) => guids.call(own.host.client, ids)).catch(() => '') : '';
  return (panel) => new SetDesk(panel, { ...own, project });
}
