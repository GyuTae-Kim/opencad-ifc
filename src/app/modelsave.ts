/**
 * 3D 모델로 저장(54차): 화면의 요소를 GLB나 STL로 적는다. 누를 때 나눠 받는다. 쓰기는 glb.ts·stl.ts.
 *
 * 무엇을 담는가(창에도 적는다):
 * - 「지금 보이는 요소」(기본): 숨긴 것, 격리 밖, X-ray로 옅게 보이는 것을 뺀다(층 평면 DXF와 같은 기준). 실은 켜 두었을 때만 담는다. 개구부는 형상을 만들지 않으므로 뚫린 자리로만 남는다
 * - 「모든 요소」: 숨김과 격리를 가리지 않는다. 처음부터 감추는 실은 뺀다
 * - 단면·층 평면·섹션 박스는 보기만 자르는 것이라, 걸치는 요소도 자르지 않고 통째로 담는다(기본). 「자른 모양으로」를 고르면 보이는 쪽만 담고 잘린 자리를 막는다(55차 — solidcut.ts)
 * - 색은 파일에 적힌 색이고, 색칠이 켜져 있으면 지금 칠한 색이 기본이다. 고른 것의 강조, 간섭·비교 탭이 잠깐 짚은 색, X-ray의 옅기는 담지 않는다
 * - 속성·수량·재질·분류는 고르면 GLB의 extras에 담는다(61차 — 처음에는 끈다). 고르면 바로 읽기 시작해 얼마나 느는지 저장하기 전에 말한다
 * - 겹친 파일은 지금 맞춘 자리에 놓고 파일마다 담을지 고른다. 멀리 떨어진 파일은 처음에 빼 둔다. 비교 탭이 얹은 앞 판의 요소는 담지 않는다
 * 파일의 크기나 요소 수로 막지 않는다. 기기가 메모리를 잡지 못하거나 GLB의 길이 칸(4 GB)을 넘으면 그때 알린다
 */
import type { Mesh3d } from 'opencad-viewer3d';
import type { ExpressId, Rgba } from '../contracts';
import { inTurns } from './clash';
import { type ModelClient, OUT_OF_MEMORY } from './client';
import { data, dialogFrame, h, openDialog } from './dom';
import { fmtBytes, fmtCount } from './format';
import { glbOf, GlbTooBig, type ModelFile, nodesOf, triangles, type Written } from './glb';
import { ExtrasBook } from './glbextras';
import type { SceneBuilder } from './scene';
import { type CutPlane, cutShape } from './solidcut';
import { stlOf, type StlWritten } from './stl';
import type { TreeModel } from './tree';
import { defaultHiddenClasses, type Visibility } from './visibility';
import './modelsave.css';

/** 저장할 수 있는 파일 하나(첫 모형이거나 겹친 파일) */
export interface SaveSource {
  name: string;
  tree: TreeModel;
  meshes: readonly Mesh3d[];
  /** 지금 제대로 보이는 요소인지 */
  seen: (id: ExpressId) => boolean;
  /** 「모든 요소」에 드는지(처음부터 감추는 실이 아닌지) */
  whole: (id: ExpressId) => boolean;
  /** 형상을 만들지 못한 요소 */
  lost: readonly ExpressId[];
  /** GlobalId와 속성을 물을 곳 */
  client: Pick<ModelClient, 'guids' | 'extras'>;
  /** 첫 모형에서 멀리 떨어져 있다 */
  far?: boolean;
  /** 색칠한 색 */
  colors?: ReadonlyMap<ExpressId, Rgba>;
}
export interface ModelSaveHost {
  /** 첫 모형이 맨 앞 */
  sources: readonly SaveSource[];
  /** 원점에서 먼 모형에서 뺀 정수 m */
  shift: readonly [number, number, number];
  /** 켜 둔 단면의 평면들(없으면 자를 것을 묻지 않는다) */
  planes: readonly CutPlane[];
  /** 연 문서가 그대로인지 */
  alive: () => boolean;
  /** 저장하고, 사용자가 그만두면 false */
  save: (blob: Blob, ext: 'glb' | 'stl', cut: boolean) => Promise<boolean>;
  /** 첫 모형의 요소들을 고른다 */
  select: (ids: ExpressId[]) => void;
}

/** 첫 모형의 것 */
export function firstSource(name: string, tree: TreeModel, b: SceneBuilder, vis: Visibility, client: SaveSource['client']): SaveSource {
  const hidden = defaultHiddenClasses(tree);
  return { name, tree, meshes: b.meshes, seen: (id) => vis.visible(id) && !vis.ghosted(id), whole: (id) => !hidden.has(tree.clsOf(id)), lost: b.failed, client, colors: vis.colors };
}

const HINTS = {
  glb: '이름·GlobalId·클래스, 층과 조립품의 나무, 색과 투명을 함께 담습니다. 길이는 m, 위쪽은 +Y입니다.',
  stl: '모양만 담습니다. STL에는 색과 단위가 없으니 받는 프로그램에서 단위를 mm로 고르세요. 위쪽은 +Z입니다. 요소마다 따로 된 껍질이고, 맞닿거나 겹친 요소를 하나로 합치지 않습니다.',
  seen: '숨긴 요소, 격리 밖의 요소, X-ray로 옅게 보이는 요소는 담지 않습니다. 실은 켜 두었을 때만 담고, 개구부는 뚫린 자리로만 남습니다.',
  whole: '숨기거나 격리해서 보이지 않는 요소도 담습니다. 실과 개구부는 담지 않습니다.',
  full: '단면은 보기만 자르는 것이라, 걸치는 요소도 자르지 않고 통째로 담습니다.',
  props: '속성 패널에 보이는 값을 단위와 함께 마디의 extras에 적습니다. 여럿이 함께 쓰는 형식·재질·분류는 한 번만 적고 번호로 가리킵니다. 받는 프로그램이 extras를 읽어야 보입니다.',
  cut: '단면에서 보이는 쪽만 담습니다. 잘린 자리는 요소의 색으로 막고, 닫히지 않은 요소는 자르기만 하고 막지 않습니다.',
};

/** 고른 요소들을 단면으로 자른다. 다 잘려 나간 요소는 빼고, 막지 못한 요소를 센다 */
function* cutFiles(list: readonly ModelFile[], planes: readonly CutPlane[], tick: (tris: number) => void): Generator<void, { list: ModelFile[]; open: { file: number; id: ExpressId }[] }> {
  const boxes = new Map<object, number[]>();
  const open: { file: number; id: ExpressId }[] = [];
  const out: ModelFile[] = [];
  for (const [file, f] of list.entries()) {
    const items: ModelFile['items'][number][] = [];
    for (const item of f.items) {
      yield;
      const r = yield* cutShape(item.meshes, planes, boxes);
      if (r.meshes.length) items.push({ ...item, meshes: r.meshes });
      if (r.open) open.push({ file, id: item.id });
      tick(item.meshes.reduce((n, m) => n + triangles(m), 0));
    }
    out.push({ ...f, items });
  }
  return { list: out, open };
}

const elementOf = (m: Mesh3d): ExpressId => Number(m.group!.split(':')[1]);

/** 형상을 만드는 동안 눌렀을 때의 말(118차에 app.ts에서 옮김 — 첫 화면에 두지 않는다) */
export const EARLY = '형상을 다 만든 뒤에 3D 모델로 저장할 수 있습니다.';
export function modelDialog(host: ModelSaveHost): void {
  // 요소마다의 그물
  const sources = host.sources.map((s) => {
    const by = new Map<ExpressId, Mesh3d[]>();
    for (const m of s.meshes) {
      const id = elementOf(m);
      const list = by.get(id);
      if (list) list.push(m);
      else by.set(id, [m]);
    }
    return { ...s, by, book: new ExtrasBook((ids) => s.client.extras(ids)) };
  });
  let stop = false;
  /** 느는 크기를 셈하려고 읽는 일의 번호. 고른 것이 바뀌거나 창을 닫으면 앞의 일을 그만둔다 */
  let turn = 0;
  const { dlg, body, foot, close } = dialogFrame('3D 모델로 저장', 'model-dlg', () => {
    stop = true;
    turn++;
  });
  const pick = <K extends string>(label: string, options: readonly (readonly [K, string])[]): HTMLSelectElement => h('select', { 'aria-label': label }, ...options.map(([value, name]) => h('option', { value }, name)));
  const format = pick('파일 형식', [['glb', 'GLB(다른 프로그램·웹에서 보기)'], ['stl', 'STL(3D 인쇄)']]);
  const scope = pick('담을 요소', [['seen', '지금 보이는 요소'], ['whole', '모든 요소']]);
  const shape = pick('단면', [['full', '자르지 않고 통째로'], ['cut', '자른 모양으로']]);
  const how = h('p', { class: 'hint' });
  const hue = pick('색', [['now', '지금 칠한 색'], ['own', '파일에 적힌 색']]);
  const about = h('p', { class: 'hint' });
  const which = h('p', { class: 'hint' });
  const checks = sources.map((s) => {
    const c = h('input', { type: 'checkbox' });
    c.checked = !s.far;
    return { c, n: h('span', { class: 'count' }) };
  });
  const files = h('div', { class: 'checks' }, ...sources.map((s, i) => h('label', { class: 'inline' }, checks[i]!.c, data(s.name), checks[i]!.n)));
  const hues = h('label', { class: 'field' }, h('span', {}, '색'), hue);
  const props = h('input', { type: 'checkbox' });
  const telling = h('label', { class: 'inline' }, props, h('span', {}, '속성·수량·재질·분류도 담기'));
  const told = h('p', { class: 'hint' }, HINTS.props);
  const tally = h('p', { class: 'note' });
  const msg = h('p', { class: 'note', role: 'status' });
  // 쉼표로 끊지 않는다(독일어에서는 소수점으로 읽힌다)
  const [x, y, z] = host.shift;
  body.append(
    h('label', { class: 'field' }, h('span', {}, '파일 형식'), format),
    about,
    telling,
    told,
    h('label', { class: 'field' }, h('span', {}, '담을 요소'), scope),
    which,
    ...(sources[0]?.colors?.size ? [hues] : []),
    ...(sources.length > 1 ? [h('div', { class: 'field' }, h('span', {}, '담을 파일'), files), h('p', { class: 'hint' }, '겹친 파일은 지금 맞춘 자리에 놓습니다.')] : []),
    ...(host.planes.length ? [h('label', { class: 'field' }, h('span', {}, '단면'), shape), how] : []),
    ...(host.shift.some(Boolean) ? [h('p', { class: 'hint' }, h('span', {}, `원점에서 먼 모형이라 X ${x} m · Y ${y} m · Z ${z} m를 뺀 자리로 적습니다. 되돌릴 수 있게 뺀 값을 파일에도 적습니다.`), ' ', h('span', { translate: 'no' }, '(GLB: extras.originShift · STL: header)'))] : []),
    tally,
    msg,
  );

  const no = h('button', { type: 'button' }, '닫기');
  const save = h('button', { type: 'button', class: 'primary' }, '저장');
  const glb = (): boolean => format.value === 'glb';
  const cut = (): boolean => host.planes.length > 0 && shape.value === 'cut';
  const kept = (s: SaveSource): ((id: ExpressId) => boolean) => (scope.value === 'seen' ? s.seen : s.whole);
  /** 고른 대로의 요소들. 파일마다 하나씩이고, 뺀 파일은 빈 것이다 */
  const chosen = (): ModelFile[] => {
    const paint = glb() && hue.value === 'now' ? sources[0]?.colors : undefined;
    return sources.map((s, i) => {
      const keep = kept(s);
      const items = [...s.by].filter(([id]) => keep(id)).map(([id, meshes]) => ({ id, meshes, color: i ? undefined : paint?.get(id) }));
      checks[i]!.n.textContent = `요소 ${fmtCount(items.length)}개`;
      checks[i]!.c.disabled = !items.length;
      return { name: s.name, tree: s.tree, items: checks[i]!.c.checked ? items : [], guids: new Map() };
    });
  };
  const sizes = (list: readonly ModelFile[]): [number, number] => [list.reduce((n, f) => n + f.items.length, 0), list.reduce((n, f) => n + f.items.reduce((k, item) => k + item.meshes.reduce((t, m) => t + triangles(m), 0), 0), 0)];
  const idsOf = (f: ModelFile): Uint32Array => Uint32Array.from(nodesOf(f.tree, f.items), (n) => f.tree.t.ids[n]!);
  /** 담을 마디들의 속성을 읽는다. 읽지 못하면 null, 그만두면 false */
  const readProps = async (list: readonly ModelFile[], tell: (share: number) => void, off: () => boolean): Promise<boolean | null> => {
    const ids = list.map(idsOf);
    const all = ids.reduce((n, x, i) => n + sources[i]!.book.missing(x).length, 0);
    let done = 0;
    if (all) tell(0);
    for (const [i, x] of ids.entries()) {
      const ok = await sources[i]!.book.read(x, (n) => tell((done += n) / all), off).catch(() => null);
      if (!ok) return off() ? false : ok;
    }
    return !off();
  };
  /** 뿌리 마디의 extras를 여는 글까지 넣어 느는 바이트 */
  const growth = (list: readonly ModelFile[]): number =>
    list.reduce((n, f, i) => {
      const x = sources[i]!.book.write(idsOf(f));
      return n + x.bytes + (x.tables ? (host.shift.some(Boolean) ? 1 : 12) : 0);
    }, 0);
  const reading = (share: number): string => `속성을 불러오는 중… ${Math.floor(share * 100)}%`;
  const count = (): void => {
    const mine = ++turn;
    telling.hidden = told.hidden = !glb();
    about.textContent = glb() ? HINTS.glb : HINTS.stl;
    which.textContent = scope.value === 'seen' ? HINTS.seen : HINTS.whole;
    how.textContent = cut() ? HINTS.cut : HINTS.full;
    hues.hidden = !glb();
    const list = chosen();
    const [elements, tris] = sizes(list);
    save.disabled = !elements;
    const lost = sources.reduce((n, s, i) => n + (checks[i]!.c.checked ? s.lost.filter(kept(s)).length : 0), 0);
    tally.replaceChildren(
      // 자른 뒤의 수와 크기는 잘라 보아야 안다
      ...(elements && cut() ? [h('span', {}, '자르기 전:'), ' '] : []),
      ...(elements ? [h('span', {}, `요소 ${fmtCount(elements)}개 · 삼각형 ${fmtCount(tris)}개`)] : [h('span', {}, '담을 요소가 없습니다.')]),
      ...(elements && !glb() && !cut() ? [' · ', data(fmtBytes(84 + 50 * tris))] : []),
      ...(lost ? [' · ', h('span', {}, `형상을 만들지 못해 빠지는 요소 ${fmtCount(lost)}개`)] : []),
    );
    if (!elements || !glb() || !props.checked) return;
    const more = h('span', {}, reading(0));
    tally.append(' · ', more);
    const off = (): boolean => mine !== turn || !host.alive();
    void readProps(list, (share) => void (more.textContent = reading(share)), off).then((ok) => {
      if (ok !== false) more.textContent = ok ? `속성으로 느는 크기 ${fmtBytes(growth(list))}` : '속성을 불러오지 못했습니다.';
    });
  };

  let making = false;
  // 만드는 동안에는 창을 두고 만들기만 그만둔다
  no.addEventListener('click', () => (making ? (stop = true) : close()));
  for (const el of [format, scope, shape, hue, props, ...checks.map((k) => k.c)])
    el.addEventListener('change', () => {
      if (!making) msg.replaceChildren();
      count();
    });

  const write = async (): Promise<void> => {
    const ext = glb() ? 'glb' : 'stl';
    let list: readonly ModelFile[] = chosen();
    let [elements, tris] = sizes(list);
    let done = 0;
    const tick = (n: number): void => void (done += n);
    const off = (): boolean => stop || !host.alive();
    /** 닫히지 않아 막지 못한 요소 */
    let bare: readonly { file: number; id: ExpressId }[] = [];
    const cutting = cut();
    if (cutting) {
      const tellCut = (): void => void (msg.textContent = `자르는 중… ${Math.floor((done / tris) * 100)}%`);
      tellCut();
      const r = await inTurns(cutFiles(list, host.planes, tick), tellCut, off);
      if (!r) return void msg.replaceChildren('저장하지 않았습니다.');
      ({ list, open: bare } = r);
      [elements, tris] = sizes(list);
      if (!elements) return void msg.replaceChildren('단면에서 보이는 쪽에 남는 요소가 없어 저장하지 않았습니다.');
      done = 0;
    }
    const tell = (): void => void (msg.textContent = `만드는 중… ${Math.floor((done / tris) * 100)}%`);
    tell();
    let unnamed = false;
    let untold = false;
    if (ext === 'glb' && props.checked) {
      const ok = await readProps(list, (share) => void (msg.textContent = reading(share)), off);
      if (ok === false) return void msg.replaceChildren('저장하지 않았습니다.');
      untold = !ok;
      if (ok) for (const [i, f] of list.entries()) f.extras = sources[i]!.book.write(idsOf(f));
      tell();
    }
    if (ext === 'glb')
      for (const [i, f] of list.entries()) {
        const ids = idsOf(f);
        if (!ids.length) continue;
        const guids = await sources[i]!.client.guids(ids).catch(() => null);
        if (off()) return void msg.replaceChildren('저장하지 않았습니다.');
        if (guids) f.guids = new Map(guids.flatMap((g, k) => (g ? [[ids[k]!, g]] : [])));
        else unnamed = true;
      }
    const run: Iterator<void, Written & Partial<StlWritten>> = ext === 'glb' ? glbOf(list.filter((f) => f.items.length), host.shift, tick) : stlOf(list, host.shift, tick);
    const out = await inTurns(run, tell, off);
    if (!out || !(await host.save(new Blob(out.parts, { type: ext === 'glb' ? 'model/gltf-binary' : 'model/stl' }), ext, cutting))) return void msg.replaceChildren('저장하지 않았습니다.');
    const open = out.open ?? [];
    msg.replaceChildren(h('span', {}, `저장했습니다: 요소 ${fmtCount(elements - out.lost)}개 · ${fmtBytes(out.bytes)}`));
    const add = (text: string): void => msg.append(h('br'), h('span', {}, text));
    if (out.lost) add(`좌표를 읽을 수 없는 형상이 있어 다 담지 못한 요소 ${fmtCount(out.lost)}개`);
    if (untold) add('속성을 불러오지 못해 담지 않았습니다.');
    if (unnamed) add('GlobalId를 읽지 못해 이름과 클래스만 적었습니다.');
    if (open.length) add(`닫히지 않은 요소 ${fmtCount(open.length)}개: 3D 인쇄 프로그램이 속을 채우지 못할 수 있습니다.`);
    if (bare.length) add(`닫히지 않아 잘린 자리를 막지 못한 요소 ${fmtCount(bare.length)}개`);
    const mine = [...new Set([...open, ...bare].filter((o) => !o.file).map((o) => o.id))];
    if (!mine.length) return;
    const go = h('button', { type: 'button', class: 'mini' }, '닫히지 않은 요소 고르기');
    go.addEventListener('click', () => {
      close();
      host.select(mine);
    });
    msg.append(' ', go);
  };
  save.addEventListener('click', () => {
    if (making) return;
    making = true;
    stop = false;
    no.textContent = '그만두기';
    write()
      .catch((e: unknown) => {
        const why = e instanceof GlbTooBig ? 'GLB 파일 하나에 적을 수 있는 크기(4 GB)를 넘습니다. 층이나 파일을 나눠 저장하거나 STL로 저장하세요.' : e instanceof RangeError ? OUT_OF_MEMORY : '';
        msg.replaceChildren(h('span', {}, '저장하지 못했습니다.'), ...(why ? [' ', h('span', {}, why)] : []));
      })
      .finally(() => {
        making = false;
        no.textContent = '닫기';
      });
  });
  count();
  foot.append(no, save);
  openDialog(dlg);
}
