/**
 * CSV(순수, DOM 없음): 줄들을 표 프로그램이 읽는 CSV로. STEP 뷰어 export.ts의 csvCell을 옮겨 왔다. 일람표 결과를 줄들로 바꾸는 것은 schedulecsv.ts(첫 화면이 받지 않게 122차에 나눔)다.
 * 엑셀이 한글을 깨뜨리지 않게 UTF-8 BOM을 붙이고, 파일 글이 수식으로 실행되지 않게 막는다.
 */
function num(v: number): string {
  return Number.isFinite(v) ? String(Number(v.toPrecision(12))) : '';
}

/** 표 프로그램이 수식으로 읽는 첫 글자 */
const FORMULA_START = /^[=+\-@\t\r]/;
/**
 * 수식이 될 수 없는 글: 수 여럿을 빈칸·쉼표·「 ~ 」로 이은 것. 수마다 단위나 층 글자(「°C」·「m/s」·「F」)가 붙을 수 있다.
 * 34차: 전에는 빈칸으로 나눈 수만 봐줘, 영하 온도의 범위(「-5 ~ 30 °C」)·음수 목록·지하층 이름(「-1F」) 앞에 '가 붙었다.
 * 괄호·등호·셀 이름·연산·다른 파일 가리키기가 든 글은 이 꼴이 아니라 그대로 막힌다
 */
const NUM = String.raw`[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?`;
const UNIT = String.raw`(?: ?(?:[°′″%]|°[CF]|\p{L}{1,8}[²³]?(?:[·/]\p{L}{1,8}[²³]?)*))?`;
const NUMBERS = new RegExp(`^${NUM}${UNIT}(?:(?: |, | ~ )${NUM}${UNIT})*(?: ~)?$`, 'u');

/**
 * CSV 칸 하나(쉼표·따옴표·줄바꿈이 있으면 따옴표로). 파일에서 온 글(요소 이름·속성 값)이 = + - @ 탭·CR로 시작하면
 * 엑셀 등이 수식으로 실행하지 않게 앞에 '를 붙인다(수로 된 글은 그대로 — NUMBERS). null·undefined는 빈 칸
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
