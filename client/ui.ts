import type { ChatMessage, RoomSnapshot } from '../shared/types.js';
import { TURN_DURATION_MS } from '../shared/types.js';

export interface UIActions {
  onJoin: (name: string) => void;
  onToggleReady: (ready: boolean) => void;
  onUpdateLobby: (settings: { buyIn?: number; fillWithBots?: boolean }) => void;
  onStartGame: () => void;
  onRematch: () => void;
  onSendChat: (text: string) => void;
  onToggleMute: () => boolean;
}

export class HorrorUI {
  private hud = document.getElementById('hud')!;
  private lobbyOverlay = document.getElementById('lobby-overlay')!;
  private lobbyJoinSection = document.getElementById('lobby-join-section')!;
  private lobbyRoomSection = document.getElementById('lobby-room-section')!;
  private inputName = document.getElementById('input-name') as HTMLInputElement;
  private btnJoin = document.getElementById('btn-join') as HTMLButtonElement;
  private connectionStatus = document.getElementById('connection-status')!;
  private seatCount = document.getElementById('seat-count')!;
  private seatList = document.getElementById('seat-list')!;
  private lanHint = document.getElementById('lan-hint')!;
  private chkBots = document.getElementById('chk-bots') as HTMLInputElement;
  private selectBuyIn = document.getElementById('select-buyin') as HTMLSelectElement;
  private btnReady = document.getElementById('btn-ready') as HTMLButtonElement;
  private btnStart = document.getElementById('btn-start') as HTMLButtonElement;
  private lobbyError = document.getElementById('lobby-error')!;

  private hudTeethCount = document.getElementById('hud-teeth-count')!;
  private hudPotValue = document.getElementById('hud-pot-value')!;
  private hudMyChips = document.getElementById('hud-my-chips')!;
  private turnPanel = document.getElementById('turn-panel')!;
  private turnLabel = document.getElementById('turn-label')!;
  private turnTimerFill = document.getElementById('turn-timer-fill')!;
  private turnSubtext = document.getElementById('turn-subtext')!;

  private chatDrawer = document.getElementById('chat-drawer')!;
  private chatMessages = document.getElementById('chat-messages')!;
  private chatForm = document.getElementById('chat-form') as HTMLFormElement;
  private chatInput = document.getElementById('chat-input') as HTMLInputElement;
  private btnToggleChat = document.getElementById('btn-toggle-chat') as HTMLButtonElement;

  private btnMute = document.getElementById('btn-mute') as HTMLButtonElement;
  private btnHelp = document.getElementById('btn-help') as HTMLButtonElement;
  private helpModal = document.getElementById('help-modal')!;
  private btnCloseHelp = document.getElementById('btn-close-help') as HTMLButtonElement;

  private gameoverOverlay = document.getElementById('gameover-overlay')!;
  private gameoverTitle = document.getElementById('gameover-title')!;
  private gameoverDesc = document.getElementById('gameover-desc')!;
  private gameoverStandings = document.getElementById('gameover-standings')!;
  private btnRematch = document.getElementById('btn-rematch') as HTMLButtonElement;

  private bloodFlash = document.getElementById('blood-flash')!;
  private tauntHint = document.getElementById('taunt-hint')!;
  private centerBanner = document.getElementById('center-banner')!;

  private myPlayerId: string | null = null;
  private lastSnapshot: RoomSnapshot | null = null;
  private clockOffsetMs = 0;
  private bannerTimer: number | null = null;
  private renderedChatIds = new Set<string>();

  constructor(private actions: UIActions, savedName: string) {
    this.inputName.value = savedName;
    this.bindEvents();
  }

  public setMyPlayerId(id: string): void {
    this.myPlayerId = id;
    this.lobbyJoinSection.classList.add('hidden');
    this.lobbyRoomSection.classList.remove('hidden');
  }

  public setConnectionStatus(connected: boolean, text: string): void {
    this.connectionStatus.textContent = text;
    this.connectionStatus.classList.toggle('ok', connected);
    this.btnJoin.disabled = !connected;
  }

  public showError(msg: string): void {
    this.lobbyError.textContent = msg;
    window.setTimeout(() => {
      if (this.lobbyError.textContent === msg) {
        this.lobbyError.textContent = '';
      }
    }, 4000);
  }

  public setTauntPrompt(targetName: string | null, isHoldingF: boolean): void {
    if (!targetName) {
      this.tauntHint.classList.add('hidden');
      return;
    }
    this.tauntHint.textContent = isHoldingF
      ? `ĐANG CÀ KHỊA ${targetName.toUpperCase()}!`
      : `[F] CÀ KHỊA ${targetName.toUpperCase()}`;
    this.tauntHint.classList.remove('hidden');
  }

  public showBanner(text: string, variant: 'danger' | 'warn' | 'info' = 'info', durationMs = 2200): void {
    this.centerBanner.textContent = text;
    this.centerBanner.className = `center-banner ${variant}`;
    if (this.bannerTimer !== null) window.clearTimeout(this.bannerTimer);
    this.bannerTimer = window.setTimeout(() => {
      this.centerBanner.classList.add('hidden');
    }, durationMs);
  }

  public triggerBloodVignette(strong: boolean): void {
    this.bloodFlash.classList.remove('active', 'strong');
    void this.bloodFlash.offsetWidth;
    this.bloodFlash.classList.add('active');
    if (strong) this.bloodFlash.classList.add('strong');
    window.setTimeout(() => {
      this.bloodFlash.classList.remove('active', 'strong');
    }, strong ? 1500 : 500);
  }

  public appendChatMessage(msg: ChatMessage): void {
    if (this.renderedChatIds.has(msg.id)) return;
    this.renderedChatIds.add(msg.id);

    const row = document.createElement('div');
    row.className = msg.system ? 'chat-line system' : 'chat-line';
    if (msg.system) {
      row.textContent = `• ${msg.text}`;
    } else {
      const nameSpan = document.createElement('span');
      nameSpan.className = 'chat-sender';
      nameSpan.textContent = `${msg.senderName}: `;
      const textSpan = document.createElement('span');
      textSpan.textContent = msg.text;
      row.append(nameSpan, textSpan);
    }
    this.chatMessages.appendChild(row);
    this.chatMessages.scrollTop = this.chatMessages.scrollHeight;
  }

  public syncSnapshot(snapshot: RoomSnapshot): void {
    this.lastSnapshot = snapshot;
    this.clockOffsetMs = snapshot.serverNowMs - Date.now();

    for (const msg of snapshot.chat) {
      this.appendChatMessage(msg);
    }

    const me = snapshot.players.find((p) => p.id === this.myPlayerId) ?? null;
    const isHost = Boolean(this.myPlayerId && snapshot.hostId === this.myPlayerId);

    // LAN URL hint
    if (snapshot.lanUrls.length > 0) {
      this.lanHint.textContent = `LAN: ${snapshot.lanUrls[0]}`;
    }

    // Lobby visibility
    const showLobby = !this.myPlayerId || snapshot.phase === 'lobby';
    this.lobbyOverlay.classList.toggle('hidden', !showLobby);
    this.hud.classList.toggle('hidden', showLobby);
    this.gameoverOverlay.classList.toggle('hidden', snapshot.phase !== 'game_over' || !this.myPlayerId);

    // Update Lobby Seat List
    this.seatCount.textContent = String(snapshot.players.length);
    this.seatList.innerHTML = '';
    for (let s = 0; s < 6; s++) {
      const p = snapshot.players.find((pl) => pl.seat === s);
      const item = document.createElement('div');
      item.className = `seat-item ${p ? 'occupied' : 'empty'} ${p?.id === this.myPlayerId ? 'me' : ''}`;
      if (p) {
        const badge = p.isBot ? 'BOT' : p.id === snapshot.hostId ? 'CHỦ BÀN' : p.ready ? 'SẴN SÀNG' : 'ĐANG CHỜ';
        item.innerHTML = `
          <span class="seat-num">#${s + 1}</span>
          <span class="seat-name">${this.escapeHtml(p.name)}</span>
          <span class="seat-badge ${p.ready || p.isBot ? 'ready' : ''}">${badge}</span>
        `;
      } else {
        item.innerHTML = `<span class="seat-num">#${s + 1}</span><span class="seat-name muted">Ghế trống</span>`;
      }
      this.seatList.appendChild(item);
    }

    // Lobby controls
    this.chkBots.checked = snapshot.fillWithBots;
    this.chkBots.disabled = !isHost;
    this.selectBuyIn.value = String(snapshot.buyIn);
    this.selectBuyIn.disabled = !isHost;

    if (me) {
      this.btnReady.textContent = me.ready ? 'HỦY SẴN SÀNG' : 'SẴN SÀNG';
      this.btnReady.classList.toggle('active', me.ready);
      this.hudMyChips.textContent = `${me.chips} CHIP`;
    }

    this.btnStart.disabled = !isHost;
    this.btnStart.title = isHost ? '' : 'Chỉ chủ bàn mới có thể bắt đầu';

    // HUD top-left
    this.hudTeethCount.textContent = `CÒN ${snapshot.remainingTeeth} RĂNG`;
    this.hudTeethCount.classList.toggle('danger', snapshot.remainingTeeth <= 5);
    this.hudPotValue.textContent = snapshot.pot > 0 ? `${snapshot.pot} CHIP` : 'SINH TỒN';

    // HUD bottom-right turn panel
    const activePlayer = snapshot.players.find((p) => p.seat === snapshot.activeSeat) ?? null;
    const isMyTurn = Boolean(me && me.alive && snapshot.phase === 'playing' && snapshot.activeSeat === me.seat);

    this.turnPanel.classList.toggle('my-turn', isMyTurn);
    this.turnPanel.classList.toggle('dead', Boolean(me && !me.alive));

    if (me && !me.alive) {
      this.turnLabel.textContent = 'CHẾ ĐỘ BÓNG MA • ĐÃ ĐỨT TAY';
      this.turnSubtext.textContent = activePlayer
        ? `Đang xem ${activePlayer.name} khám răng...`
        : 'Chờ người sống sót cuối cùng...';
    } else if (snapshot.phase === 'bite_pause') {
      this.turnLabel.textContent = 'PHẬP! HÀM ĐÃ SẬP!';
      this.turnSubtext.textContent = 'Chờ hàm cá sấu mở lại...';
    } else if (isMyTurn) {
      this.turnLabel.textContent = 'LƯỢT CỦA BẠN';
      this.turnSubtext.textContent = 'Click chọn 1 chiếc răng • Giữ chuột phải / A-D để nhìn quanh';
    } else if (activePlayer) {
      this.turnLabel.textContent = `LƯỢT CỦA ${activePlayer.name.toUpperCase()}`;
      this.turnSubtext.textContent = 'Giữ chuột phải / A-D để xoay đầu • Giữ F cà khịa';
    } else {
      this.turnLabel.textContent = 'ĐANG CHỜ...';
    }

    // Game over modal
    if (snapshot.phase === 'game_over') {
      this.gameoverTitle.textContent = snapshot.winnerName
        ? `${snapshot.winnerName.toUpperCase()} SỐNG SÓT!`
        : 'KẾT THÚC VÁN';
      this.gameoverDesc.textContent =
        snapshot.pot > 0
          ? `Gom trọn Hũ Thưởng ${snapshot.pot} chip!`
          : 'Người duy nhất còn nguyên cánh tay gỗ.';

      const sorted = [...snapshot.players].sort((a, b) => {
        if (a.alive !== b.alive) return a.alive ? -1 : 1;
        return (b.eliminatedOrder ?? 0) - (a.eliminatedOrder ?? 0);
      });
      this.gameoverStandings.innerHTML = sorted
        .map(
          (p) => `
          <div class="standing-row ${p.alive ? 'winner' : 'dead'}">
            <span>${this.escapeHtml(p.name)}</span>
            <span>${p.alive ? 'SỐNG SÓT' : 'ĐÃ ĐỨT TAY'} • ${p.chips} chip</span>
          </div>`
        )
        .join('');

      this.btnRematch.disabled = !isHost;
      this.btnRematch.textContent = isHost ? 'CHƠI VÁN MỚI' : 'CHỜ CHỦ BÀN MỞ VÁN MỚI...';
    }
  }

  /**
   * Smoothly animates the 15s turn timer bar every frame.
   */
  public updateTimerBar(): void {
    if (!this.lastSnapshot || !this.lastSnapshot.turnDeadlineMs || this.lastSnapshot.phase !== 'playing') {
      this.turnTimerFill.style.width = '0%';
      return;
    }
    const approxServerNow = Date.now() + this.clockOffsetMs;
    const remaining = Math.max(0, this.lastSnapshot.turnDeadlineMs - approxServerNow);
    const pct = Math.min(100, (remaining / TURN_DURATION_MS) * 100);
    this.turnTimerFill.style.width = `${pct}%`;
    this.turnTimerFill.classList.toggle('urgent', remaining < 4500);
  }

  public isChatFocused(): boolean {
    return document.activeElement === this.chatInput;
  }

  private toggleChat(open?: boolean): void {
    const isCollapsed = this.chatDrawer.classList.contains('collapsed');
    const shouldOpen = open ?? isCollapsed;
    this.chatDrawer.classList.toggle('collapsed', !shouldOpen);
    this.btnToggleChat.textContent = shouldOpen ? 'THU GỌN [Esc]' : 'MỞ [Enter]';
    if (shouldOpen) {
      this.chatInput.focus();
    } else {
      this.chatInput.blur();
    }
  }

  private bindEvents(): void {
    const submitJoin = () => {
      const name = this.inputName.value.trim();
      if (!name) {
        this.inputName.focus();
        return;
      }
      this.actions.onJoin(name);
    };

    this.btnJoin.addEventListener('click', submitJoin);
    this.inputName.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') submitJoin();
    });

    this.btnReady.addEventListener('click', () => {
      const me = this.lastSnapshot?.players.find((p) => p.id === this.myPlayerId);
      this.actions.onToggleReady(!(me?.ready ?? false));
    });

    this.chkBots.addEventListener('change', () => {
      this.actions.onUpdateLobby({ fillWithBots: this.chkBots.checked });
    });

    this.selectBuyIn.addEventListener('change', () => {
      this.actions.onUpdateLobby({ buyIn: Number(this.selectBuyIn.value) });
    });

    this.btnStart.addEventListener('click', () => this.actions.onStartGame());
    this.btnRematch.addEventListener('click', () => this.actions.onRematch());

    this.btnToggleChat.addEventListener('click', () => this.toggleChat());
    this.chatForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const text = this.chatInput.value.trim();
      if (text) {
        this.actions.onSendChat(text);
        this.chatInput.value = '';
      }
      this.toggleChat(false);
    });

    this.btnMute.addEventListener('click', () => {
      const muted = this.actions.onToggleMute();
      this.btnMute.textContent = muted ? '🔇' : '🔊';
    });

    this.btnHelp.addEventListener('click', () => this.helpModal.classList.toggle('hidden'));
    this.btnCloseHelp.addEventListener('click', () => this.helpModal.classList.add('hidden'));

    window.addEventListener('keydown', (e) => {
      if (!this.myPlayerId || this.lastSnapshot?.phase === 'lobby') return;

      if (e.key === 'Enter' && !this.isChatFocused()) {
        e.preventDefault();
        this.toggleChat(true);
      } else if (e.key === 'Escape') {
        if (!this.helpModal.classList.contains('hidden')) {
          this.helpModal.classList.add('hidden');
        } else if (!this.chatDrawer.classList.contains('collapsed')) {
          this.toggleChat(false);
        }
      } else if ((e.key === 'm' || e.key === 'M') && !this.isChatFocused()) {
        const muted = this.actions.onToggleMute();
        this.btnMute.textContent = muted ? '🔇' : '🔊';
      }
    });
  }

  private escapeHtml(str: string): string {
    return str
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;');
  }
}
