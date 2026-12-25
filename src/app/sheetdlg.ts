/**
 * 「층 평면 PDF로 저장」·「단면 PDF로 저장」의 창(75차): 용지 · 방향 · 축척과 넣을 것을 고른다. 누를 때 나눠 받는다. 종이에 놓고 적는 것은 sheet.ts.
 * 창을 열면 바로 도면을 만들기 시작한다. 다 만들면 고르는 대로 그 용지에 어느 축척으로 들어가는지 말하고, 고른 축척으로 들어가지 않으면 줄이지 않고 들어가는 축척과 용지를 알린다(그때는 저장하지 못한다)
 */
import type { ModelIndexData } from '../contracts';
import { data, dialogFrame, h, openDialog } from './dom';
import { layersText, sizesText, tightText, type Drawing, type DxfJob } from './dxf';
import { fmtCount } from './format';
import { inker } from './glyphink';
import { uiText } from './screen';
import { PAPERS, scaleList, scaleText, Sheet, type Laid, type SheetAsk } from './sheet';
import './sheetdlg.css';

/** 고른 것(화면을 닫을 때까지 앱이 기억한다) */
export interface SheetChoice extends SheetAsk {
  layered: boolean;
}
export interface SheetHost {
  /** 파일 이름 */
  name: string;
  job: DxfJob;
  index: Pick<ModelIndexData, 'lengthUnit' | 'map' | 'north'>;
  /** 지난번에 고른 것(처음이면 없다) */
  choice?: SheetChoice;
  /** 도면을 만든다(켜를 나눠 그릴지). 그릴 것이 없으면 null. 만드는 동안 stopped가 참이면 그만둔다 */
  draw: (layered: boolean, stopped: () => boolean) => Promise<Drawing | null>;
  /** 연 문서가 그대로인지 */
  alive: () => boolean;
  /** 저장하고, 사용자가 그만두면 false */
  save: (blob: Blob, at: string, choice: SheetChoice) => Promise<boolean>;
  /** 만들지 못한 까닭 */
  why: (e: unknown) => string;
}

/** 도면에서 북쪽을 가리키는 방향: 지도 변환이 있으면 지도의 북쪽, 없으면 적힌 진북. 세로로 자른 도면이거나 파일에 적혀 있지 않으면 없다 */
export function northOf({ map, north }: SheetHost['index'], { axis = 2, frame }: Drawing['cut']): [number, number] | undefined {
  if (axis !== 2 || (!map && north === undefined)) return undefined;
  const a = ((north ?? 0) * Math.PI) / 180;
  const [x, y] = map ? [map.rows[1][0], map.rows[1][1]] : [-Math.sin(a), Math.cos(a)];
  const at = frame ? [0, 1].map((i) => frame[i]![0]! * x + frame[i]![1]! * y) : [x, y];
  return Math.hypot(at[0]!, at[1]!) > 1e-9 ? (at as [number, number]) : undefined;
}
/** 도면의 이름: 종류와 층 · 자리 · 돌린 각 */
export const titleOf = ({ what, face = '', storey = '', at, turn }: DxfJob['title'], unit: string): string => [uiText(what), uiText(face), storey, at && `${at} ${unit}`, turn && `${turn}°`].filter(Boolean).join(' · ');
const today = (): string => {
  const d = new Date();
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((v) => String(v).padStart(2, '0')).join('-');
};
const nameOf = ({ paper }: Laid): string => `${paper.name} ${uiText(paper.w > paper.h ? '가로' : '세로')}`;

export function sheetDialog(host: SheetHost): void {
  const { lengthUnit } = host.index;
  const feet = Sheet.feet(lengthUnit.toMetre);
  let open = true;
  const { dlg, body, foot, close } = dialogFrame(host.job.symbols ? '층 평면 PDF로 저장' : '단면 PDF로 저장', 'sheet-dlg', () => (open = false));
  const pick = (label: string, options: readonly (readonly [string, string])[], value: string): HTMLSelectElement => {
    const el = h('select', { 'aria-label': label }, ...options.map(([v, name]) => h('option', { value: v }, name)));
    el.value = value;
    return el;
  };
  const row = (label: string, el: HTMLElement): HTMLElement => h('label', { class: 'field' }, h('span', {}, label), el);
  const tick = (label: string, on: boolean): [HTMLInputElement, HTMLElement] => {
    const el = h('input', { type: 'checkbox' });
    el.checked = on;
    return [el, h('label', { class: 'inline' }, el, h('span', {}, label))];
  };
  const was: SheetChoice = host.choice ?? { paper: feet ? 'Tabloid' : 'A3', way: '', scale: 0, sized: true, layered: false };
  const list = scaleList(feet);
  const paper = pick('용지', PAPERS.map(([n]) => [n, n] as const), was.paper);
  const way = pick('방향', [['', '도면이 더 크게 들어가는 쪽'], ['wide', '가로'], ['tall', '세로']], was.way);
  const scale = pick('축척', [['0', '용지에 맞춤'], ...list.map((n) => [String(n), scaleText(n, feet)] as const)], String(list.includes(was.scale) ? was.scale : 0));
  const [sized, sizedRow] = tick('치수 넣기', was.sized);
  const [layered, layeredRow] = tick('켜 나눠 그리기', was.layered);
  const told = h('div', { class: 'told', role: 'status' });
  body.append(
    row('용지', paper),
    row('방향', way),
    row('축척', scale),
    h('div', { class: 'checks' }, sizedRow, layeredRow),
    told,
    h('p', { class: 'hint' }, '글자의 높이와 선의 굵기는 어느 축척에서도 종이에서 같습니다. 인쇄할 때는 배율을 100%(실제 크기)로 고르세요. 표제란의 눈금 막대를 자로 재면 축척대로 나왔는지 알 수 있습니다.'),
  );
  const no = h('button', { type: 'button' }, '닫기');
  const save = h('button', { type: 'button', class: 'primary' }, '저장');
  no.addEventListener('click', close);
  foot.append(no, save);

  const say = (...rows: [cls: string, ...parts: (string | HTMLElement)[]][]): void =>
    told.replaceChildren(...rows.map(([cls, ...parts]) => h('p', { class: cls }, ...parts.flatMap((p, i) => [...(i ? [' '] : []), typeof p === 'string' ? h('span', {}, p) : p]))));
  const choice = (): SheetChoice => ({ paper: paper.value, way: way.value as SheetChoice['way'], scale: Number(scale.value), sized: sized.checked, layered: layered.checked });

  /** 만든 도면들(켜를 나눈 것과 나누지 않은 것). null이면 그릴 것이 없다 */
  const made = new Map<boolean, Sheet | null>();
  let turn = 0;
  let placed: Laid | null = null;
  const show = (sheet: Sheet | null): void => {
    const ask = choice();
    placed = sheet?.place(ask) ?? null;
    save.disabled = !placed;
    if (!sheet) return say(['form-error', '그릴 형상이 없습니다. 숨긴 요소와 단면의 자리를 확인해 주세요.']);
    if (!placed) {
      const { smaller, larger } = sheet.other(ask);
      if (!ask.scale) return say(['form-error', '이 용지에는 어느 축척으로도 들어가지 않습니다.'], ['note', ask.sized ? '더 큰 용지를 고르거나 치수를 빼세요.' : '더 큰 용지를 고르세요.']);
      return say(
        ['form-error', '고른 축척으로는 이 용지에 들어가지 않습니다.'],
        ...(smaller ? [['note', '이 용지에 들어가는 가장 큰 축척:', data(scaleText(smaller.scale, feet))] as [string, string, HTMLElement]] : []),
        larger ? ['note', '이 축척으로 들어가는 용지:', data(nameOf(larger))] : ['note', '이 축척으로는 가장 큰 용지에도 들어가지 않습니다.'],
      );
    }
    const { counts, size } = placed;
    const notes = [
      ...(counts.brief ? [`방 ${fmtCount(counts.brief)}개는 자리가 좁아 번호나 이름만 적었습니다.`] : []),
      ...(counts.tight ? [tightText(counts.tight)] : []),
      ...(counts.split === undefined ? [] : [layersText(counts)]),
      ...sizesText(counts, lengthUnit).map(([, text]) => text),
      ...(sheet.coded ? ['브라우저가 그리지 못한 글자는 유니코드 번호로 적었습니다.'] : []),
    ];
    say(['chosen', data(`${nameOf(placed)} · ${scaleText(placed.scale, feet)}`), '도면의 크기(종이 mm):', data(size.map((v) => Math.round(v)).join(' × '))], ...notes.map((t): [string, string] => ['note', t]));
  };
  const update = async (): Promise<void> => {
    const mine = ++turn;
    const key = layered.checked;
    if (!made.has(key)) {
      save.disabled = true;
      say(['note', '도면을 만드는 중입니다. 큰 모형은 시간이 걸립니다.']);
      const off = (): boolean => !open || mine !== turn || !host.alive();
      let d: Drawing | null;
      try {
        d = await host.draw(key, off);
      } catch (e) {
        return off() ? undefined : say(['form-error', host.why(e)]);
      }
      if (off()) return host.alive() ? undefined : close();
      made.set(key, d && new Sheet(d, { file: host.name, title: titleOf(host.job.title, lengthUnit.name), date: today(), unit: lengthUnit, north: northOf(host.index, d.cut) }, inker()));
    }
    show(made.get(key)!);
  };
  for (const el of [paper, way, scale, sized, layered]) el.addEventListener('change', () => void update());
  save.addEventListener('click', () => {
    const sheet = made.get(layered.checked);
    if (!sheet || !placed) return;
    save.disabled = true;
    const at = placed;
    Promise.resolve()
      .then(() => host.save(new Blob([sheet.pdf(at)], { type: 'application/pdf' }), `${nameOf(at)}, ${scaleText(at.scale, feet)}`, choice()))
      .then((ok) => (ok ? close() : (save.disabled = false)))
      .catch((e: unknown) => {
        save.disabled = false;
        say(['form-error', host.why(e)]);
      });
  });
  openDialog(dlg);
  void update();
}
