/**
 * 도면 묶음의 표제란에 더 적을 것과 도면 번호의 규칙(95차, 순수 — DOM 없음). 고치는 칸은 titlepanel.ts, 종이에 적는 것은 sheet.ts, 번호를 매기는 때는 drawset.ts.
 *
 * - 결정(2026-12-26): 모두 이 브라우저의 localStorage에만 둔다. IFC에도, 주고받는 틀의 파일(setform.ts)에도 적지 않는다. 설계자와 로고와 번호의 규칙은 하나이고, 공사 이름과 손으로 고친 번호는 파일(IfcProject의 GlobalId)마다다:
 *   다른 공사의 이름과 번호가 따라오면 안 된다. GlobalId가 없으면 창을 닫을 때까지만 남는다
 * - 번호: 처음에는 전과 같은 A-101이다(drawset.ts 맨 위). 앞에 붙는 글을 바꾸거나, 갈래로 매기는 대신 쪽의 차례대로 1부터 매길 수 있다. 차례대로 매긴 번호는 도면을 빼거나 옮기면 달라진다.
 *   하나씩 고친 번호는 규칙보다 앞선다. 겹치는 번호는 고치지 않고 말한다(drawset.ts twice)
 */
import { nameKey } from './areagroups';
import type { Logo, TitleMore } from './sheet';
import { safeLocalStorage } from './theme';

const KEY = 'opencad-ifc.titleblock';
/** 두는 공사의 수. 넘으면 오래된 것부터 버린다(맞춘 자리와 같다) */
const MOST = 200;

export interface NumberRule {
  /** 앞에 붙는 글 */
  lead: string;
  /** 갈래와 차례(101 · 201 · 601), 또는 쪽의 차례대로 매기는 번호의 자릿수 */
  way: 'kind' | 1 | 2 | 3;
}
const RULE: NumberRule = { lead: 'A-', way: 'kind' };
type Work = [project: string, name: string, nos: [key: string, no: string][]];
interface Kept {
  author?: string;
  logo?: Logo;
  rule?: NumberRule;
  works?: Work[];
}

const isLogo = (x: unknown): x is Logo => {
  const { w, h, rings } = (x ?? {}) as Partial<Logo>;
  return [w, h].every((v) => typeof v === 'number' && v > 0 && v < 1e5) && Array.isArray(rings) && rings.every((r) => Array.isArray(r) && r.every((v) => typeof v === 'number' && Number.isFinite(v)));
};
function read(): Kept {
  try {
    const x = JSON.parse(safeLocalStorage()?.getItem(KEY) ?? '{}') as Kept;
    const rule = x?.rule;
    return {
      ...(typeof x?.author === 'string' ? { author: x.author } : {}),
      ...(isLogo(x?.logo) ? { logo: x.logo } : {}),
      ...(rule && typeof rule.lead === 'string' && ['kind', 1, 2, 3].includes(rule.way) ? { rule: { lead: rule.lead, way: rule.way } } : {}),
      works: Array.isArray(x?.works) ? x.works.filter((w) => Array.isArray(w) && typeof w[0] === 'string' && typeof w[1] === 'string' && Array.isArray(w[2]) && w[2].every((n) => Array.isArray(n) && n.length === 2 && n.every((v) => typeof v === 'string'))) : [],
    };
  } catch {
    return {};
  }
}

export class TitleBook {
  author: string;
  logo?: Logo;
  rule: NumberRule;
  work: string;
  /** 하나씩 고친 번호: 도면의 열쇠마다 */
  readonly nos: Map<string, string>;
  /** project는 이 파일의 IfcProject GlobalId(없으면 빈 글) */
  constructor(private readonly project: string) {
    const kept = read();
    const own = kept.works?.find(([p]) => p === project && p);
    this.author = kept.author ?? '';
    if (kept.logo) this.logo = kept.logo;
    this.rule = kept.rule ?? { ...RULE };
    this.work = own?.[1] ?? '';
    this.nos = new Map(own?.[2]);
  }
  /** 표제란에 더 적을 것. 넣은 것이 없으면 없다 */
  get more(): TitleMore | undefined {
    const { work, author, logo } = this;
    return work || author || logo ? { ...(work ? { work } : {}), ...(author ? { author } : {}), ...(logo ? { logo } : {}) } : undefined;
  }
  /** 쪽의 차례대로 준 도면들(목록까지)의 번호. no는 처음의 규칙으로 매긴 것이다 */
  number(list: readonly { key: string; no: string }[]): string[] {
    return this.ruled(list).map((no, i) => this.nos.get(list[i]!.key) ?? no);
  }
  /** 하나씩 고치지 않은 번호 */
  ruled(list: readonly { no: string }[]): string[] {
    const { lead, way } = this.rule;
    return list.map(({ no }, i) => lead + (way === 'kind' ? no.replace(/^A-/, '') : String(i + 1).padStart(way, '0')));
  }
  /** 번호 하나를 고친다. 비우거나 규칙의 번호와 같으면 규칙을 따른다 */
  rename(key: string, no: string, ruled: string): void {
    const to = nameKey(no);
    if (!to || to === ruled) this.nos.delete(key);
    else this.nos.set(key, to);
  }
  /** 기억한다. 이 브라우저에 다 두지 못했으면 false */
  keep(): boolean {
    const { project, author, logo, rule, work, nos } = this;
    const works = (read().works ?? []).filter(([p]) => p !== project);
    if (project && (work || nos.size)) works.push([project, work, [...nos]]);
    try {
      const to = safeLocalStorage();
      to?.setItem(KEY, JSON.stringify({ ...(author ? { author } : {}), ...(logo ? { logo } : {}), ...(rule.lead === RULE.lead && rule.way === RULE.way ? {} : { rule }), works: works.slice(-MOST) } satisfies Kept));
      return !!to && (!!project || !(work || nos.size));
    } catch {
      return false;
    }
  }
}
