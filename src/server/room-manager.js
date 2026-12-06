'use strict';
/**
 * RoomManager: 部屋の作成・参加・退出・破棄とピア番号の割り当て(機能設計書の Room)。
 * 部屋はメモリ上だけに持つ。接続(conn)には参加中の部屋とピア番号を conn.peer として付ける。
 */
const Protocol = require('../client/js/coop/protocol.js');

const { ERROR, PEER, ROOM_CODE } = Protocol;

class RoomManager {
  /**
   * @param {object} options
   * @param {number} options.maxRooms - 同時部屋数の上限
   * @param {import('./rate-limiter.js').IpLimits} options.ipLimits - IP ごとの部屋数(conn.ip で数える)
   * @param {function(number): number} options.randomInt - 0 以上 n 未満の整数(crypto.randomInt)
   * @param {function(): number} options.now - ミリ秒
   */
  constructor(options) {
    this.options = options;
    this.rooms = new Map();   // code → Room
  }

  get size() {
    return this.rooms.size;
  }

  get(code) {
    return this.rooms.get(code) || null;
  }

  /**
   * @param {object} conn - ホストの接続
   * @param {*} name - 表示名(正規化する)
   * @param {number} protocolVersion
   * @returns {{room: object}|{error: string}}
   */
  create(conn, name, protocolVersion) {
    if (this.rooms.size >= this.options.maxRooms || !this.options.ipLimits.canCreateRoom(conn.ip))
      return { error: ERROR.ROOM_LIMIT };
    const room = {
      code: this.newCode(),
      protocolVersion,
      peers: new Array(PEER.MAX).fill(null),
      createdAt: this.options.now(),
      started: false,     // ホストが最初の SNAPSHOT を送ったら true(ROOM_IDLE_MINUTES の対象から外す)
      hostIp: conn.ip,
    };
    this.rooms.set(room.code, room);
    this.options.ipLimits.addRoom(conn.ip);
    this.seat(room, PEER.HOST, conn, name);
    return { room };
  }

  /**
   * @param {object} conn - ゲストの接続
   * @param {string|null} code - 正規化済みの部屋コード(形式に合わなければ null)
   * @param {*} name
   * @param {number} protocolVersion
   * @returns {{room: object, index: number}|{error: string}}
   */
  join(conn, code, name, protocolVersion) {
    const room = code ? this.rooms.get(code) : null;
    if (!room) return { error: ERROR.ROOM_NOT_FOUND };
    if (room.protocolVersion !== protocolVersion) return { error: ERROR.VERSION_MISMATCH };
    const index = room.peers.indexOf(null);
    if (index < 0) return { error: ERROR.ROOM_FULL };
    this.seat(room, index, conn, name);
    return { room, index };
  }

  seat(room, index, conn, name) {
    room.peers[index] = { index, conn, name: Protocol.normalizeName(name, index) };
    conn.peer = { room, index };
  }

  /**
   * 部屋から外す(ホストなら部屋を破棄する)。
   * @returns {{room: object, index: number, closed: boolean, guests: object[]}|null}
   *   closed なら guests は残っていたゲストの Peer(通知用)。部屋に入っていなければ null
   */
  leave(conn) {
    if (!conn.peer) return null;
    const { room, index } = conn.peer;
    conn.peer = null;
    room.peers[index] = null;
    if (index !== PEER.HOST) return { room, index, closed: false, guests: [] };
    const guests = room.peers.filter((p) => p !== null);
    this.close(room);
    return { room, index, closed: true, guests };
  }

  /** 部屋を破棄し、残っている全員の conn.peer を外す */
  close(room) {
    if (this.rooms.get(room.code) !== room) return;
    this.rooms.delete(room.code);
    this.options.ipLimits.removeRoom(room.hostIp);
    for (let n = 0; n < room.peers.length; n++) {
      const peer = room.peers[n];
      if (peer) {
        peer.conn.peer = null;
        room.peers[n] = null;
      }
    }
  }

  markStarted(room) {
    room.started = true;
  }

  /** @returns {object[]} 一度もゲームが始まらないまま idleMs 以上たった部屋 */
  idleRooms(idleMs) {
    const t = this.options.now();
    return Array.from(this.rooms.values()).filter((room) => !room.started && t - room.createdAt >= idleMs);
  }

  /** 既存の部屋と重ならない部屋コード(31文字から偏りなく6文字) */
  newCode() {
    let code;
    do {
      code = '';
      for (let n = 0; n < ROOM_CODE.LENGTH; n++) code += ROOM_CODE.ALPHABET[this.options.randomInt(ROOM_CODE.ALPHABET.length)];
    } while (this.rooms.has(code));
    return code;
  }
}

module.exports = { RoomManager };
