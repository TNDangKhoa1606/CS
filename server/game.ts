import crypto from 'node:crypto';
import {
  INITIAL_CHIPS,
  MAX_SEATS,
  ROUND_RESET_DELAY_MS,
  TURN_DURATION_MS,
  type ChatMessage,
  type GamePhase,
  type PlayerPublicState,
  type RoomSnapshot,
  type ToothPublicState,
} from '../shared/types.js';
import { TOTAL_TEETH, getToothSpec, type DecoyStyle } from '../shared/teeth.js';
import type { ToothOutcome } from '../shared/protocol.js';

export interface EngineRng {
  /** Returns integer in [0, max) */
  randomInt(max: number): number;
  /** Returns float in [0, 1) */
  randomFloat(): number;
}

const DEFAULT_RNG: EngineRng = {
  randomInt: (max: number) => crypto.randomInt(max),
  randomFloat: () => crypto.randomBytes(4).readUInt32BE(0) / 0x100000000,
};

const BOT_NAMES = [
  'Manơcanh #1',
  'Búp Bê Gỗ',
  'Thợ Mộc Câm',
  'Rối Khâu Miệng',
  'Kẻ Đếm Răng',
  'Bóng Hầm Tối',
];

interface InternalPlayer extends PlayerPublicState {
  sessionToken: string;
}

export interface ToothPressResolution {
  seat: number;
  playerName: string;
  toothId: number;
  outcome: ToothOutcome;
  remainingTeeth: number;
  eliminated: boolean;
}

export interface RoundResetResolution {
  roundNumber: number;
  teeth: ToothPublicState[];
  activeSeat: number;
  turnDeadlineMs: number;
}

export interface EngineOptions {
  rng?: EngineRng;
  now?: () => number;
  lanUrls?: string[];
}

export class CrocodileGameEngine {
  // Strictly private server-only secret trap tooth index (0..15). NEVER exposed in snapshots.
  #secretTrapTooth: number | null = null;

  private phase: GamePhase = 'lobby';
  private hostId: string | null = null;
  private buyIn = 100;
  private fillWithBots = false;
  private pot = 0;
  private roundNumber = 0;
  private teeth: ToothPublicState[] = [];
  private activeSeat: number | null = null;
  private turnDeadlineMs: number | null = null;
  private biteResumeAtMs: number | null = null;
  private lastEliminatedSeat: number | null = null;
  private eliminationCounter = 0;
  private winnerId: string | null = null;
  private winnerName: string | null = null;
  private players: Map<string, InternalPlayer> = new Map();
  private chat: ChatMessage[] = [];
  private lanUrls: string[];
  private rng: EngineRng;
  private now: () => number;

  constructor(options: EngineOptions = {}) {
    this.rng = options.rng ?? DEFAULT_RNG;
    this.now = options.now ?? (() => Date.now());
    this.lanUrls = options.lanUrls ?? [];
    this.teeth = this.createFreshTeeth();
  }

  public getPhase(): GamePhase {
    return this.phase;
  }

  public getActiveSeat(): number | null {
    return this.activeSeat;
  }

  public getPlayerById(playerId: string): PlayerPublicState | undefined {
    const p = this.players.get(playerId);
    return p ? this.toPublicPlayer(p) : undefined;
  }

  public getPlayerBySeat(seat: number): PlayerPublicState | undefined {
    for (const p of this.players.values()) {
      if (p.seat === seat) return this.toPublicPlayer(p);
    }
    return undefined;
  }

  public getUnpressedToothIds(): number[] {
    return this.teeth.filter((t) => !t.pressed).map((t) => t.id);
  }

  public getTurnDeadlineMs(): number | null {
    return this.turnDeadlineMs;
  }

  public getBiteResumeAtMs(): number | null {
    return this.biteResumeAtMs;
  }

  /**
   * Join or reconnect a human player using an optional sessionToken.
   */
  public joinPlayer(
    rawName: string,
    sessionToken?: string
  ): { player: PlayerPublicState; sessionToken: string; reconnected: boolean } | { error: string } {
    const cleanName = this.sanitizeName(rawName);

    // 1. Attempt reconnect by sessionToken
    if (sessionToken) {
      for (const existing of this.players.values()) {
        if (!existing.isBot && existing.sessionToken === sessionToken) {
          existing.connected = true;
          if (cleanName) existing.name = cleanName;
          this.ensureHost();
          this.addSystemChat(`${existing.name} đã kết nối lại bàn chơi.`);
          return {
            player: this.toPublicPlayer(existing),
            sessionToken: existing.sessionToken,
            reconnected: true,
          };
        }
      }
    }

    // 2. Find an empty seat (or evict a bot if in lobby)
    let seat = this.findFreeSeat();
    if (seat === null && this.phase === 'lobby') {
      const botToEvict = [...this.players.values()].find((p) => p.isBot);
      if (botToEvict) {
        seat = botToEvict.seat;
        this.players.delete(botToEvict.id);
      }
    }

    if (seat === null) {
      return { error: 'Bàn đã đủ 6 người chơi!' };
    }

    const id = crypto.randomUUID();
    const token = crypto.randomBytes(16).toString('hex');
    const isMidGame = this.phase === 'playing' || this.phase === 'bite_pause';

    const player: InternalPlayer = {
      id,
      sessionToken: token,
      name: cleanName || `Khách #${seat + 1}`,
      seat,
      isBot: false,
      connected: true,
      ready: false,
      alive: !isMidGame,
      chips: INITIAL_CHIPS,
      wins: 0,
      eliminatedOrder: isMidGame ? 0 : null,
      headYaw: 0,
      headPitch: 0,
      tauntActive: false,
      tauntTargetSeat: null,
      hoverTooth: null,
    };

    this.players.set(id, player);
    this.ensureHost();
    this.addSystemChat(
      isMidGame
        ? `${player.name} vào xem ở ghế #${seat + 1} (chờ ván sau).`
        : `${player.name} đã ngồi vào ghế #${seat + 1}.`
    );

    return {
      player: this.toPublicPlayer(player),
      sessionToken: token,
      reconnected: false,
    };
  }

  public disconnectPlayer(playerId: string): void {
    const p = this.players.get(playerId);
    if (!p || p.isBot) return;
    p.connected = false;
    p.tauntActive = false;
    p.tauntTargetSeat = null;
    p.hoverTooth = null;

    if (this.phase === 'lobby') {
      // Keep disconnected player briefly? In LAN lobby, freeing the seat avoids ghost slots
      this.players.delete(playerId);
      this.syncBotsWithLobbyToggle();
      this.ensureHost();
      this.addSystemChat(`${p.name} đã rời khỏi bàn.`);
    } else {
      this.addSystemChat(`${p.name} bị mất kết nối (có thể F5 để vào lại).`);
      this.ensureHost();
    }
  }

  public setReady(playerId: string, ready: boolean): boolean {
    if (this.phase !== 'lobby') return false;
    const p = this.players.get(playerId);
    if (!p || p.isBot) return false;
    p.ready = ready;
    return true;
  }

  public updateLobbySettings(
    playerId: string,
    settings: { buyIn?: number; fillWithBots?: boolean }
  ): { ok: true } | { error: string } {
    if (this.phase !== 'lobby') {
      return { error: 'Chỉ có thể đổi cài đặt khi ở phòng chờ.' };
    }
    if (this.hostId && this.hostId !== playerId) {
      return { error: 'Chỉ chủ bàn mới có thể đổi cài đặt.' };
    }

    if (typeof settings.buyIn === 'number' && Number.isFinite(settings.buyIn)) {
      const clamped = Math.max(0, Math.min(1000, Math.floor(settings.buyIn)));
      this.buyIn = clamped;
    }

    if (typeof settings.fillWithBots === 'boolean') {
      this.fillWithBots = settings.fillWithBots;
      this.syncBotsWithLobbyToggle();
    }

    return { ok: true };
  }

  public startGame(requesterId: string): { ok: true } | { error: string } {
    if (this.phase !== 'lobby' && this.phase !== 'game_over') {
      return { error: 'Ván chơi đang diễn ra.' };
    }
    if (this.hostId && this.hostId !== requesterId) {
      return { error: 'Chỉ chủ bàn mới có thể bắt đầu ván.' };
    }

    this.syncBotsWithLobbyToggle();

    const seated = this.getSeatedPlayersSorted();
    if (seated.length < 2) {
      return { error: 'Cần ít nhất 2 người (hoặc bật Thêm Bot Manơcanh) để bắt đầu!' };
    }

    // Collect buy-in into Pot
    this.pot = 0;
    this.roundNumber = 1;
    this.eliminationCounter = 0;
    this.lastEliminatedSeat = null;
    this.winnerId = null;
    this.winnerName = null;
    this.biteResumeAtMs = null;

    for (const p of seated) {
      p.alive = true;
      p.ready = false;
      p.eliminatedOrder = null;
      p.tauntActive = false;
      p.tauntTargetSeat = null;
      p.hoverTooth = null;

      if (this.buyIn > 0) {
        if (p.chips < this.buyIn) {
          // Refill broke players slightly so LAN nights stay fun
          p.chips = INITIAL_CHIPS;
        }
        p.chips -= this.buyIn;
        this.pot += this.buyIn;
      }
    }

    this.setupNewRoundTeeth();
    const starter = seated[this.rng.randomInt(seated.length)];
    this.activeSeat = starter.seat;
    this.turnDeadlineMs = this.now() + TURN_DURATION_MS;
    this.phase = 'playing';

    this.addSystemChat(
      `Ván mới bắt đầu! Hũ Thưởng: ${this.pot} chip. ${starter.name} khám răng đầu tiên!`
    );

    return { ok: true };
  }

  public rematch(requesterId: string): { ok: true } | { error: string } {
    if (this.phase !== 'game_over') {
      return { error: 'Ván chơi chưa kết thúc.' };
    }
    if (this.hostId && this.hostId !== requesterId) {
      return { error: 'Chỉ chủ bàn mới có thể mở ván mới.' };
    }
    // Remove disconnected humans before starting fresh
    for (const [id, p] of this.players.entries()) {
      if (!p.isBot && !p.connected) {
        this.players.delete(id);
      }
    }
    this.phase = 'lobby';
    this.ensureHost();
    return this.startGame(this.hostId ?? requesterId);
  }

  public updateHeadPose(playerId: string, yaw: number, pitch: number): { seat: number; yaw: number; pitch: number } | null {
    const p = this.players.get(playerId);
    if (!p) return null;
    const clampedYaw = Math.max(-1.45, Math.min(1.45, Number.isFinite(yaw) ? yaw : 0));
    const clampedPitch = Math.max(-0.85, Math.min(0.85, Number.isFinite(pitch) ? pitch : 0));
    p.headYaw = clampedYaw;
    p.headPitch = clampedPitch;
    return { seat: p.seat, yaw: clampedYaw, pitch: clampedPitch };
  }

  public updateHoverTooth(playerId: string, toothId: number | null): { seat: number; toothId: number | null } | null {
    const p = this.players.get(playerId);
    if (!p || !p.alive) return null;
    if (this.phase !== 'playing' || p.seat !== this.activeSeat) {
      if (p.hoverTooth !== null) {
        p.hoverTooth = null;
        return { seat: p.seat, toothId: null };
      }
      return null;
    }

    if (toothId !== null) {
      const tooth = this.teeth[toothId];
      if (!tooth || tooth.pressed) {
        p.hoverTooth = null;
        return { seat: p.seat, toothId: null };
      }
    }

    p.hoverTooth = toothId;
    return { seat: p.seat, toothId };
  }

  public updateTaunt(
    playerId: string,
    active: boolean,
    targetSeat: number | null
  ): { seat: number; active: boolean; targetSeat: number | null } | null {
    const p = this.players.get(playerId);
    if (!p || !p.alive) return null;

    let validTarget: number | null = null;
    if (active && targetSeat !== null && targetSeat !== p.seat) {
      const targetPlayer = this.getInternalPlayerBySeat(targetSeat);
      if (targetPlayer) {
        validTarget = targetSeat;
      }
    }

    p.tauntActive = active;
    p.tauntTargetSeat = active ? validTarget : null;
    return { seat: p.seat, active: p.tauntActive, targetSeat: p.tauntTargetSeat };
  }

  public pressTooth(
    playerId: string,
    toothId: number
  ): { ok: true; result: ToothPressResolution } | { error: string } {
    if (this.phase !== 'playing') {
      return { error: 'Hiện chưa tới lúc nhấn răng.' };
    }
    const p = this.players.get(playerId);
    if (!p) return { error: 'Người chơi không tồn tại.' };
    if (!p.alive) return { error: 'Bạn đã bị đứt tay!' };
    if (p.seat !== this.activeSeat) return { error: 'Chưa tới lượt của bạn.' };

    const tooth = this.teeth[toothId];
    if (!tooth) return { error: 'Chiếc răng không hợp lệ.' };
    if (tooth.pressed) return { error: 'Chiếc răng này đã bị nhấn rồi.' };

    tooth.pressed = true;
    p.hoverTooth = null;
    p.tauntActive = false;
    p.tauntTargetSeat = null;

    const remainingTeeth = this.teeth.filter((t) => !t.pressed).length;
    const isTrap = toothId === this.#secretTrapTooth;

    if (isTrap) {
      p.alive = false;
      this.eliminationCounter += 1;
      p.eliminatedOrder = this.eliminationCounter;
      this.lastEliminatedSeat = p.seat;
      this.phase = 'bite_pause';
      this.turnDeadlineMs = null;
      this.biteResumeAtMs = this.now() + ROUND_RESET_DELAY_MS;

      const spec = getToothSpec(toothId);
      this.addSystemChat(
        `PHẬP! ${p.name} nhấn trúng răng bẫy (${spec?.label ?? `#${toothId + 1}`}) và ĐÃ ĐỨT TAY!`
      );

      return {
        ok: true,
        result: {
          seat: p.seat,
          playerName: p.name,
          toothId,
          outcome: 'trap',
          remainingTeeth,
          eliminated: true,
        },
      };
    }

    // Safe tooth — when <= 8 teeth remain (before press), 25% chance of terrifying Fake-Out twitch!
    const remainingBefore = remainingTeeth + 1;
    const isFakeout = remainingBefore <= 8 && this.rng.randomFloat() < 0.25;
    const outcome: ToothOutcome = isFakeout ? 'fakeout' : 'safe';

    const nextSeat = this.findNextAliveSeat(p.seat);
    this.activeSeat = nextSeat;
    this.turnDeadlineMs = nextSeat !== null ? this.now() + TURN_DURATION_MS : null;

    if (isFakeout) {
      this.addSystemChat(`${p.name} suýt đứng tim! Hàm cá sấu giật nhẹ rồi mở lại...`);
    }

    return {
      ok: true,
      result: {
        seat: p.seat,
        playerName: p.name,
        toothId,
        outcome,
        remainingTeeth,
        eliminated: false,
      },
    };
  }

  /**
   * Called periodically by the server tick loop (or manually in tests).
   * Handles:
   * - Turn timeout auto-press (15s)
   * - Post-bite 3s dramatic pause -> either round reset (>= 2 alive) or winner payout (1 alive)
   */
  public tick(): {
    autoPress?: ToothPressResolution;
    roundReset?: RoundResetResolution;
    gameOver?: { winnerId: string; winnerName: string; pot: number };
  } {
    const now = this.now();

    if (this.phase === 'playing' && this.turnDeadlineMs !== null && now >= this.turnDeadlineMs) {
      if (this.activeSeat !== null) {
        const activePlayer = this.getInternalPlayerBySeat(this.activeSeat);
        const unpressed = this.getUnpressedToothIds();
        if (activePlayer && unpressed.length > 0) {
          const pick = unpressed[this.rng.randomInt(unpressed.length)];
          this.addSystemChat(`Hết giờ! ${activePlayer.name} bị ép nhấn đại 1 chiếc răng!`);
          const res = this.pressTooth(activePlayer.id, pick);
          if ('ok' in res) {
            return { autoPress: res.result };
          }
        }
      }
    }

    if (this.phase === 'bite_pause' && this.biteResumeAtMs !== null && now >= this.biteResumeAtMs) {
      this.biteResumeAtMs = null;
      const alivePlayers = this.getSeatedPlayersSorted().filter((p) => p.alive);

      if (alivePlayers.length <= 1) {
        const winner = alivePlayers[0] ?? null;
        this.phase = 'game_over';
        this.activeSeat = null;
        this.turnDeadlineMs = null;

        if (winner) {
          winner.chips += this.pot;
          winner.wins += 1;
          this.winnerId = winner.id;
          this.winnerName = winner.name;
          this.addSystemChat(
            `${winner.name} là người sống sót cuối cùng và gom trọn Hũ Thưởng ${this.pot} chip!`
          );
          return {
            gameOver: {
              winnerId: winner.id,
              winnerName: winner.name,
              pot: this.pot,
            },
          };
        }
        return {};
      }

      // >= 2 survivors remain -> crank jaws back open, reset all 16 teeth with new trap
      this.roundNumber += 1;
      this.setupNewRoundTeeth();
      const nextSeat = this.findNextAliveSeat(this.lastEliminatedSeat ?? 0) ?? alivePlayers[0].seat;
      this.activeSeat = nextSeat;
      this.turnDeadlineMs = now + TURN_DURATION_MS;
      this.phase = 'playing';

      const nextPlayer = this.getInternalPlayerBySeat(nextSeat);
      this.addSystemChat(
        `Hiệp ${this.roundNumber}: Hàm cá sấu từ từ mở lại (16 răng mới). Lượt của ${nextPlayer?.name ?? '...'}`
      );

      return {
        roundReset: {
          roundNumber: this.roundNumber,
          teeth: this.teeth.map((t) => ({ ...t })),
          activeSeat: nextSeat,
          turnDeadlineMs: this.turnDeadlineMs,
        },
      };
    }

    return {};
  }

  public addPlayerChat(playerId: string, rawText: string): ChatMessage | null {
    const p = this.players.get(playerId);
    if (!p) return null;
    const text = rawText.trim().slice(0, 140);
    if (!text) return null;
    const msg: ChatMessage = {
      id: crypto.randomUUID(),
      senderName: p.name,
      senderSeat: p.seat,
      text,
      system: false,
      timestamp: this.now(),
    };
    this.pushChat(msg);
    return msg;
  }

  public getSnapshot(): RoomSnapshot {
    const players = this.getSeatedPlayersSorted().map((p) => this.toPublicPlayer(p));
    const remainingTeeth = this.teeth.filter((t) => !t.pressed).length;
    return {
      phase: this.phase,
      hostId: this.hostId,
      buyIn: this.buyIn,
      fillWithBots: this.fillWithBots,
      pot: this.pot,
      roundNumber: this.roundNumber,
      teeth: this.teeth.map((t) => ({ ...t })),
      remainingTeeth,
      activeSeat: this.activeSeat,
      turnDeadlineMs: this.turnDeadlineMs,
      serverNowMs: this.now(),
      players,
      winnerId: this.winnerId,
      winnerName: this.winnerName,
      chat: this.chat.slice(-40),
      lanUrls: this.lanUrls,
    };
  }

  private setupNewRoundTeeth(): void {
    this.teeth = this.createFreshTeeth();
    // Pick 1 secret trap tooth strictly in private server memory
    this.#secretTrapTooth = this.rng.randomInt(TOTAL_TEETH);

    // Pick 1–2 visual decoy teeth (gold or decayed) with ZERO statistical difference
    const decoyCount = 1 + this.rng.randomInt(2); // 1 or 2
    const chosen = new Set<number>();
    while (chosen.size < decoyCount) {
      chosen.add(this.rng.randomInt(TOTAL_TEETH));
    }
    const styles: DecoyStyle[] = ['gold', 'decayed'];
    let idx = 0;
    for (const toothId of chosen) {
      this.teeth[toothId].decoyStyle = styles[idx % styles.length];
      idx++;
    }
  }

  private createFreshTeeth(): ToothPublicState[] {
    const list: ToothPublicState[] = [];
    for (let i = 0; i < TOTAL_TEETH; i++) {
      list.push({ id: i, pressed: false, decoyStyle: 'normal' });
    }
    return list;
  }

  private syncBotsWithLobbyToggle(): void {
    if (this.phase !== 'lobby' && this.phase !== 'game_over') return;

    if (!this.fillWithBots) {
      for (const [id, p] of this.players.entries()) {
        if (p.isBot) this.players.delete(id);
      }
      return;
    }

    // Fill empty seats with AI Bot Mannequins up to MAX_SEATS (6)
    const occupiedSeats = new Set([...this.players.values()].map((p) => p.seat));
    for (let seat = 0; seat < MAX_SEATS; seat++) {
      if (!occupiedSeats.has(seat)) {
        const botId = `bot-seat-${seat}-${crypto.randomBytes(3).toString('hex')}`;
        this.players.set(botId, {
          id: botId,
          sessionToken: '',
          name: BOT_NAMES[seat % BOT_NAMES.length],
          seat,
          isBot: true,
          connected: true,
          ready: true,
          alive: true,
          chips: INITIAL_CHIPS,
          wins: 0,
          eliminatedOrder: null,
          headYaw: 0,
          headPitch: 0,
          tauntActive: false,
          tauntTargetSeat: null,
          hoverTooth: null,
        });
      }
    }
  }

  private findFreeSeat(): number | null {
    const occupied = new Set([...this.players.values()].map((p) => p.seat));
    for (let s = 0; s < MAX_SEATS; s++) {
      if (!occupied.has(s)) return s;
    }
    return null;
  }

  private findNextAliveSeat(fromSeat: number): number | null {
    for (let offset = 1; offset <= MAX_SEATS; offset++) {
      const candidate = (fromSeat + offset) % MAX_SEATS;
      const p = this.getInternalPlayerBySeat(candidate);
      if (p && p.alive) return candidate;
    }
    return null;
  }

  private getInternalPlayerBySeat(seat: number): InternalPlayer | undefined {
    for (const p of this.players.values()) {
      if (p.seat === seat) return p;
    }
    return undefined;
  }

  private getSeatedPlayersSorted(): InternalPlayer[] {
    return [...this.players.values()].sort((a, b) => a.seat - b.seat);
  }

  private ensureHost(): void {
    if (this.hostId) {
      const current = this.players.get(this.hostId);
      if (current && !current.isBot && current.connected) return;
    }
    const nextHuman = this.getSeatedPlayersSorted().find((p) => !p.isBot && p.connected);
    this.hostId = nextHuman ? nextHuman.id : null;
  }

  private addSystemChat(text: string): void {
    this.pushChat({
      id: crypto.randomUUID(),
      senderName: 'HỆ THỐNG',
      senderSeat: null,
      text,
      system: true,
      timestamp: this.now(),
    });
  }

  private pushChat(msg: ChatMessage): void {
    this.chat.push(msg);
    if (this.chat.length > 60) {
      this.chat.splice(0, this.chat.length - 60);
    }
  }

  private sanitizeName(raw: string): string {
    return raw.replace(/\s+/g, ' ').trim().slice(0, 18);
  }

  private toPublicPlayer(p: InternalPlayer): PlayerPublicState {
    return {
      id: p.id,
      name: p.name,
      seat: p.seat,
      isBot: p.isBot,
      connected: p.connected,
      ready: p.ready,
      alive: p.alive,
      chips: p.chips,
      wins: p.wins,
      eliminatedOrder: p.eliminatedOrder,
      headYaw: p.headYaw,
      headPitch: p.headPitch,
      tauntActive: p.tauntActive,
      tauntTargetSeat: p.tauntTargetSeat,
      hoverTooth: p.hoverTooth,
    };
  }
}
