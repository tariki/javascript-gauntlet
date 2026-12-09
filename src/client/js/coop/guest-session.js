/**
 * Coop.GuestSession: ゲストの中継サーバーとの通信(docs/functional-design.md の GuestSession・UC4)。
 * ロビー: 部屋への参加、キャラクター選択の送信、lobby_state / select_result の受信。
 * ゲーム: game_start / level_load の受信、level_ready・INPUT の送信、SNAPSHOT の受信(動かないエンティティの表と補間)(PRD F6)、
 * ホストのタブの表示/非表示(host_visibility)と、スナップショットの途絶(「通信が不安定です」)。
 * 依存(RelayConnection・Lobby・WebSocket)は注入できる。Node.js では本物の中継サーバーで統合テストする。
 */
(function(root, factory) {
  'use strict';
  if (typeof module !== 'undefined' && module.exports)
    module.exports = factory(require('./protocol.js'), require('./lobby.js'), require('./relay-connection.js'),
      require('./interpolator.js'), require('./overlay.js'), require('./config.js'));
  else
    (root.Coop = root.Coop || {}).GuestSession = factory(root.Coop.Protocol, root.Coop.Lobby, root.Coop.RelayConnection,
      root.Coop.Interpolator, root.Coop.Overlay, root.Coop.config);
})(this, function(Protocol, Lobby, RelayConnection, Interpolator, Overlay, config) {
  'use strict';

  const MAX_STATIC_ID = 0xFFFF;
  const MAX_LEVEL = 0xFF;

  function isByte(v) { return Number.isInteger(v) && v >= 0 && v <= 0xFF; }
  function isCoord(v) { return Number.isFinite(v) && v >= -0x8000 && v <= 0xFFFF; }
  function isLevel(v) { return Number.isInteger(v) && v >= 0 && v <= MAX_LEVEL; }

  /** @returns {boolean} level_load の statics の1件の形が正しい */
  function isStatic(item) {
    if (!item || typeof item !== 'object' || !Number.isInteger(item.id) || item.id < 0 || item.id > MAX_STATIC_ID) return false;
    if (![item.sx, item.sy, item.w, item.h].every(isByte) || !isCoord(item.x) || !isCoord(item.y)) return false;
    if (item.anim === undefined) return true;
    return !!item.anim && Number.isInteger(item.anim.frames) && item.anim.frames >= 1 && item.anim.frames <= 64 &&
      typeof item.anim.fpf === 'number' && item.anim.fpf > 0;
  }

  class GuestSession {
    /**
     * @param {{ url: string, WebSocket?: Function, connection?: object,
     *           onLobbyState?: Function, onSelectResult?: Function, onClosed?: Function }} options
     *   onLobbyState(state) / onSelectResult({ ok, reason }) / onClosed(reason): 'host_left' | 'idle' | 'connection_lost'
     *   onGameStart(nlevel, highScore) / onLevelLoad(nlevel) / onCue(cue, stale): 描画時刻に達した Cue
     *   now(): 補間の時計(ミリ秒。既定 performance.now)
     */
    constructor(options) {
      this.options = options;
      this.conn = new RelayConnection(Object.assign({ url: options.url, WebSocket: options.WebSocket }, options.connection));
      this.code = null;
      this.index = null;
      this.lobbyState = null;
      this.closed = false;
      this.now = options.now || (() => (typeof performance !== 'undefined' ? performance.now() : Date.now()));
      this.nlevel = null;          // level_load を受けたレベル(このレベルのスナップショットだけを使う)
      this.staticTable = [];       // id → { sx, sy, x, y, w, h, anim? }(扉・宝・生成器・出口)
      this.interpolator = new Interpolator({ onCue: (cue, stale) => { if (this.options.onCue) this.options.onCue(cue, stale); } });
      this.inputFlags = null;      // 最後に送った INPUT
      this.inputSeq = 0;
      this.inGame = false;         // game_start を受けてから、ゲームの後の lobby_state まで
      this.lastSnapshotAt = null;  // 最後にスナップショット(なければ level_load)を受けた時刻(通信不安定の判定。ゲーム外は null)
      this.hostHidden = false;     // ホストのタブが非表示(host_visibility)
      this.perf = options.perf || null;   // ?perf=1 の集計(Coop.Perf)。なければ測らない
      this.lastPerfPing = null;
      this.inputFrame = new Uint8Array(1 + Protocol.INPUT_LENGTH);
    }

    /**
     * @param {string} code - 部屋コード(大文字に変換して送る)
     * @returns {Promise<{ code: string, index: number }>} 失敗は code(Protocol.ERROR か CONNECTION_FAILED)と表示文言を持つエラー
     */
    async joinRoom(code, name) {
      let joined;
      try {
        await this.conn.open();
        // 応答を待つ間に届く lobby_state を取りこぼさないよう、先に登録する
        this.conn.on('relay', (m) => this.onRelay(m));
        joined = await this.conn.request({
          type: 'join_room', code: String(code).trim().toUpperCase(), name, protocolVersion: Protocol.PROTOCOL_VERSION,
        }, 'room_joined');
      } catch (err) {
        this.closed = true;
        this.conn.close();
        throw err;
      }
      this.code = joined.code;
      this.index = joined.index;
      this.conn.on('room_closed', (m) => this.finish(m.reason === 'host_left' || m.reason === 'idle' ? m.reason : 'connection_lost'));
      this.conn.onClose((reason) => this.finish(reason));
      this.conn.onBinary((from, bytes) => this.onBinary(from, bytes));
      return { code: this.code, index: this.index };
    }

    /** @param {number} slot - 選ぶキャラクター(判定はホストが行い、select_result で返る) */
    selectCharacter(slot) {
      this.conn.send({ type: 'relay', data: { type: 'select_character', slot } });
    }

    /** 部屋を出る */
    leave() {
      if (this.closed) return;
      this.closed = true;
      this.conn.send({ type: 'leave_room' });
      this.conn.close();
    }

    /** レベルの読み込みが終わったことをホストに知らせる */
    sendLevelReady(nlevel) {
      this.conn.send({ type: 'relay', data: { type: 'level_ready', nlevel } });
    }

    /**
     * 自分の操作を送る(前回と同じなら送らない。force なら同じでも送る)。
     * @param {number} flags - Protocol.INPUT_BIT のビット
     */
    sendInput(flags, force) {
      if (flags === this.inputFlags && !force) return;
      this.inputFlags = flags;
      this.inputSeq = (this.inputSeq + 1) & 0xFF;
      if (this.perf) this.perf.inputSent(this.inputSeq);
      this.inputFrame[0] = Protocol.PEER.HOST;
      this.inputFrame.set(Protocol.encodeInput(flags, this.inputSeq), 1);
      this.conn.sendBinary(this.inputFrame);
    }

    /**
     * @param {object} out - Interpolator.createView() の戻り値
     * @returns {boolean} 描くものがある(今のレベルのスナップショットが届いている)
     */
    interpolatedView(out) {
      return this.interpolator.sample(this.now(), out);
    }

    /** @returns {Array<object|undefined>} 動かないエンティティの表(id → 見た目。消えたものは undefined) */
    statics() {
      return this.staticTable;
    }

    onBinary(from, bytes) {
      if (from !== Protocol.PEER.HOST || this.nlevel === null) return;
      // 違うレベルのものは読み込む前に捨てる(リングバッファの要素を壊さない。ヘッダの nlevel はペイロードの5バイト目)
      if (bytes.length < 1 + Protocol.SNAPSHOT.HEADER || bytes[1 + 5] !== this.nlevel) return;
      const snapshot = this.interpolator.writable();
      if (!Protocol.readSnapshot(bytes, 1, snapshot) || snapshot.nlevel !== this.nlevel) return;
      for (let n = 0; n < snapshot.staticCount; n++) {
        const s = snapshot.statics[n];
        if (s.removed) {
          this.staticTable[s.id] = undefined;
        } else {
          const item = this.staticTable[s.id] || (this.staticTable[s.id] = { anim: undefined });
          item.sx = s.sx; item.sy = s.sy; item.x = s.x; item.y = s.y; item.w = s.w; item.h = s.h;
        }
      }
      this.lastSnapshotAt = this.now();
      this.interpolator.commit(this.lastSnapshotAt);
    }

    /** ?perf=1: ゲーム中に config.NET.PERF_PING_INTERVAL_MS ごとに perf_ping を送る(ホストまでの往復遅延。毎フレーム呼んでよい) */
    perfPing() {
      if (!this.perf || !this.inGame || this.closed) return;
      const now = this.now();
      if (this.lastPerfPing !== null && now - this.lastPerfPing < config.NET.PERF_PING_INTERVAL_MS) return;
      this.lastPerfPing = now;
      this.conn.send({ type: 'relay', data: { type: 'perf_ping', t: now } });
    }

    /** @returns {boolean} ゲーム中に、スナップショットが config.NET.UNSTABLE_MS 以上届いていない(「通信が不安定です」) */
    stalled() {
      return Overlay.stalled(this.lastSnapshotAt, this.now());
    }

    onGameStart(data) {
      if (!isLevel(data.nlevel)) return;
      this.nlevel = null;
      this.inputFlags = null;
      this.inGame = true;
      if (this.options.onGameStart) this.options.onGameStart(data.nlevel, Number(data.highScore) || 0);
    }

    onLevelLoad(data) {
      if (!this.inGame) return;   // (game_start の後だけ。ゲーム中に入ったゲストはロビーで待つ)
      if (!isLevel(data.nlevel) || !Array.isArray(data.statics) || data.statics.length > MAX_STATIC_ID + 1) return;
      if (!data.statics.every(isStatic)) return;
      this.interpolator.flush();
      this.interpolator.reset();
      this.staticTable = [];
      for (const s of data.statics) {
        this.staticTable[s.id] = { sx: s.sx, sy: s.sy, x: s.x, y: s.y, w: s.w, h: s.h,
          anim: s.anim ? { frames: s.anim.frames, fpf: s.anim.fpf } : undefined };
      }
      this.nlevel = data.nlevel;
      this.lastSnapshotAt = this.now();   // (ホストはゲストの読み込みを待つ間も送らないため、ここから数える)
      if (this.options.onLevelLoad) this.options.onLevelLoad(data.nlevel);
    }

    onRelay(message) {
      const data = message.data;
      if (message.from !== Protocol.PEER.HOST || !data || typeof data !== 'object') return;   // ホスト以外からのものは捨てる
      if (data.type === 'lobby_state') {
        if (!Lobby.isLobbyState(data)) return;
        this.lobbyState = { started: data.started, members: data.members, highScore: Number(data.highScore) || 0 };
        if (!data.started) {   // ゲームの後: 次の game_start まで level_load・スナップショットを使わない
          this.inGame = false;
          this.nlevel = null;
          this.lastSnapshotAt = null;
          this.setHostHidden(false);
        }
        if (this.options.onLobbyState) this.options.onLobbyState(this.lobbyState);
      } else if (data.type === 'select_result') {
        if (this.options.onSelectResult) this.options.onSelectResult({ ok: data.ok === true, reason: data.reason });
      } else if (data.type === 'game_start') {
        this.onGameStart(data);
      } else if (data.type === 'level_load') {
        this.onLevelLoad(data);
      } else if (data.type === 'host_visibility') {
        if (typeof data.hidden === 'boolean') this.setHostHidden(data.hidden);
      } else if (data.type === 'perf_pong') {
        if (this.perf && Number.isFinite(data.t)) this.perf.rtt(this.now() - data.t);
      }
    }

    setHostHidden(hidden) {
      if (hidden === this.hostHidden) return;
      this.hostHidden = hidden;
      if (!hidden && this.lastSnapshotAt !== null) this.lastSnapshotAt = this.now();   // (戻った直後に「通信が不安定です」を出さない)
      if (this.options.onHostVisibility) this.options.onHostVisibility(hidden);
    }

    finish(reason) {
      if (this.closed) return;
      this.closed = true;
      this.conn.close();
      if (this.options.onClosed) this.options.onClosed(reason);
    }
  }

  return GuestSession;
});
