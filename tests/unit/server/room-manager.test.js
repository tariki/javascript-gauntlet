'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { RoomManager } = require('../../../src/server/room-manager.js');
const { IpLimits } = require('../../../src/server/rate-limiter.js');
const { ERROR, ROOM_CODE } = require('../../../src/client/js/coop/protocol.js');

/** 乱数を順に返す randomInt(尽きたら 0) */
function sequence(values) {
  let n = 0;
  return () => (n < values.length ? values[n++] : 0);
}

function setup(options) {
  const clock = { t: 0 };
  const opts = Object.assign({ maxRooms: 10, maxRoomsPerIp: 2, randomInt: (max) => Math.floor(Math.random() * max) }, options);
  const ipLimits = new IpLimits({ maxConnectionsPerIp: 100, maxRoomsPerIp: opts.maxRoomsPerIp, joinFailuresPerMinute: 20, now: () => clock.t });
  const rooms = new RoomManager({ maxRooms: opts.maxRooms, ipLimits, randomInt: opts.randomInt, now: () => clock.t });
  return { rooms, ipLimits, clock };
}

const conn = (ip) => ({ ip: ip || '127.0.0.1', peer: null });

describe('RoomManager', () => {
  it('create: 部屋コードを作り、ホストをピア 0 に座らせる(表示名は正規化する)', () => {
    const { rooms } = setup();
    const host = conn();
    const { room } = rooms.create(host, '  Alice‮ ', 1);
    assert.match(room.code, ROOM_CODE.PATTERN);
    assert.equal(rooms.get(room.code), room);
    assert.deepEqual(host.peer, { room, index: 0 });
    assert.equal(room.peers[0].name, 'Alice');
    assert.deepEqual(room.peers.slice(1), [null, null, null]);
    assert.equal(rooms.size, 1);
  });

  it('部屋コードは乱数で ALPHABET から選び、既存と重なったら引き直す', () => {
    const { rooms } = setup({ randomInt: sequence([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 30, 30, 30, 30, 30, 30]) });
    assert.equal(rooms.create(conn(), '', 1).room.code, '222222');
    assert.equal(rooms.create(conn('b'), '', 1).room.code, 'ZZZZZZ', '2つ目は 222222 と重なったので引き直す');
  });

  it('join: 空いている最小のピア番号に座らせる。退出で空いた番号を再利用する', () => {
    const { rooms } = setup();
    const { room } = rooms.create(conn(), 'host', 1);
    const guests = [conn(), conn(), conn()];
    assert.deepEqual(guests.map((g) => rooms.join(g, room.code, '', 1).index), [1, 2, 3]);
    assert.equal(room.peers[2].name, 'Player 3', '空の表示名はピア番号から');
    rooms.leave(guests[0]);
    assert.equal(rooms.join(conn(), room.code, '', 1).index, 1);
  });

  it('join のエラー: 存在しない(コードが null を含む)・バージョン違い・満員', () => {
    const { rooms } = setup();
    const { room } = rooms.create(conn(), '', 1);
    assert.deepEqual(rooms.join(conn(), 'ZZZZZZ', '', 1), { error: ERROR.ROOM_NOT_FOUND });
    assert.deepEqual(rooms.join(conn(), null, '', 1), { error: ERROR.ROOM_NOT_FOUND });
    assert.deepEqual(rooms.join(conn(), room.code, '', 2), { error: ERROR.VERSION_MISMATCH });
    for (let n = 0; n < 3; n++) rooms.join(conn(), room.code, '', 1);
    const late = conn();
    assert.deepEqual(rooms.join(late, room.code, '', 1), { error: ERROR.ROOM_FULL });
    assert.equal(late.peer, null);
  });

  it('create のエラー: 全体の部屋数・IP ごとの部屋数の上限(部屋を閉じると作れる)', () => {
    const { rooms } = setup({ maxRooms: 2, maxRoomsPerIp: 1 });
    const a = conn('a');
    rooms.create(a, '', 1);
    assert.deepEqual(rooms.create(conn('a'), '', 1), { error: ERROR.ROOM_LIMIT }, 'IP ごと');
    rooms.create(conn('b'), '', 1);
    assert.deepEqual(rooms.create(conn('c'), '', 1), { error: ERROR.ROOM_LIMIT }, '全体');
    rooms.leave(a);
    assert.ok(rooms.create(conn('a'), '', 1).room);
  });

  it('leave: ゲストは席を空けるだけ。ホストなら部屋を破棄し、残っていたゲストを返す', () => {
    const { rooms } = setup();
    const host = conn();
    const { room } = rooms.create(host, '', 1);
    const [g1, g2] = [conn(), conn()];
    rooms.join(g1, room.code, '', 1);
    rooms.join(g2, room.code, '', 1);
    const left = rooms.leave(g1);
    assert.deepEqual([left.index, left.closed, g1.peer, room.peers[1]], [1, false, null, null]);
    const closed = rooms.leave(host);
    assert.equal(closed.closed, true);
    assert.deepEqual(closed.guests.map((p) => p.conn), [g2]);
    assert.deepEqual([host.peer, g2.peer, rooms.get(room.code), rooms.size], [null, null, null, 0]);
    assert.equal(rooms.leave(host), null, '部屋に入っていなければ null');
  });

  it('idleRooms: 一度も始まっていない部屋のうち、期限を過ぎたもの', () => {
    const { rooms, clock } = setup();
    const a = rooms.create(conn('a'), '', 1).room;
    clock.t = 1000;
    const b = rooms.create(conn('b'), '', 1).room;
    const c = rooms.create(conn('c'), '', 1).room;
    rooms.markStarted(c);
    clock.t = 1999;
    assert.deepEqual(rooms.idleRooms(2000), []);
    clock.t = 2000;
    assert.deepEqual(rooms.idleRooms(2000), [a]);
    clock.t = 5000;
    assert.deepEqual(rooms.idleRooms(2000), [a, b]);
    rooms.close(a);
    rooms.close(a);
    assert.equal(rooms.size, 2, '2回閉じても他に影響しない');
  });
});
