/** 같은 층(60차)과 건물·대지(63차) 묶기의 견줌 한 벌: 표에서 만든 파일들을 합쳐, 요소마다의 층과 자리·층마다의 세트와 관계·저장 창이 말할 수를 표에서 낸 답과 견준다 */
import { expect } from 'vitest';
import type { ExpressId, MergeBase, MergedFile, MergePart, MergeRank, MergeSeat } from '../../../src/contracts';
import { buildModelIndex } from '../../../src/ifc/model';
import { worldMatrix } from '../../../src/ifc/geom/objectplacement';
import { mergeStep } from '../../../src/ifc/write/merge';
import { dice } from './mergejumble';
import { bytesOf, opened, sound } from './mergekit';
import { plain, plainLoose, plainText } from './plainstep';
import { answer, deal, dress, make, read, wantAt, type Made, type Spec, type Tally } from './storeymake';
import { PER } from '../../app/house';

/** 사람이 고른 짝: 더하는 파일의 층 → 앞에 담은 파일의 층(GlobalId. 빈 글이면 묶지 않기로 고른 것) */
export type Wishes = ReadonlyMap<string, string>;
export async function check(files: readonly Made[], seats: readonly MergeSeat[], sum: Tally, rename?: [guid: string, name: string], picks: Wishes = new Map(), join: readonly MergeRank[] = ['storey'], same = false) {
  const up = (key: string, n = 1): void => void (sum[key] = (sum[key] ?? 0) + n);
  const unit = files[0]!.spec.unit ?? 'mm';
  const a = await opened(files[0]!.text);
  if (rename) {
    a.w.apply({ c: 'setAttr', targets: [a.store.byGuid(rename[0])], attr: 'Name', value: rename[1] });
    Object.assign(files[0]!.floors.find((f) => f.guid === rename[0])!, { name: rename[1], key: rename[1].trim().toLowerCase() });
    up('고친 첫 파일');
  }
  const want = answer(files, seats, picks, join);
  const placesOf = (f: Made) => [...f.halls, ...f.floors];
  /** 층의 열쇠 */
  const keys = new Map([['', ''], ...placesOf(files[0]!).map((f): [string, string] => [f.guid, `#${a.store.byGuid(f.guid)}`])]);
  const guidOf = (key: string): string => [...keys].find(([, k]) => k === key)![0];
  let base = mergeStep(a.store, a.w, { do: 'base', join, same }) as MergeBase;
  expect(base.stops).toEqual([]);
  const parts: MergePart[] = [];
  for (const [i, f] of files.slice(1).entries()) {
    const b = await opened(f.text);
    const mine = placesOf(f).flatMap((x): [ExpressId, string][] => (picks.has(x.guid) ? [[b.store.byGuid(x.guid), keys.get(picks.get(x.guid)!) ?? '없는 파일#1']] : []));
    for (const x of placesOf(f)) keys.set(x.guid, `파일 ${i}#${b.store.byGuid(x.guid)}`);
    const part = mergeStep(b.store, b.w, { do: 'part', base, seat: seats[i]!, write: true, ...(picks.size ? { file: `파일 ${i}`, picks: mine } : {}) }) as MergePart;
    expect(part.stops).toEqual([]);
    if (mine.length > 1) {
      // 고른 차례는 답을 바꾸지 않고, 미리 본 것과 쓴 것이 같은 말을 한다
      const look = mergeStep(b.store, b.w, { do: 'part', base, seat: seats[i]!, write: false, file: `파일 ${i}`, picks: [...mine].reverse() }) as MergePart;
      expect([look.notes, look.loose, look.base]).toEqual([part.notes, part.loose, part.base]);
    }
    if (picks.size) {
      const got = new Map(part.loose!.map((l) => [b.store.guid(l.id)!, `${l.stuck ?? (l.failed ? 'failed' : l.to ? 'picked' : 'free')}${l.auto ? '(권함)' : ''}`]));
      expect(got).toEqual(want.loose[i]);
      for (const l of part.loose!) if (l.to) expect(guidOf(l.to)).toBe(want.to.get(b.store.guid(l.id)!));
      const halls = new Set(f.halls.map((h) => h.guid));
      for (const [g, how] of got) if (picks.has(g) || how !== 'free') up(`${halls.has(g) ? '건물·대지: ' : ''}${picks.get(g) === '' ? '묶지 않기로 고름' : picks.has(g) ? '고른 층' : '고르지 않은 층'}: ${how}`);
    }
    up('하나로 한 재질·분류', part.notes.find((n) => n.code === 'one')?.n ?? 0);
    const said = new Map(part.notes.map((n) => [`${n.on ? '건물 ' : ''}${n.code}`, n]));
    const counts = want.says[i]!;
    for (const [name, pair] of [['', want.counts[i]], ['건물 ', want.halls[i]]] as const) expect([said.get(`${name}group`)?.n, said.get(`${name}group`)?.of]).toEqual(pair ?? [undefined, undefined]);
    expect(Object.fromEntries([...said].filter(([c]) => /^((건물 )?(apart|group.)|lift|storey$)/.test(c) && !c.endsWith('groupSeat')).map(([c, n]) => [c, n.n]).sort())).toEqual(Object.fromEntries(Object.entries(counts).sort()));
    for (const [c, n] of Object.entries(counts)) up(c, n);
    for (const c of ['groupSeat', '건물 groupSeat']) if (said.has(c)) up(c, said.get(c)!.n);
    for (const [name, pair] of [['층', want.counts[i]], ['건물·대지', want.halls[i]]] as const) {
      if (!pair) continue;
      up(`묶은 ${name}`, pair[0]);
      up(`따로 둔 ${name}`, pair[1]);
    }
    if (i && placesOf(f).some((x) => want.to.get(x.guid)?.[0] === String(files[1]!.spec.mark))) up('둘째 파일의 층에 묶은 셋째 파일');
    parts.push(part);
    base = part.base;
  }
  const file = (await mergeStep(a.store, a.w, { do: 'file', base, blobs: parts.map((p) => p.blob!), zip: false })) as MergedFile;
  const out = new Uint8Array(await file.blob.arrayBuffer());
  const list = sound({ first: a, parts, out, file }, ...files.map((f) => f.text));
  // 떠도는 개체가 생기지 않는다
  expect(plainLoose(list)).toEqual(files.flatMap((f) => plainLoose(plain(plainText(bytesOf(f.text))))).sort());

  // 합친 파일을 앱으로 다시 열면 층 목록의 높이가 표에서 낸 것과 같다
  const again = await opened(plainText(out));
  const wcs = files[0]!.spec.wcs?.[2] ?? 0;
  const index = buildModelIndex(again.store, {
    model: 1 as never,
    placement: (id) => {
      const seat = again.store.get(id)!.args[5];
      return seat ? [0, 0, (worldMatrix(again.store, (seat as { id: number }).id)[14]! * PER[unit] + wcs) / 1000] : null;
    },
  });
  // 배치 없이 형상만 있던 층은 파일을 옮기며 배치를 얻는다. 그 건물의 층은 견주지 않는다
  const odd = new Set([...want.left.values()].filter((f) => f.rank === 'storey' && f.shape && Number.isNaN(f.own)).map((f) => f.hall));
  for (const s of index.storeys) {
    const z = want.levels.get(again.store.guid(s.id)!)!;
    if (odd.has(want.left.get(again.store.guid(s.id)!)!.hall)) {
      up('견주지 않은 층 높이');
      continue;
    }
    if (!(Math.abs(s.elevation * 1000 - z) < 1e-3 || Number.isNaN(z))) expect([again.store.guid(s.id), s.elevation * 1000]).toEqual([again.store.guid(s.id), z]);
    up('층 높이');
  }

  const now = read(list, unit);
  const places = [...now.floors, ...now.halls];
  expect(places.map((f) => f.guid).sort()).toEqual([...want.left.keys()].sort());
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
      if (now.parentSeat(w.name) !== now.seatOf(floor)) expect([w.name, now.parentSeat(w.name)]).toEqual([w.name, now.seatOf(floor)]);
      up('부모 배치를 바꾼 요소');
    }
  }
  // 0.02 µm쯤은 측량 좌표(1e10 mm)의 끝자리다
  expect(worst, `가장 많이 어긋난 자리 ${worst} mm`).toBeLessThan(2e-4);
  up('요소', now.walls.length);
  for (const f of places) {
    const w = want.left.get(f.guid)!;
    // 묶인 건물에 남은 층은 Elevation을 남는 건물에서 다시 잰다
    const rise = Number.isNaN(w.rise) ? NaN : Math.abs(f.rise - w.rise) < 1e-5 ? w.rise : f.rise;
    const has = [f.name, Object.fromEntries([...f.sets].map(([n, v]) => [n, v.map((x) => Math.round(x * 1e6) / 1e6)]).sort()), [...f.links].sort(), now.parents(f), rise];
    const should = [w.name, Object.fromEntries([...w.sets].map(([n, v]) => [n, [v]]).sort()), [...w.links].sort(), w.parent ? [want.to.get(w.parent) ?? w.parent] : [], w.rise];
    // 수천 번 도는 견줌은 다를 때만 expect로 보인다
    if (JSON.stringify(has) !== JSON.stringify(should)) expect(has).toEqual(should);
    up('세트', f.sets.size);
    up('관계', f.links.length);
  }
  return { /** 다시 연 앱의 층 목록의 높이(mm) */ listed: Object.fromEntries(index.storeys.map((x) => [want.left.get(again.store.guid(x.id)!)!.name, Math.round(x.elevation * 1e9) / 1e6 + 0])), out, list, now, parts, want, base };
}

/** 60차의 표에 고른 짝에서만 다른 갈래를 더한다: 앞 층의 배치에 놓인 층, 서로 이어진 층, 한 묶음에 든 세트들 */
function deck(specs: readonly Spec[], r: () => number): void {
  for (const s of specs) {
    if (r() < 0.35) for (const h of s.houses) h.floors.forEach((f, i) => i && (f.seat ?? 'own') === 'own' && r() < 0.7 && (f.seat = 'over'));
    if (r() < 0.3) s.tied = true;
    if (r() < 0.3) s.bundled = 'whole';
  }
}
/** 건물과 대지의 짝을 무작위로: 앞의 어느 것이든, 묶지 않기로, 가끔은 다른 등급의 것을 */
function chooseHalls(files: readonly Made[], r: () => number, sum: Tally, out: Map<string, string>): Wishes {
  const up = (key: string): void => void (sum[key] = (sum[key] ?? 0) + 1);
  for (const [i, f] of files.entries())
    for (const x of f.halls) {
      const before = files.slice(0, i).flatMap((y) => y.halls);
      if (!before.length || r() > 0.45) continue;
      const [any, kin] = [before[Math.floor(r() * before.length)]!, before.filter((y) => y.rank === x.rank)];
      const to = r() < 0.3 ? '' : r() < 0.08 ? any.guid : (kin[Math.floor(r() * kin.length)]?.guid ?? '');
      out.set(x.guid, to);
      if (to && any.rank !== x.rank && to === any.guid) up('다른 등급의 것을 고름');
    }
  return out;
}
/** 고른 짝을 무작위로: 앞에 담은 어느 파일의 어느 층이든(묶을 수 없는 층도), 여럿을 한 층에도 */
function choose(files: readonly Made[], r: () => number, sum: Tally): Map<string, string> {
  const up = (key: string): void => void (sum[key] = (sum[key] ?? 0) + 1);
  const out = new Map<string, string>();
  for (const [i, f] of files.entries()) {
    const before = files.slice(0, i).flatMap((x) => x.floors);
    if (!before.length) continue;
    const mine: [number, number][] = [];
    let last = before[0]!;
    for (const x of f.floors) {
      if (r() > 0.5) continue;
      if (r() < 0.03) {
        out.set(x.guid, '담지 않은 파일의 층');
        up('담지 않은 파일의 층을 고름');
        continue;
      }
      const again = mine.length > 0 && r() < 0.35;
      last = again ? last : before[Math.floor(r() * before.length)]!;
      if (again) up('여럿을 한 층에');
      if (mine.some(([z, to]) => (z - x.z) * (to - last.z) < 0)) up('엇갈린 짝');
      if (i > 1 && files[1]!.floors.includes(last)) up('둘째 파일의 층을 고름');
      mine.push([x.z, last.z]);
      out.set(x.guid, last.guid);
    }
  }
  return out;
}

/** 무작위 한 벌 */
export async function deals(seed: number, sum: Tally, byHand = false, halls = false, same = false, only?: readonly MergeRank[]): Promise<void> {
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
  if (byHand) deck(specs, dice(seed + 7_000_000));
  const h = dice(seed + 5_000_000);
  if (halls) dress(specs, seats, h);
  const files = specs.map(make);
  let picks: Wishes | undefined = byHand ? choose(files, dice(seed + 9_000_000), sum) : undefined;
  if (halls && h() < 0.6) picks = chooseHalls(files, h, sum, new Map(picks));
  const join = only ?? (halls ? ([['site', 'building'], ['building', 'storey'], ['site', 'building', 'storey'], ['site', 'building', 'storey']] as MergeRank[][])[Math.floor(h() * 4)]! : (['storey'] as MergeRank[]));
  const target = files[0]!.floors.find((f) => f.kind !== '-');
  await check(files, seats, sum, target && r() < 0.2 ? [target.guid, '2층'] : undefined, only ? undefined : picks, join, same);
  up('벌');
  up(schema);
  for (const s of specs.slice(1)) if (PER[s.unit!] !== PER[specs[0]!.unit!]) up('단위가 다른 파일');
  if (halls)
    for (const s of specs) {
      up(`묶은 등급 ${join.length}`);
      for (const x of [...s.lands!, ...s.houses.filter((y) => y.name !== null)])
        for (const [key, on] of Object.entries({ '돌아간 건물·대지': !!x.turn, '배치 없는 것': !!x.bare, '바로 담긴 요소': !!x.walls, 재질: !!x.stuff, 주소: !!x.address, '빈 주소': x.address === '', '기준 높이': !!x.datum, '위도·경도': 'geo' in x && !!x.geo, '대지의 배치에 놓인 건물': 'over' in x && !!x.over, '대지 없이 프로젝트에 붙은 건물': 'floors' in x && (x.land === null || !s.lands!.length), '부분 건물': 'floors' in x && x.kind === 'PARTIAL', '건물 안의 건물': 'inside' in x, '대지 여럿': 'geo' in x && s.lands!.length > 1 })) if (on) up(key);
    }
  for (const s of specs) {
    for (const [key, on] of Object.entries({ '대지 없음': !s.site, '측량 좌표': !!s.move && s.move[1] > 1e9, 돌린: !!s.spin, '문맥의 좌표계': !!s.wcs, '건물 여럿': s.houses.length > 1, '층 없는 파일': !s.houses.some((h) => h.floors.length), '프로젝트에 바로 붙은 층': s.houses.some((h) => h.name === null), '배치 없는 건물': s.houses.some((h) => h.bare), '층을 여럿 가리키는 관계': !!s.shared && s.houses.some((h) => h.floors.length > 1), '세트 묶음': !!s.bundled && schema !== 'IFC2X3' })) if (on) up(key);
    for (const f of s.houses.flatMap((h) => h.floors))
      for (const [key, on] of Object.entries({ '앞 층의 배치에 놓인 층': f.seat === 'over', '실이 든 층': !!f.rooms, '층 안의 층': !!f.inner, '배치 없는 층': f.seat === 'none', '벽과 배치를 함께 쓰는 층': f.seat === 'shared', '높이를 요소가 싣는 층': f.seat === 'flat', 'Elevation 없음': f.said === null, 'Elevation 다름': f.said === 1000, '이름 빔': !f.name?.trim() })) if (on) up(key);
  }
}
