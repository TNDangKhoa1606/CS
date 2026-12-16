import { WebSocketServer, WebSocket } from 'ws';
import { WS_PORT } from '../shared/types.js';
import type { ClientMessage, ServerMessage } from '../shared/protocol.js';
import { CrocodileGameEngine } from './game.js';
import { BotController } from './bots.js';
import { printStartupBanner } from './network.js';

const lanUrls = printStartupBanner();
const engine = new CrocodileGameEngine({ lanUrls });

interface ClientConnection {
  ws: WebSocket;
  playerId: string | null;
}

const clients = new Set<ClientConnection>();

function send(ws: WebSocket, msg: ServerMessage): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function broadcast(msg: ServerMessage, except?: WebSocket): void {
  const payload = JSON.stringify(msg);
  for (const client of clients) {
    if (client.ws !== except && client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(payload);
    }
  }
}

function broadcastSnapshot(): void {
  broadcast({ type: 'snapshot', snapshot: engine.getSnapshot() });
}

function handleToothPress(playerId: string, toothId: number, replyWs?: WebSocket): void {
  const res = engine.pressTooth(playerId, toothId);
  if ('error' in res) {
    if (replyWs) send(replyWs, { type: 'error', message: res.error });
    return;
  }
  broadcast({
    type: 'tooth_result',
    seat: res.result.seat,
    playerName: res.result.playerName,
    toothId: res.result.toothId,
    outcome: res.result.outcome,
    remainingTeeth: res.result.remainingTeeth,
    eliminated: res.result.eliminated,
  });
  broadcastSnapshot();
}

const bots = new BotController(engine, broadcast, (botId, toothId) => {
  handleToothPress(botId, toothId);
});

const wss = new WebSocketServer({
  host: '0.0.0.0',
  port: WS_PORT,
});

wss.on('connection', (ws) => {
  const conn: ClientConnection = { ws, playerId: null };
  clients.add(conn);

  // Send initial lobby snapshot so client sees room status even before joining
  send(ws, { type: 'snapshot', snapshot: engine.getSnapshot() });

  ws.on('message', (raw) => {
    let msg: ClientMessage;
    try {
      msg = JSON.parse(raw.toString()) as ClientMessage;
    } catch {
      send(ws, { type: 'error', message: 'Dữ liệu không hợp lệ.' });
      return;
    }

    switch (msg.type) {
      case 'join': {
        const res = engine.joinPlayer(msg.name ?? '', msg.sessionToken);
        if ('error' in res) {
          send(ws, { type: 'error', message: res.error });
          return;
        }
        conn.playerId = res.player.id;
        send(ws, {
          type: 'welcome',
          playerId: res.player.id,
          sessionToken: res.sessionToken,
          seat: res.player.seat,
          snapshot: engine.getSnapshot(),
        });
        broadcastSnapshot();
        break;
      }

      case 'set_ready': {
        if (!conn.playerId) return;
        if (engine.setReady(conn.playerId, Boolean(msg.ready))) {
          broadcastSnapshot();
        }
        break;
      }

      case 'update_lobby': {
        if (!conn.playerId) return;
        const res = engine.updateLobbySettings(conn.playerId, {
          buyIn: msg.buyIn,
          fillWithBots: msg.fillWithBots,
        });
        if ('error' in res) {
          send(ws, { type: 'error', message: res.error });
        } else {
          broadcastSnapshot();
        }
        break;
      }

      case 'start_game': {
        if (!conn.playerId) return;
        const res = engine.startGame(conn.playerId);
        if ('error' in res) {
          send(ws, { type: 'error', message: res.error });
        } else {
          broadcastSnapshot();
        }
        break;
      }

      case 'rematch': {
        if (!conn.playerId) return;
        const res = engine.rematch(conn.playerId);
        if ('error' in res) {
          send(ws, { type: 'error', message: res.error });
        } else {
          broadcastSnapshot();
        }
        break;
      }

      case 'press_tooth': {
        if (!conn.playerId) return;
        handleToothPress(conn.playerId, msg.toothId, ws);
        break;
      }

      case 'hover_tooth': {
        if (!conn.playerId) return;
        const res = engine.updateHoverTooth(conn.playerId, msg.toothId);
        if (res) {
          broadcast({ type: 'hover_tooth', seat: res.seat, toothId: res.toothId }, ws);
        }
        break;
      }

      case 'head_pose': {
        if (!conn.playerId) return;
        const res = engine.updateHeadPose(conn.playerId, msg.yaw, msg.pitch);
        if (res) {
          broadcast({ type: 'head_pose', seat: res.seat, yaw: res.yaw, pitch: res.pitch }, ws);
        }
        break;
      }

      case 'taunt': {
        if (!conn.playerId) return;
        const res = engine.updateTaunt(conn.playerId, Boolean(msg.active), msg.targetSeat);
        if (res) {
          broadcast(
            {
              type: 'taunt',
              seat: res.seat,
              active: res.active,
              targetSeat: res.targetSeat,
            },
            ws
          );
        }
        break;
      }

      case 'chat': {
        if (!conn.playerId) return;
        const chatMsg = engine.addPlayerChat(conn.playerId, msg.text ?? '');
        if (chatMsg) {
          broadcast({ type: 'chat', message: chatMsg });
        }
        break;
      }
    }
  });

  ws.on('close', () => {
    clients.delete(conn);
    if (conn.playerId) {
      engine.disconnectPlayer(conn.playerId);
      broadcastSnapshot();
    }
  });
});

// Authoritative tick loop (turn timeout, post-bite reset, bot AI)
setInterval(() => {
  const tickResult = engine.tick();
  if (tickResult.autoPress) {
    broadcast({
      type: 'tooth_result',
      seat: tickResult.autoPress.seat,
      playerName: tickResult.autoPress.playerName,
      toothId: tickResult.autoPress.toothId,
      outcome: tickResult.autoPress.outcome,
      remainingTeeth: tickResult.autoPress.remainingTeeth,
      eliminated: tickResult.autoPress.eliminated,
    });
    broadcastSnapshot();
  } else if (tickResult.roundReset) {
    broadcast({
      type: 'round_reset',
      roundNumber: tickResult.roundReset.roundNumber,
      teeth: tickResult.roundReset.teeth,
      activeSeat: tickResult.roundReset.activeSeat,
      turnDeadlineMs: tickResult.roundReset.turnDeadlineMs,
    });
    broadcastSnapshot();
  } else if (tickResult.gameOver) {
    broadcastSnapshot();
  }

  bots.tick(Date.now());
}, 150);

wss.on('error', (err) => {
  console.error('WebSocket server error:', err);
});
