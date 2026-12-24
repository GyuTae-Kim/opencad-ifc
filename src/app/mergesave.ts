/**
 * 겹친 파일과 합쳐 IFC로 저장(58차): 담을 파일을 고르고, 파일마다 무엇이 바뀌는지와 합칠 수 없는 까닭을 저장하기 전에 보인다. 누를 때 나눠 받는다.
 * 고른 짝은 이 브라우저에 간직했다가 같은 파일들이나 그 새 판을 다시 겹칠 때 다시 쓴다(64차 — mergememo.ts).
 * 합치기는 파일마다의 워커가 한다(src/ifc/write/merge.ts). 앞에 담은 파일에 따라 번호와 겹치는 GlobalId가 달라지므로 겹친 차례대로 하나씩 살핀다
 */
import type { ExpressId, MergeBase, MergedFile, MergeField, MergeKin, MergeLoose, MergeNote, MergePart, MergePlace, MergeRank, MergeSeat, MergeStep, MergeStop } from '../contracts';
import { saveErrorText } from './client';
import { data, dialogFrame, h, openDialog } from './dom';
import { fmtBytes, fmtCount } from './format';
import { type MergeMemo, MemoPanel } from './mergememo';
import { fileOf, type MergePicks, PlacePicks } from './mergepick';
import './mergesave.css';

type Ask = (step: MergeStep) => Promise<unknown>;
/** 겹친 파일 하나 */
export interface MergeFile {
  name: string;
  elements: number;
  seat: MergeSeat;
  /** 맞춘 자리(옮기지 않았으면 빈 글) */
  moved: string;
  /** 첫 모형에서 멀리 떨어져 있다 */
  far: boolean;
  /** 이 겹친 파일의 이름표(파일을 빼고 다시 겹치면 새것이다)와, 사람이 고른 층과 건물·대지의 짝(61·63차 — 창을 닫아도 남는다) */
  key: string;
  picks: MergePicks;
  ask: Ask;
}
export interface MergeHost {
  /** 처음 연 파일 */
  name: string;
  elements: number;
  ask: Ask;
  /** 처음 연 파일에 지도 좌표가 있는지 */
  mapped: boolean;
  /** 처음 연 파일의 길이 단위 */
  unit: { name: string; toMetre: number };
  files: readonly MergeFile[];
  /** 간직한 짝을 다시 쓰는 데 창 밖에 남겨 둘 것(64차) */
  memo: MergeMemo;
  zip: boolean;
  /** 연 문서가 그대로인지 */
  alive: () => boolean;
  /** 저장하고, 사용자가 그만두면 false */
  save: (blob: Blob) => Promise<boolean>;
  /** 합친 파일을 연다 */
  open: (blob: Blob) => void;
}

function stopText({ code, n = 0, detail = '' }: MergeStop): string {
  switch (code) {
    case 'broken':
      return '읽지 못한 문장이 있어 무엇이 빠지는지 알 수 없습니다.';
    case 'twice':
      return `한 번호(${detail})를 두 번 적은 파일입니다.`;
    case 'project':
      return n ? `프로젝트(IfcProject)가 ${fmtCount(n)}개입니다. 하나여야 합니다.` : '프로젝트(IfcProject)가 없습니다.';
    case 'projectUse':
      return `프로젝트를 가리키는 자리를 옮길 수 없습니다(${detail}).`;
    case 'schema':
      return `스키마가 다릅니다(${detail}).`;
    case 'length':
      return `길이의 단위가 다릅니다(${detail}).`;
    case 'metre':
      return '길이의 단위가 미터로 얼마인지 파일에 다 적혀 있지 않아 바꿔 적을 수 없습니다.';
    case 'draft':
      return '정식 판이 아닌 스키마라 어느 수가 길이인지 알 수 없습니다.';
    case 'unclear':
      return `길이로 바꿔 적어야 하는지 가릴 수 없는 곳이 있습니다(${detail}).`;
    case 'unit':
      return `형상이나 값에 쓴 단위가 다릅니다(${detail}).`;
    case 'wcs':
      return '형상 문맥마다 좌표계가 달라 한 번에 옮길 수 없습니다.';
    case 'placement':
      return '옮긴 자리를 적을 수 없는 배치가 있습니다(선형 배치, 격자가 없는 격자 배치, 서로를 부모로 삼은 배치).';
    case 'load':
      return '돌린 자리를 적을 수 없는 구조 해석이 있습니다.';
    case 'ids':
      return '번호가 너무 커져 더 담을 수 없습니다.';
  }
}
/** 건물·대지를 묶는 말(63차) */
function hallText({ code, n, of = 0, detail = '' }: MergeNote): string {
  const k = fmtCount(n);
  switch (code) {
    case 'group':
      return n || of ? `앞 파일의 것에 묶는 건물·대지 ${k}개 · 따로 두는 건물·대지 ${fmtCount(of)}개` : '건물과 대지가 없어 묶을 것이 없습니다.';
    case 'groupPick':
      return `그 가운데 직접 짝지은 건물·대지 ${k}개`;
    case 'groupLevel':
      return `놓인 자리가 다르거나 알 수 없는 것에 묶는 건물·대지 ${k}개(${detail}). 요소는 제자리에 있습니다.`;
    case 'groupHouse':
      return `대지 이름이 다른데 묶는 건물 ${k}개(${detail}). 같은 건물인지 확인하세요.`;
    case 'groupBare':
      return `앞 파일의 건물이 대지 밑에 없어, 묶으면 어느 대지에도 들지 않는 건물 ${k}개(${detail})`;
    case 'groupSet':
      return `묶는 건물·대지에 이름이 같고 내용이 다른 것이 있어 빼는 속성·수량 세트와 재질 ${k}개(${detail})`;
    case 'groupText':
      return `앞 파일의 것과 달라 빼는 속성이 있는 건물·대지 ${k}개(${detail})`;
    case 'groupSeat':
      return `건물·대지의 배치가 달라도 요소가 제자리에 있도록 다시 적는 배치 ${k}개`;
    case 'groupEmpty':
      return `건물이 모두 묶여 건물이 남지 않는 대지 ${k}개(${detail})`;
    case 'apartNew':
      return `앞 파일에 이름이 같은 것이 없어 따로 두는 건물·대지 ${k}개(${detail})`;
    case 'apartLevel':
      return `이름은 같지만 놓인 자리가 달라 따로 두는 건물·대지 ${k}개(${detail})`;
    case 'apartSaid':
      return `자리는 같지만 적힌 기준 높이나 위도·경도가 달라 따로 두는 건물·대지 ${k}개(${detail})`;
    case 'apartTwice':
      return `이름과 자리가 같은 것이 여럿이라 짝을 정할 수 없어 따로 두는 건물·대지 ${k}개(${detail})`;
    case 'apartBlank':
      return `이름이 없어 따로 두는 건물·대지 ${k}개(${detail})`;
    case 'apartHigh':
      return `놓인 자리를 알 수 없어 따로 두는 건물·대지 ${k}개(${detail})`;
    case 'apartHouse':
      return `대지가 달라 따로 두는 건물 ${k}개(${detail})`;
    case 'apartShape':
      return `형상이 있어 따로 두는 건물·대지 ${k}개(${detail})`;
    case 'apartLink':
      return `옮길 수 없는 관계가 있어 따로 두는 건물·대지 ${k}개(${detail})`;
    case 'apartPick':
      return `이름과 자리가 같지만 묶지 않기로 고른 건물·대지 ${k}개(${detail})`;
    default:
      // apartPart
      return `건물 안의 건물이나 대지 안의 대지이거나, 프로젝트에 이어지지 않았거나, 종류(CompositionType)가 달라 따로 두는 건물·대지 ${k}개(${detail})`;
  }
}
/** 이름이 같은 재질·분류·도면층에서 다른 칸(65차) */
const FIELD: Record<MergeField, string> = {
  name: '이름의 빈칸이나 대소문자',
  type: 'IFC 클래스',
  text: '설명',
  category: '구분(Category)',
  props: '속성',
  look: '색',
  class: '분류나 참조',
  links: '다른 재질과의 관계나 승인',
  count: '켜나 구성의 수',
  order: '켜나 구성의 차례',
  stuff: '켜나 구성의 재질',
  thick: '켜의 두께',
  vent: '켜의 통기',
  profile: '프로파일',
  share: '구성의 비율',
  said: '켜나 구성의 이름·설명·구분·우선순위',
  source: '출처',
  edition: '판이나 날짜',
  parent: '분류 체계나 상위 항목',
  code: '분류 코드',
  title: '분류 이름',
  ident: '식별자(Identifier)',
  shown: '켜짐·얼림·잠금',
  style: '스타일',
  else: '그 밖의 값',
};
const APART: Record<MergeKin, (k: string) => string> = {
  material: (k) => `이름은 같지만 내용이 달라 따로 두는 재질 ${k}개`,
  build: (k) => `이름은 같지만 내용이 달라 따로 두는 재질의 켜·구성 ${k}개`,
  class: (k) => `이름은 같지만 내용이 달라 따로 두는 분류 ${k}개`,
  sheet: (k) => `이름은 같지만 내용이 달라 따로 두는 도면층 ${k}개`,
};
/** 무엇이 달라 따로 두는지: 이름마다 다른 칸들 */
function apartLine({ n, of = 0, kin, unlike = [] }: MergeNote): HTMLElement {
  // 늘 FIELD에 적은 차례로
  const words = (fields: readonly MergeField[]): HTMLElement[] => (Object.keys(FIELD) as MergeField[]).filter((f) => fields.includes(f)).flatMap((f, i) => [...(i ? [h('span', {}, ', ')] : []), h('span', {}, FIELD[f])]);
  return h('p', { class: 'note' }, h('span', {}, APART[kin!](fmtCount(n))), ...unlike.flatMap(([name, fields]) => [' · ', data(name), ' — ', ...words(fields)]), of > unlike.length ? ' …' : '');
}
function noteText({ code, n, of = 0, detail = '', per = [] }: MergeNote, mapped: boolean): string {
  const k = fmtCount(n);
  switch (code) {
    case 'one':
      return n ? `앞 파일의 것과 하나로 하는 재질 ${fmtCount(per[0]!)}개 · 재질의 켜·구성 ${fmtCount(per[1]!)}개 · 분류 ${fmtCount(per[2]!)}개 · 도면층 ${fmtCount(per[3]!)}개` : '앞 파일과 이름과 내용이 모두 같은 재질·분류·도면층이 없습니다.';
    case 'oneApart':
      // apartLine이 이름마다 적는다
      return '';
    case 'oneBlank':
      return `이름이 없어 따로 두는 재질·분류·도면층 ${k}개`;
    case 'oneHeld':
      return `옮길 수 없는 참조가 있어 따로 두는 재질의 켜·구성과 분류 ${k}개(${detail})`;
    case 'guid':
      return of ? `앞 파일과 겹쳐 새로 짓는 GlobalId ${k}개(대지·건물·층·실 ${fmtCount(of)}개)` : `앞 파일과 겹쳐 새로 짓는 GlobalId ${k}개`;
    case 'same':
      return `요소 ${k}개의 GlobalId가 모두 앞 파일에 있습니다. 같은 파일을 두 번 담는지 확인하세요.`;
    case 'moved':
      return `지금 자리로 옮겨 적는 배치 ${k}개`;
    case 'storey':
      return `건물 없이 붙어 있고 층 높이를 요소가 싣고 있어, 다시 열면 층 목록의 높이가 달라지는 층 ${k}개(${detail})`;
    case 'liftHall':
      return `배치가 없어 옮긴 자리를 새로 적는 건물 ${k}개(${detail})`;
    case 'liftRise':
      return `건물 없이 붙어 있어 옮긴 만큼 Elevation을 다시 적는 층 ${k}개(${detail})`;
    case 'length':
      return `처음 연 파일의 길이 단위로 바꿔 적는 수 ${k}개(${detail})`;
    case 'silent':
      return `단위를 적지 않아 SI 단위로 보고 그대로 두는 값 ${k}개`;
    case 'unit':
      return `처음 연 파일과 단위가 달라 제 단위를 따로 적는 속성·수량 ${k}개`;
    case 'context':
      return `처음 연 파일에 없어 더하는 형상 문맥 ${k}개`;
    case 'map':
      return mapped ? '지도 좌표를 뺍니다. 합친 파일은 처음 연 파일의 지도 좌표를 씁니다.' : '지도 좌표를 뺍니다. 처음 연 파일에 지도 좌표가 없어 합친 파일에도 없습니다.';
    case 'project':
      return `프로젝트에만 붙어 있어 빼는 속성·분류 ${k}개`;
    case 'missing':
      return `없는 엔터티를 가리키는 참조 ${k}개(그대로 둡니다)`;
    case 'plain':
      return `길이 형이 아니라 바꾸지 않는 속성의 수와 글 치수 ${k}개(치수라면 단위는 그대로 ${detail})`;
    case 'head':
      return `파일 머리의 작성자·조직·프로그램은 남지 않습니다(${detail}).`;
    case 'group':
      return n || of ? `앞 파일의 층에 묶는 층 ${k}개 · 따로 두는 층 ${fmtCount(of)}개` : '층이 없어 묶을 것이 없습니다.';
    case 'groupPick':
      return `그 가운데 직접 짝지은 층 ${k}개`;
    case 'groupLevel':
      return `바닥 높이가 다르거나 알 수 없는 층에 묶는 층 ${k}개(${detail}). 층 평면이 자르는 높이와 「관통 자리」의 층 바닥에서 높이는 남는 층의 바닥에서 잽니다.`;
    case 'groupBare':
      return `앞 파일의 층이 건물 밑에 없어, 묶으면 요소가 어느 건물에도 들지 않는 층 ${k}개(${detail})`;
    case 'groupRise':
      return `건물이 묶여, 남는 건물에서 잰 높이로 Elevation을 다시 적는 층 ${k}개(${detail})`;
    case 'groupShift':
      return `묶은 뒤 층 목록의 높이가 달라지는 남은 층 ${k}개(${detail})`;
    case 'apartNew':
      return `앞 파일에 이름이 같은 층이 없어 따로 두는 층 ${k}개(${detail})`;
    case 'apartLevel':
      return `이름은 같지만 높이가 달라 따로 두는 층 ${k}개(${detail})`;
    case 'apartSaid':
      return `바닥 높이는 같지만 적힌 높이(Elevation)가 달라 따로 두는 층 ${k}개(${detail})`;
    case 'apartTwice':
      return `이름과 높이가 같은 층이 여럿이라 짝을 정할 수 없어 따로 두는 층 ${k}개(${detail})`;
    case 'apartBlank':
      return `이름이 없어 따로 두는 층 ${k}개`;
    case 'apartHigh':
      return `높이를 알 수 없어 따로 두는 층 ${k}개(${detail})`;
    case 'apartPart':
      return `층 안의 층이거나, 프로젝트에 이어지지 않았거나, 종류(CompositionType)가 달라 따로 두는 층 ${k}개(${detail})`;
    case 'apartHouse':
      return `건물이 달라 따로 두는 층 ${k}개(${detail})`;
    case 'apartShape':
      return `층에 형상이 있어 따로 두는 층 ${k}개(${detail})`;
    case 'apartLink':
      return `옮길 수 없는 관계가 있어 따로 두는 층 ${k}개(${detail})`;
    case 'apartPick':
      // 저절로 묶이는 층은 목록에 없어 묶지 않기로 고를 수 없다
      return '';
    case 'groupHouse':
      return `건물 이름이 다른데 묶는 층 ${k}개(${detail}). 같은 건물인지 확인하세요.`;
    case 'groupSet':
      return `묶는 층에 이름이 같고 내용이 다른 것이 있어 빼는 속성·수량 세트와 재질 ${k}개(${detail})`;
    case 'groupText':
      return `설명·긴 이름·ObjectType·Elevation·CompositionType이 앞 파일의 층과 달라 그것을 빼는 층 ${k}개(${detail})`;
    case 'groupSeat':
      return `층의 배치가 달라도 요소가 제자리에 있도록 다시 적는 배치 ${k}개`;
    case 'groupEmpty':
      return detail ? `층이 모두 묶여 층이 남지 않는 건물 ${k}개(${detail})` : `층이 모두 묶여 층이 남지 않는 건물 ${k}개`;
  }
}

export function mergeDialog(host: MergeHost): void {
  let [off, making, begun, turn] = [false, false, false, 0];
  const { dlg, body, foot, close } = dialogFrame('겹친 파일과 합쳐 IFC로 저장', 'merge-dlg', () => (off = true));
  const [group, halls, same] = [h('input', { type: 'checkbox' }), h('input', { type: 'checkbox' }), h('input', { type: 'checkbox' })];
  same.checked = !!host.memo.same;
  const join = (): MergeRank[] => [...(halls.checked ? (['site', 'building'] as const) : []), ...(group.checked ? (['storey'] as const) : [])];
  const onlyFor = (on: readonly MergeRank[]): void => void ([group.checked, halls.checked] = [on.includes('storey'), on.some((r) => r !== 'storey')]);
  const memo = new MemoPanel(host.memo, [{ key: '', name: host.name, picks: new Map(), ask: host.ask }, ...host.files], { unit: host.unit, alive: host.alive, join, turn: onlyFor, look: () => void look() });
  const names = new Map([['', host.name], ...host.files.map((f): [string, string] => [f.key, f.name])]);
  const rows = host.files.map((f) => {
    const c = h('input', { type: 'checkbox' });
    c.checked = !f.far;
    // 겹친 파일에서 뺀 파일의 층은 다시 돌아오지 않는다
    const dead = [...f.picks].filter(([, p]) => p.to && !names.has(fileOf(p.to)));
    for (const [id] of dead) {
      f.picks.delete(id);
      // 그 파일을 다시 겹치면 간직한 짝을 다시 쓴다
      host.memo.mine?.get(f.key)?.delete(id);
    }
    const changed = (id: ExpressId): void => {
      memo.touched(f.key, id);
      void look();
    };
    return { f, c, about: h('div', {}), dead: dead.length, boxes: [true, false].map((hall) => new PlacePicks(hall, f.picks, names, host.unit, changed, (id) => memo.has(f.key, id))) };
  });
  const count = (n: number): HTMLElement => h('span', { class: 'count' }, `요소 ${fmtCount(n)}개`);
  const line = (text: string, cls = 'note'): HTMLElement => h('p', { class: cls }, text);
  const own = h('div', {});
  const [idle, idleHalls] = [h('p', { class: 'note', hidden: true }), h('p', { class: 'note', hidden: true })];
  const msg = h('p', { class: 'note', role: 'status' });
  const always = h('input', { type: 'checkbox', disabled: true });
  always.checked = true;
  body.append(
    line('처음 연 파일의 끝에 겹친 파일의 엔터티를 더해 IFC 파일 하나로 저장합니다. 숨긴 요소도 모두 담고, 고친 내용도 담습니다.', 'hint'),
    line('프로젝트·단위·진북·지도 좌표는 처음 연 파일의 것을 씁니다. 층과 건물·대지는 묶지 않으면 파일마다 따로 둡니다.', 'hint'),
    h('label', { class: 'inline' }, group, h('span', {}, '이름과 높이가 같은 층 묶기')),
    h('label', { class: 'inline' }, halls, h('span', {}, '이름과 자리가 같은 건물·대지 묶기')),
    line('켜면 그런 것은 앞 파일의 것 하나만 남고, 요소는 제자리에 있습니다. 묶인 것의 이름·GlobalId·이력은 남지 않습니다.', 'hint'),
    line('이름이나 높이·자리가 다른 것도 켠 뒤 파일마다 「직접 짝짓기」에서 골라 묶을 수 있습니다.', 'hint'),
    h('label', { class: 'inline' }, same, h('span', {}, '이름과 내용이 모두 같은 재질·분류·도면층은 하나로')),
    line('속성·켜·색·출처와 판이 하나라도 다르면 따로 두고, 무엇이 다른지 파일마다 적습니다.', 'hint'),
    memo.top,
    idle,
    idleHalls,
    h(
      'ul',
      { class: 'merge-list', role: 'list' },
      h('li', {}, h('label', { class: 'inline' }, always, data(host.name), count(host.elements)), line('처음 연 파일'), own, memo.rows[0]!),
      ...rows.map(({ f, c, about, dead, boxes }, i) =>
        h('li', {}, h('label', { class: 'inline' }, c, data(f.name), count(f.elements)), ...(f.moved ? [line(f.moved)] : []), about, ...(dead ? [line(`짝지은 것이 든 파일을 겹친 파일에서 빼서 지운 짝 ${fmtCount(dead)}개`)] : []), memo.rows[i + 1]!, ...boxes.map((b) => b.el)),
      ),
    ),
    memo.shelf,
    msg,
  );
  const no = h('button', { type: 'button' }, '닫기');
  const save = h('button', { type: 'button', class: 'primary', disabled: true }, '저장');
  foot.append(no, save);

  type Seen = Map<string, { loose: readonly MergeLoose[]; places: readonly MergePlace[] }>;
  /** 차례대로 살피거나(write가 없으면) 조각을 받는다. 그사이 고르기가 바뀌었으면 null */
  const walk = async (write: boolean, live: () => boolean): Promise<{ base: MergeBase; blobs: Blob[]; seen: Seen } | null> => {
    const seen: Seen = new Map();
    let base = (await host.ask({ do: 'base', join: join(), same: same.checked })) as MergeBase;
    if (!live()) return null;
    own.replaceChildren(...base.stops.map((s) => line(stopText(s), 'note bad')));
    if (base.stops.length) {
      for (const r of rows) {
        r.c.disabled = true;
        r.about.replaceChildren();
        for (const b of r.boxes) b.show([], []);
      }
      return { base, blobs: [], seen };
    }
    const blobs: Blob[] = [];
    for (const [i, r] of rows.entries()) {
      const take = r.c.checked;
      if (write && !take) continue;
      if (write) msg.textContent = `합치는 중… ${i + 1}/${rows.length}`;
      else r.about.replaceChildren(line('살펴보는 중…'));
      const picks = [...r.f.picks].map(([id, p]): [ExpressId, string] => [id, p.to]);
      const part = (await r.f.ask({ do: 'part', base, seat: r.f.seat, write, ...(join().length ? { file: r.f.key, picks } : {}) })) as MergePart;
      if (!live()) return null;
      const stopped = part.stops.length > 0;
      for (const b of r.boxes) b.show(part.loose ?? [], base.places ?? []);
      seen.set(r.f.key, { loose: part.loose ?? [], places: base.places ?? [] });
      // 만드는 동안에는 모두 잠가 둔 채다
      if (!write) r.c.disabled = stopped;
      if (stopped) {
        r.c.checked = false;
        r.about.replaceChildren(line('합칠 수 없는 파일입니다.', 'note bad'), ...part.stops.map((s) => line(stopText(s), 'note bad')));
        continue;
      }
      r.about.replaceChildren(...(part.notes.length ? part.notes.map((n) => (n.code === 'oneApart' ? apartLine(n) : line(n.on ? hallText(n) : noteText(n, host.mapped)))) : [line('번호만 옮겨 그대로 담습니다.')]));
      if (!take) continue;
      base = part.base;
      if (part.blob) blobs.push(part.blob);
    }
    return { base, blobs, seen };
  };
  /** 간직한 짝을 읽는 동안과 만드는 동안에는 묶기를 잠근다 */
  const wait = (on: boolean): void => void (group.disabled = halls.disabled = same.disabled = on);
  const failed = (e: unknown): void => msg.replaceChildren(h('span', {}, saveErrorText(e)));
  const look = async (): Promise<void> => {
    const mine = ++turn;
    const live = (): boolean => mine === turn && !off;
    save.disabled = true;
    msg.replaceChildren();
    if (!begun) {
      await memo.ready();
      if (!live()) return;
      begun = true;
      wait(false);
    }
    memo.restore();
    const picked = (hall: boolean): number => rows.reduce((n, { f }) => n + [...f.picks.values()].filter((p) => p.to && !!p.hall === hall).length, 0);
    idle.hidden = group.checked || !picked(false);
    idle.textContent = `고른 층의 짝 ${fmtCount(picked(false))}개는 「이름과 높이가 같은 층 묶기」를 켜야 묶습니다.`;
    idleHalls.hidden = halls.checked || !picked(true);
    idleHalls.textContent = `고른 건물·대지의 짝 ${fmtCount(picked(true))}개는 「이름과 자리가 같은 건물·대지 묶기」를 켜야 묶습니다.`;
    try {
      let r = await walk(false, live);
      // 간직한 짝 가운데 이제 맞지 않는 것을 거두었으면 그것 없이 다시 살핀다
      while (r && memo.check(r.seen)) r = await walk(false, live);
      if (!r) return;
      save.disabled = r.base.stops.length > 0 || !rows.some(({ c }) => c.checked);
      if (save.disabled) msg.textContent = '합쳐 저장할 파일이 없습니다.';
    } catch (e) {
      if (live()) failed(e);
    }
  };
  const write = async (): Promise<void> => {
    const live = (): boolean => !off && host.alive();
    msg.textContent = '합치는 중…';
    const r = await walk(true, live);
    if (!r?.blobs.length || !live()) return void (msg.textContent = '저장하지 않았습니다.');
    msg.textContent = '합친 파일을 다시 읽어 확인하는 중…';
    const { blob, added, problems } = (await host.ask({ do: 'file', base: r.base, blobs: r.blobs, zip: host.zip })) as MergedFile;
    if (!live() || !(await host.save(blob))) return void (msg.textContent = '저장하지 않았습니다.');
    void memo.keep(true);
    msg.replaceChildren(h('span', {}, `저장했습니다: 더한 엔터티 ${fmtCount(added)}개 · ${fmtBytes(blob.size)}`));
    for (const p of problems) msg.append(h('br'), h('span', {}, p.message));
    const go = h('button', { type: 'button', class: 'mini' }, '합친 파일 열기');
    go.addEventListener('click', () => {
      close();
      host.open(blob);
    });
    msg.append(' ', go);
  };

  for (const { c } of rows) c.addEventListener('change', () => void look());
  for (const c of [group, halls])
    c.addEventListener('change', () => {
      memo.switched();
      void look();
    });
  same.addEventListener('change', () => {
    host.memo.same = same.checked;
    void look();
  });
  // 만드는 동안에는 창을 두고 만들기만 그만둔다
  no.addEventListener('click', () => (making ? (off = true) : close()));
  save.addEventListener('click', () => {
    if (making) return;
    making = true;
    const was = rows.map(({ c }) => c.disabled);
    for (const { c, boxes } of rows) {
      c.disabled = true;
      for (const b of boxes) b.lock(true);
    }
    wait(true);
    memo.lock(true);
    no.textContent = '그만두기';
    write()
      .catch(failed)
      .finally(() => {
        making = off = false;
        no.textContent = '닫기';
        rows.forEach(({ c, boxes }, i) => {
          c.disabled = was[i]!;
          for (const b of boxes) b.lock(false);
        });
        wait(false);
        memo.lock(false);
      });
  });
  wait(true);
  void look();
  openDialog(dlg);
}
