/**
 * Coop.Lobby: ロビーの判定と表示用データ(docs/functional-design.md の UC4・UI設計)。
 * LobbyRoom はホストが持つ正(メンバー・キャラクター選択・開始条件)。ゲストは lobby_state を受け取って表示する。
 * DOM・WebSocket に依存しない。
 */
(function(root, factory) {
  'use strict';
  if (typeof module !== 'undefined' && module.exports)
    module.exports = factory(require('./config.js'), require('./protocol.js'));
  else
    (root.Coop = root.Coop || {}).Lobby = factory(root.Coop.config, root.Coop.Protocol);
})(this, function(config, Protocol) {
  'use strict';

  /** キャラクターの数(スロット 0〜3 = Warrior / Valkyrie / Wizard / Elf。gauntlet.js の PLAYERS と同じ順) */
  const CHARACTER_COUNT = config.MAX_PLAYERS;

  /** キャラクターの表示名(スロット順) */
  const CHARACTERS = Object.freeze(['WARRIOR', 'VALKYRIE', 'WIZARD', 'ELF']);

  /** クライアント側の文言(中継サーバーのエラーは Protocol.ERROR_TEXT) */
  const MESSAGE = Object.freeze({
    CONNECTION_FAILED: 'Cannot connect to the server. Please try again later',
    CONNECTION_LOST: 'Connection lost',
    HOST_LEFT: 'The host has left',
    IDLE: 'The room has expired',
    TAKEN: 'That character is already taken',
    INVALID_CODE: 'The room code is 6 letters or digits',
    COPY_MANUALLY: 'PRESS CTRL+C (CMD+C) TO COPY THE URL',
  });

  /** 部屋が閉じた・切断した理由 → 表示する文言 */
  const CLOSED_TEXT = Object.freeze({
    host_left: MESSAGE.HOST_LEFT,
    idle: MESSAGE.IDLE,
    connection_lost: MESSAGE.CONNECTION_LOST,
  });

  /** @returns {string} 閉じた理由の文言(知らない理由は「Connection lost」) */
  function closedText(reason) {
    return Object.prototype.hasOwnProperty.call(CLOSED_TEXT, reason) ? CLOSED_TEXT[reason] : MESSAGE.CONNECTION_LOST;
  }

  /** lobby_state の名前の長さの上限(UTF-16 の長さ。12書記素の絵文字の結合などを許す余裕) */
  const NAME_MAX_LENGTH = 64;

  function isSlot(slot) {
    return Number.isInteger(slot) && slot >= 0 && slot < CHARACTER_COUNT;
  }

  /** ホストが持つロビーの正。メンバーはピア番号(0 = ホスト)で引く */
  class LobbyRoom {
    /** @param {string} hostName - ホストの表示名(正規化する) */
    constructor(hostName) {
      this.members = new Map();
      this.started = false;   // ゲーム中(ゲーム中に入ったゲストは次のゲームを待つ)
      this.addMember(Protocol.PEER.HOST, hostName);
    }

    addMember(index, name) {
      this.members.set(index, { index, name: Protocol.normalizeName(name, index), slot: null });
    }

    /** 退出したメンバーを外す(選んでいたキャラクターは空く) */
    removeMember(index) {
      this.members.delete(index);
    }

    /** @returns {number|null} slot を選んでいるメンバーのピア番号 */
    holderOf(slot) {
      for (const member of this.members.values()) {
        if (member.slot === slot) return member.index;
      }
      return null;
    }

    /**
     * キャラクターを選ぶ。別のものを選び直すと前のものは空く。
     * @returns {{ ok: true } | { ok: false, reason: 'taken' | 'invalid' }}
     */
    select(index, slot) {
      const member = this.members.get(index);
      if (!member || !isSlot(slot)) return { ok: false, reason: 'invalid' };
      const holder = this.holderOf(slot);
      if (holder !== null && holder !== index) return { ok: false, reason: 'taken' };
      member.slot = slot;
      return { ok: true };
    }

    /** @returns {boolean} 全員(ホストを含む)がキャラクターを選んでいる */
    canStart() {
      for (const member of this.members.values()) {
        if (member.slot === null) return false;
      }
      return true;
    }

    /** @returns {{ started: boolean, members: Array<{ index: number, name: string, slot: number|null }>, highScore: number }} */
    toState(highScore) {
      const members = [...this.members.values()]
        .sort((a, b) => a.index - b.index)
        .map((m) => ({ index: m.index, name: m.name, slot: m.slot }));
      return { started: this.started, members, highScore: highScore || 0 };
    }
  }

  /** @returns {boolean} ゲストが受け取った lobby_state の形が正しい */
  function isLobbyState(data) {
    if (!data || typeof data !== 'object' || typeof data.started !== 'boolean' || !Array.isArray(data.members))
      return false;
    if (data.members.length > CHARACTER_COUNT) return false;
    const shape = data.members.every((m) => m && Number.isInteger(m.index) && m.index >= 0 && m.index < CHARACTER_COUNT &&
      typeof m.name === 'string' && m.name.length <= NAME_MAX_LENGTH && (m.slot === null || isSlot(m.slot)));
    if (!shape) return false;
    const slots = data.members.filter((m) => m.slot !== null).map((m) => m.slot);
    return new Set(data.members.map((m) => m.index)).size === data.members.length && new Set(slots).size === slots.length;
  }

  /** @returns {number} 0〜3 で回り込むカーソル */
  function moveCursor(cursor, dir) {
    return (((cursor + dir) % CHARACTER_COUNT) + CHARACTER_COUNT) % CHARACTER_COUNT;
  }

  /**
   * ロビー画面の表示用データ。
   * @param {object|null} state - lobby_state(まだ届いていなければ null)
   * @param {number} myIndex - 自分のピア番号
   * @param {number} cursor - ← → で動かしているキャラクター
   * @returns {{ loading: boolean, isHost: boolean, rows: Array<object>, unselected: string[], canStart: boolean, status: string }}
   */
  function view(state, myIndex, cursor) {
    const isHost = myIndex === Protocol.PEER.HOST;
    if (!state) return { loading: true, isHost, rows: [], unselected: [], canStart: false, status: 'LOADING...' };
    const rows = [];
    for (let slot = 0; slot < CHARACTER_COUNT; slot++) {
      const member = state.members.find((m) => m.slot === slot) || null;
      rows.push({
        slot,
        name: member ? member.name : null,
        isHost: !!member && member.index === Protocol.PEER.HOST,
        isMine: !!member && member.index === myIndex,
        isCursor: slot === cursor,
        taken: !!member && member.index !== myIndex,
      });
    }
    const unselected = state.members.filter((m) => m.slot === null).map((m) => m.name);
    const canStart = unselected.length === 0 && !state.started;
    const mine = state.members.find((m) => m.index === myIndex);
    let status;
    if (state.started && mine && mine.slot === null) status = 'SELECT A CHARACTER TO JOIN';   // (ゲーム中に入ったゲスト: 選ぶと途中参加する)
    else if (state.started) status = 'GAME IN PROGRESS';
    else if (!isHost) status = 'WAITING FOR HOST';
    else status = canStart ? 'PRESS S TO START' : 'WAITING FOR PLAYERS';
    return { loading: false, isHost, rows, unselected, canStart, status };
  }

  /**
   * 参加・退出の通知の文言(名前はテキストとして表示する)。
   * @param {'joined'|'left'} kind
   * @param {string|undefined} name - 表示名(分からなければ「Player N」)
   * @param {number} slot - スロット(名前が分からないときの番号)
   * @returns {string}
   */
  function noticeText(kind, name, slot) {
    const who = name || `Player ${slot + 1}`;
    return kind === 'joined' ? `${who} joined` : `${who} left`;
  }

  /**
   * 招待URL: 今のページの URL から `relay` 以外のクエリとハッシュを除き、`room=CODE` を付ける。
   * @param {string} href - location.href
   * @param {string} code - 部屋コード
   */
  function inviteUrl(href, code) {
    const url = new URL(href);
    const relay = url.searchParams.get('relay');
    url.search = '';
    url.hash = '';
    if (relay !== null) url.searchParams.set('relay', relay);
    url.searchParams.set('room', code);
    return url.toString();
  }

  /** @returns {string|null} `?room=` の値(大文字・前後の空白を除く。形式は入力画面で検査する) */
  function roomFromSearch(search) {
    const value = new URLSearchParams(search || '').get('room');
    if (value === null) return null;
    return value.trim().toUpperCase().slice(0, Protocol.ROOM_CODE.LENGTH * 2);
  }

  /** @returns {string|null} 部屋コードの形式の誤りの文言(正しければ null) */
  function codeError(value) {
    return Protocol.normalizeRoomCode(value) ? null : MESSAGE.INVALID_CODE;
  }

  return {
    CHARACTER_COUNT, CHARACTERS, MESSAGE, closedText, LobbyRoom, isLobbyState, moveCursor, view, noticeText, inviteUrl, roomFromSearch, codeError,
  };
});
