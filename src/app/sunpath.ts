/**
 * 해의 자리(112차, 순수 — DOM 없음): 날과 시각과 위도와 경도에서 해의 적위 · 균시차 · 시간각 · 높이와 방위. 창에 드는 때를 셈하는 것은 sungauge.ts.
 *
 * - 식: 미국 해군 천문대(USNO)의 「Computing Approximate Solar Coordinates」(112차에 읽음). 평균 근점 이각 g, 평균 황경 q, 겉보기 황경 L, 황도 경사 e에서 적경과 적위를, 균시차는 q/15 − 적경에서 낸다. 거기 적힌 정확도는 2000년에서 앞뒤 200년 안에서 1분각쯤이다
 * - 시각은 셋을 가른다: 고른 시간대의 표준시(시계의 시각), 세계시, 진태양시(그 자리에서 해가 자오선에 오는 때가 12시). 진태양시 = 세계시 + 경도 ÷ 15 + 균시차. 서울(동경 127°)의 한국 표준시 정오는 진태양시로 11시 28분쯤 + 균시차라 해가 정남에 있지 않다
 * - 방위는 진북에서 시계 방향, 높이는 지평선에서 잰 각이다. 대기의 굴절은 넣지 않는다(지평선에서 0.5°쯤 높아 보인다)
 * - 날은 1970-01-01부터 센 수(plandays.ts)이고 그 자리의 날이다. 시각은 0 ~ 24의 시
 * - 천문의 네 날: 황경이 0° · 90° · 180° · 270°가 되는 때가 든 그 자리의 날이다. 남반구에서도 이름은 북반구의 것이고 달을 함께 적는다
 */
import type { Day } from './plandays';

const RAD = Math.PI / 180;
const wrap = (v: number, by: number): number => ((v % by) + by) % by;
/** 1970-01-01의 세계시 0시에서 J2000.0(2000-01-01 12시)까지의 날 */
const J2000 = 10_957.5;

/** 적위와 황경(도)과 균시차(시). at은 1970년부터의 세계시(날) */
export function sunAt(at: number): { decl: number; long: number; eot: number } {
  const d = at - J2000;
  const g = (357.529 + 0.98560028 * d) * RAD;
  const q = 280.459 + 0.98564736 * d;
  const long = q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g);
  const e = (23.439 - 0.00000036 * d) * RAD;
  const ra = Math.atan2(Math.cos(e) * Math.sin(long * RAD), Math.cos(long * RAD)) / RAD;
  return { decl: Math.asin(Math.sin(e) * Math.sin(long * RAD)) / RAD, long: wrap(long, 360), eot: (wrap(q - ra + 180, 360) - 180) / 15 };
}

/** 자리와 시각을 세는 법: 위도와 경도(북과 동이 +), 시간대(세계시보다 앞선 시). zone이 없으면 진태양시다 */
export interface Spot {
  lat: number;
  lon: number;
  zone?: number;
}
/** 그 자리의 날과 시각에서 세계시(날) */
export function utcOf({ lon, zone }: Spot, day: Day, hour: number): number {
  if (zone !== undefined) return day + (hour - zone) / 24;
  const mean = day + (hour - lon / 15) / 24;
  // 균시차는 하루에 30초 안쪽으로 바뀌어 두 번이면 1초 안이다
  return mean - sunAt(mean - sunAt(mean).eot / 24).eot / 24;
}
/** 세계시(날)에서 진태양시(0 ~ 24) */
export const solarHour = ({ lon }: Pick<Spot, 'lon'>, at: number): number => wrap((at % 1) * 24 + lon / 15 + sunAt(at).eot, 24);

/** 해 쪽의 단위 벡터(동 · 북 · 위) */
export function sunWay(spot: Spot, day: Day, hour: number): [east: number, north: number, up: number] {
  const at = utcOf(spot, day, hour);
  const { decl } = sunAt(at);
  const [h, d, f] = [(solarHour(spot, at) - 12) * 15 * RAD, decl * RAD, spot.lat * RAD];
  return [-Math.cos(d) * Math.sin(h), Math.sin(d) * Math.cos(f) - Math.cos(d) * Math.cos(h) * Math.sin(f), Math.sin(f) * Math.sin(d) + Math.cos(f) * Math.cos(d) * Math.cos(h)];
}
/** 높이와 방위(도 — 북에서 시계 방향) */
export const anglesOf = ([e, n, u]: readonly [number, number, number]): { high: number; way: number } => ({ high: Math.asin(Math.max(-1, Math.min(1, u))) / RAD, way: wrap(Math.atan2(e, n) / RAD, 360) });

/** 그날 해가 떠 있는 때(그 자리의 시각). 종일 떠 있거나 뜨지 않으면 [0, 24]나 null. 지평선은 높이 0°다 */
export function daylight(spot: Spot, day: Day): [number, number] | null {
  const high = (hour: number): number => sunWay(spot, day, hour)[2];
  // 가장 높은 때: 진태양시의 정오. 시간대의 하루 안에 들게 옮긴다
  const noon = spot.zone === undefined ? 12 : wrap(12 - spot.lon / 15 - sunAt(utcOf(spot, day, 12)).eot + spot.zone, 24);
  if (high(noon) <= 0) return null;
  const edge = (from: number, to: number): number => {
    let [up, down] = [from, to];
    if (high(down) > 0) return down;
    for (let i = 0; i < 30; i++) ((m) => (high(m) > 0 ? (up = m) : (down = m)))((up + down) / 2);
    return up;
  };
  return [edge(noon, Math.max(0, noon - 12)), edge(noon, Math.min(24, noon + 12))];
}

/** 춘분 · 하지 · 추분 · 동지: 황경 */
export const TURNS = { spring: 0, summer: 90, autumn: 180, winter: 270 } as const;
export type Turn = keyof typeof TURNS;
/** 그해의 그날(그 자리의 날) */
export function turnDay(turn: Turn, year: number, spot: Spot): Day {
  const near = Date.UTC(year, 2 + 3 * Object.keys(TURNS).indexOf(turn), 21) / 86_400_000;
  const off = (at: number): number => wrap(sunAt(at).long - TURNS[turn] + 180, 360) - 180;
  let [lo, hi] = [near - 6, near + 6];
  for (let i = 0; i < 40; i++) ((m) => (off(m) < 0 ? (lo = m) : (hi = m)))((lo + hi) / 2);
  return Math.floor(hi + (spot.zone ?? spot.lon / 15) / 24);
}
