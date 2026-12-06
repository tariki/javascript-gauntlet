'use strict';
/**
 * MessageRouter: 接続から受け取ったメッセージを検証して処理する(機能設計書の API 設計、docs/architecture.md の通信プロトコル詳細)。
 * - JSON: 部屋の作成・参加・退出、relay(ゲストの宛先は常にホスト)、ping
 * - バイナリ: 先頭1バイトの宛先を送信元に書き換えて中継する(ホストは SNAPSHOT、ゲストは INPUT だけ)
 * ソケットには依存しない。接続(conn)は { ip, peer, bucket, closed, send(object|Buffer), close() } を持つ。
 */
const Protocol = require('../client/js/coop/protocol.js');

const { ERROR, ERROR_TEXT, MSG, PEER, INPUT_LENGTH } = Protocol;

/** 違反したら切断するエラー */
const FATAL = new Set([ERROR.INVALID_MESSAGE, ERROR.RATE_LIMITED]);

/** 参加の失敗として数えるエラー(部屋コードの総当たり対策) */
const JOIN_FAILURES = new Set([ERROR.ROOM_NOT_FOUND, ERROR.ROOM_FULL, ERROR.VERSION_MISMATCH]);

class MessageRouter {
  /**
   * @param {object} options
   * @param {object} options.settings - settings.js の設定
   * @param {import('./room-manager.js').RoomManager} options.rooms
   * @param {import('./rate-limiter.js').IpLimits} options.ipLimits
   * @param {function(function(), number): void} options.schedule - 遅延実行(LATENCY_MS。setTimeout)
   * @param {function(string): void} options.log - 1行のログ(表示名・IP アドレスは渡さない)
   */
  constructor(options) {
    this.settings = options.settings;
    this.rooms = options.rooms;
    this.ipLimits = options.ipLimits;
    this.schedule = options.schedule;
    this.log = options.log;
  }

  /**
   * @param {object} conn
   * @param {Buffer|ArrayBuffer|Buffer[]} data
   * @param {boolean} isBinary
   */
  onMessage(conn, data, isBinary) {
    if (conn.closed) return;
    if (!conn.bucket.take()) return this.fail(conn, ERROR.RATE_LIMITED);
    const buffer = toBuffer(data);
    if (buffer.length > this.payloadLimit(conn)) return this.fail(conn, ERROR.INVALID_MESSAGE);
    if (isBinary) return this.onBinary(conn, buffer);
    const message = parseJson(buffer);
    if (!message) return this.fail(conn, ERROR.INVALID_MESSAGE);
    switch (message.type) {
      case 'create_room': return this.onCreateRoom(conn, message);
      case 'join_room': return this.onJoinRoom(conn, message);
      case 'relay': return this.onRelay(conn, message);
      case 'leave_room': return this.onLeave(conn);
      case 'ping': return this.onPing(conn, message);
      default: return this.fail(conn, ERROR.INVALID_MESSAGE);
    }
  }

  /** ホストは level_load を送るため 64KB、それ以外(ゲスト・部屋に入っていない接続)は 1KB */
  payloadLimit(conn) {
    return isHost(conn) ? this.settings.MAX_PAYLOAD_HOST : this.settings.MAX_PAYLOAD_GUEST;
  }

  onCreateRoom(conn, message) {
    if (conn.peer || !Number.isInteger(message.protocolVersion)) return this.fail(conn, ERROR.INVALID_MESSAGE);
    const result = this.rooms.create(conn, message.name, message.protocolVersion);
    if (result.error) return this.fail(conn, result.error);
    conn.joinedOnce = true;
    this.log(`room created ${result.room.code} (rooms: ${this.rooms.size})`);
    conn.send({ type: 'room_created', code: result.room.code, index: PEER.HOST });
  }

  onJoinRoom(conn, message) {
    if (conn.peer || !Number.isInteger(message.protocolVersion)) return this.fail(conn, ERROR.INVALID_MESSAGE);
    // 直近1分の失敗が上限に達した IP は、参加を試させずに切断する(部屋コードの総当たり対策。接続し直しても同じ)
    if (this.ipLimits.isJoinBlocked(conn.ip)) return this.fail(conn, ERROR.RATE_LIMITED);
    const code = Protocol.normalizeRoomCode(message.code);
    const result = this.rooms.join(conn, code, message.name, message.protocolVersion);
    if (result.error) {
      if (JOIN_FAILURES.has(result.error)) this.ipLimits.recordJoinFailure(conn.ip);
      return this.fail(conn, result.error);
    }
    conn.joinedOnce = true;
    const { room, index } = result;
    conn.send({ type: 'room_joined', code: room.code, index });
    room.peers[PEER.HOST].conn.send({ type: 'peer_joined', index, name: room.peers[index].name });
  }

  onRelay(conn, message) {
    if (message.data === undefined) return this.fail(conn, ERROR.INVALID_MESSAGE);
    if (!conn.peer) return this.dropOrFail(conn);
    const { room, index } = conn.peer;
    const out = { type: 'relay', from: index, data: message.data };
    if (index !== PEER.HOST) return this.deliver(room.peers[PEER.HOST], out);   // ゲストの宛先は常にホスト(to は無視)
    if (message.to === undefined) return this.deliverToGuests(room, out);
    if (!isGuestIndex(message.to)) return this.fail(conn, ERROR.INVALID_MESSAGE);
    this.deliver(room.peers[message.to], out);   // (退出したばかりのゲスト宛は捨てる)
  }

  onBinary(conn, buffer) {
    if (buffer.length < 2) return this.fail(conn, ERROR.INVALID_MESSAGE);
    if (!conn.peer) return this.dropOrFail(conn);
    const { room, index } = conn.peer;
    const to = buffer[0];
    const kind = buffer[1];
    if (index === PEER.HOST) {
      if (kind !== MSG.SNAPSHOT || !(to === PEER.BROADCAST || isGuestIndex(to))) return this.fail(conn, ERROR.INVALID_MESSAGE);
      if (!room.started) this.rooms.markStarted(room);
      const out = withSender(buffer, index);
      if (to === PEER.BROADCAST) this.deliverToGuests(room, out);
      else this.deliver(room.peers[to], out);
      return;
    }
    if (kind !== MSG.INPUT || buffer.length !== 1 + INPUT_LENGTH) return this.fail(conn, ERROR.INVALID_MESSAGE);
    this.deliver(room.peers[PEER.HOST], withSender(buffer, index));   // (宛先の値は無視して常にホストへ)
  }

  /**
   * 部屋に入っていない接続からの中継。部屋が閉じた直後(room_closed の前に送られていた INPUT など)は黙って捨てる。
   * 一度も部屋に入っていない接続なら INVALID_MESSAGE。
   */
  dropOrFail(conn) {
    if (!conn.joinedOnce) this.fail(conn, ERROR.INVALID_MESSAGE);
  }

  onLeave(conn) {
    const result = this.rooms.leave(conn);
    if (!result) return;
    if (result.closed) {
      this.log(`room closed ${result.room.code} (host_left, rooms: ${this.rooms.size})`);
      for (const guest of result.guests) guest.conn.send({ type: 'room_closed', reason: 'host_left' });
    }
    else {
      const host = result.room.peers[PEER.HOST];
      host.conn.send({ type: 'peer_left', index: result.index });
    }
  }

  onPing(conn, message) {
    if (typeof message.t !== 'number' || !isFinite(message.t)) return this.fail(conn, ERROR.INVALID_MESSAGE);
    conn.send({ type: 'pong', t: message.t });
  }

  /** 接続が閉じたとき(切断・ping の応答なしを含む)。部屋の退出と同じ */
  onClose(conn) {
    conn.closed = true;
    this.onLeave(conn);
  }

  /** 一度もゲームが始まらないまま ROOM_IDLE_MINUTES が過ぎた部屋を閉じる(ホストにも通知) */
  closeIdleRooms() {
    for (const room of this.rooms.idleRooms(this.settings.ROOM_IDLE_MS)) {
      const peers = room.peers.filter((p) => p !== null);
      this.rooms.close(room);
      this.log(`room closed ${room.code} (idle, rooms: ${this.rooms.size})`);
      for (const peer of peers) peer.conn.send({ type: 'room_closed', reason: 'idle' });
    }
  }

  deliverToGuests(room, message) {
    for (let n = 1; n < room.peers.length; n++) this.deliver(room.peers[n], message);
  }

  /** 中継するメッセージを送る(LATENCY_MS があれば遅らせる。部屋管理の応答は遅らせない) */
  deliver(peer, message) {
    if (!peer) return;
    const conn = peer.conn;
    if (this.settings.LATENCY_MS > 0) this.schedule(() => conn.send(message), this.settings.LATENCY_MS);
    else conn.send(message);
  }

  fail(conn, code) {
    conn.send({ type: 'error', code, message: ERROR_TEXT[code] });
    if (FATAL.has(code)) {
      this.log(`error ${code} (disconnected)`);
      conn.close();
      this.onClose(conn);   // 相手が close フレームを返さなくても、すぐに部屋から外す
    }
    else {
      this.log(`error ${code}`);
    }
  }
}

function isHost(conn) {
  return conn.peer !== null && conn.peer !== undefined && conn.peer.index === PEER.HOST;
}

function isGuestIndex(value) {
  return Number.isInteger(value) && value >= 1 && value < PEER.MAX;
}

/** ws は Buffer・ArrayBuffer・(分割されたフレームの)Buffer の配列を渡す */
function toBuffer(data) {
  if (Buffer.isBuffer(data)) return data;
  if (Array.isArray(data)) return Buffer.concat(data);
  return Buffer.from(data);
}

/** @returns {object|null} type が文字列のオブジェクトなら、それ以外は null */
function parseJson(buffer) {
  let message;
  try {
    message = JSON.parse(buffer.toString('utf8'));
  }
  // eslint-disable-next-line no-unused-vars -- (catch の引数は ES2019 まで省略できない)
  catch (err) {
    return null;   // 形式不正は INVALID_MESSAGE(理由はクライアントに返さない)
  }
  return (message && typeof message === 'object' && !Array.isArray(message) && typeof message.type === 'string') ? message : null;
}

/** 先頭1バイトを送信元のピア番号にした複製(ws の Buffer は大きな領域の一部のことがあるため、書き換えずに複製する) */
function withSender(buffer, index) {
  const out = Buffer.allocUnsafe(buffer.length);
  buffer.copy(out);
  out[0] = index;
  return out;
}

module.exports = { MessageRouter };
