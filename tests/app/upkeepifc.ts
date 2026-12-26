/** 준공 인수인계 장부의 시험이 쓰는, 유지 보수의 일(IfcTask)과 자산(IfcAsset)을 적는 법(112차). 집은 assethouse.ts */
import type { CutTool } from './areaifc';

/** 되풀이의 [갈래, 날들, 요일들, 달들, 몇째, 사이, 횟수] */
export type Every = readonly [kind: string, days?: readonly number[] | null, weekdays?: readonly number[] | null, months?: readonly number[] | null, nth?: number | null, every?: number | null, times?: number | null];
export interface JobRow {
  name: string;
  type?: string;
  /** 손볼 기기의 이름이나 형식의 열쇠나 자산의 번호 */
  on?: readonly string[];
  under?: string;
  start?: string;
  done?: string;
  every?: Every;
  /** IfcRelAssignsToProduct로 잇는다(없으면 IfcRelAssignsToProcess) */
  product?: true;
}
export interface DeedRow {
  number: string;
  name: string;
  items: readonly string[];
  owner?: string;
  keeper?: string;
  since?: string;
  costs?: readonly (number | null)[];
}
const none = (n: number): string => ',$'.repeat(n);
const list = (l: readonly number[] | null | undefined): string => (l ? `(${l.join()})` : '$');

export function writeUpkeep({ add, id, text }: CutTool, jobs: readonly JobRow[], deeds: readonly DeedRow[], find: (name: string) => string | undefined, old: boolean): void {
  const assets = new Map<string, string>();
  for (const d of deeds) {
    const cost = (v: number | null | undefined): string => (typeof v === 'number' ? add(`IFCCOSTVALUE($,$,IFCMONETARYMEASURE(${v}.),$,$,$${old ? ",'',$" : none(4)})`) : '$');
    const [bought, now, anew, book] = [0, 1, 2, 3].map((k) => cost(d.costs?.[k]));
    const since = !d.since ? '$' : old ? add(`IFCCALENDARDATE(${d.since.split('-').reverse().map(Number).join()})`) : `'${d.since}'`;
    const owner = d.owner ? add(`IFCORGANIZATION($,${text(d.owner)},$,$,$)`) : '$';
    const keeper = d.keeper ? add(`IFCPERSON($,${text(d.keeper)},$,$,$,$,$,$)`) : '$';
    const own = add(`IFCASSET(${id()},$,${text(d.name)},$,$,${text(d.number)},${bought},${now},${anew},${owner},$,${keeper},${since},${book})`);
    add(`IFCRELASSIGNSTOGROUP(${id()},$,$,$,(${d.items.map((n) => find(n)!).join()}),$,${own})`);
    assets.set(d.number, own);
  }
  const tasks = new Map<string, string>();
  for (const j of jobs) {
    const e = j.every;
    const again = e && add(`IFCRECURRENCEPATTERN(.${e[0]}.,${list(e[1])},${list(e[2])},${list(e[3])},${e[4] ?? '$'},${e[5] ?? '$'},${e[6] ?? '$'},$)`);
    const day = (d: string | undefined): string => (d ? `'${d}T09:00:00'` : '$');
    const time = j.start || j.done || again ? add(`IFCTASKTIME${again ? 'RECURRING' : ''}($,$,$,$,$,${day(j.start)}${none(11)},${day(j.done)},$,$${again ? `,${again}` : ''})`) : '$';
    const own = add(`IFCTASK(${id()},$,${text(j.name)},$,$,$,$,$,$,.F.,$,${time},${j.type ? `.${j.type}.` : '$'})`);
    tasks.set(j.name, own);
    if (j.under) add(`IFCRELNESTS(${id()},$,$,$,${tasks.get(j.under)!},(${own}))`);
    const on = (j.on ?? []).map((n) => assets.get(n) ?? find(n)!);
    if (j.product) for (const x of on) add(`IFCRELASSIGNSTOPRODUCT(${id()},$,$,$,(${own}),$,${x})`);
    else if (on.length) add(`IFCRELASSIGNSTOPROCESS(${id()},$,$,$,(${on.join()}),$,${own},$)`);
  }
}
