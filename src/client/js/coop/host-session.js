/**
 * Coop.HostSession: ホストの中継サーバーとの通信(docs/functional-design.md の HostSession・UC4)。
 * 現在はロビーの部分: 部屋の作成、ゲストの参加・退出・キャラクター選択の判定(Coop.Lobby.LobbyRoom)、
 * lobby_state の配信。ゲームの開始・スナップショットの送信は段階3(F6)で追加する。
 * 依存(RelayConnection・Lobby・WebSocket)は注入できる。Node.js では本物の中継サーバーで統合テストする。
 */
(function(root, factory) {
  'use strict';
  if (typeof module !== 'undefined' && module.exports)
    module.exports = factory(require('./protocol.js'), require('./lobby.js'), require('./relay-connection.js'));
  else
    (root.Coop = root.Coop || {}).HostSession = factory(root.Coop.Protocol, root.Coop.Lobby, root.Coop.RelayConnection);
})(this, function(Protocol, Lobby, RelayConnection) {
  'use strict';

  class HostSession {
    /**
     * @param {{ url: string, WebSocket?: Function, connection?: object, getHighScore?: Function,
     *           onLobbyState?: Function, onClosed?: Function }} options
     *   connection: RelayConnection の options への追加(タイマーの注入など。テスト用)
     *   onLobbyState(state): ロビーの状態が変わった / onClosed(reason): 'idle' | 'connection_lost'
     */
    constructor(options) {
      this.options = options;
      this.conn = new RelayConnection(Object.assign({ url: options.url, WebSocket: options.WebSocket }, options.connection));
      this.room = null;
      this.code = null;
      this.closed = false;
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

    /** 部屋を閉じる(全ゲストに room_closed: host_left が届く) */
    close() {
      if (this.closed) return;
      this.closed = true;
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
      this.changed();
    }

    onRelay(message) {
      const data = message.data;
      if (!data || data.type !== 'select_character') return;
      const result = this.room.select(message.from, data.slot);
      if (result.reason === 'invalid') return;   // (範囲外のスロット・部屋にいないピア)
      this.conn.send({ type: 'relay', to: message.from, data: Object.assign({ type: 'select_result' }, result) });
      if (result.ok) this.changed();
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
      this.conn.close();
      if (this.options.onClosed) this.options.onClosed(reason);
    }
  }

  return HostSession;
});
