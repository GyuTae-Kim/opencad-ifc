/**
 * 방마다의 결로(117차)를 셈한다(순수 — DOM 없음): 방을 둘러싼 벽과 천장과 바닥이 저마다 무엇에 닿는지(lossgauge.ts — 방마다의 열손실과 같은 셈)와, 양쪽의 온도와 습도(roomdewbook.ts)와, 켜(dewjobs.ts · dewgauge.ts — 결로 보기와 같은 셈)에서. 표와 그림은 roomdewsheet.ts.
 *
 * - 면은 방에서 본다. 두 방 사이의 벽은 두 방에 한 번씩 나온다: 켜의 차례가 뒤집히고, 겉은 저마다 제 방의 온도와 이슬점으로 본다. 속에 맺히는 것은 두 줄이 같은 것을 말한다
 * - 겉의 온도 = 방 − (방 − 맞은쪽) × 방 쪽 표면 열저항 ÷ 온 열저항. 방의 이슬점보다 낮으면 맺힌다. 켜의 차례를 몰라도, 습기 저항을 몰라도 겉은 안다: 겉을 모르는 까닭과 속을 모르는 까닭을 따로 말한다
 * - 표면 열저항: 방 쪽은 두 쪽 다 안쪽의 값이다. 바닥판은 그때 열이 가는 쪽(위로 0.10 · 아래로 0.17 따위 — 넣은 값)을 달마다 고른다. 땅에 닿은 쪽은 넣은 값이 없으면 0이다
 * - 부위에 넣은 열관류율이 있으면 겉은 그것으로 본다. 켜를 모르는 벽은 파일에 적힌 열관류율이 있으면 그것으로 겉만 본다
 * - 온도를 셈할 방(「=」): 둘레의 면과 창과 문, ψ를 넣은 이음, 넣은 환기로 드나드는 열이 0이 되는 온도다. 그런 방끼리 닿아 있으면 함께 푼다. 둘레에 열관류율을 모르는 면이나 벽 없이 트인 면이나 방으로 적히지 않은 데에 닿은 면이 하나라도 있으면 모르는 것이다
 * - 땅의 습도를 넣지 않으면 땅에 닿은 면은 겉만 본다. 이음은 온도 계수 f를 넣은 것만, 겉만 본다
 * - 창과 문과 유리벽은 열관류율을 아는 것만, 겉만 본다(120차 — dewpanes.ts). 값이 없는 것은 넓이만 말한다
 * - 굽은 벽은 켜를 쌓는 쪽을 한 자리에서만 알아, 앞뒤로 같은 켜가 아니면 속을 모른다고 한다
 * - 일의 양: 방의 면의 수 × 달. 온도를 셈할 방의 수의 세제곱
 */
import type { ExpressId } from '../contracts';
import type { CutHost } from './cutjobs';
import type { Climate, DewSet } from './dewbook';
import { type Face, faceOf, type PaneKind, paneKinds, type PanePart, panesOf, type PaneWhat } from './dewpanes';
import { type DewSolved, even, type Lack, skinOf, solveDew, studsIn } from './dewjobs';
import { AIR_HEAT } from './lossbook';
import type { LossPlace } from './lossgauge';
import type { LossParts } from './lossjobs';
import { airFor, type RoomAir, type RoomDewSet } from './roomdewbook';
import { type Film, plainStuff, type Layer, type Seam, SEAMS, solve, type ThermSet } from './thermbook';
import { uiText } from './screen';

/** 모르는 까닭: 결로 보기의 것에, 방의 조건 · 밖의 조건 · 땅의 온도 · 땅의 습도 · 셈하지 못한 방의 온도 · 창과 문의 열관류율을 더한 것 */
export type RoomLack = Lack | 'room' | 'out' | 'earth' | 'soil' | 'calc' | 'value';
export interface RoomWhy {
  why: RoomLack;
  names: string[];
}
export type RoomPart = 'wall' | 'ceil' | 'floor' | Seam | PanePart;
/** 방 하나의 면 한 갈래 */
export interface RoomSide {
  /** parts.rooms의 차례 */
  room: number;
  part: RoomPart;
  /** 창과 문과 유리벽이면 온 것인지 유리인지 틀인지 */
  what?: PaneWhat;
  /** 그 열관류율(W/(m²·K)) */
  u?: number;
  to: 'air' | 'ground' | 'room';
  other?: number;
  /** 맞은쪽에서 이 방으로 놓은 부재들의 번호와 켜들. 켜를 모르면 null */
  name: string;
  layers: Layer[] | null;
  /** m². 이음은 길이(m) */
  area: number;
  ids: ExpressId[];
  places: LossPlace[];
  /** 겉을 모르는 까닭과, 속을 모르는 까닭(겉의 것까지) */
  lacks: RoomWhy[];
  deep: RoomWhy[];
  /** 때마다의 겉의 온도와 방의 이슬점, 맺히는 때들, 가장 가까운(또는 가장 많이 넘은) 때 */
  face?: Face;
  solved?: DewSolved;
}
/** 온도를 셈한 방 */
export interface RoomFloat {
  room: number;
  t?: number[];
  lacks: { text: string; area: number }[];
}
export interface RoomDewFound {
  parts: LossParts;
  set: RoomDewSet;
  dew: DewSet;
  therm: ThermSet;
  monthly: boolean;
  /** 방마다의 줄(조건을 넣지 않았으면 없다)과 때마다의 온도와 습도(비) */
  airs: { row?: RoomAir; t?: number[]; h?: number[] }[];
  floats: RoomFloat[];
  sides: RoomSide[];
  /** 방에 닿은 창과 문과 유리벽의 번호들(값을 넣지 않은 것까지) */
  lights: PaneKind[];
  /** 보지 않은 면의 넓이: 값을 넣지 않은 창과 문과 유리벽 · 벽 없이 트인 데 · 방으로 적히지 않은 데 */
  left: { room: number; hole: number; open: number; blank: number }[];
  /** 값을 넣지 않아 보지 않은 이음의 길이 */
  unset: { seam: Seam; long: number }[];
}

/** 두 쪽의 표면 열저항의 칸: [맞은쪽, 방 쪽]. 바닥판은 방이 더 더우면(warm) 천장으로는 위로, 바닥으로는 아래로 간다 */
function filmsOf({ part, to }: Pick<RoomSide, 'part' | 'to'>, warm: boolean): [Film, Film] {
  const own: Film = part === 'ceil' ? (warm ? 'roof' : 'floor') : part === 'floor' ? (warm ? 'floor' : 'roof') : 'wall';
  return [to === 'room' ? own : to, own];
}

/** 연립방정식을 소거로 푼다 */
export function solved(a: number[][], b: number[]): number[] | null {
  const n = b.length;
  const m = a.map((r, i) => [...r, b[i]!]);
  for (let k = 0; k < n; k++) {
    let best = k;
    for (let i = k + 1; i < n; i++) if (Math.abs(m[i]![k]!) > Math.abs(m[best]![k]!)) best = i;
    if (!(Math.abs(m[best]![k]!) > 1e-12)) return null;
    [m[k], m[best]] = [m[best]!, m[k]!];
    for (let i = 0; i < n; i++) {
      if (i === k) continue;
      const f = m[i]![k]! / m[k]![k]!;
      if (f) for (let j = k; j <= n; j++) m[i]![j]! -= f * m[k]![j]!;
    }
  }
  return m.map((r, i) => r[n]! / r[i]!);
}

/** 모은 면들. 넣은 값은 보지 않는다 */
interface Raw extends Omit<RoomSide, 'lacks' | 'deep'> {
  odd: Set<Lack>;
  told?: number;
}
/** 방 하나의 창이나 문의 한 번호. told는 파일에 적힌 열관류율, flat이면 천장에 난 것 */
interface Light extends Pick<RoomSide, 'room' | 'to' | 'other' | 'area' | 'ids' | 'places'> {
  part: PanePart;
  mark: string;
  told?: number;
  flat: boolean;
}
export function roomSides(host: Pick<CutHost, 'tree' | 'over' | 'index'>, parts: LossParts): { sides: Raw[]; panes: Light[]; left: RoomDewFound['left'] } {
  const { rooms, colds, rows: skins, therm: base, parts: { pieces, holes, said } } = parts;
  const panes: Light[] = [];
  const framed = studsIn(host);
  const sides: Raw[] = [];
  const left: RoomDewFound['left'] = [];
  rooms.forEach(({ shape }, room) => {
    const by = new Map<string, Raw>();
    const lights = new Map<string, Light>();
    const gone = { room, hole: 0, open: 0, blank: 0 };
    left.push(gone);
    for (const f of shape.faces) {
      if (f.to === 'seam') continue;
      if (f.to === 'blank') {
        gone.blank += f.area;
        continue;
      }
      const kind = f.to === 'skin' ? base.rows[skins[f.skin]!]!.kind : undefined;
      if (f.to === 'hole' || kind?.part === 'glass') {
        const h = f.to === 'hole' ? holes[f.hole]! : undefined;
        const cold = f.to === 'hole' ? (f.room === undefined ? colds[f.hole]! : 'cool') : kind!.cold;
        const [mark, part] = h ? [h.mark, h.door ? ('door' as const) : ('window' as const)] : [kind!.key, 'glass' as const];
        const told = h ? said.get(h.id)?.u : kind!.told.length === 1 ? kind!.told[0] : undefined;
        const to = f.to === 'hole' && f.room !== undefined ? 'room' : cold === 'ground' ? 'ground' : 'air';
        const other = f.to === 'hole' ? f.room : undefined;
        const key = [part, to, other ?? '', mark, told ?? '', f.way].join(' ');
        const own = lights.get(key) ?? { room, part, to, ...(other === undefined ? {} : { other }), mark, ...(told === undefined ? {} : { told }), flat: f.way !== 'wall', area: 0, ids: [], places: [] };
        lights.set(key, own);
        own.area += f.area;
        if (f.place) own.places.push(f.place);
        for (const id of h ? [h.id] : kind!.ids) if (!own.ids.includes(id)) own.ids.push(id);
        continue;
      }
      if (!('stack' in f) || !f.stack || !f.place) {
        gone.hole += f.area;
        continue;
      }
      if (!f.stack.length) {
        if (f.to === 'room') gone.open += f.area;
        else gone.blank += f.area;
        continue;
      }
      const part: RoomPart = f.way === 'wall' ? 'wall' : f.way === 'up' ? 'ceil' : 'floor';
      const odd = new Set<Lack>();
      const n = f.way === 'wall' ? f.place.n : ([0, 0, f.way === 'up' ? 1 : -1] as const);
      // 방에서 맞은쪽으로 지나며
      const layers = f.stack.flatMap((x): Layer[] => {
        if (x < 0) return [{ name: '', thick: 0 - x, air: true }];
        const { layers: own, way, spot, id } = pieces[x]!;
        if (framed(id)) odd.add('stud');
        if (!own?.length || own.some((l) => !Number.isFinite(l.thick))) {
          odd.add('layers');
          return [];
        }
        if (own.some((l) => l.flow)) odd.add('flow');
        if (own.length < 2 || even(own)) return own;
        const d = way && !spot ? way[0] * n[0] + way[1] * n[1] + way[2] * n[2] : 0;
        if (Math.abs(d) < 0.5) odd.add('side');
        return d < 0 ? [...own].reverse() : own;
      }).reverse();
      const bodies = f.stack.filter((x) => x >= 0);
      const name = [...f.stack].reverse().map((x) => (x < 0 ? `${uiText('공기층')} ${Math.round(-x * 1000)}` : pieces[x]!.mark)).join(' + ');
      const told = bodies.length === 1 ? said.get(pieces[bodies[0]!]!.id)?.u : undefined;
      const to = f.to === 'room' ? 'room' : kind!.cold === 'ground' ? 'ground' : 'air';
      const key = JSON.stringify([part, to, f.to === 'room' ? f.room : -1, name, told ?? null, [...odd].sort(), odd.has('layers') ? null : layers.map((l) => [l.air ? 'air' : l.bare ? 'bare' : plainStuff(l.name)])]);
      // 같은 켜라도 두께가 다르면 다른 갈래다
      const same = [...by].find(([k, o]) => k.startsWith(`${key} `) && (o.layers === null || o.layers.every((l, i) => Math.abs(l.thick - layers[i]!.thick) < 1e-4)))?.[1];
      const own = same ?? { room, part, to, ...(f.to === 'room' ? { other: f.room } : {}), name, layers: odd.has('layers') ? null : layers, area: 0, ids: [], places: [], odd, ...(told === undefined ? {} : { told }) };
      if (!same) by.set(`${key} ${by.size}`, own);
      own.area += f.area;
      own.places.push(f.place);
      for (const x of bodies) if (!own.ids.includes(pieces[x]!.id)) own.ids.push(pieces[x]!.id);
    }
    sides.push(...by.values());
    panes.push(...lights.values());
  });
  return { sides, panes, left };
}

/** 넣은 값으로 셈한다 */
export function roomDewsOf(host: Pick<CutHost, 'tree' | 'over' | 'index'>, parts: LossParts, set: RoomDewSet, dew: DewSet, therm: ThermSet): RoomDewFound {
  const { rooms, colds, rows: skins, therm: base, parts: { holes, known, damp, said } } = parts;
  const { sides: raw, panes, left } = roomSides(host, parts);
  const titles = rooms.map((r) => r.title || `#${r.room.id}`);
  const airs: RoomDewFound['airs'] = rooms.map(({ room }) => ((row) => (row ? { row } : {}))(airFor(set.rooms, { number: room.fact.number, name: room.fact.name })));
  const { outT, outH } = dew;
  const lists = [outT, outH, set.earthT, set.earthH, ...airs.flatMap(({ row }) => (row ? [row.t ?? undefined, row.h] : []))];
  const monthly = lists.some((l) => l?.length === 12);
  const times = Array.from({ length: monthly ? 12 : 1 }, (_, m) => m);
  const at = (l: readonly number[], m: number): number => l[l.length === 12 ? m : 0]!;
  for (const a of airs) if (a.row) (a.h = times.map((m) => at(a.row!.h, m) / 100)), a.row.t && (a.t = times.map((m) => at(a.row!.t!, m)));

  // ───────── 켜의 열저항 ─────────
  /** 열저항(표면을 뺀 것)이나 넣은 열관류율. 모르면 까닭 */
  const bare = raw.map((s): { r?: number; u?: number; lacks: RoomWhy[]; deep: RoomWhy[]; sheets: readonly { r: number; sd: number }[] } => {
    const { skin, lacks } = skinOf({ part: 'wall', layers: s.layers }, dew, { ...therm, film: { wall: 0, air: 0 } }, known, damp);
    const never = [...s.odd].filter((w) => w !== 'side').map((why): RoomWhy => ({ why, names: [] }));
    const warm = [...never, ...lacks.filter((l) => l.why === 'lambda' || (l.why === 'gap' && therm.gap === undefined))];
    const deep = [...never, ...(s.odd.has('side') ? [{ why: 'side' as const, names: [] }] : []), ...lacks];
    const u = solve(s.layers, { key: s.name, part: s.part === 'wall' ? 'wall' : s.part === 'ceil' ? 'roof' : 'floor', cold: s.to === 'room' ? 'cool' : s.to }, therm, known, s.told);
    const back = s.to === 'room' ? therm.given?.[s.name.split(' + ').reverse().join(' + ')] : undefined;
    const own = u.by === 'given' ? u.u : back !== undefined ? back : warm.length && u.by === 'file' ? u.u : undefined;
    if (own !== undefined && !s.odd.has('flow') && !s.odd.has('stud')) return { u: own, lacks: [], deep, sheets: skin.sheets };
    return { ...(warm.length ? {} : { r: skin.sheets.reduce((v, l) => v + l.r, 0) }), lacks: warm, deep, sheets: skin.sheets };
  });
  const film = (k: Film): number | undefined => therm.film?.[k] ?? (k === 'ground' ? 0 : undefined);
  /** 두 쪽의 온도에서 표면 열저항들. 없으면 그 칸 */
  const skinsAt = (s: Pick<RoomSide, 'part' | 'to'>, ti: number, te: number): [number, number] | Film => {
    const names = filmsOf(s, ti >= te);
    const own = names.map(film);
    const none = own.findIndex((v) => v === undefined);
    return none < 0 ? (own as [number, number]) : names[none]!;
  };

  // ───────── 온도를 셈할 방 ─────────
  const floats: RoomFloat[] = [];
  const loose = airs.flatMap((a, i) => (a.row && !a.row.t ? [i] : []));
  if (loose.length) {
    const spot = new Map(loose.map((r, i) => [r, i]));
    /** 방마다 드나드는 데들: h(W/K) 또는 표면을 뺀 열저항과 넓이 */
    interface Way {
      to: 'air' | 'ground' | number;
      h?: number;
      side?: number;
    }
    const ways = loose.map((): Way[] => []);
    const bad = loose.map((): RoomFloat['lacks'] => []);
    raw.forEach((s, k) => {
      const i = spot.get(s.room);
      if (i === undefined) return;
      const { u, lacks } = bare[k]!;
      const films = lacks.length || u !== undefined ? '' : ([true, false].map((w) => filmsOf(s, w)).flat().find((f) => film(f) === undefined) ?? '');
      if (lacks.length || films) bad[i]!.push({ text: `${s.name} — ${lacks.length ? lacks.map((l) => [l.why, ...l.names].join(' ')).join(', ') : `film ${films}`}`, area: s.area });
      else ways[i]!.push({ to: s.to === 'room' ? s.other! : s.to, ...(u !== undefined ? { h: u * s.area } : { side: k }) });
    });
    loose.forEach((room, i) => {
      const gone = left[room]!;
      if (gone.blank > 0.05) bad[i]!.push({ text: 'blank', area: gone.blank });
      if (gone.open > 0.05) bad[i]!.push({ text: 'open', area: gone.open });
      for (const f of rooms[room]!.shape.faces) {
        const kind = f.to === 'skin' ? base.rows[skins[f.skin]!]!.kind : undefined;
        if (f.to !== 'hole' && kind?.part !== 'glass') continue;
        const h = f.to === 'hole' ? holes[f.hole]! : undefined;
        const cold = f.to === 'hole' ? (f.room === undefined ? colds[f.hole]! : 'cool') : kind!.cold;
        const { u } = h ? solve(null, { key: h.mark, part: h.door ? 'door' : 'window', cold }, therm, known, said.get(h.id)?.u) : solve(kind!.layers, kind!, therm, known, kind!.told.length === 1 ? kind!.told[0] : undefined);
        if (u === undefined) bad[i]!.push({ text: `${h?.mark ?? kind!.name} — u`, area: f.area });
        else ways[i]!.push({ to: f.to === 'hole' && f.room !== undefined ? f.room : cold === 'ground' ? 'ground' : 'air', h: u * f.area });
      }
      for (const { seam, long } of rooms[room]!.shape.seams) ((psi) => psi && ways[i]!.push({ to: 'air', h: psi * long }))(therm.psi?.[base.found.seams[seam]!.seam]);
      if (set.change === undefined) bad[i]!.push({ text: 'change', area: 0 });
      else if (set.change) ways[i]!.push({ to: 'air', h: rooms[room]!.shape.volume * set.change * AIR_HEAT });
    });
    // 맞은쪽의 온도를 모르면 이 방도 모른다. 모르는 셈할 방에 닿은 것도 그렇다
    ways.forEach((l, i) => l.forEach(({ to }) => {
      const none = to === 'air' ? (outT ? '' : 'out') : to === 'ground' ? (set.earthT ? '' : 'earth') : !airs[to]!.row ? `room ${titles[to]}` : '';
      if (none && !bad[i]!.some((b) => b.text === none)) bad[i]!.push({ text: none, area: 0 });
    }));
    for (let more = true; more; ) {
      more = false;
      ways.forEach((l, i) => {
        if (bad[i]!.length) return;
        const near = l.find(({ to }) => typeof to === 'number' && spot.has(to) && bad[spot.get(to)!]!.length);
        if (near) (bad[i]!.push({ text: `calc ${titles[near.to as number]}`, area: 0 }), (more = true));
      });
    }
    const fine = loose.flatMap((_, i) => (bad[i]!.length ? [] : [i]));
    const place = new Map(fine.map((i, k) => [loose[i]!, k]));
    const out = fine.map((): number[] => []);
    for (const m of times) {
      let now = fine.map(() => at(outT ?? set.earthT ?? [0], m));
      // 바닥판의 표면 열저항은 어느 쪽이 더운지에 달렸다: 바뀌지 않을 때까지
      for (let turn = 0; turn < 40; turn++) {
        const a = fine.map(() => fine.map(() => 0));
        const b = fine.map(() => 0);
        fine.forEach((i, k) => {
          for (const w of ways[i]!) {
            const far = typeof w.to === 'number' ? place.get(w.to) : undefined;
            const te = w.to === 'air' ? at(outT!, m) : w.to === 'ground' ? at(set.earthT!, m) : far === undefined ? airs[w.to]!.t![m]! : now[far]!;
            let h = w.h;
            if (h === undefined) {
              const s = raw[w.side!]!;
              const [e, f] = skinsAt(s, now[k]!, te) as [number, number];
              h = s.area / (e + bare[w.side!]!.r! + f);
            }
            a[k]![k]! += h;
            if (far === undefined) b[k]! += h * te;
            else a[k]![far]! -= h;
          }
        });
        const next = solved(a, b);
        if (!next) break;
        const still = next.every((v, k) => Math.abs(v - now[k]!) < 1e-9);
        now = next;
        if (still) break;
      }
      now.forEach((v, k) => out[k]!.push(v));
    }
    loose.forEach((room, i) => {
      const k = place.get(room);
      floats.push({ room, lacks: bad[i]!, ...(k === undefined ? {} : { t: out[k]! }) });
      if (k !== undefined) airs[room]!.t = out[k]!;
    });
  }

  // ───────── 면마다 ─────────
  /** 두 쪽의 온도를 모르는 까닭들 */
  const airLacks = (s: Pick<RoomSide, 'room' | 'to' | 'other'>): RoomWhy[] => {
    const none: RoomWhy[] = [];
    const lack = (why: RoomLack, name = ''): void => {
      const was = none.find((x) => x.why === why);
      if (was) was.names.includes(name) || was.names.push(name);
      else none.push({ why, names: name ? [name] : [] });
    };
    for (const i of [s.room, ...(s.to === 'room' ? [s.other!] : [])]) if (!airs[i]!.row) lack('room', titles[i]);
    else if (!airs[i]!.t) lack('calc', titles[i]);
    if (s.to === 'air' && !outT) lack('out');
    if (s.to === 'ground' && !set.earthT) lack('earth');
    return none;
  };
  const farAt = (s: Pick<RoomSide, 'to' | 'other'>, m: number): number => (s.to === 'air' ? at(outT!, m) : s.to === 'ground' ? at(set.earthT!, m) : airs[s.other!]!.t![m]!);
  const sides = raw.map(({ odd: _, told: __, ...s }, k): RoomSide => {
    const { r, u, lacks, deep, sheets } = bare[k]!;
    const own = airs[s.room]!;
    const none = airLacks(s);
    const soil: RoomWhy[] = s.to === 'ground' && !set.earthH ? [{ why: 'soil', names: [] }] : s.to === 'air' && !outH && outT ? [{ why: 'out', names: [] }] : [];
    const side: RoomSide = { ...s, lacks: [...lacks, ...none], deep: [...deep, ...none, ...soil] };
    if (none.length) return side;
    const te = times.map((m) => farAt(s, m));
    const films = times.map((m) => skinsAt(s, own.t![m]!, te[m]!));
    const missing = films.find((f): f is Film => typeof f === 'string');
    if (missing !== undefined) return ((why) => ({ ...side, lacks: [...side.lacks, why], deep: [...side.deep, why] }))({ why: 'film' as const, names: [missing] });
    if (!side.lacks.length) {
      const t = times.map((m) => ((f) => own.t![m]! - ((own.t![m]! - te[m]!) * f[1]) * (u ?? 1 / (f[0] + r! + f[1])))(films[m] as [number, number]));
      side.face = faceOf(t, own.t!, own.h!);
    }
    if (!side.deep.length) {
      const he = (m: number): number => (s.to === 'air' ? at(outH!, m) / 100 : s.to === 'ground' ? at(set.earthH!, m) / 100 : airs[s.other!]!.h![m]!);
      const list = times.map((m): Climate => ({ ti: own.t![m]!, hi: own.h![m]!, te: te[m]!, he: he(m), films: films[m] as [number, number] }));
      side.solved = solveDew({ sheets, rse: 0, rsi: 0 }, { list, monthly });
    }
    return side;
  });
  // 창과 문과 유리벽: 열관류율을 아는 것만, 겉만
  for (const { mark, told, flat, ...p } of panes) {
    const { u: whole } = solve(null, { key: mark, part: p.part, cold: p.to === 'room' ? 'cool' : p.to }, therm, known, told);
    const list = panesOf(dew, { part: p.part, mark }, whole);
    if (!list.length) left[p.room]!.hole += p.area;
    const none = list.length ? airLacks(p) : [];
    for (const { what, u } of list) {
      const own = airs[p.room]!;
      const side: RoomSide = { ...p, what, ...(u === undefined ? {} : { u }), name: mark, layers: null, lacks: [...(u === undefined ? [{ why: 'value' as const, names: [] }] : []), ...none], deep: [] };
      sides.push(side);
      if (side.lacks.length) continue;
      const te = times.map((m) => farAt(p, m));
      const films = times.map((m) => skinsAt({ part: flat ? 'ceil' : 'wall', to: p.to }, own.t![m]!, te[m]!));
      const missing = films.find((f): f is Film => typeof f === 'string');
      if (missing !== undefined) side.lacks.push({ why: 'film', names: [missing] });
      else side.face = faceOf(times.map((m) => own.t![m]! - (own.t![m]! - te[m]!) * (films[m] as [number, number])[1] * u!), own.t!, own.h!);
    }
  }
  // 이음: 온도 계수를 넣은 것만
  const unset = new Map<Seam, number>();
  rooms.forEach(({ shape }, room) => {
    const by = new Map<Seam, number>();
    for (const { seam, long } of shape.seams) ((k) => by.set(k, (by.get(k) ?? 0) + long))(base.found.seams[seam]!.seam);
    for (const seam of SEAMS) {
      const long = by.get(seam);
      if (!long) continue;
      const f = set.f?.[seam];
      if (f === undefined) {
        unset.set(seam, (unset.get(seam) ?? 0) + long);
        continue;
      }
      const own = airs[room]!;
      const lacks: RoomWhy[] = [...(!own.row ? [{ why: 'room' as const, names: [titles[room]!] }] : !own.t ? [{ why: 'calc' as const, names: [titles[room]!] }] : []), ...(outT ? [] : [{ why: 'out' as const, names: [] }])];
      sides.push({ room, part: seam, to: 'air', name: '', layers: null, area: long, ids: [], places: [], lacks, deep: [], ...(lacks.length ? {} : { face: faceOf(times.map((m) => ((te) => te + f * (own.t![m]! - te))(at(outT!, m))), own.t!, own.h!) }) });
    }
  });
  return { parts, set, dew, therm, monthly, airs, floats, sides, lights: paneKinds(panes), left, unset: SEAMS.flatMap((seam) => ((long) => (long ? [{ seam, long }] : []))(unset.get(seam))) };
}
