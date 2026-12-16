import type { CrocodileGameEngine } from './game.js';
import type { ServerMessage } from '../shared/protocol.js';

interface BotTurnPlan {
  botId: string;
  seat: number;
  hoverTimes: number[];
  hoverTeeth: number[];
  hoverIndex: number;
  pressAtMs: number;
  chosenTooth: number;
}

/**
 * Drives eerie, lifelike behavior for AI Bot Mannequins:
 * - Hesitates over 2–3 teeth before clicking so the table watches its hand hover
 * - Occasionally turns its wooden head to stare at random seated players
 * - Occasionally flips the middle finger at an opponent to taunt them!
 */
export class BotController {
  private currentPlan: BotTurnPlan | null = null;
  private nextAmbientAtMs = 0;
  private activeTaunts: Map<string, number> = new Map();

  constructor(
    private engine: CrocodileGameEngine,
    private broadcast: (msg: ServerMessage) => void,
    private onToothPressed: (botId: string, toothId: number) => void
  ) {}

  public tick(now: number): void {
    const phase = this.engine.getPhase();
    const snapshot = this.engine.getSnapshot();

    // Clear expired bot taunts
    for (const [botId, until] of this.activeTaunts.entries()) {
      if (now >= until) {
        this.activeTaunts.delete(botId);
        const res = this.engine.updateTaunt(botId, false, null);
        if (res) {
          this.broadcast({ type: 'taunt', seat: res.seat, active: false, targetSeat: null });
        }
      }
    }

    // Ambient creepy head turns & occasional taunts
    if (now >= this.nextAmbientAtMs && (phase === 'playing' || phase === 'lobby')) {
      this.nextAmbientAtMs = now + 900 + Math.random() * 1400;
      const aliveBots = snapshot.players.filter((p) => p.isBot && p.alive);
      if (aliveBots.length > 0) {
        const bot = aliveBots[Math.floor(Math.random() * aliveBots.length)];
        const yaw = (Math.random() - 0.5) * 1.4;
        const pitch = (Math.random() - 0.5) * 0.25;
        const pose = this.engine.updateHeadPose(bot.id, yaw, pitch);
        if (pose) {
          this.broadcast({ type: 'head_pose', seat: pose.seat, yaw: pose.yaw, pitch: pose.pitch });
        }

        // 12% chance a watching bot throws a cheeky middle-finger taunt
        if (
          phase === 'playing' &&
          bot.seat !== snapshot.activeSeat &&
          !this.activeTaunts.has(bot.id) &&
          Math.random() < 0.12
        ) {
          const targets = snapshot.players.filter((p) => p.seat !== bot.seat && p.alive);
          if (targets.length > 0) {
            const target = targets[Math.floor(Math.random() * targets.length)];
            const taunt = this.engine.updateTaunt(bot.id, true, target.seat);
            if (taunt) {
              this.activeTaunts.set(bot.id, now + 1500 + Math.random() * 900);
              this.broadcast({
                type: 'taunt',
                seat: taunt.seat,
                active: taunt.active,
                targetSeat: taunt.targetSeat,
              });
            }
          }
        }
      }
    }

    if (phase !== 'playing') {
      this.currentPlan = null;
      return;
    }

    const activeSeat = this.engine.getActiveSeat();
    if (activeSeat === null) {
      this.currentPlan = null;
      return;
    }

    const activePlayer = this.engine.getPlayerBySeat(activeSeat);
    if (!activePlayer || !activePlayer.isBot || !activePlayer.alive) {
      this.currentPlan = null;
      return;
    }

    // Create a turn plan for this bot if needed
    if (!this.currentPlan || this.currentPlan.botId !== activePlayer.id) {
      const unpressed = this.engine.getUnpressedToothIds();
      if (unpressed.length === 0) return;

      const hoverCount = Math.min(unpressed.length, 2 + Math.floor(Math.random() * 2));
      const hoverTeeth: number[] = [];
      for (let i = 0; i < hoverCount; i++) {
        hoverTeeth.push(unpressed[Math.floor(Math.random() * unpressed.length)]);
      }
      const chosenTooth = hoverTeeth[hoverTeeth.length - 1];

      const hoverTimes: number[] = [];
      let cursor = now + 750;
      for (let i = 0; i < hoverCount; i++) {
        hoverTimes.push(cursor);
        cursor += 550 + Math.random() * 450;
      }

      this.currentPlan = {
        botId: activePlayer.id,
        seat: activePlayer.seat,
        hoverTimes,
        hoverTeeth,
        hoverIndex: 0,
        pressAtMs: cursor + 350,
        chosenTooth,
      };
    }

    // Execute hover steps
    if (
      this.currentPlan.hoverIndex < this.currentPlan.hoverTimes.length &&
      now >= this.currentPlan.hoverTimes[this.currentPlan.hoverIndex]
    ) {
      const toothId = this.currentPlan.hoverTeeth[this.currentPlan.hoverIndex];
      this.currentPlan.hoverIndex += 1;
      const hover = this.engine.updateHoverTooth(this.currentPlan.botId, toothId);
      if (hover) {
        this.broadcast({ type: 'hover_tooth', seat: hover.seat, toothId: hover.toothId });
      }
    }

    // Execute tooth press
    if (now >= this.currentPlan.pressAtMs) {
      const { botId, chosenTooth } = this.currentPlan;
      this.currentPlan = null;
      this.onToothPressed(botId, chosenTooth);
    }
  }
}
