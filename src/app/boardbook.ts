/**
 * 표를 엑셀 파일(.xlsx)로(108차, 순수 — DOM 없음): CSV로 적는 줄들을 그대로 시트에 놓는다. 저장할 때 나눠 받는다(boarddlg.ts). 파일의 꼴은 xlsx.ts.
 *
 * - 수는 수로, 글은 글로 적는다: 열손실의 W와 넓이를 받은 사람이 바로 더하거나 걸러 볼 수 있고, 「1-2」 같은 방 번호가 날짜로 바뀌지 않는다
 * - 첫 열이 「구분」이면 갈래마다 시트 하나다. 갈래마다 쓰지 않는 열이 많아 한 시트에서는 빈칸이 줄줄이 선다: 그 갈래에서 모두 빈 열은 뺀다. 한 줄뿐이고 앞 갈래와 같은 열에 수가 든 갈래(건물의 합계)는 앞 시트의 끝에 잇는다
 * - 엑셀의 시트 이름은 31자까지이고 \ / ? * [ ] : 를 쓰지 못한다(아는 대로 적음 — 108차에 문서를 찾아 읽지는 않았다)
 */
import { uiText } from './screen';
import { LOOK, ROWS_MOST, type SheetOut, writeXlsx } from './xlsx';

type Cells = readonly (string | number | null)[];
const blank = (v: string | number | null | undefined): boolean => v === null || v === undefined || v === '';
const NAME_MOST = 31;

/** 시트마다의 이름과 줄들(첫 줄은 머리) */
export function bookSheets([head = [], ...rows]: readonly Cells[], table: string): { name: string; rows: Cells[] }[] {
  const parts: { name: string; rows: Cells[] }[] = [];
  if (head[0] === uiText('구분')) {
    const kinds = new Map<string, Cells[]>();
    for (const r of rows) ((k) => (kinds.get(k) ?? kinds.set(k, []).get(k)!).push(r))(String(r[0] ?? ''));
    /** 수가 든 열들 */
    const real = (l: readonly Cells[]): string => head.flatMap((_, c) => (l.some((r) => typeof r[c] === 'number') ? [c] : [])).join();
    for (const [name, own] of kinds) {
      if (own.length === 1 && parts.length && real(own) === real(parts.at(-1)!.rows)) parts.at(-1)!.rows.push(...own);
      else parts.push({ name, rows: own });
    }
  }
  const list = parts.length > 1 ? parts : [{ name: table, rows }];
  const used = new Set<string>();
  return list.map(({ name, rows: own }) => {
    const plain = name.replace(/[\\/?*[\]:]/g, ' ').trim().replace(/^'+|'+$/g, '') || 'Sheet';
    let title = plain.slice(0, NAME_MOST);
    for (let n = 2; used.has(title.toLowerCase()); n++) title = `${plain.slice(0, NAME_MOST - 5)} (${n})`;
    used.add(title.toLowerCase());
    const one = own.every((r) => r[0] === own[0]?.[0]);
    const kept = parts.length > 1 ? head.map((_, c) => c).filter((c) => (c ? own.some((r) => !blank(r[c])) : !one)) : head.map((_, c) => c);
    return { name: title, rows: [head, ...own].map((r) => kept.map((c) => r[c] ?? null)) };
  });
}

/** 한 시트에 들지 않으면 null */
export async function boardXlsx(rows: readonly Cells[], table: string): Promise<Blob | null> {
  const sheets = bookSheets(rows, table);
  if (sheets.some((s) => s.rows.length > ROWS_MOST)) return null;
  const wide = (v: string | number | null): number => [...String(v ?? '')].reduce((n, c) => n + (c > '\u1100' ? 1.8 : 1), 0);
  return writeXlsx(
    sheets.map(({ name, rows: own }): SheetOut => {
      const widths = own[0]!.map((_, c) => Math.min(48, Math.max(8, own.slice(0, 200).reduce((m, r) => Math.max(m, wide(r[c]!) + 2), 0))));
      return { name, rows: own.map((r, i) => r.map((v) => [v, i ? (typeof v === 'string' ? LOOK.text : LOOK.any) : LOOK.head] as const)), size: [own.length, own[0]!.length], freeze: 0, widths };
    }),
    () => new Promise((r) => setTimeout(r, 0)),
  );
}
