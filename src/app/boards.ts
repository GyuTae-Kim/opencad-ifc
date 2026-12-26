/**
 * 문서 메뉴에서 저장하는 표와 도면마다의 창(101차에 app.ts에서 옮김 — 첫 화면에 싣지 않게 누를 때 받는다). 창마다의 모듈도 고를 때 저마다 나눠 받는다.
 */
import type { BoardApp } from './boarddlg';

export const BOARDS = {
  rooms: async () => (await import('./roomdlg')).saveRooms,
  walls: async () => (await import('./walldlg')).saveWalls,
  frames: async () => (await import('./framedlg')).saveFrames,
  decks: async () => (await import('./deckdlg')).saveDecks,
  areas: async () => (await import('./areadlg')).saveAreas,
  stairs: async () => (await import('./stairdlg')).saveStairs,
  bill: async () => (await import('./billdlg')).saveBill,
  services: async () => (await import('./servicedlg')).saveServices,
  molds: async () => (await import('./molddlg')).saveMolds,
  plan: async () => (await import('./plandlg')).savePlan,
  walks: async () => (await import('./walkdlg')).saveWalks,
  checks: async () => (await import('./checkdlg')).saveChecks,
  holes: async () => (await import('./holedlg')).saveHoles,
  interiors: async () => (await import('./interiordlg')).saveInteriors,
} satisfies Record<string, () => Promise<(app: BoardApp) => void>>;
export type BoardName = keyof typeof BOARDS;
/** 「모형에서 보기」로 남긴 것의 이름(사전 열쇠) */
export const SHOWN: Partial<Record<BoardName, string>> = { services: '설비 물량표', molds: '거푸집 넓이표', plan: '공정표' };
