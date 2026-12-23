/** 같은 층 묶기(60차)의 견줌 한 벌: 표에서 만든 파일들을 합쳐, 요소마다의 층과 자리·층마다의 세트와 관계·저장 창이 말할 수를 표에서 낸 답과 견준다 */
import { expect } from 'vitest';
import type { MergeBase, MergedFile, MergePart, MergeSeat } from '../../../src/contracts';
import { mergeStep } from '../../../src/ifc/write/merge';
import { dice } from './mergejumble';
import { bytesOf, opened, sound } from './mergekit';
import { plain, plainLoose, plainText } from './plainstep';
import { answer, deal, make, read, wantAt, type Made, type Spec, type Tally } from './storeymake';
import { PER } from '../../app/house';

const CODES = ['groupHouse', 'groupSet', 'groupText', 'groupEmpty'] as const;
export async function check(files: readonly Made[], seats: readonly MergeSeat[], sum: Tally, rename?: [guid: string, name: string]) {
  const up = (key: string, n = 1): void => void (sum[key] = (sum[key] ?? 0) + n);
  const unit = files[0]!.spec.unit ?? 'mm';
  const a = await opened(files[0]!.text);
  if (rename) {
    a.w.apply({ c: 'setAttr', targets: [a.store.byGuid(rename[0])], attr: 'Name', value: rename[1] });
    Object.assign(files[0]!.floors.find((f) => f.guid === rename[0])!, { name: rename[1], key: rename[1].trim().toLowerCase() });
    up('고친 첫 파일');
  }
  const want = answer(files, seats);
  let base = mergeStep(a.store, a.w, { do: 'base', group: true }) as MergeBase;
  expect(base.stops).toEqual([]);
  const parts: MergePart[] = [];
  for (const [i, f] of files.slice(1).entries()) {
    const b = await opened(f.text);
    const part = mergeStep(b.store, b.w, { do: 'part', base, seat: seats[i]!, write: true }) as MergePart;
    expect(part.stops).toEqual([]);
    const said = new Map(part.notes.map((n) => [n.code as string, n]));
    const whys = f.floors.flatMap((x) => want.why.get(x.guid) ?? []);
    const counts: Record<string, number> = {};
    for (const w of whys) counts[w] = (counts[w] ?? 0) + 1;
    for (const [k, code] of CODES.entries()) {
      const n = [want.houses, want.drops, want.texts, want.empty][k]![i]!;
      if (n) counts[code] = n;
    }
    expect([said.get('group')?.n, said.get('group')?.of]).toEqual(want.counts[i]);
    expect(Object.fromEntries([...said].filter(([c]) => /^(apart|group.)/.test(c) && c !== 'groupSeat').map(([c, n]) => [c, n.n]).sort())).toEqual(Object.fromEntries(Object.entries(counts).sort()));
    for (const [c, n] of Object.entries(counts)) up(c, n);
    if (said.has('groupSeat')) up('groupSeat', said.get('groupSeat')!.n);
    up('묶은 층', want.counts[i]![0]);
    up('따로 둔 층', want.counts[i]![1]);
    if (i && want.counts[i]![0] && f.floors.some((x) => want.to.get(x.guid)?.[0] === String(files[1]!.spec.mark))) up('둘째 파일의 층에 묶은 셋째 파일');
    parts.push(part);
    base = part.base;
  }
  const file = (await mergeStep(a.store, a.w, { do: 'file', base, blobs: parts.map((p) => p.blob!), zip: false })) as MergedFile;
  const out = new Uint8Array(await file.blob.arrayBuffer());
  const list = sound({ first: a, parts, out, file }, ...files.map((f) => f.text));
  // 떠도는 개체가 생기지 않는다
  expect(plainLoose(list)).toEqual(files.flatMap((f) => plainLoose(plain(plainText(bytesOf(f.text))))).sort());

  const now = read(list, unit);
  expect(now.floors.map((f) => f.guid).sort()).toEqual([...want.left.keys()].sort());
  const at = new Map(files.flatMap((f, i) => f.walls.map((w) => [w.name, { w, seat: i ? seats[i - 1]! : null }])));
  expect(now.walls.map((w) => w.name).sort()).toEqual([...at.keys()].sort());
  let worst = 0;
  for (const w of now.walls) {
    const { w: made, seat } = at.get(w.name)!;
    const floor = want.to.get(made.floor) ?? made.floor;
    if (w.floor !== floor || w.room !== made.room || w.parents !== 1) expect([w.name, w.floor, w.room, w.parents]).toEqual([w.name, floor, made.room, 1]);
    wantAt(seat, made.at).forEach((v, i) => (worst = Math.max(worst, i % 4 === 3 ? Math.abs(v - w.at[i]!) : Math.abs(v - w.at[i]!) * 1e6)));
    if (floor === made.floor) continue;
    up('층이 바뀐 요소');
    // 묶은 층의 배치에 놓였던 요소는 남는 층의 배치에 놓인다
    // (배치 없이 형상만 있던 층은 옮기며 새 배치를 얻고, 요소는 세계에 바로 놓인다)
    if (made.rides && !want.left.get(floor)!.shape) {
      expect(now.parentSeat(w.name)).toBe(now.seatOf(floor));
      up('부모 배치를 바꾼 요소');
    }
  }
  // 0.02 µm쯤은 측량 좌표(1e10 mm)의 끝자리다
  expect(worst, `가장 많이 어긋난 자리 ${worst} mm`).toBeLessThan(2e-4);
  up('요소', now.walls.length);
  for (const f of now.floors) {
    const w = want.left.get(f.guid)!;
    const has = [f.name, Object.fromEntries([...f.sets].map(([n, v]) => [n, v.map((x) => Math.round(x * 1e6) / 1e6)]).sort()), [...f.links].sort(), f.up.length];
    const parents = files.some((x) => x.floors.some((y) => y.guid === f.guid && y.kind === '?')) ? 0 : 1;
    expect(has).toEqual([w.name.trim() === w.name ? w.name : w.name, Object.fromEntries([...w.sets].map(([n, v]) => [n, [v]]).sort()), [...w.links].sort(), parents]);
    up('세트', f.sets.size);
    up('관계', f.links.length);
  }
  return { out, list, now, parts, want, base };
}

/** 무작위 한 벌 */
export async function deals(seed: number, sum: Tally): Promise<void> {
  const r = dice(seed);
  const up = (key: string): void => void (sum[key] = (sum[key] ?? 0) + 1);
  const schema = (['IFC2X3', 'IFC4', 'IFC4X3_ADD2'] as const)[Math.floor(r() * 3)]!;
  const count = r() < 0.5 ? 2 : 3;
  const seats: MergeSeat[] = [];
  const specs: Spec[] = [deal(0, r, schema, 0)];
  for (let i = 1; i < count; i++) {
    const t = r() < 0.4 ? r() * 7 : 0;
    const at: [number, number, number] = r() < 0.5 ? [0, 0, 0] : [r() * 200 - 100, r() * 200 - 100, Math.round(r() * 4000) / 1000];
    seats.push({ c: Math.cos(t), s: Math.sin(t), at });
    specs.push(deal(i, r, schema, at[2] * 1000));
  }
  const files = specs.map(make);
  const target = files[0]!.floors.find((f) => f.kind !== '-');
  await check(files, seats, sum, target && r() < 0.2 ? [target.guid, '2층'] : undefined);
  up('벌');
  up(schema);
  for (const s of specs.slice(1)) if (PER[s.unit!] !== PER[specs[0]!.unit!]) up('단위가 다른 파일');
  for (const s of specs) {
    for (const [key, on] of Object.entries({ '대지 없음': !s.site, '측량 좌표': !!s.move && s.move[1] > 1e9, 돌린: !!s.spin, '문맥의 좌표계': !!s.wcs, '건물 여럿': s.houses.length > 1, '층 없는 파일': !s.houses.some((h) => h.floors.length), '프로젝트에 바로 붙은 층': s.houses.some((h) => h.name === null), '배치 없는 건물': s.houses.some((h) => h.bare), '층을 여럿 가리키는 관계': !!s.shared && s.houses.some((h) => h.floors.length > 1), '세트 묶음': !!s.bundled && schema !== 'IFC2X3' })) if (on) up(key);
    for (const f of s.houses.flatMap((h) => h.floors))
      for (const [key, on] of Object.entries({ '실이 든 층': !!f.rooms, '층 안의 층': !!f.inner, '배치 없는 층': f.seat === 'none', '벽과 배치를 함께 쓰는 층': f.seat === 'shared', '높이를 요소가 싣는 층': f.seat === 'flat', 'Elevation 없음': f.said === null, 'Elevation 다름': f.said === 1000, '이름 빔': !f.name?.trim() })) if (on) up(key);
  }
}
