import type { DecoyStyle } from './teeth.js';

export const MAX_SEATS = 6;
export const TURN_DURATION_MS = 15_000;
export const ROUND_RESET_DELAY_MS = 3_000;
export const INITIAL_CHIPS = 500;
export const WS_PORT = 8082;
export const CLIENT_PORT = 5175;

export type GamePhase = 'lobby' | 'playing' | 'bite_pause' | 'game_over';

export interface ToothPublicState {
  id: number;
  pressed: boolean;
  decoyStyle: DecoyStyle;
}

export interface PlayerPublicState {
  id: string;
  name: string;
  seat: number; // 0..5
  isBot: boolean;
  connected: boolean;
  ready: boolean;
  alive: boolean;
  chips: number;
  wins: number;
  eliminatedOrder: number | null;
  headYaw: number;
  headPitch: number;
  tauntActive: boolean;
  tauntTargetSeat: number | null;
  hoverTooth: number | null;
}

export interface ChatMessage {
  id: string;
  senderName: string;
  senderSeat: number | null;
  text: string;
  system: boolean;
  timestamp: number;
}

export interface RoomSnapshot {
  phase: GamePhase;
  hostId: string | null;
  buyIn: number;
  fillWithBots: boolean;
  pot: number;
  roundNumber: number;
  teeth: ToothPublicState[];
  remainingTeeth: number;
  activeSeat: number | null;
  turnDeadlineMs: number | null;
  serverNowMs: number;
  players: PlayerPublicState[];
  winnerId: string | null;
  winnerName: string | null;
  chat: ChatMessage[];
  lanUrls: string[];
}

/**
 * Seats 0..5 are arranged evenly in a 60° circle around the center table.
 * Seat 0 sits at angle 0 (+Z), looking toward the origin (0, 0, 0).
 */
export function seatAngle(seat: number): number {
  return (seat % MAX_SEATS) * ((Math.PI * 2) / MAX_SEATS);
}
