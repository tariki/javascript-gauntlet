/**
 * Coop.HostSession: ホストの中継サーバーとの通信(docs/functional-design.md の HostSession・UC4)。
 * ロビー: 部屋の作成、ゲストの参加・退出・キャラクター選択の判定(Coop.Lobby.LobbyRoom)、lobby_state の配信。
 * ゲーム: game_start、レベルの待ち合わせ(level_load → level_ready)、スナップショットの送信(HostNet)、INPUT の受信、
 * ゲーム中の退出と途中参加(予約 → game_start / level_load → level_ready で参加)、終了後のロビーへの復帰(PRD F6・F7)。
 * 依存(RelayConnection・Lobby・WebSocket)は注入できる。Node.js では本物の中継サーバーで統合テストする。
 */
(function(root, factory) {
  'use strict';
  if (typeof module !== 'undefined' && module.exports)
    module.exports = factory(require('./protocol.js'), require('./lobby.js'), require('./relay-connection.js'),
      require('./cue-buffer.js'), require('./snapshot-builder.js'), require('./config.js'));
  else
    (root.Coop = root.Coop || {}).HostSession = factory(root.Coop.Protocol, root.Coop.Lobby, root.Coop.RelayConnection,
      root.Coop.CueBuffer, root.Coop.SnapshotBuilder, root.Coop.config);
})(this, function(Protocol, Lobby, RelayConnection, CueBuffer, SnapshotBuilder, config) {
  'use strict';

  /**
   * ポート game.net のホストの実装(docs/architecture.md の「ポート game.net」)。
   * getSource() はスナップショットの元(SnapshotBuilder#build の source から cues を除いたもの)と、
   * 勝敗の演出中かを表す slow を返す。
   */
  class HostNet {
    constructor(session, getSource, tile) {
      this.session = session;
      this.getSource = getSource;
      this.tile = tile;
      this.cues = new CueBuffer();
      this.builder = new SnapshotBuilder({ warn: (text) => console.warn(text) });
      this.lastSent = null;
      this.lastSize = 0;
      this.level = null;   // 今のレベル { nlevel, map }(読み込みが終わったもの。途中参加のゲストに送る)
    }

    addCue(cue) {
      this.cues.add(cue);
    }

    /** レベルの読み込み後: 動かないエンティティの全件を level_load で送り、ゲストの level_ready を待ってから proceed */
    onLevelLoaded(map, proceed) {
      this.cues.clear();
      this.lastSent = null;
      this.level = { nlevel: map.nlevel, map };
      const statics = this.builder.levelStatics(map.entities, this.tile);
      this.session.waitLevelReady(map.nlevel, statics, proceed);
    }

    /** @returns {{ nlevel: number, statics: object[] }|null} 今のレベルと動かないエンティティの今の状態(最初のレベルの読み込み前は null) */
    currentLevel() {
      if (!this.level) return null;
      return { nlevel: this.level.nlevel, statics: this.builder.currentStatics(this.level.map.entities, this.tile) };
    }

    /** draw の後に毎フレーム呼ぶ。送信間隔に達していればスナップショットを1件送る */
    afterDraw(frame) {
      const session = this.session;
      if (session.closed || !session.room.started) return;
      const source = this.getSource();
      const interval = source.slow ? session.timing.SLOW_SNAPSHOT_INTERVAL_FRAMES : session.timing.SNAPSHOT_INTERVAL_FRAMES;
      if (this.lastSent !== null && frame - this.lastSent < interval) return;
      this.lastSent = frame;
      // 送信バッファにスナップショット2件分より多く残っていれば、回線が詰まっている: 今回は送らない
      if (this.lastSize && session.conn.bufferedAmount() > 2 * this.lastSize) {
        this.cues.dropTransient();
        return;
      }
      source.cues = this.cues.take();
      const perf = session.options.perf;
      const start = perf ? perf.now() : 0;
      const bytes = this.builder.build(source);
      if (perf) perf.snapshot(perf.now() - start);   // (?perf=1: 対象の抽出 + エンコード)
      this.lastSize = bytes.length;
      session.conn.sendBinary(bytes);
    }
  }

  class HostSession {
    /**
     * @param {{ url: string, WebSocket?: Function, connection?: object, getHighScore?: Function,
     *           onLobbyState?: Function, onClosed?: Function }} options
     *   connection: RelayConnection の options への追加(タイマーの注入など。テスト用)
     *   onLobbyState(state): ロビーの状態が変わった / onClosed(reason): 'idle' | 'connection_lost'
     *   onInput(index, flags, seq): ゲーム中のゲストの INPUT / onPeerLeft(index): ゲーム中のゲストの退出
     *   onGuestJoin(index, slot): 途中参加のゲストがレベルを読み込んだ(そのスロットに参加させる)
     */
    constructor(options) {
      this.options = options;
      this.conn = new RelayConnection(Object.assign({ url: options.url, WebSocket: options.WebSocket }, options.connection));
      this.room = null;
      this.code = null;
      this.closed = false;
      this.timing = Object.assign({}, config.NET, options.connection && options.connection.timing);
      this.timers = {
        setTimeout: (options.connection && options.connection.setTimeout) || ((fn, ms) => setTimeout(fn, ms)),
        clearTimeout: (options.connection && options.connection.clearTimeout) || ((id) => clearTimeout(id)),
      };
      this.playing = new Set();   // ゲームに参加しているゲストのピア番号
      this.joiners = new Map();   // 途中参加の予約: ピア番号 → スロット(level_ready で参加する)
      this.waiting = null;        // レベルの待ち合わせ { nlevel, pending: Set, proceed, timer }
      this.hostNet = null;        // ゲーム中の HostNet(今のレベルを知っている)
      this.hidden = false;        // ホストのタブが非表示(ゲーム中ならゲストに host_visibility で知らせた)
    }

    /** @returns {Promise<{ code: string }>} 失敗は code(Protocol.ERROR か CONNECTION_FAILED)と表示文言を持つエラー */
    async createRoom(name) {
      let created;
      try {
        await this.conn.open();
        created = await this.conn.request(
          { type: 'create_room', name: Protocol.normalizeName(name, Protocol.PEER.HOST), protocolVersion: Protocol.PROTOCOL_VERSION },
          'room_created');
      } catch (err) {
        this.closed = true;
        this.conn.close();
        throw err;
      }
      this.code = created.code;
      this.room = new Lobby.LobbyRoom(name);
      this.conn.on('peer_joined', (m) => this.onPeerJoined(m));
      this.conn.on('peer_left', (m) => this.onPeerLeft(m));
      this.conn.on('relay', (m) => this.onRelay(m));
      this.conn.on('room_closed', (m) => this.finish(m.reason === 'idle' ? 'idle' : 'connection_lost'));
      this.conn.onBinary((from, bytes) => this.onBinary(from, bytes));
      this.conn.onClose((reason) => this.finish(reason));
      this.changed();
      return { code: this.code };
    }

    /** @returns {object} 今の lobby_state */
    state() {
      return this.room.toState(this.highScore());
    }

    /** @returns {boolean} 全員がキャラクターを選んでいる */
    canStart() {
      return !!this.room && this.room.canStart();
    }

    /** ホスト自身のキャラクター選択 @returns {{ ok: boolean, reason?: string }} */
    selectCharacter(slot) {
      const result = this.room.select(Protocol.PEER.HOST, slot);
      if (result.ok) this.changed();
      return result;
    }

    /**
     * ゲームを始める: 全ゲストに game_start を送り、lobby_state を started にする。
     * @returns {Array<{ index: number, slot: number }>|null} 参加するメンバー(全員が選んでいなければ null)
     */
    startGame(nlevel) {
      if (this.closed || !this.canStart() || this.room.started) return null;
      const members = this.state().members.map((m) => ({ index: m.index, slot: m.slot }));
      this.room.started = true;
      this.playing = new Set(members.filter((m) => m.index !== Protocol.PEER.HOST).map((m) => m.index));
      this.conn.send({ type: 'relay', data: { type: 'game_start', nlevel, highScore: this.highScore() } });
      this.changed();
      return members;
    }

    /**
     * @param {function(): object} getSource - HostNet を参照
     * @param {number} tile - タイルの大きさ(ピクセル)
     * @returns {HostNet} game.net に設定する
     */
    net(getSource, tile) {
      this.hostNet = new HostNet(this, getSource, tile);
      return this.hostNet;
    }

    /** ゲームの後、ロビーへ戻る(lobby_state を started: false にする) */
    endGame() {
      this.cancelWaiting();
      this.playing.clear();
      this.joiners.clear();
      this.hostNet = null;
      if (!this.room || !this.room.started) return;
      this.room.started = false;
      if (!this.closed) this.changed();
    }

    /** level_load を送り、ゲーム中のゲスト全員の level_ready か時間切れを待って proceed を1回呼ぶ */
    waitLevelReady(nlevel, statics, proceed) {
      this.cancelWaiting();
      this.conn.send({ type: 'relay', data: { type: 'level_load', nlevel, statics } });
      const waiting = { nlevel, pending: new Set(this.playing), proceed, timer: null };
      this.waiting = waiting;
      waiting.timer = this.timers.setTimeout(() => this.proceedLevel(waiting), this.timing.LEVEL_READY_TIMEOUT_MS);
      this.checkReady();
    }

    checkReady() {
      if (this.waiting && this.waiting.pending.size === 0) this.proceedLevel(this.waiting);
    }

    proceedLevel(waiting) {
      if (this.waiting !== waiting) return;
      this.cancelWaiting();
      waiting.proceed();
    }

    cancelWaiting() {
      if (!this.waiting) return;
      this.timers.clearTimeout(this.waiting.timer);
      this.waiting = null;
    }

    onBinary(from, bytes) {
      if (from === Protocol.PEER.HOST || !this.playing.has(from)) return;
      const input = Protocol.decodeInput(bytes, 1);
      if (input && this.options.onInput) this.options.onInput(from, input.flags, input.seq);
    }

    /** 部屋を閉じる(全ゲストに room_closed: host_left が届く) */
    close() {
      if (this.closed) return;
      this.closed = true;
      this.cancelWaiting();
      this.joiners.clear();
      this.conn.send({ type: 'leave_room' });
      this.conn.close();
    }

    onPeerJoined(message) {
      if (!Number.isInteger(message.index) || message.index <= Protocol.PEER.HOST || message.index >= Protocol.PEER.MAX) return;
      this.room.addMember(message.index, message.name);
      this.changed();
    }

    onPeerLeft(message) {
      this.room.removeMember(message.index);
      this.joiners.delete(message.index);   // (途中参加の準備中に抜けたら予約を解く)
      if (this.playing.delete(message.index)) {
        if (this.waiting) this.waiting.pending.delete(message.index);
        if (this.options.onPeerLeft) this.options.onPeerLeft(message.index);
        this.checkReady();
      }
      this.changed();
    }

    /**
     * ホストのタブの表示/非表示(document.visibilitychange)。ゲーム中なら全ゲストに host_visibility を送る
     * (非表示の間はスナップショットが止まるため、Cue ではなく JSON で送る)。
     */
    setHidden(hidden) {
      if (hidden === this.hidden) return;
      this.hidden = hidden;
      if (!this.closed && this.room.started) this.conn.send({ type: 'relay', data: { type: 'host_visibility', hidden } });
    }

    onRelay(message) {
      const data = message.data;
      if (!data) return;
      if (data.type === 'level_ready') return this.onLevelReady(message.from, data);
      if (data.type === 'perf_ping') {   // (?perf=1 のゲストが測るホストまでの往復遅延。t はそのまま返す)
        if (Number.isFinite(data.t)) this.conn.send({ type: 'relay', to: message.from, data: { type: 'perf_pong', t: data.t } });
        return;
      }
      if (data.type !== 'select_character') return;
      const from = message.from;
      const started = this.room.started;
      if (started && (this.playing.has(from) || this.joiners.has(from))) return;   // (ゲーム中のメンバーは選び直せない)
      const result = this.room.select(from, data.slot);
      if (result.reason === 'invalid') return;   // (範囲外のスロット・部屋にいないピア)
      this.conn.send({ type: 'relay', to: from, data: Object.assign({ type: 'select_result' }, result) });
      if (!result.ok) return;
      this.changed();
      if (started) this.startJoin(from, data.slot);
    }

    /** ゲーム中に選んだゲストの途中参加を始める: スロットを予約し、そのゲストにだけ game_start と今のレベルの level_load を送る */
    startJoin(index, slot) {
      this.joiners.set(index, slot);
      this.conn.send({ type: 'relay', to: index, data: { type: 'game_start', nlevel: this.levelNumber(), highScore: this.highScore() } });
      const level = this.hostNet && this.hostNet.currentLevel();
      if (level) this.conn.send({ type: 'relay', to: index, data: { type: 'level_load', nlevel: level.nlevel, statics: level.statics } });
      if (this.hidden) this.conn.send({ type: 'relay', to: index, data: { type: 'host_visibility', hidden: true } });
      // (最初のレベルの読み込み中なら、waitLevelReady の全員宛ての level_load が届く)
    }

    /** @returns {number} 今のレベル(最初のレベルの読み込み中は待ち合わせ中のレベル、それもなければ 0) */
    levelNumber() {
      if (this.hostNet && this.hostNet.level) return this.hostNet.level.nlevel;
      return this.waiting ? this.waiting.nlevel : 0;
    }

    onLevelReady(from, data) {
      if (this.joiners.has(from)) return this.onJoinerReady(from, data.nlevel);
      if (!this.waiting || data.nlevel !== this.waiting.nlevel) return;
      this.waiting.pending.delete(from);
      this.checkReady();
    }

    /** 途中参加のゲストが今のレベルを読み込んだら参加させる(違うレベルなら、全員宛ての新しい level_load の後の level_ready を待つ) */
    onJoinerReady(index, nlevel) {
      const level = this.hostNet && this.hostNet.level;
      if (!level || nlevel !== level.nlevel) return;
      const slot = this.joiners.get(index);
      this.joiners.delete(index);
      this.playing.add(index);
      if (this.options.onGuestJoin) this.options.onGuestJoin(index, slot);
    }

    /** 全ゲストへ lobby_state を送り、画面に知らせる */
    changed() {
      const state = this.state();
      this.conn.send({ type: 'relay', data: Object.assign({ type: 'lobby_state' }, state) });
      if (this.options.onLobbyState) this.options.onLobbyState(state);
    }

    highScore() {
      return this.options.getHighScore ? this.options.getHighScore() : 0;
    }

    finish(reason) {
      if (this.closed) return;
      this.closed = true;
      this.cancelWaiting();
      this.joiners.clear();
      this.conn.close();
      if (this.options.onClosed) this.options.onClosed(reason);
    }
  }

  HostSession.HostNet = HostNet;
  return HostSession;
});
