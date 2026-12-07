/**
 * Coop.GuestSession: ゲストの中継サーバーとの通信(docs/functional-design.md の GuestSession・UC4)。
 * 現在はロビーの部分: 部屋への参加、キャラクター選択の送信、lobby_state / select_result の受信。
 * 入力の送信・スナップショットの受信は段階3(F6)で追加する。
 * 依存(RelayConnection・Lobby・WebSocket)は注入できる。Node.js では本物の中継サーバーで統合テストする。
 */
(function(root, factory) {
  'use strict';
  if (typeof module !== 'undefined' && module.exports)
    module.exports = factory(require('./protocol.js'), require('./lobby.js'), require('./relay-connection.js'));
  else
    (root.Coop = root.Coop || {}).GuestSession = factory(root.Coop.Protocol, root.Coop.Lobby, root.Coop.RelayConnection);
})(this, function(Protocol, Lobby, RelayConnection) {
  'use strict';

  class GuestSession {
    /**
     * @param {{ url: string, WebSocket?: Function, connection?: object,
     *           onLobbyState?: Function, onSelectResult?: Function, onClosed?: Function }} options
     *   onLobbyState(state) / onSelectResult({ ok, reason }) / onClosed(reason): 'host_left' | 'idle' | 'connection_lost'
     */
    constructor(options) {
      this.options = options;
      this.conn = new RelayConnection(Object.assign({ url: options.url, WebSocket: options.WebSocket }, options.connection));
      this.code = null;
      this.index = null;
      this.lobbyState = null;
      this.closed = false;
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

    onRelay(message) {
      const data = message.data;
      if (message.from !== Protocol.PEER.HOST || !data || typeof data !== 'object') return;   // ホスト以外からのものは捨てる
      if (data.type === 'lobby_state') {
        if (!Lobby.isLobbyState(data)) return;
        this.lobbyState = { started: data.started, members: data.members, highScore: Number(data.highScore) || 0 };
        if (this.options.onLobbyState) this.options.onLobbyState(this.lobbyState);
      } else if (data.type === 'select_result') {
        if (this.options.onSelectResult) this.options.onSelectResult({ ok: data.ok === true, reason: data.reason });
      }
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
