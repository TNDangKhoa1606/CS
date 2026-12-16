import { describe, expect, it } from 'vitest';
import { CrocodileGameEngine, type EngineRng } from '../server/game.js';
import { TOTAL_TEETH, TOOTH_SPECS } from '../shared/teeth.js';
import { INITIAL_CHIPS, ROUND_RESET_DELAY_MS, TURN_DURATION_MS } from '../shared/types.js';

function createDeterministicRng(ints: number[], floats: number[] = [0.9]): EngineRng {
  let intIdx = 0;
  let floatIdx = 0;
  return {
    randomInt(max: number): number {
      const val = ints[intIdx % ints.length];
      intIdx++;
      return ((val % max) + max) % max;
    },
    randomFloat(): number {
      const val = floats[floatIdx % floats.length];
      floatIdx++;
      return val;
    },
  };
}

describe('CrocodileGameEngine', () => {
  it('defines 16 teeth split evenly across 4 clusters', () => {
    expect(TOOTH_SPECS).toHaveLength(TOTAL_TEETH);
    const counts = new Map<string, number>();
    for (const t of TOOTH_SPECS) {
      counts.set(t.cluster, (counts.get(t.cluster) ?? 0) + 1);
    }
    expect(counts.get('upper-left')).toBe(4);
    expect(counts.get('upper-right')).toBe(4);
    expect(counts.get('lower-left')).toBe(4);
    expect(counts.get('lower-right')).toBe(4);
  });

  it('strictly masks the secret trap tooth from network snapshots', () => {
    const rng = createDeterministicRng([7, 1, 2, 0]);
    const engine = new CrocodileGameEngine({ rng });

    const p1 = engine.joinPlayer('An');
    const p2 = engine.joinPlayer('Binh');
    if ('error' in p1 || 'error' in p2) throw new Error('join failed');

    expect(engine.startGame(p1.player.id)).toEqual({ ok: true });
    const snapshot = engine.getSnapshot();
    const serialized = JSON.stringify(snapshot);

    expect(serialized).not.toContain('secretTrapTooth');
    expect(serialized).not.toContain('isTrap');
    expect(serialized).not.toContain('trapTooth');
    for (const tooth of snapshot.teeth) {
      expect(Object.keys(tooth).sort()).toEqual(['decoyStyle', 'id', 'pressed']);
    }
  });

  it('resets all 16 teeth after an elimination when >= 2 survivors remain and skips dead players', () => {
    let now = 10_000;
    // Trap tooth round 1 = 5, decoy count = 1 (rng 0 => 1+0=1), decoy id = 1, starter index = 0 (seat 0)
    // Round 2: trap tooth = 9, decoy count = 1 (rng 0), decoy id = 3
    const rng = createDeterministicRng([5, 0, 1, 0, 9, 0, 3], [0.99]);
    const engine = new CrocodileGameEngine({ rng, now: () => now });

    const p1 = engine.joinPlayer('P1');
    const p2 = engine.joinPlayer('P2');
    const p3 = engine.joinPlayer('P3');
    if ('error' in p1 || 'error' in p2 || 'error' in p3) throw new Error('join failed');

    expect(engine.startGame(p1.player.id)).toEqual({ ok: true });
    expect(engine.getActiveSeat()).toBe(0);

    // P1 (seat 0) presses safe tooth 0 -> turn moves to seat 1
    const r1 = engine.pressTooth(p1.player.id, 0);
    expect('ok' in r1 && r1.result.outcome).toBe('safe');
    expect(engine.getActiveSeat()).toBe(1);

    // P2 (seat 1) presses trap tooth 5 -> eliminated!
    const r2 = engine.pressTooth(p2.player.id, 5);
    expect('ok' in r2 && r2.result.outcome).toBe('trap');
    expect('ok' in r2 && r2.result.eliminated).toBe(true);
    expect(engine.getPhase()).toBe('bite_pause');

    // Advance 3s dramatic pause -> jaws crank open with 16 fresh teeth
    now += ROUND_RESET_DELAY_MS;
    const tickRes = engine.tick();
    expect(tickRes.roundReset).toBeDefined();
    expect(tickRes.roundReset?.roundNumber).toBe(2);
    expect(tickRes.roundReset?.teeth).toHaveLength(16);
    expect(tickRes.roundReset?.teeth.every((t) => !t.pressed)).toBe(true);

    // Turn advances to seat 2 (P3), then wraps around skipping dead seat 1 (P2)!
    expect(engine.getActiveSeat()).toBe(2);
    const r3 = engine.pressTooth(p3.player.id, 0);
    expect('ok' in r3 && r3.result.outcome).toBe('safe');
    expect(engine.getActiveSeat()).toBe(0); // P1

    const r4 = engine.pressTooth(p1.player.id, 1);
    expect('ok' in r4 && r4.result.outcome).toBe('safe');
    expect(engine.getActiveSeat()).toBe(2); // Skips dead seat 1 (P2)!
  });

  it('awards the entire pot to the last surviving mannequin', () => {
    let now = 20_000;
    // Trap = 3, decoyCount = 1 (0), decoyId = 4, starter = 0 (seat 0)
    const rng = createDeterministicRng([3, 0, 4, 0], [0.99]);
    const engine = new CrocodileGameEngine({ rng, now: () => now });

    const p1 = engine.joinPlayer('Host');
    const p2 = engine.joinPlayer('Survivor');
    if ('error' in p1 || 'error' in p2) throw new Error('join failed');

    engine.updateLobbySettings(p1.player.id, { buyIn: 250 });
    expect(engine.startGame(p1.player.id)).toEqual({ ok: true });

    const snapStart = engine.getSnapshot();
    expect(snapStart.pot).toBe(500);

    // Host hits trap tooth 3 immediately
    const bite = engine.pressTooth(p1.player.id, 3);
    expect('ok' in bite && bite.result.outcome).toBe('trap');

    // Advance 3s pause -> Survivor wins entire 500 chip pot!
    now += ROUND_RESET_DELAY_MS;
    const tickRes = engine.tick();
    expect(tickRes.gameOver).toEqual({
      winnerId: p2.player.id,
      winnerName: 'Survivor',
      pot: 500,
    });

    const finalSnap = engine.getSnapshot();
    expect(finalSnap.phase).toBe('game_over');
    const winner = finalSnap.players.find((p) => p.id === p2.player.id)!;
    expect(winner.chips).toBe(INITIAL_CHIPS - 250 + 500);
    expect(winner.wins).toBe(1);
  });

  it('supports solo play with AI Bot Mannequins and sessionToken reconnect', () => {
    const engine = new CrocodileGameEngine();
    const p1 = engine.joinPlayer('SoloTester');
    if ('error' in p1) throw new Error('join failed');

    expect(engine.updateLobbySettings(p1.player.id, { fillWithBots: true })).toEqual({ ok: true });
    expect(engine.getSnapshot().players).toHaveLength(6);
    expect(engine.startGame(p1.player.id)).toEqual({ ok: true });

    // Simulate disconnect and reconnect via sessionToken
    engine.disconnectPlayer(p1.player.id);
    const reconnected = engine.joinPlayer('SoloTester', p1.sessionToken);
    if ('error' in reconnected) throw new Error('reconnect failed');
    expect(reconnected.reconnected).toBe(true);
    expect(reconnected.player.seat).toBe(p1.player.seat);
  });

  it('triggers fake-out scare when <= 8 teeth remain and auto-presses on 15s timeout', () => {
    let now = 50_000;
    // Trap = 15, decoyCount = 1 (0), decoyId = 0, starter = 0; float = 0.1 (< 0.25 fakeout threshold)
    const rng = createDeterministicRng([15, 0, 0, 0], [0.1]);
    const engine = new CrocodileGameEngine({ rng, now: () => now });

    const p1 = engine.joinPlayer('A');
    const p2 = engine.joinPlayer('B');
    if ('error' in p1 || 'error' in p2) throw new Error('join failed');

    engine.startGame(p1.player.id);

    // Press 8 safe teeth (0..7) so 8 remain
    for (let i = 0; i < 8; i++) {
      const actor = i % 2 === 0 ? p1.player.id : p2.player.id;
      const res = engine.pressTooth(actor, i);
      expect('ok' in res && res.result.outcome).toBe('safe');
    }

    // 9th press (remainingBefore === 8) with float 0.1 triggers fake-out!
    const fakeRes = engine.pressTooth(p1.player.id, 8);
    expect('ok' in fakeRes && fakeRes.result.outcome).toBe('fakeout');
    expect('ok' in fakeRes && fakeRes.result.eliminated).toBe(false);

    // Advance 15s -> timeout auto-presses a tooth for B
    now += TURN_DURATION_MS;
    const tickRes = engine.tick();
    expect(tickRes.autoPress).toBeDefined();
    expect(tickRes.autoPress?.seat).toBe(p2.player.seat);
  });
});
