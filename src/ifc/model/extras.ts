/**
 * 3D 모델로 저장(GLB)할 때 마디의 extras에 더할 속성(61차). 워커가 처음 쓸 때 나눠 받는다. 속성 창(psets.ts elementInfo)이 읽는 것과 같은 자료를 JSON 글로 적는다.
 *
 * glTF 2.0은 extras에 「앱마다의 자료」를 두게 하고 꼴은 정하지 않는다(객체로 두기를 권한다). 아래 꼴은 스스로 정한 것이다:
 * - 세트는 {세트: {속성: 값}}이고 속성 세트(psets)와 수량 세트(quantities)를 나눈다. 한 요소에 이름이 같은 것이 또 있으면 「이름 (2)」로 적는다(JSON의 열쇠는 하나뿐이어야 한다)
 * - 글은 글, 수는 수(단위가 있으면 {value, unit}), 참거짓은 true·false(알 수 없음은 "UNKNOWN"), 목록은 배열, 범위는 {lower, upper, unit}, 값이 없는 속성은 null이다
 * - 형식(Type)·재질·분류는 여러 요소가 함께 쓰므로 파일의 뿌리 마디에 한 번만 두고 요소에는 번호를 적는다(glTF가 메시와 재질을 가리키는 방식). 번호는 화면 쪽(glbextras.ts)이 매긴다
 */
import type { EntityStore, ExpressId, ExtrasPart, ExtrasRow, PropertySetView, PropertyView, PropValue } from '../../contracts';
import { classificationsOf, effectiveSets, forgetSets, materialOf, type ParsedSet } from './psets';
import { typeObjectOf } from './types';
import { classOf, nameOf } from './util';

/** 이만큼 푼 세트까지 기억해 둔다(compare.ts와 같은 수) */
const KEEP_SETS = 20_000;

/** JSON 글. 짝이 없는 대리 문자는 UTF-8로 적을 수 없어 바꾼다(glb.ts와 같다) */
const words = (s: string): string => JSON.stringify(s.replace(/[\ud800-\udfff]/gu, '\ufffd'));
/** 수. JSON에 없는 수(무한대)는 글로 */
const number = (v: number): string => (Number.isFinite(v) ? JSON.stringify(v) : words(String(v)));
const object = (pairs: readonly string[]): string => `{${pairs.join()}}`;

function valueText(v: PropValue): string {
  switch (v.k) {
    case 'text':
      return words(v.v);
    case 'num':
      return v.unit ? `{"value":${number(v.v)},"unit":${words(v.unit)}}` : number(v.v);
    case 'bool':
      return v.v === null ? '"UNKNOWN"' : String(v.v);
    case 'enum':
      return `[${v.v.map(words).join()}]`;
    case 'list':
      return `[${v.v.map(valueText).join()}]`;
    case 'range':
      return object([...(v.lower === undefined ? [] : [`"lower":${number(v.lower)}`]), ...(v.upper === undefined ? [] : [`"upper":${number(v.upper)}`]), ...(v.unit ? [`"unit":${words(v.unit)}`] : [])]);
    case 'ref':
      return words(v.label || `#${v.id}`);
    case 'none':
      return 'null';
  }
}
/** 열거 값은 화면에 글로만 보이므로, 글이 아닌 값은 따로 받은 것을 적는다 */
const said = (p: PropertyView): string => valueText(p.values ? { k: 'list', v: p.values } : p.value);

/** {이름: 글}. 같은 이름이 또 나오면 「이름 (2)」부터 비어 있는 이름을 쓴다 */
function keyed(pairs: readonly (readonly [string, string])[]): string {
  const used = new Set(pairs.map(([name]) => name));
  const seen = new Set<string>();
  /** 이름마다 다음에 볼 번호 */
  const next = new Map<string, number>();
  return object(
    pairs.map(([name, text]) => {
      let key = name;
      if (seen.has(name)) {
        let n = next.get(name) ?? 2;
        while (used.has((key = `${name} (${n})`))) n++;
        next.set(name, n + 1);
        used.add(key);
      }
      seen.add(name);
      return `${words(key)}:${text}`;
    }),
  );
}

/** 세트들 → "psets":{…},"quantities":{…} */
function setsText(sets: readonly ParsedSet[]): string {
  const of = (kind: ParsedSet['kind']): (readonly [string, string])[] => sets.filter((s) => s.kind === kind).map((s) => [s.name, keyed(s.entries.map((e) => [e.view.name, said(e.view)]))]);
  return (['pset', 'qto'] as const)
    .flatMap((kind) => {
      const list = of(kind);
      return list.length ? [`"${kind === 'pset' ? 'psets' : 'quantities'}":${keyed(list)}`] : [];
    })
    .join();
}

/** 재질이나 분류 하나. 같은 재질의 켜가 되풀이되므로 줄의 목록으로 둔다 */
const viewText = (v: PropertySetView): string =>
  `{"name":${words(v.name)},"items":[${v.props.map((p) => `{"class":${words(p.entity)},"name":${words(p.name)},"value":${said(p)}${p.description ? `,"description":${words(p.description)}` : ''}}`).join()}]}`;

/** 요소들의 기록. 형식은 처음 나온 것마다 하나 */
export function extrasOf(store: EntityStore, ids: Iterable<ExpressId>): ExtrasPart {
  const coder = new TextEncoder();
  const pool = new Map<string, number>();
  const types = new Map<ExpressId, ExtrasRow>();
  const share = (list: readonly PropertySetView[]): number[] => [
    ...new Set(
      list.map((v) => {
        const text = viewText(v);
        if (!pool.has(text)) pool.set(text, pool.size);
        return pool.get(text)!;
      }),
    ),
  ];
  const row = (id: ExpressId, type: ExpressId, head: string): ExtrasRow => {
    const sets = setsText(effectiveSets(store, id, 0).map((s) => s.set));
    const text = [head, sets].filter(Boolean).join();
    const mats = materialOf(store, id);
    return {
      text,
      bytes: coder.encode(text).length,
      type,
      // 요소에 재질이 없으면 형식의 것이 온다. 그것은 형식의 기록에 적는다
      materials: share(mats?.source === 'occurrence' ? mats.views : []),
      classifications: share(classificationsOf(store, id).filter((c) => c.source === 'occurrence')),
    };
  };
  const rows = Array.from(ids, (id) => {
    const type = typeObjectOf(store, id);
    if (type && !types.has(type)) {
      const guid = store.guid(type);
      types.set(type, row(type, 0, `${guid ? `"GlobalId":${words(guid)},` : ''}"class":${words(classOf(store, type))},"name":${words(nameOf(store, type))}`));
    }
    return row(id, type, '');
  });
  forgetSets(store, KEEP_SETS);
  return { rows, types: [...types], pool: [...pool.keys()] };
}
