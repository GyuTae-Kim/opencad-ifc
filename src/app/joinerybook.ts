/**
 * 창호표와 입면도를 표(CSV · 엑셀)로(109차, 순수 — DOM 없음). 고를 때 나눠 받는다. 종류를 묶는 것은 joinery.ts, 엑셀로 적는 것은 boardbook.ts.
 *
 * - 창호표: 종류마다 한 줄(문과 창)과, 하나하나의 줄. 길이는 파일의 단위의 수다. 층마다의 개수는 층의 이름을 단 칸에 적는다
 * - 입면도: 층의 높이와 층 사이, 입면도마다 번호가 붙은 문과 창. 그림에 번호를 붙인 것만 센다: 비스듬히 보이거나 반 넘게 가려진 것은 그 입면도의 것으로 세지 않는다(facade.ts)
 */
import type { ExpressId, ModelIndexData } from '../contracts';
import { coordDecimals } from './dxf';
import { isFoot, lengthNumber } from './footinch';
import type { Named } from './facade';
import type { Gauged, JoineryKind, JoinerySurvey, SizedBy } from './joinery';
import { opensIn } from './joinerysheet';
import { uiText } from './screen';

type Row = (string | number | null)[];
type Unit = ModelIndexData['lengthUnit'];
const SIZED: Readonly<Record<SizedBy, string>> = { opening: '개구부', frame: '틀의 바깥', file: '파일에 적힌 크기', '': '' };
const measures = ({ name, toMetre }: Unit): { long: string; len: (v: number | undefined) => number | null } => {
  const k = toMetre > 0 && Number.isFinite(toMetre) ? toMetre : 1;
  return { long: isFoot(k) ? 'ft' : name, len: (v) => (v === undefined || !Number.isFinite(v) ? null : lengthNumber(v / k, k, Math.max(0, coordDecimals(k) - 1))) };
};
const kindName = (k: JoineryKind): string => uiText(k.door ? '문' : '창');

/** 창호표의 줄들. nameOf는 요소의 이름과 GlobalId(물을 수 없으면 빈 글) */
export function joineryRows({ kinds, floors }: JoinerySurvey, unit: Unit, guids: ReadonlyMap<ExpressId, string> = new Map()): Row[] {
  const u = uiText;
  const { long, len } = measures(unit);
  const sills = (l: readonly Gauged[]): [number | undefined, number | undefined] => ((s) => (s.length ? [s.reduce((a, b) => Math.min(a, b)), s.reduce((a, b) => Math.max(a, b))] : [undefined, undefined]))(l.flatMap((i) => (i.sill === undefined ? [] : [i.sill])));
  const row = (kind: string, k: JoineryKind, items: readonly Gauged[], more: { floor?: string; hand?: string; guid?: string }): Row => {
    const [low, high] = sills(items);
    const one = more.guid !== undefined;
    const it = one ? items[0]! : k;
    return [
      u(kind), k.mark, kindName(k), k.type, len(it.w), len(it.h), u(SIZED[it.by]), opensIn(k), one ? null : k.left || null, one ? null : k.right || null, more.hand ?? '', items.length, more.floor ?? '',
      ...floors.map((f) => (one ? null : items.filter((i) => i.floor?.key === f.key).length || null)), len(low), high !== undefined && high - low! > 5e-4 ? len(high) : null, one ? '' : k.told.map(([w, h]) => [w, h].map((v) => (v ? String(len(v)) : '?')).join(' × ')).join(' · '), more.guid ?? '',
    ];
  };
  return [
    ['구분', '번호', '종류', '타입의 이름'].map((s) => u(s)).concat([`${u('폭')} (${long})`, `${u('높이')} (${long})`, u('크기를 잰 데'), u('여는 방식'), u('왼쪽'), u('오른쪽'), u('여는 쪽'), u('개수'), u('층'), ...floors.map((f) => f.name), `${u('창턱 높이')} (${long})`, `${u('가장 높은 창턱')} (${long})`, u('파일에 적힌 크기'), 'GlobalId']),
    ...kinds.map((k) => row('종류마다', k, k.items, {})),
    ...kinds.flatMap((k) => k.items.map((i) => row('하나하나', k, [i], { floor: i.floor?.name ?? '', hand: i.hand ? u(i.hand === 'left' ? '왼쪽' : '오른쪽') : '', guid: guids.get(i.id) ?? '' }))),
  ];
}

/** 입면도들의 줄. list는 번호를 붙여 그린 입면도들 */
export function elevationRows(list: readonly Named[], survey: JoinerySurvey | null, storeys: ModelIndexData['storeys'], unit: Unit): Row[] {
  const u = uiText;
  const { long, len } = measures(unit);
  const floors = storeys.filter((s) => Number.isFinite(s.elevation)).sort((a, b) => a.elevation - b.elevation);
  const out: Row[] = [[u('구분'), u('입면도'), u('층'), `${u('층의 높이')} (${long})`, `${u('위층까지')} (${long})`, u('번호'), u('종류'), u('타입의 이름'), `${u('폭')} (${long})`, `${u('높이')} (${long})`, `${u('개구부의 넓이')} (m²)`, u('개수')]];
  floors.forEach((s, i) => out.push([u('층의 높이'), '', s.name, len(s.elevation), floors[i + 1] ? len(floors[i + 1]!.elevation - s.elevation) : null, '', '', '', null, null, null, null]));
  for (const { title, plan } of list) {
    const by = new Map<JoineryKind, number>();
    for (const s of plan.signs ?? []) ((k) => k && s.texts.length && by.set(k, (by.get(k) ?? 0) + 1))(/^Ifc(Door|Window)/.test(s.layer) ? survey?.of.get(s.id)?.kind : undefined);
    for (const k of survey?.kinds ?? []) if (by.has(k)) out.push([u('입면도의 문과 창'), title, '', null, null, k.mark, kindName(k), k.type, len(k.w), len(k.h), Number((k.w * k.h * by.get(k)!).toFixed(3)), by.get(k)!]);
  }
  return out;
}
