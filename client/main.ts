import * as THREE from 'three';
import type { RoomSnapshot } from '../shared/types.js';
import type { ServerMessage } from '../shared/protocol.js';
import { HorrorScene } from './scene.js';
import { MannequinManager } from './mannequin.js';
import { MechanicalCrocodile } from './crocodile.js';
import { HorrorAudioEngine } from './audio.js';
import { GameNetworkClient } from './network.js';
import { HorrorUI } from './ui.js';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;

const horrorScene = new HorrorScene(canvas);
const mannequins = new MannequinManager(horrorScene.camera);
const crocodile = new MechanicalCrocodile();
const audio = new HorrorAudioEngine();

horrorScene.scene.add(mannequins.group);
horrorScene.scene.add(crocodile.root);

let snapshot: RoomSnapshot | null = null;
let myPlayerId: string | null = null;
let mySeat = 0;
let lastActiveSeat: number | null = null;

// Raycasting & interaction state
const raycaster = new THREE.Raycaster();
const pointerNDC = new THREE.Vector2(0, 0);
let localHoveredTooth: number | null = null;
let lastSentHoverTooth: number | null = null;
let hoveredOpponentSeat: number | null = null;
let isHoldingF = false;
let lastCreakTime = 0;

// Head pose 12 Hz sync state
let lastHeadSyncAt = 0;
let lastSentYaw = 0;
let lastSentPitch = 0;

const network = new GameNetworkClient({
  onStatusChange: (connected, text) => {
    ui.setConnectionStatus(connected, text);
  },
  onMessage: (msg) => handleServerMessage(msg),
});

const ui = new HorrorUI(
  {
    onJoin: (name) => {
      audio.unlock();
      network.join(name);
    },
    onToggleReady: (ready) => {
      audio.unlock();
      network.send({ type: 'set_ready', ready });
    },
    onUpdateLobby: (settings) => {
      network.send({ type: 'update_lobby', ...settings });
    },
    onStartGame: () => {
      audio.unlock();
      network.send({ type: 'start_game' });
    },
    onRematch: () => {
      audio.unlock();
      network.send({ type: 'rematch' });
    },
    onSendChat: (text) => {
      network.send({ type: 'chat', text });
    },
    onToggleMute: () => {
      audio.unlock();
      const next = !audio.isMuted();
      audio.setMuted(next);
      return next;
    },
  },
  network.getSavedName()
);

function handleServerMessage(msg: ServerMessage): void {
  switch (msg.type) {
    case 'welcome': {
      myPlayerId = msg.playerId;
      mySeat = msg.seat;
      horrorScene.setSeat(mySeat);
      mannequins.setLocalSeat(mySeat);
      ui.setMyPlayerId(myPlayerId);
      applySnapshot(msg.snapshot);
      break;
    }

    case 'snapshot': {
      applySnapshot(msg.snapshot);
      break;
    }

    case 'head_pose': {
      if (snapshot) {
        const p = snapshot.players.find((pl) => pl.seat === msg.seat);
        if (p) {
          p.headYaw = msg.yaw;
          p.headPitch = msg.pitch;
        }
      }
      mannequins.setHeadPose(msg.seat, msg.yaw, msg.pitch);
      break;
    }

    case 'hover_tooth': {
      if (snapshot) {
        const p = snapshot.players.find((pl) => pl.seat === msg.seat);
        if (p) p.hoverTooth = msg.toothId;
      }
      if (snapshot && msg.seat === snapshot.activeSeat && msg.seat !== mySeat) {
        crocodile.setHoveredTooth(msg.toothId);
      }
      break;
    }

    case 'taunt': {
      if (snapshot) {
        const p = snapshot.players.find((pl) => pl.seat === msg.seat);
        if (p) {
          p.tauntActive = msg.active;
          p.tauntTargetSeat = msg.targetSeat;
        }
      }
      if (msg.active && msg.seat !== mySeat) {
        audio.playWoodCreak();
      }
      break;
    }

    case 'tooth_result': {
      if (msg.outcome === 'trap') {
        crocodile.triggerTrapBite();
        mannequins.setClampedSeat(msg.seat);
        const isVictim = msg.seat === mySeat;
        horrorScene.triggerJumpscare(isVictim);
        audio.playJumpscareBite();
        ui.triggerBloodVignette(isVictim);
        ui.showBanner(`PHẬP! ${msg.playerName.toUpperCase()} ĐÃ ĐỨT TAY!`, 'danger', 2800);
      } else if (msg.outcome === 'fakeout') {
        crocodile.triggerFakeoutTwitch();
        horrorScene.triggerFakeout();
        audio.playFakeoutScreech();
        ui.showBanner('HÚ HỒN! HÀM CHỈ GIẬT NHẸ...', 'warn', 1400);
      } else {
        audio.playToothClack();
      }
      break;
    }

    case 'round_reset': {
      mannequins.setClampedSeat(null);
      crocodile.syncTeeth(msg.teeth);
      crocodile.triggerCrankOpen();
      audio.playJawCrankOpen();
      ui.showBanner(`HIỆP ${msg.roundNumber} • 16 RĂNG MỚI`, 'info', 2000);
      break;
    }

    case 'chat': {
      ui.appendChatMessage(msg.message);
      break;
    }

    case 'error': {
      ui.showError(msg.message);
      break;
    }
  }
}

function applySnapshot(next: RoomSnapshot): void {
  snapshot = next;
  ui.syncSnapshot(next);

  crocodile.syncTeeth(next.teeth);
  horrorScene.setRemainingTeeth(next.remainingTeeth);
  audio.setTensionState(next.phase === 'playing', next.remainingTeeth);

  if (next.phase === 'playing' && next.activeSeat !== null) {
    if (lastActiveSeat !== next.activeSeat) {
      crocodile.setTargetSeat(next.activeSeat);
      if (lastActiveSeat !== null) {
        audio.playGearGrind();
      }
      lastActiveSeat = next.activeSeat;
    }
    mannequins.setClampedSeat(null);
  } else if (next.phase === 'lobby') {
    lastActiveSeat = null;
    mannequins.setClampedSeat(null);
    crocodile.triggerCrankOpen();
  }
}

function isMyActiveTurn(): boolean {
  if (!snapshot || !myPlayerId) return false;
  if (snapshot.phase !== 'playing') return false;
  const me = snapshot.players.find((p) => p.id === myPlayerId);
  return Boolean(me && me.alive && snapshot.activeSeat === me.seat);
}

function isLocalAlive(): boolean {
  if (!snapshot || !myPlayerId) return false;
  const me = snapshot.players.find((p) => p.id === myPlayerId);
  return Boolean(me && me.alive);
}

// Mouse pointer tracking for precision raycasting (no forced Pointer Lock)
window.addEventListener('mousemove', (e) => {
  pointerNDC.x = (e.clientX / window.innerWidth) * 2 - 1;
  pointerNDC.y = -(e.clientY / window.innerHeight) * 2 + 1;
});

// Left-click to press a tooth when it's your turn
canvas.addEventListener('mousedown', (e) => {
  if (e.button !== 0) return;
  audio.unlock();
  if (!isMyActiveTurn()) return;
  if (localHoveredTooth === null) return;

  network.send({ type: 'press_tooth', toothId: localHoveredTooth });
});

// Hold [F] for Middle-Finger Taunt
window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  if (ui.isChatFocused()) return;
  if (!myPlayerId || !snapshot || snapshot.phase === 'lobby') return;

  if (e.code === 'KeyF' && isLocalAlive()) {
    audio.unlock();
    isHoldingF = true;
    mannequins.firstPersonArm.setActive(true);
    audio.playWoodCreak();
    lastCreakTime = performance.now();
    network.send({
      type: 'taunt',
      active: true,
      targetSeat: hoveredOpponentSeat,
    });
  }
});

window.addEventListener('keyup', (e) => {
  if (e.code === 'KeyF' && isHoldingF) {
    isHoldingF = false;
    mannequins.firstPersonArm.setActive(false);
    network.send({ type: 'taunt', active: false, targetSeat: null });
  }
});

window.addEventListener('blur', () => {
  if (isHoldingF) {
    isHoldingF = false;
    mannequins.firstPersonArm.setActive(false);
    network.send({ type: 'taunt', active: false, targetSeat: null });
  }
});

window.addEventListener('resize', () => horrorScene.resize());

// Start WebSocket connection
network.connect();

// Main render & interaction loop
let lastFrameTime = performance.now();

function animate(now: number): void {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, (now - lastFrameTime) / 1000);
  lastFrameTime = now;

  horrorScene.focusing = isMyActiveTurn() && !isHoldingF;
  horrorScene.update(dt);
  crocodile.update(dt);

  const players = snapshot?.players ?? [];
  mannequins.update(dt, players, snapshot?.activeSeat ?? null, (toothId) =>
    crocodile.getToothWorldPosition(toothId)
  );

  // Periodic wood creak while holding F taunt
  if (isHoldingF && now - lastCreakTime > 520) {
    lastCreakTime = now;
    audio.playWoodCreak();
  }

  // Raycast teeth & opponent mannequins when in room
  if (snapshot && myPlayerId && snapshot.phase !== 'lobby') {
    raycaster.setFromCamera(pointerNDC, horrorScene.camera);

    // 1. Tooth raycasting during active turn
    if (isMyActiveTurn()) {
      const toothHits = raycaster.intersectObjects(crocodile.toothMeshes, false);
      let nextHover: number | null = null;
      for (const hit of toothHits) {
        const tid = hit.object.userData.toothId as number | undefined;
        if (tid !== undefined && snapshot.teeth[tid] && !snapshot.teeth[tid].pressed) {
          nextHover = tid;
          break;
        }
      }
      localHoveredTooth = nextHover;
      crocodile.setHoveredTooth(nextHover);
      canvas.style.cursor = nextHover !== null ? 'pointer' : 'default';

      if (nextHover !== lastSentHoverTooth) {
        lastSentHoverTooth = nextHover;
        network.send({ type: 'hover_tooth', toothId: nextHover });
      }
    } else {
      localHoveredTooth = null;
      if (lastSentHoverTooth !== null) {
        lastSentHoverTooth = null;
        network.send({ type: 'hover_tooth', toothId: null });
      }
      canvas.style.cursor = 'default';
    }

    // 2. Opponent mannequin raycasting for [F] CÀ KHỊA prompt
    if (isLocalAlive()) {
      const mHits = raycaster.intersectObjects(mannequins.raycastTargets, false);
      let hitSeat: number | null = null;
      for (const hit of mHits) {
        const seat = hit.object.userData.mannequinSeat as number | undefined;
        if (seat !== undefined && seat !== mySeat) {
          const targetPlayer = snapshot.players.find((p) => p.seat === seat);
          if (targetPlayer) {
            hitSeat = seat;
            break;
          }
        }
      }
      hoveredOpponentSeat = hitSeat;
      const targetPlayer = hitSeat !== null ? snapshot.players.find((p) => p.seat === hitSeat) : null;
      ui.setTauntPrompt(targetPlayer ? targetPlayer.name : null, isHoldingF);
    } else {
      hoveredOpponentSeat = null;
      ui.setTauntPrompt(null, false);
    }

    // 3. Throttled (~12 Hz) head pose sync
    if (now - lastHeadSyncAt >= 83) {
      const pose = horrorScene.getHeadPose();
      if (Math.abs(pose.yaw - lastSentYaw) > 0.015 || Math.abs(pose.pitch - lastSentPitch) > 0.015) {
        lastHeadSyncAt = now;
        lastSentYaw = pose.yaw;
        lastSentPitch = pose.pitch;
        network.send({ type: 'head_pose', yaw: pose.yaw, pitch: pose.pitch });
      }
    }
  }

  ui.updateTimerBar();
  horrorScene.render();
}

requestAnimationFrame(animate);
