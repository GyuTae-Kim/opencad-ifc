/**
 * 행거마다 받는 무게(130차, 순수 — DOM 없음): 놓은 행거의 자리와 사람이 넣은 1 m의 무게에서 셈한다. 자리는 hangjobs.ts, 넣은 값은 hangbook.ts, 표는 hangsheet.ts.
 *
 * - 이웃한 두 행거의 사이는 두 행거에 걸친 것으로 본다: 고르게 무거우면 반씩이고, 밸브처럼 한 자리의 무게는 가까운 쪽이 더 받는다(거리에 거꾸로). 끝에서 마지막 행거까지는 그 행거가 모두 받는다
 * - 꺾인 이음쇠에서는 두 쪽을 편 길이로 본다. 셋 넘게 만나면 저마다의 첫 행거까지의 거리에 거꾸로 나눈다. 곧게 지나는 본관에서 갈라진 가지는 첫 행거까지의 사이의 절반을 본관의 그 자리에 얹는다
 * - 행거를 달지 않은 짧은 토막은 양쪽의 이음으로 넘긴다
 * - 이음쇠와 밸브: 무게를 넣었으면 그 자리에 얹고, 넣지 않았으면 그 길이만큼 관이 이어진 것으로 본다(크기가 다르면 무거운 쪽)
 * - 무게를 모르는 관이 걸친 행거는 셈하지 않는다(blind). 행거를 놓지 않은 줄에 이어진 행거는 그 줄의 무게가 빠졌다고 적는다(open)
 * - 관이 여러 행거에 이어져 지나며 어느 하나에 더 쏠리는 것과, 흔들림과 물이 흐르는 힘은 보지 않는다
 * - 일의 양: 관과 행거의 수, 이음에서 넘기는 걸음의 수
 */
import type { ExpressId } from '../contracts';
import { namedIn } from './checkbook';
import { type LoadRow, perMetre, rowFor } from './hangbook';
import type { HangOne, HangsFound } from './hangjobs';
import { toLine } from './hangtie';

export interface HangLoad {
  /** 받는 무게(kg). 모르면 없다 */
  kg?: number;
  /** 받아도 되는 무게(kg) */
  most?: number;
  over?: true;
  /** 행거를 놓지 않은 줄이 이어져 그 무게가 빠졌다 */
  open?: true;
}
export interface LoadsOn {
  /** 받치는 행거가 없는 무게(kg) */
  lost: number;
  /** 무게의 줄에 맞지 않은 관의 수와, 무게를 넣지 않은 이음쇠와 밸브의 수 */
  bare: number;
  plain: number;
  /** 따로 얹은 것들 */
  put: { id: ExpressId; kg: number }[];
  /** 쓰이지 않은 줄의 말 */
  idle: string[];
}
/** 무게(kg), 무게를 모르는 길이, 행거를 놓지 않은 줄이 이어진 몫 */
type Mass = [kg: number, blind: number, open: number];
interface Stop {
  t: number;
  /** 행거의 차례나, 이음의 차례 */
  hang?: number;
  joint?: number;
}
const TINY = 1e-9;

export function loadsOn({ site: { runs, lines, joints, extras }, set, results, ties }: HangsFound): LoadsOn {
  const used = new Set<object>();
  const hung = new Map(results.map((r) => [r.line, r]));
  const rows = new Map<number, LoadRow | undefined>();
  const rowOf = (run: number): LoadRow | undefined => {
    if (!rows.has(run)) rows.set(run, ((r) => (r && used.add(r), r))(rowFor(set.loads, runs[run]!)));
    return rows.get(run);
  };
  const heavy = (run: number): number | undefined => ((r) => (r ? perMetre(r, runs[run]!) : undefined))(rowOf(run));
  const heft = extras.map((x) => ((r) => (r && used.add(r), r?.kg))(set.hefts?.find((r) => namedIn(r.what, x.words))));

  const masses: Mass[] = [];
  const posts: { one: HangOne; line: number }[] = [];
  const stops = new Map<number, Stop[]>();
  for (const [i, r] of hung) {
    const { ends, long } = lines[i]!;
    stops.set(i, [
      ...(ends[0].joint < 0 ? [] : [{ t: 0 - ends[0].arm, joint: ends[0].joint }]),
      ...r.at.map((one): Stop => ({ t: one.t, hang: (masses.push([0, 0, 0]), posts.push({ one, line: i }) - 1) })),
      ...(ends[1].joint < 0 ? [] : [{ t: long + ends[1].arm, joint: ends[1].joint }]),
    ]);
  }
  const pend = joints.map((): Mass => [0, 0, 0]);
  /** 넘길 것이 있는 이음들 */
  const queue = new Set<number>();
  const lost: Mass = [0, 0, 0];
  const give = (to: Stop | undefined, m: Readonly<Mass>, part: number): void => {
    const own = !to ? lost : to.hang !== undefined ? masses[to.hang]! : pend[to.joint!]!;
    if (to?.joint !== undefined) queue.add(to.joint);
    m.forEach((v, k) => (own[k]! += v * part));
  };
  /** 줄의 자리 t에 얹는다: 앞뒤의 받치는 데에 거리에 거꾸로 */
  const put = (line: number, t: number, m: Readonly<Mass>): void => {
    const l = stops.get(line);
    if (!l) return;
    const k = l.findIndex((s) => s.t >= t);
    if (k <= 0) return give(k ? l.at(-1) : l[0], m, 1);
    const [a, b] = [l[k - 1]!, l[k]!];
    const share = b.t - a.t > TINY ? (b.t - t) / (b.t - a.t) : 0.5;
    give(a, m, share);
    give(b, m, 1 - share);
  };
  /** from에서 to까지 고르게 놓인 무게 */
  const spread = (line: number, from: number, to: number, kgm: number | undefined): void => {
    const cuts = [from, ...stops.get(line)!.map((s) => s.t).filter((t) => t > from + TINY && t < to - TINY), to];
    for (let i = 1; i < cuts.length; i++) ((a, b) => b > a && put(line, (a + b) / 2, kgm === undefined ? [0, b - a, 0] : [kgm * (b - a), 0, 0]))(cuts[i - 1]!, cuts[i]!);
  };
  const more = (a: number | undefined, b: number | undefined): number | undefined => (a === undefined || b === undefined ? undefined : Math.max(a, b));
  /** 무게를 넣은 것이 든 이음과 토막의 사이는 관의 길이로 세지 않는다 */
  const told = new Set(extras.flatMap((x, i) => (heft[i] === undefined ? [] : x.joint === undefined ? [`${x.line} ${x.gap?.[0]}`, `m${x.line} ${x.t}`] : [`j${x.joint}`])));
  for (const i of hung.keys()) {
    const { pieces, ends, long } = lines[i]!;
    pieces.forEach((p, k) => {
      const [own, next] = [heavy(p.run), pieces[k + 1]];
      spread(i, p.from, p.to, own);
      if (next && next.from > p.to && !told.has(`${i} ${p.to}`)) spread(i, p.to, next.from, more(own, heavy(next.run)));
    });
    for (const e of [0, 1] as const) {
      const { joint, arm } = ends[e];
      if (joint < 0 || joints[joint]!.tap || told.has(`j${joint}`) || joints[joint]!.mains.some((l, k) => told.has(`m${l} ${joints[joint]!.spots[k]}`))) continue;
      e ? spread(i, long, long + arm, heavy(pieces.at(-1)!.run)) : spread(i, 0 - arm, 0, heavy(pieces[0]!.run));
    }
  }
  extras.forEach((x, i) => heft[i] !== undefined && (x.joint === undefined ? put(x.line!, x.t!, [heft[i]!, 0, 0]) : give({ t: 0, joint: x.joint }, [heft[i]!, 0, 0], 1)));
  // 행거를 놓지 않은 줄이 이어진 이음
  joints.forEach((j, n) => j.arms.some((a) => !hung.has(a.line)) && give({ t: 0, joint: n }, [0, 0, 1], 1));
  /** 이음에서 첫 받치는 데까지 */
  const ways = joints.map((j, n) => (j.mains.length ? [] : j.arms.flatMap(({ line, end }) => {
    const l = stops.get(line);
    const next = l && (end ? l.at(-2) : l[1]);
    return next && next.joint !== n ? [{ to: next, by: 1 / Math.max(1e-6, Math.abs(next.t - (end ? l.at(-1)! : l[0]!).t)) }] : [];
  })));
  for (let step = 0, most = 1000 + 200 * joints.length; queue.size; step++) {
    const n: number = queue.values().next().value!;
    queue.delete(n);
    const m = pend[n]!;
    if (m.every((v) => v < TINY)) continue;
    pend[n] = [0, 0, 0];
    const { mains, spots } = joints[n]!;
    if (mains.length) mains.forEach((l, k) => put(l, spots[k]!, m.map((v) => v / mains.length) as Mass));
    else {
      const all = ways[n]!.reduce((s, w) => s + w.by, 0);
      // 받치는 데가 없거나 끝없이 도는 것
      if (!all || step > most) give(undefined, m, 1);
      else for (const w of ways[n]!) give(w.to, m, w.by / all);
    }
  }

  // ───────── 행거마다 ─────────
  const sums = new Map<HangOne, { m: Mass; most: number | undefined }>();
  posts.forEach(({ one, line }, k) => {
    const tie = one.tie === undefined ? undefined : ties[one.tie]!;
    const arm = tie?.arms.find((a) => a.line === line);
    const own = !tie || !arm ? one : tie.at.reduce((a, b) => (Math.abs(toLine(arm, b.t) - one.t) < Math.abs(toLine(arm, a.t) - one.t) ? b : a));
    const sum = sums.get(own) ?? sums.set(own, { m: [0, 0, 0], most: tie ? set.bearTie : (rowOf(one.run)?.most ?? set.bear) }).get(own)!;
    masses[k]!.forEach((v, i) => (sum.m[i]! += v));
  });
  for (const [one, { m: [kg, blind, open], most }] of sums) one.load = { ...(blind > TINY ? {} : { kg }), ...(most === undefined ? {} : { most }), ...(blind <= TINY && most !== undefined && kg > most * (1 + 1e-9) ? { over: true as const } : {}), ...(open > TINY ? { open: true as const } : {}) };
  const near = extras.map((x) => (x.joint === undefined ? hung.has(x.line!) : joints[x.joint]!.arms.some((a) => hung.has(a.line))));
  return {
    lost: lost[0], bare: [...hung.keys()].reduce((n, i) => n + lines[i]!.pieces.filter((p) => heavy(p.run) === undefined).length, 0), plain: extras.filter((_, i) => near[i] && heft[i] === undefined).length,
    put: extras.flatMap((x, i) => (near[i] && heft[i] !== undefined ? [{ id: x.id, kg: heft[i]! }] : [])), idle: [...(set.loads ?? []), ...(set.hefts ?? [])].filter((r) => !used.has(r)).map((r) => r.what),
  };
}
