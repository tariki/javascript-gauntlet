'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { MessageRouter } = require('../../../src/server/message-router.js');
const { RoomManager } = require('../../../src/server/room-manager.js');
const { IpLimits } = require('../../../src/server/rate-limiter.js');
const { loadSettings } = require('../../../src/server/settings.js');
const { createFakeConnection } = require('../../helpers/fake-connection.js');
const { PROTOCOL_VERSION, ERROR, MSG } = require('../../../src/client/js/coop/protocol.js');

function setup(overrides) {
  const clock = { t: 0 };
  const settings = loadSettings({}, overrides);
  const ipLimits = new IpLimits({
    maxConnectionsPerIp: settings.MAX_CONNECTIONS_PER_IP, maxRoomsPerIp: settings.MAX_ROOMS_PER_IP,
    joinFailuresPerMinute: settings.JOIN_FAILURES_PER_MINUTE, now: () => clock.t,
  });
  const rooms = new RoomManager({ maxRooms: settings.MAX_ROOMS, ipLimits, randomInt: (n) => Math.floor(Math.random() * n), now: () => clock.t });
  const scheduled = [];
  const logs = [];
  const router = new MessageRouter({ settings, rooms, ipLimits, schedule: (fn, ms) => scheduled.push({ fn, ms }), log: (line) => logs.push(line) });
  const connect = (ip) => createFakeConnection({ ip, now: () => clock.t });
  const send = (conn, message) => router.onMessage(conn, Buffer.from(JSON.stringify(message)), false);
  const sendBinary = (conn, bytes) => router.onMessage(conn, Buffer.from(bytes), true);
  return { router, rooms, clock, scheduled, logs, connect, send, sendBinary };
}

/** ホストが部屋を作り、ゲストが guests 人参加した状態 */
function room(s, guests) {
  const host = s.connect();
  s.send(host, { type: 'create_room', name: 'Host', protocolVersion: PROTOCOL_VERSION });
  const code = host.json('room_created')[0].code;
  const list = [];
  for (let n = 0; n < guests; n++) {
    const g = s.connect();
    s.send(g, { type: 'join_room', code: code.toLowerCase(), name: `G${n + 1}`, protocolVersion: PROTOCOL_VERSION });
    list.push(g);
  }
  host.sent.length = 0;
  for (const g of list) g.sent.length = 0;
  return { host, guests: list, code };
}

const lastError = (conn) => conn.json('error').pop();

describe('MessageRouter', () => {
  describe('部屋の作成・参加', () => {
    it('create_room → room_created(ピア 0)。join_room → room_joined と、ホストへ peer_joined(正規化した表示名)', () => {
      const s = setup();
      const host = s.connect();
      s.send(host, { type: 'create_room', name: 'Host', protocolVersion: PROTOCOL_VERSION });
      const created = host.last();
      assert.equal(created.type, 'room_created');
      assert.equal(created.index, 0);
      const guest = s.connect();
      s.send(guest, { type: 'join_room', code: ` ${created.code.toLowerCase()} `, name: 'Bob‮', protocolVersion: PROTOCOL_VERSION });
      assert.deepEqual(guest.last(), { type: 'room_joined', code: created.code, index: 1 });
      assert.deepEqual(host.last(), { type: 'peer_joined', index: 1, name: 'Bob' });
      assert.ok(s.logs.some((l) => l.startsWith(`room created ${created.code}`)));
      assert.ok(!s.logs.some((l) => l.includes('Host') || l.includes('Bob') || l.includes('127.0.0.1')), 'ログに表示名・IP を出さない');
    });

    it('参加のエラー(存在しない・形式違い・満員・バージョン違い)は error を返し、接続は保つ', () => {
      const s = setup();
      const { code } = room(s, 3);
      const cases = [
        [{ code: 'ZZZZZZ', protocolVersion: PROTOCOL_VERSION }, ERROR.ROOM_NOT_FOUND],
        [{ code: '000000', protocolVersion: PROTOCOL_VERSION }, ERROR.ROOM_NOT_FOUND],
        [{ code, protocolVersion: PROTOCOL_VERSION }, ERROR.ROOM_FULL],
        [{ code, protocolVersion: PROTOCOL_VERSION + 1 }, ERROR.VERSION_MISMATCH],
      ];
      for (const [fields, expected] of cases) {
        const g = s.connect('10.0.0.' + expected.length);
        s.send(g, Object.assign({ type: 'join_room' }, fields));
        assert.deepEqual(lastError(g), { type: 'error', code: expected, message: require('../../../src/client/js/coop/protocol.js').ERROR_TEXT[expected] });
        assert.equal(g.closed, false, expected);
      }
    });

    it('部屋数の上限は ROOM_LIMIT(接続は保つ)', () => {
      const s = setup({ MAX_ROOMS: 1 });
      room(s, 0);
      const other = s.connect('10.0.0.2');
      s.send(other, { type: 'create_room', protocolVersion: PROTOCOL_VERSION });
      assert.equal(lastError(other).code, ERROR.ROOM_LIMIT);
      assert.equal(other.closed, false);
    });

    it('同じ IP から参加の失敗が1分に20回を超えたら RATE_LIMITED で切断し、正しいコードでも参加させない', () => {
      const s = setup();
      const { code, host } = room(s, 0);
      const g = s.connect('10.9.9.9');
      for (let n = 0; n < 20; n++) s.send(g, { type: 'join_room', code: 'ZZZZZZ', protocolVersion: PROTOCOL_VERSION });
      assert.equal(g.closed, false);
      s.send(g, { type: 'join_room', code, protocolVersion: PROTOCOL_VERSION });
      assert.equal(lastError(g).code, ERROR.RATE_LIMITED, '21回目は正しいコードでも試させない');
      assert.equal(g.closed, true);
      assert.equal(host.json('peer_joined').length, 0);
      const again = s.connect('10.9.9.9');
      s.send(again, { type: 'join_room', code, protocolVersion: PROTOCOL_VERSION });
      assert.equal(again.closed, true, '接続し直しても同じ IP は止める');
      s.clock.t += 60000;
      const later = s.connect('10.9.9.9');
      s.send(later, { type: 'join_room', code: 'ZZZZZZ', protocolVersion: PROTOCOL_VERSION });
      assert.equal(later.closed, false, '1分たてば数え直す');
    });

    it('部屋に入っている接続の create_room / join_room、protocolVersion が整数でないものは INVALID_MESSAGE', () => {
      const s = setup();
      const { host, code } = room(s, 0);
      s.send(host, { type: 'join_room', code, protocolVersion: PROTOCOL_VERSION });
      assert.equal(host.closed, true);
      for (const message of [{ type: 'create_room', protocolVersion: '1' }, { type: 'join_room', code, protocolVersion: 1.5 }]) {
        const c = s.connect();
        s.send(c, message);
        assert.equal(lastError(c).code, ERROR.INVALID_MESSAGE);
        assert.equal(c.closed, true);
      }
    });
  });

  describe('relay(JSON)', () => {
    it('ホストは to で1人に、to なしで全ゲストに送る。from はホストのピア番号', () => {
      const s = setup();
      const { host, guests } = room(s, 3);
      s.send(host, { type: 'relay', to: 2, data: { kind: 'select_result', ok: true } });
      assert.deepEqual(guests.map((g) => g.sent.length), [0, 1, 0]);
      assert.deepEqual(guests[1].last(), { type: 'relay', from: 0, data: { kind: 'select_result', ok: true } });
      s.send(host, { type: 'relay', data: 'all' });
      assert.deepEqual(guests.map((g) => g.last().data), ['all', 'all', 'all']);
      assert.equal(host.json('relay').length, 0, 'ホスト自身には送らない');
    });

    it('ゲストの relay は to を無視して常にホストへ(なりすまし防止)', () => {
      const s = setup();
      const { host, guests } = room(s, 2);
      s.send(guests[1], { type: 'relay', to: 1, data: { kind: 'level_ready' } });
      assert.deepEqual(host.last(), { type: 'relay', from: 2, data: { kind: 'level_ready' } });
      assert.equal(guests[0].sent.length, 0);
    });

    it('退出したゲスト宛は捨てる。不正な宛先・data なし・部屋外の relay は INVALID_MESSAGE', () => {
      const s = setup();
      const { host } = room(s, 1);
      s.send(host, { type: 'relay', to: 3, data: 1 });
      assert.equal(host.closed, false);
      for (const message of [{ type: 'relay', to: 0, data: 1 }, { type: 'relay', to: 4, data: 1 }, { type: 'relay', to: '1', data: 1 }, { type: 'relay', to: 1 }]) {
        const t = setup();   // (切断されるため、毎回新しい部屋で試す)
        const fresh = room(t, 1);
        t.send(fresh.host, message);
        assert.equal(lastError(fresh.host).code, ERROR.INVALID_MESSAGE, JSON.stringify(message));
        assert.equal(fresh.host.closed, true);
      }
      const outside = s.connect();
      s.send(outside, { type: 'relay', data: 1 });
      assert.equal(outside.closed, true);
    });

    it('LATENCY_MS があれば中継を遅らせる(部屋管理の応答は遅らせない)', () => {
      const s = setup({ LATENCY_MS: 75 });
      const { host, guests } = room(s, 1);
      s.send(host, { type: 'relay', data: 'x' });
      assert.equal(guests[0].sent.length, 0);
      assert.deepEqual(s.scheduled.map((e) => e.ms), [75]);
      s.scheduled[0].fn();
      assert.equal(guests[0].last().data, 'x');
      s.send(host, { type: 'ping', t: 5 });
      assert.deepEqual(host.last(), { type: 'pong', t: 5 });
    });
  });

  describe('バイナリ', () => {
    it('ホストの SNAPSHOT: 0xFF で全ゲスト、1〜3 で1人。先頭1バイトを送信元(0)にした複製を送る', () => {
      const s = setup();
      const { host, guests } = room(s, 2);
      const frame = Buffer.from([0xFF, MSG.SNAPSHOT, 9, 8, 7]);
      s.router.onMessage(host, frame, true);
      assert.deepEqual(guests.map((g) => Array.from(g.binaries()[0])), [[0, MSG.SNAPSHOT, 9, 8, 7], [0, MSG.SNAPSHOT, 9, 8, 7]]);
      assert.equal(frame[0], 0xFF, '受け取った Buffer は書き換えない');
      s.sendBinary(host, [2, MSG.SNAPSHOT, 1]);
      assert.deepEqual(guests.map((g) => g.binaries().length), [1, 2]);
    });

    it('ゲストの INPUT は宛先を無視してホストへ、先頭は送信元のピア番号', () => {
      const s = setup();
      const { host, guests } = room(s, 2);
      s.sendBinary(guests[1], [3, MSG.INPUT, 0b010001, 7]);
      assert.deepEqual(Array.from(host.binaries()[0]), [2, MSG.INPUT, 0b010001, 7]);
      assert.equal(guests[0].binaries().length, 0);
    });

    it('大きな領域の一部の Buffer(byteOffset あり)も正しく読んで複製する', () => {
      const s = setup();
      const { host, guests } = room(s, 1);
      const pool = Buffer.from([0xAA, 0xAA, 9, MSG.INPUT, 1, 2, 0xAA]);
      s.router.onMessage(guests[0], pool.subarray(2, 6), true);
      assert.deepEqual(Array.from(host.binaries()[0]), [1, MSG.INPUT, 1, 2]);
    });

    it('ArrayBuffer・分割された Buffer の配列も受け付ける', () => {
      const s = setup();
      const { host, guests } = room(s, 1);
      s.router.onMessage(guests[0], new Uint8Array([0, MSG.INPUT, 1, 2]).buffer, true);
      s.router.onMessage(guests[0], [Buffer.from([0, MSG.INPUT]), Buffer.from([3, 4])], true);
      assert.deepEqual(host.binaries().map((b) => Array.from(b)), [[1, MSG.INPUT, 1, 2], [1, MSG.INPUT, 3, 4]]);
    });

    it('最初の SNAPSHOT で部屋を「始まった」とみなす(空室の自動終了の対象から外す)', () => {
      const s = setup();
      const { host, code } = room(s, 0);
      assert.equal(s.rooms.get(code).started, false);
      s.sendBinary(host, [0xFF, MSG.SNAPSHOT]);
      assert.equal(s.rooms.get(code).started, true);
    });

    it('許可されない種別・長さ・宛先、部屋外のバイナリは INVALID_MESSAGE で切断', () => {
      const cases = [
        ['ゲストの SNAPSHOT', (r) => r.guests[0], [0, MSG.SNAPSHOT, 1, 2]],
        ['ゲストの INPUT が長い', (r) => r.guests[0], [0, MSG.INPUT, 1, 2, 3]],
        ['ゲストの INPUT が短い', (r) => r.guests[0], [0, MSG.INPUT, 1]],
        ['ホストの INPUT', (r) => r.host, [1, MSG.INPUT, 1, 2]],
        ['ホストの宛先 0', (r) => r.host, [0, MSG.SNAPSHOT]],
        ['ホストの宛先 4', (r) => r.host, [4, MSG.SNAPSHOT]],
        ['1バイト', (r) => r.host, [0xFF]],
      ];
      for (const [label, who, bytes] of cases) {
        const s = setup();
        const r = room(s, 1);
        s.sendBinary(who(r), bytes);
        assert.equal(lastError(who(r)).code, ERROR.INVALID_MESSAGE, label);
        assert.equal(who(r).closed, true, label);
      }
      const s = setup();
      const outside = s.connect();
      s.sendBinary(outside, [0, MSG.INPUT, 0, 0]);
      assert.equal(outside.closed, true);
    });
  });

  describe('退出・切断', () => {
    it('ゲストの leave_room / 切断はホストに peer_left。席が空き、接続は残る', () => {
      const s = setup();
      const { host, guests, code } = room(s, 2);
      s.send(guests[0], { type: 'leave_room' });
      assert.deepEqual(host.last(), { type: 'peer_left', index: 1 });
      assert.equal(guests[0].closed, false);
      s.router.onClose(guests[1]);
      assert.deepEqual(host.last(), { type: 'peer_left', index: 2 });
      assert.deepEqual(s.rooms.get(code).peers.map((p) => p && p.index), [0, null, null, null]);
    });

    it('ホストの leave_room / 切断は部屋を破棄し、全ゲストに room_closed(host_left)', () => {
      for (const leave of [(s, c) => s.send(c, { type: 'leave_room' }), (s, c) => s.router.onClose(c)]) {
        const s = setup();
        const { host, guests, code } = room(s, 2);
        leave(s, host);
        assert.deepEqual(guests.map((g) => g.last()), [{ type: 'room_closed', reason: 'host_left' }, { type: 'room_closed', reason: 'host_left' }]);
        assert.equal(s.rooms.get(code), null);
        assert.deepEqual(guests.map((g) => g.peer), [null, null]);
        s.send(guests[0], { type: 'relay', data: 1 });
        s.sendBinary(guests[0], [0, MSG.INPUT, 0, 0]);
        assert.equal(guests[0].closed, false, '部屋が閉じた直後に届いた relay・INPUT は黙って捨てる');
        assert.equal(guests[0].json('error').length, 0);
      }
    });

    it('違反で切断するときは、相手の close を待たずにすぐ部屋から外す(ホストなら部屋を閉じる)', () => {
      const s = setup();
      const { host, guests, code } = room(s, 1);
      s.sendBinary(host, [0xFF, MSG.INPUT, 0, 0]);
      assert.equal(host.closed, true);
      assert.deepEqual(guests[0].last(), { type: 'room_closed', reason: 'host_left' });
      assert.equal(s.rooms.get(code), null);
      s.router.onClose(host);
      assert.equal(guests[0].json('room_closed').length, 1, 'close イベントが後から来ても二重に通知しない');
    });

    it('部屋に入っていない接続の leave_room・切断は何もしない。閉じた接続のメッセージは無視する', () => {
      const s = setup();
      const c = s.connect();
      s.send(c, { type: 'leave_room' });
      s.router.onClose(c);
      assert.equal(c.sent.length, 0);
      s.send(c, { type: 'ping', t: 1 });
      assert.equal(c.sent.length, 0);
    });

    it('closeIdleRooms: 一度も始まらないまま ROOM_IDLE_MINUTES が過ぎた部屋を閉じ、ホストとゲストに room_closed(idle)', () => {
      const s = setup({ ROOM_IDLE_MINUTES: 1 });
      const idle = room(s, 1);
      const started = room(s, 0);
      s.sendBinary(started.host, [0xFF, MSG.SNAPSHOT]);
      s.clock.t = 59999;
      s.router.closeIdleRooms();
      assert.equal(idle.host.sent.length, 0);
      s.clock.t = 60000;
      s.router.closeIdleRooms();
      assert.deepEqual([idle.host.last(), idle.guests[0].last()], [{ type: 'room_closed', reason: 'idle' }, { type: 'room_closed', reason: 'idle' }]);
      assert.equal(s.rooms.get(idle.code), null);
      assert.ok(s.rooms.get(started.code), '始まった部屋は閉じない');
      assert.equal(idle.host.peer, null);
    });
  });

  describe('検証', () => {
    it('ping {t} に pong {t}。t が数でなければ INVALID_MESSAGE', () => {
      const s = setup();
      const c = s.connect();
      s.send(c, { type: 'ping', t: 1234.5 });
      assert.deepEqual(c.last(), { type: 'pong', t: 1234.5 });
      s.send(c, { type: 'ping', t: 'x' });
      assert.equal(c.closed, true);
    });

    it('JSON でない・type がない・配列・不明な type は INVALID_MESSAGE', () => {
      for (const raw of ['{', 'null', '[]', '{"t":1}', '{"type":"hello"}', '"ping"']) {
        const s = setup();
        const c = s.connect();
        s.router.onMessage(c, Buffer.from(raw), false);
        assert.equal(lastError(c).code, ERROR.INVALID_MESSAGE, raw);
        assert.equal(c.closed, true, raw);
      }
    });

    it('サイズ: ゲスト・部屋外は 1KB、ホストは 64KB まで', () => {
      const s = setup();
      const { host, guests } = room(s, 1);
      const big = (n) => ({ type: 'relay', data: 'x'.repeat(n) });
      s.send(host, big(60000));
      assert.equal(host.closed, false);
      assert.equal(guests[0].last().data.length, 60000);
      s.send(guests[0], big(1000));
      assert.equal(guests[0].closed, true);
      const outside = s.connect();
      s.send(outside, { type: 'create_room', protocolVersion: 1, name: 'x'.repeat(1100) });
      assert.equal(outside.closed, true);
      const s2 = setup();
      const r2 = room(s2, 0);
      s2.send(r2.host, big(70000));
      assert.equal(r2.host.closed, true, 'ホストも 64KB を超えたら切断');
    });

    it('送信レート: 最大 240 件まで続けて送れ、超えたら RATE_LIMITED で切断', () => {
      const s = setup();
      const c = s.connect();
      for (let n = 0; n < 240; n++) s.send(c, { type: 'ping', t: n });
      assert.equal(c.closed, false);
      s.send(c, { type: 'ping', t: 240 });
      assert.equal(lastError(c).code, ERROR.RATE_LIMITED);
      assert.equal(c.closed, true);
      assert.ok(s.logs.includes('error RATE_LIMITED (disconnected)'));
    });
  });
});
