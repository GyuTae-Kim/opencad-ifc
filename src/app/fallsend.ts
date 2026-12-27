/**
 * 떨어질 수 있는 가장자리를 현장 점검(103차)으로 보낸다(116차, 순수 — DOM 없음). 「떨어질 수 있는 가장자리」의 창에서 누를 때 나눠 받는다. 가장자리를 찾는 것은 fallgauge.ts, 적고 저장하는 것은 inspectwork.ts. 방화구획의 것은 firesend.ts.
 *
 * - 가장자리마다 그 부재의 구획(104차)을 하나 만든다: 한 바닥의 세 변이 비었으면 셋을 저마다 보아야 그 바닥이 합격이다. 붙일 부재는 문과 창과 낮은 난간이면 그것이고, 점검할 부재가 아니면(난간은 부재의 표에 없다) 그 바닥이나 계단이다. 결과는 적지 않는다
 * - 열쇠에는 갈래와 자리(파일의 좌표)를 적는다. 다시 보낼 때는 같은 부재의 같은 갈래 가운데 0.5 m 안에서 가장 가까운 것이 앞에 보낸 그 가장자리다. 차례의 번호를 쓰지 않는다: 하나를 막으면 나머지의 번호가 밀린다
 * - 앞에 보낸 자리가 이제 막혔어도 지우지 않는다: 적은 결과와 사진이 있을 수 있다. 몇 곳인지만 말한다
 * - 일의 양: 가장자리의 수 × 그 부재에 앞서 보낸 것의 수
 */
import type { FallRun } from './fallgauge';
import { type FallBoard, middleOf } from './fallsheet';
import type { Sent } from './firesend';
import { isBare, type Mark } from './inspectbook';
import type { InspectElement } from './inspectjobs';
import type { Inspection } from './inspectwork';
import { fileOf } from './plancut';

const TAG = ' / fall ';
const NEAR = 0.5;

/** 가장자리를 모두 적는다. 저장까지 되었는지는 saved */
export async function sendFalls(board: FallBoard, own: Inspection): Promise<Sent & { saved: boolean }> {
  const { marks, site } = own;
  const { tops } = board.found.site.world;
  const out: Sent = { put: 0, same: 0, lost: 0, past: 0 };
  const now = new Set<string>();
  const fresh: { e: InspectElement; key: string; name: string; memo: string }[] = [];
  const names = new Map<string, Set<string>>();
  const holder = (run: FallRun): InspectElement | undefined => {
    for (const id of [run.by, run.base, tops[run.top]!.stair, tops[run.top]!.id]) {
      const e = id && !fileOf(id) ? site.of(id) : undefined;
      if (e) return e;
    }
    return undefined;
  };
  for (const { run } of board.lines) {
    const e = holder(run);
    if (!e) {
      out.lost++;
      continue;
    }
    const at = middleOf(run).map((v, k) => v + board.shift[k]!);
    const head = `${e.key}${TAG}${run.kind} `;
    const past = marks.parts(e.key).flatMap(({ key }) => (key.startsWith(head) && !now.has(key) ? [{ key, far: Math.hypot(...key.slice(head.length).split(' ').map((v, k) => Number(v) - at[k]!)) }] : [])).reduce<{ key: string; far: number } | null>((m, x) => (x.far < (m?.far ?? NEAR) ? x : m), null);
    if (past) {
      now.add(past.key);
      out.same++;
      continue;
    }
    let key = `${head}${at.map((v) => v.toFixed(2)).join(' ')}`;
    while (now.has(key)) key = `${key}0`;
    now.add(key);
    const used = names.get(e.key) ?? new Set(marks.parts(e.key).map((m) => m.part!.name));
    names.set(e.key, used);
    // 부재와 같은 이름은 되풀이하지 않는다
    const by = board.by(run);
    const what = [board.kind(run), by === e.name ? '' : by].filter(Boolean).join(' · ');
    let name = what;
    for (let n = 2; used.has(name); n++) name = `${what} (${n})`;
    used.add(name);
    fresh.push({ e, key, name, memo: [board.told(run), board.room(run)].filter(Boolean).join('\n') });
    out.put++;
  }
  out.past = [...marks.of.values()].filter((m: Mark) => m.part && m.key.includes(TAG) && !now.has(m.key) && !isBare(m)).length;
  return { ...out, saved: await own.divide(fresh) };
}
