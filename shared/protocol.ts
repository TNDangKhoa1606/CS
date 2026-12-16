import type { ChatMessage, RoomSnapshot, ToothPublicState } from './types.js';

export type ToothOutcome = 'safe' | 'fakeout' | 'trap';

export type ClientMessage =
  | { type: 'join'; name: string; sessionToken?: string }
  | { type: 'set_ready'; ready: boolean }
  | { type: 'update_lobby'; buyIn?: number; fillWithBots?: boolean }
  | { type: 'start_game' }
  | { type: 'rematch' }
  | { type: 'press_tooth'; toothId: number }
  | { type: 'hover_tooth'; toothId: number | null }
  | { type: 'head_pose'; yaw: number; pitch: number }
  | { type: 'taunt'; active: boolean; targetSeat: number | null }
  | { type: 'chat'; text: string };

export type ServerMessage =
  | {
      type: 'welcome';
      playerId: string;
      sessionToken: string;
      seat: number;
      snapshot: RoomSnapshot;
    }
  | { type: 'snapshot'; snapshot: RoomSnapshot }
  | { type: 'head_pose'; seat: number; yaw: number; pitch: number }
  | { type: 'hover_tooth'; seat: number; toothId: number | null }
  | { type: 'taunt'; seat: number; active: boolean; targetSeat: number | null }
  | {
      type: 'tooth_result';
      seat: number;
      playerName: string;
      toothId: number;
      outcome: ToothOutcome;
      remainingTeeth: number;
      eliminated: boolean;
    }
  | {
      type: 'round_reset';
      roundNumber: number;
      teeth: ToothPublicState[];
      activeSeat: number;
      turnDeadlineMs: number;
    }
  | { type: 'chat'; message: ChatMessage }
  | { type: 'error'; message: string };
