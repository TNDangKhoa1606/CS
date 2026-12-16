import { WS_PORT } from '../shared/types.js';
import type { ClientMessage, ServerMessage } from '../shared/protocol.js';

const STORAGE_TOKEN_KEY = 'cs_horror_session_token';
const STORAGE_NAME_KEY = 'cs_horror_player_name';

export interface NetworkCallbacks {
  onStatusChange: (connected: boolean, statusText: string) => void;
  onMessage: (msg: ServerMessage) => void;
}

export class GameNetworkClient {
  private ws: WebSocket | null = null;
  private reconnectTimer: number | null = null;
  private connected = false;
  private hasJoined = false;
  private pendingName: string | null = null;

  constructor(private callbacks: NetworkCallbacks) {}

  public getSavedName(): string {
    return localStorage.getItem(STORAGE_NAME_KEY) ?? '';
  }

  public getSavedSessionToken(): string | undefined {
    return localStorage.getItem(STORAGE_TOKEN_KEY) ?? undefined;
  }

  public saveSession(token: string, name: string): void {
    localStorage.setItem(STORAGE_TOKEN_KEY, token);
    localStorage.setItem(STORAGE_NAME_KEY, name);
  }

  public connect(): void {
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${protocol}//${window.location.hostname || 'localhost'}:${WS_PORT}`;
    this.callbacks.onStatusChange(false, `Đang kết nối tới ${url}...`);

    const ws = new WebSocket(url);
    this.ws = ws;

    ws.onopen = () => {
      this.connected = true;
      this.callbacks.onStatusChange(true, 'Đã kết nối máy chủ LAN.');

      // Auto-rejoin if user had already joined or has an active session token
      const savedToken = this.getSavedSessionToken();
      if (this.pendingName) {
        this.send({ type: 'join', name: this.pendingName, sessionToken: savedToken });
      } else if (this.hasJoined && savedToken) {
        this.send({ type: 'join', name: this.getSavedName(), sessionToken: savedToken });
      }
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(String(event.data)) as ServerMessage;
        if (msg.type === 'welcome') {
          this.hasJoined = true;
          this.pendingName = null;
          const me = msg.snapshot.players.find((p) => p.id === msg.playerId);
          this.saveSession(msg.sessionToken, me?.name ?? this.getSavedName());
        }
        this.callbacks.onMessage(msg);
      } catch {
        // Ignore malformed packet
      }
    };

    ws.onclose = () => {
      this.connected = false;
      this.callbacks.onStatusChange(false, 'Mất kết nối. Đang thử kết nối lại...');
      if (this.reconnectTimer !== null) window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = window.setTimeout(() => this.connect(), 1800);
    };

    ws.onerror = () => {
      ws.close();
    };
  }

  public join(name: string): void {
    const clean = name.trim();
    if (!clean) return;
    localStorage.setItem(STORAGE_NAME_KEY, clean);
    this.pendingName = clean;
    if (this.connected) {
      this.send({ type: 'join', name: clean, sessionToken: this.getSavedSessionToken() });
    }
  }

  public send(msg: ClientMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }
}
