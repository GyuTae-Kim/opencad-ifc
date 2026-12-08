/**
 * 왼쪽·오른쪽 패널의 작은 목록들: 클래스(개수·보이기), 형식(인스턴스 수), 층(이 층만 보기·평면), 진단(모델 점검 결과).
 * 파일 글(클래스·형식·층 이름, 진단 세부)은 data()로 감싸 번역하지 않는다.
 */
import type { ExpressId, ModelIndexData, TypeCode } from '../contracts';
import { data, h, icon, setPressed } from './dom';
import { fmtCount, fmtLength } from './format';

export interface ClassListHost {
  classVisible(cls: TypeCode): boolean;
  setClassVisible(cls: TypeCode, on: boolean): void;
  selectClass(cls: TypeCode): void;
}

/** 클래스 목록(많은 것부터) */
export function classList(classes: ModelIndexData['classes'], host: ClassListHost): HTMLElement {
  const box = h('ul', { class: 'plist', role: 'list', 'aria-label': '클래스' });
  const sorted = [...classes].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  for (const c of sorted) {
    const id = `cls-${c.cls}`;
    const check = h('input', { type: 'checkbox', id, 'aria-label': '보이기' });
    check.checked = host.classVisible(c.cls);
    check.addEventListener('change', () => host.setClassVisible(c.cls, check.checked));
    const name = h('button', { type: 'button', class: 'plist-name', title: '이 클래스 고르기' }, data(c.name));
    name.addEventListener('click', () => host.selectClass(c.cls));
    box.append(h('li', { class: 'plist-row' }, check, name, h('span', { class: 'count' }, fmtCount(c.count))));
  }
  if (!sorted.length) box.append(h('li', { class: 'empty' }, '클래스가 없습니다'));
  return box;
}

export interface TypeListHost {
  selectIds(ids: ArrayLike<number>): void;
  hideIds(ids: ArrayLike<number>, hide: boolean): void;
  idsVisible(ids: ArrayLike<number>): boolean;
  className(cls: TypeCode): string;
}

/** 형식 목록(인스턴스 많은 것부터) */
export function typeList(types: ModelIndexData['types'], host: TypeListHost): HTMLElement {
  const box = h('ul', { class: 'plist', role: 'list', 'aria-label': '형식' });
  const sorted = [...types].sort((a, b) => b.instances.length - a.instances.length || a.name.localeCompare(b.name));
  for (const t of sorted) {
    const check = h('input', { type: 'checkbox', 'aria-label': '보이기' });
    check.checked = host.idsVisible(t.instances);
    check.addEventListener('change', () => host.hideIds(t.instances, !check.checked));
    const name = h('button', { type: 'button', class: 'plist-name', title: '인스턴스 고르기' }, data(t.name || `#${t.id}`), h('span', { class: 'sub', translate: 'no' }, host.className(t.cls)));
    name.addEventListener('click', () => host.selectIds(t.instances));
    box.append(h('li', { class: 'plist-row' }, check, name, h('span', { class: 'count' }, fmtCount(t.instances.length))));
  }
  if (!sorted.length) box.append(h('li', { class: 'empty' }, '형식이 없습니다'));
  return box;
}

export interface StoreyListHost {
  selectStorey(id: ExpressId): void;
  onlyStorey(id: ExpressId | null): void;
  planStorey(id: ExpressId | null): void;
  readonly storeyOnly: ExpressId | null;
  readonly planned: ExpressId | null;
}

/** 층 목록(높은 층부터) */
export function storeyList(index: ModelIndexData, host: StoreyListHost): HTMLElement {
  const box = h('ul', { class: 'plist storeys', role: 'list', 'aria-label': '층' });
  const sorted = [...index.storeys].sort((a, b) => b.elevation - a.elevation);
  const chips: [ExpressId, HTMLButtonElement, HTMLButtonElement][] = [];
  // 누른 뒤 모든 줄의 눌림을 host 상태에 맞춘다(목록을 다시 그리지 않아 초점이 남는다)
  const sync = (): void => {
    for (const [id, only, plan] of chips) {
      setPressed(only, host.storeyOnly === id);
      setPressed(plan, host.planned === id);
    }
  };
  for (const s of sorted) {
    const name = h('button', { type: 'button', class: 'plist-name', title: '이 층 고르기' }, data(s.name || `#${s.id}`), h('span', { class: 'sub', translate: 'no' }, fmtLength(s.elevation, index.lengthUnit)));
    name.addEventListener('click', () => host.selectStorey(s.id));
    const only = h('button', { type: 'button', class: 'chip' }, '이 층만 보기');
    setPressed(only, host.storeyOnly === s.id);
    only.addEventListener('click', () => {
      host.onlyStorey(host.storeyOnly === s.id ? null : s.id);
      sync();
    });
    const plan = h('button', { type: 'button', class: 'chip' }, '평면');
    plan.title = '층 바닥에서 1.2 m 위를 잘라 위에서 봅니다';
    setPressed(plan, host.planned === s.id);
    plan.addEventListener('click', () => {
      host.planStorey(host.planned === s.id ? null : s.id);
      sync();
    });
    chips.push([s.id, only, plan]);
    box.append(h('li', { class: 'plist-row' }, name, h('span', { class: 'acts' }, only, plan)));
  }
  if (!sorted.length) box.append(h('li', { class: 'empty' }, '층이 없습니다'));
  return box;
}

/**
 * 진단 코드 → 한국어 글. 모델 모듈(src/ifc/model)이 내는 코드와 맞춘다(모르는 코드는 코드 그대로 보인다).
 * 개수(count)는 글 옆 숫자 칸, 세부(detail)는 파일 글 칸으로 따로 보인다
 */
export const DIAGNOSTIC_TEXT: Record<string, string> = {
  schema: 'IFC 스키마',
  application: '작성 프로그램',
  lengthUnit: '길이 단위',
  units: '단위',
  noUnits: '단위 정의가 없어 미터로 봅니다',
  proxyRatio: '분류되지 않은 요소(IfcBuildingElementProxy) 비율',
  proxies: '분류되지 않은 요소(IfcBuildingElementProxy)',
  noStorey: '층에 배정되지 않은 요소',
  unassigned: '층에 배정되지 않은 요소',
  missingQto: '수량(Qto)이 없는 요소',
  farOrigin: '원점에서 멀리 있는 모델(좌표를 옮겨 그립니다)',
  originDistance: '원점까지 거리',
  truncated: '파일이 끝까지 오지 않았습니다(잘린 파일)',
  duplicateGuid: 'GUID가 겹치는 요소',
  invalidGuid: 'GUID 꼴이 틀린 요소',
  unknownEntity: '스키마에 없는 엔터티',
  parseError: '읽지 못한 줄',
  noGeometry: '형상이 없는 요소',
  noSpatial: '공간 구조(대지·건물·층)가 없습니다',
  noProject: 'IfcProject가 없습니다',
  noStoreys: '층(IfcBuildingStorey)이 없습니다',
  largeFile: '큰 파일입니다(메모리가 모자랄 수 있습니다)',
  geometryFailed: '형상을 만들지 못한 요소',
  geometryPartial: '형상 일부만 만든 요소',
  geometryWarning: '형상 경고',
};

export const LEVEL_TEXT = { info: '정보', warn: '경고', error: '오류' } as const;

export type Diagnostic = ModelIndexData['diagnostics'][number];

export interface DiagnosticsHost {
  /** 진단 줄에 딸린 요소 고르기(형상 실패 등 — 앱이 아는 것만) */
  selectFor?(code: string): void;
  canSelect?(code: string): boolean;
}

/** 진단 목록(오류 → 경고 → 정보 차례) */
export function diagnosticsView(list: readonly Diagnostic[], host: DiagnosticsHost = {}): HTMLElement {
  const order = { error: 0, warn: 1, info: 2 } as const;
  const sorted = [...list].sort((a, b) => order[a.level] - order[b.level]);
  const box = h('ul', { class: 'diag', role: 'list', 'aria-label': '진단' });
  for (const d of sorted) {
    const known = DIAGNOSTIC_TEXT[d.code];
    const ic = h('span', { class: `diag-level ${d.level}`, title: LEVEL_TEXT[d.level], 'aria-label': LEVEL_TEXT[d.level] });
    ic.append(icon(d.level === 'info' ? 'info' : d.level === 'warn' ? 'warn' : 'error', 16));
    const text = known ? h('span', { class: 'diag-text' }, known) : h('span', { class: 'diag-text' }, data(d.code));
    const row = h('li', { class: `diag-row ${d.level}` }, ic, text);
    if (d.count !== undefined) row.append(h('span', { class: 'count' }, fmtCount(d.count)));
    if (d.detail) row.append(h('span', { class: 'diag-detail' }, data(d.detail)));
    if (host.canSelect?.(d.code)) {
      const b = h('button', { type: 'button', class: 'chip' }, '고르기');
      b.addEventListener('click', () => host.selectFor?.(d.code));
      row.append(b);
    }
    box.append(row);
  }
  if (!sorted.length) box.append(h('li', { class: 'empty' }, '찾은 문제가 없습니다'));
  return box;
}
