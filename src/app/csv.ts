/**
 * CSV(순수, DOM 없음): 일람표 결과(ScheduleResult)를 표 프로그램이 읽는 CSV로. STEP 뷰어 export.ts의 csvCell을 옮겨 왔다.
 * 엑셀이 한글을 깨뜨리지 않게 UTF-8 BOM을 붙이고, 파일 글이 수식으로 실행되지 않게 막는다.
 */
import type { ScheduleResult } from '../contracts';

function num(v: number): string {
  return Number.isFinite(v) ? String(Number(v.toPrecision(12))) : '';
}

/** 표 프로그램이 수식으로 읽는 첫 글자 */
const FORMULA_START = /^[=+\-@\t\r]/;
/** 수(또는 빈칸으로 나눈 수들) — 수식이 될 수 없다 */
const NUMBERS = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?(?: [-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)*$/;

/**
 * CSV 칸 하나(쉼표·따옴표·줄바꿈이 있으면 따옴표로). 파일에서 온 글(요소 이름·속성 값)이 = + - @ 탭·CR로 시작하면
 * 엑셀 등이 수식으로 실행하지 않게 앞에 '를 붙인다(수 글은 그대로). null·undefined는 빈 칸
 */
export function csvCell(v: string | number | null | undefined): string {
  if (v === null || v === undefined) return '';
  let s = typeof v === 'number' ? num(v) : v;
  if (typeof v === 'string' && FORMULA_START.test(s) && !NUMBERS.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** 줄들 → CSV(줄바꿈 CRLF). BOM은 붙이지 않는다(csvBlob이 붙인다) */
export function toCsv(rows: readonly (readonly (string | number | null | undefined)[])[]): string {
  return rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

/**
 * 일람표 머리 가운데 워커가 쓴 화면 낱말(사전 열쇠 — ifc/model paths.ts pathHeader의 클래스·층·형식·재질·재질 두께, schedule.ts COUNT_HEADER).
 * 속성 이름(Name 등 IFC 이름)·「세트.속성」 머리는 파일 글이라 이 낱말과 겹치지 않는다(속성 경로 머리에는 늘 점이 든다)
 */
const HEADER_WORDS = new Set(['클래스', '층', '형식', '재질', '재질 두께', '개수']);

/** 머리 칸 → 화면 낱말과 단위 꼬리(「재질 두께 (mm)」 → 「재질 두께」 · 「 (mm)」). 파일 글 머리면 null */
export function headerWord(cell: string): { word: string; unit: string } | null {
  const m = /^(.*?)( \([^()]*\))?$/.exec(cell)!;
  return HEADER_WORDS.has(m[1]!) ? { word: m[1]!, unit: m[2] ?? '' } : null;
}

/**
 * 일람표 결과 → CSV 글(머리 줄, 본문, 합계가 있으면 끝에 「합계」 줄). text: 화면 글(머리의 화면 낱말·「합계」)을 화면 언어로(앱·변환 쪽은 uiText).
 * 15차: 전에는 「합계」만 옮겨 영어 화면의 CSV 머리가 「층,클래스,…,개수」였다(속성 이름·파일 값은 그대로)
 */
export function scheduleCsv(r: ScheduleResult, text: (ko: string) => string = (ko) => ko): string {
  const header = r.header.map((c) => {
    const w = headerWord(c);
    return w ? text(w.word) + w.unit : c;
  });
  const rows: (string | number | null)[][] = [header, ...r.rows];
  if (r.totals.some((t) => t !== null)) {
    const t: (string | number | null)[] = r.totals.map((x) => x);
    if (t[0] === null || t[0] === undefined) t[0] = text('합계');
    rows.push(t);
  }
  return toCsv(rows);
}

/** UTF-8 BOM을 붙인 CSV 파일 */
export function csvBlob(text: string): Blob {
  return new Blob(['﻿', text], { type: 'text/csv;charset=utf-8' });
}

/** 파일 이름 조각에서 파일 시스템이 싫어하는 글자를 _로 */
const fileSafe = (s: string): string => s.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').trim();

/**
 * 내려받을 파일 이름(문서 이름 줄기 + 꼬리, 파일 시스템이 싫어하는 글자는 _). 17차: 꼬리에 파일 글(층 평면 DXF의 층 이름 — 「1/F」 등)이 들어
 * 꼬리도 같은 규칙으로 다듬는다
 */
export function exportName(docName: string, tail: string, ext: string): string {
  const stem = fileSafe(docName.replace(/\.(ifczip|ifc|zip)$/i, '')) || 'model';
  const t = fileSafe(tail);
  return `${stem}${t ? `-${t}` : ''}.${ext}`;
}
