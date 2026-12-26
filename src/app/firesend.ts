/**
 * 방화구획의 뚫린 데를 현장 점검(103차)으로 보낸다(107차, 순수 — DOM 없음). 「방화구획도」의 창에서 누를 때 나눠 받는다. 뚫린 데를 찾는 것은 firegauge.ts, 적고 저장하는 것은 inspectwork.ts.
 *
 * - 자리마다 그 부재의 구획(104차)을 하나 만든다: 벽 하나에 관이 셋 지나면 셋을 저마다 보아야 그 벽이 합격이다. 구획의 이름은 무엇이 뚫렸는지, 메모는 어느 방 사이이고 왜인지다. 결과는 적지 않는다: 합격인지는 현장에서 본 사람이 정한다
 * - 붙일 부재: 문과 창과 벽은 그것, 빈 개구부와 관통은 그것이 난 벽이나 바닥판, 바닥의 구멍은 그 자리의 바닥판, 틈과 벽이 없는 데는 가장 가까운 벽이나 기둥(2 m 안, 곁에 등급이 적힌 벽이 있으면 그것). 겹친 파일의 부재와 붙일 것이 없는 자리는 보내지 않고 그 수를 말한다
 * - 열쇠는 무엇(개구부 · 관 · 문의 GlobalId)에서 짓는다: 다시 보내도 이미 적은 자리는 그대로 두고, 두 기기에서 보내도 같은 구획이다. 번호는 뚫린 데가 줄면 바뀌므로 쓰지 않는다. 같은 관이 같은 벽을 두 번 지나면 뒤에 수를 붙인다
 * - 앞에 보낸 자리가 이제 뚫린 데가 아니어도 지우지 않는다: 적은 결과와 사진이 있을 수 있다. 몇 곳인지만 말한다
 * - 일의 양: 뚫린 데의 수 × (틈이면 벽과 기둥의 수)
 */
import type { ExpressId } from '../contracts';
import type { Breach, P2 } from './firegauge';
import type { FireBoard } from './firesheet';
import { isBare, type Mark } from './inspectbook';
import type { InspectElement } from './inspectjobs';
import type { Inspection } from './inspectwork';
import { fileOf } from './plancut';
import { boxOf } from './shelf';

const TAG = ' / fire ';
const FAR = 2;

export interface Sent {
  put: number;
  same: number;
  /** 붙일 부재가 없어 보내지 못한 자리 */
  lost: number;
  /** 앞에 보냈지만 이제 뚫린 데가 아닌 자리 */
  past: number;
}

/** 점에서 토막들까지의 가장 짧은 거리 */
function away([x, y]: Readonly<P2>, segs: readonly number[]): number {
  let out = Infinity;
  for (let i = 0; i + 3 < segs.length; i += 4) {
    const [ax, ay, bx, by] = [segs[i]!, segs[i + 1]!, segs[i + 2]!, segs[i + 3]!];
    const l = (bx - ax) ** 2 + (by - ay) ** 2;
    const t = l ? Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / l)) : 0;
    out = Math.min(out, Math.hypot(x - ax - (bx - ax) * t, y - ay - (by - ay) * t));
  }
  return out;
}
/** 자리를 붙일 부재 */
export function holderOf({ found: { site, solved } }: FireBoard, b: Breach): ExpressId {
  const [x, y, z] = b.at;
  if (b.kind === 'well') {
    const under = site.solids.filter((s) => s.kind === 'slab' && s.el.bbox && s.el.bbox[0]! <= x && s.el.bbox[3]! >= x && s.el.bbox[1]! <= y && s.el.bbox[4]! >= y).map((s) => ({ id: s.id, d: Math.abs(s.el.bbox![5]! - z) }));
    return under.reduce<{ id: ExpressId; d: number }>((m, s) => (s.d < m.d ? s : m), { id: 0, d: FAR }).id;
  }
  if (b.kind === 'gap' || b.kind === 'open') {
    // 틈의 양쪽이 모두 벽이면 등급이 적힌 쪽
    const rated = new Set(site.solids.flatMap((s) => (s.text ? [s.id] : [])));
    return solved.prints.reduce<{ id: ExpressId; d: number }>((m, p) => {
      if (p.lo > z || p.hi < z - 1) return m;
      const box = boxOf(p.segs);
      if (box[0] > x + FAR || box[2] < x - FAR || box[1] > y + FAR || box[3] < y - FAR) return m;
      const d = away([x, y], p.segs);
      const by = d + (rated.has(p.id) ? 0 : 0.5);
      return d < FAR && by < m.d ? { id: p.id, d: by } : m;
    }, { id: 0, d: Infinity }).id;
  }
  return b.ids.at(-1) ?? 0;
}

/** 뚫린 데를 모두 적는다. 저장까지 되었는지는 saved */
export async function sendFires(board: FireBoard, own: Inspection, guids: ReadonlyMap<ExpressId, string>): Promise<Sent & { saved: boolean }> {
  const { marks, site } = own;
  const out: Sent = { put: 0, same: 0, lost: 0, past: 0 };
  const now = new Set<string>();
  const fresh: { e: InspectElement; key: string; name: string; memo: string }[] = [];
  /** 부재마다 쓴 구획의 이름들 */
  const names = new Map<string, Set<string>>();
  for (const { b } of board.lines) {
    const id = holderOf(board, b);
    const e = id && !fileOf(id) ? site.of(id) : undefined;
    if (!e) {
      out.lost++;
      continue;
    }
    const base = `${e.key}${TAG}${[b.kind, b.ids[0] && !['gap', 'open', 'well'].includes(b.kind) ? guids.get(b.ids[0]) || '' : ''].filter(Boolean).join(' ')}`;
    let key = base;
    for (let n = 2; now.has(key); n++) key = `${base} #${n}`;
    now.add(key);
    if (marks.of.get(key)?.part) {
      out.same++;
      continue;
    }
    const used = names.get(e.key) ?? new Set(marks.parts(e.key).map((m) => m.part!.name));
    names.set(e.key, used);
    // 부재와 같은 이름은 되풀이하지 않는다
    const what = [board.kind(b), b.ids[0] && b.ids[0] !== id ? board.name(b.ids[0]) : ''].filter(Boolean).join(' · ');
    let name = what;
    for (let n = 2; used.has(name); n++) name = `${what} (${n})`;
    used.add(name);
    fresh.push({ e, key, name, memo: [board.between(b), [board.rated(b), board.why(b)].filter(Boolean).join(' · ')].filter(Boolean).join('\n') });
    out.put++;
  }
  out.past = [...marks.of.values()].filter((m: Mark) => m.part && m.key.includes(TAG) && !now.has(m.key) && !isBare(m)).length;
  return { ...out, saved: await own.divide(fresh) };
}
