'use strict';
/**
 * ロビー(HostSession / GuestSession)を本物の中継サーバーで動かす統合テスト。
 */
const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const WebSocket = require('ws');
const { startRelay, connect } = require('../helpers/relay-client.js');
const HostSession = require('../../src/client/js/coop/host-session.js');
const GuestSession = require('../../src/client/js/coop/guest-session.js');
const { PROTOCOL_VERSION } = require('../../src/client/js/coop/protocol.js');

/** ブラウザと同じく Origin を付ける WebSocket */
class BrowserLikeWebSocket extends WebSocket {
  constructor(url) { super(url, { origin: 'http://localhost:8000' }); }
}

const running = [];
const sessions = [];
const raw = [];

afterEach(async () => {
  for (const s of sessions.splice(0)) s.conn.close();
  for (const c of raw.splice(0)) c.ws.terminate();
  await Promise.all(running.splice(0).map((relay) => relay.close()));
});

async function start(options) {
  const r = await startRelay(options);
  running.push(r.relay);
  return r;
}

/** 呼ばれた値を記録し、条件に合う値を待てるコールバック */
function recorder() {
  const values = [];
  const waiters = [];
  const fn = (value) => {
    values.push(value);
    for (const w of waiters.slice()) {
      if (w.match(value)) {
        waiters.splice(waiters.indexOf(w), 1);
        w.resolve(value);
      }
    }
  };
  fn.values = values;
  fn.last = () => values[values.length - 1];
  fn.wait = (match, timeoutMs) => {
    const m = match || (() => true);
    const found = values.find(m);
    if (found !== undefined) return Promise.resolve(found);
    return new Promise((resolve, reject) => {
      const w = { match: m, resolve: (v) => { clearTimeout(timer); resolve(v); } };
      const timer = setTimeout(() => {
        waiters.splice(waiters.indexOf(w), 1);
        reject(new Error('timeout'));
      }, timeoutMs || 2000);
      waiters.push(w);
    });
  };
  return fn;
}

function host(url, extra) {
  const h = { onLobbyState: recorder(), onClosed: recorder() };
  h.session = new HostSession(Object.assign({ url, WebSocket: BrowserLikeWebSocket, getHighScore: () => 4321,
    onLobbyState: h.onLobbyState, onClosed: h.onClosed }, extra));
  sessions.push(h.session);
  return h;
}

function guest(url, extra) {
  const g = { onLobbyState: recorder(), onSelectResult: recorder(), onClosed: recorder() };
  g.session = new GuestSession(Object.assign({ url, WebSocket: BrowserLikeWebSocket,
    onLobbyState: g.onLobbyState, onSelectResult: g.onSelectResult, onClosed: g.onClosed }, extra));
  sessions.push(g.session);
  return g;
}

const membersOf = (state) => state.members.map((m) => [m.index, m.name, m.slot]);
const hasMembers = (n) => (state) => state.members.length === n;

describe('ロビー(HostSession / GuestSession と中継サーバー)', { timeout: 15000 }, () => {
  it('部屋を作り、ゲストが参加すると全員に lobby_state が届く', async () => {
    const { url } = await start();
    const h = host(url);
    const { code } = await h.session.createRoom('けんた');
    assert.match(code, /^[2-9A-HJKMNP-Z]{6}$/);
    assert.deepEqual(h.onLobbyState.last(), { started: false, members: [{ index: 0, name: 'けんた', slot: null }], highScore: 4321 });

    const g = guest(url);
    assert.deepEqual(await g.session.joinRoom(code.toLowerCase(), 'ゆうこ'), { code, index: 1 });
    const state = await g.onLobbyState.wait(hasMembers(2));
    assert.deepEqual(membersOf(state), [[0, 'けんた', null], [1, 'ゆうこ', null]]);
    assert.equal(state.highScore, 4321);
    assert.deepEqual(membersOf(await h.onLobbyState.wait(hasMembers(2))), membersOf(state));
  });

  it('キャラクターの選択はホストが判定し、重複を拒む', async () => {
    const { url } = await start();
    const h = host(url);
    const { code } = await h.session.createRoom('host');
    const g1 = guest(url);
    const g2 = guest(url);
    await g1.session.joinRoom(code, 'a');
    await g2.session.joinRoom(code, '');
    await h.onLobbyState.wait(hasMembers(3));

    assert.deepEqual(h.session.selectCharacter(1), { ok: true });
    await g1.onLobbyState.wait((s) => s.members[0].slot === 1);
    g1.session.selectCharacter(1);
    assert.deepEqual(await g1.onSelectResult.wait(), { ok: false, reason: 'taken' });
    g1.session.selectCharacter(2);
    assert.deepEqual(await g1.onSelectResult.wait((r) => r.ok), { ok: true, reason: undefined });
    assert.equal(h.session.canStart(), false);
    g2.session.selectCharacter(2);
    assert.equal((await g2.onSelectResult.wait()).reason, 'taken');
    g2.session.selectCharacter(3);
    const state = await g2.onLobbyState.wait((s) => s.members[2].slot === 3);
    assert.deepEqual(membersOf(state), [[0, 'host', 1], [1, 'a', 2], [2, 'Player 3', 3]]);
    assert.equal(h.session.canStart(), true);
    assert.deepEqual(h.session.selectCharacter(2), { ok: false, reason: 'taken' });
  });

  it('不正な選択(範囲外のスロット・種別の違うデータ)は無視する', async () => {
    const { url } = await start();
    const h = host(url);
    const { code } = await h.session.createRoom('host');
    const g = guest(url);
    await g.session.joinRoom(code, 'a');
    await h.onLobbyState.wait(hasMembers(2));
    g.session.selectCharacter(9);
    g.session.conn.send({ type: 'relay', data: { type: 'something_else' } });
    g.session.conn.send({ type: 'relay', data: null });
    g.session.selectCharacter(0);
    assert.deepEqual(await g.onSelectResult.wait(), { ok: true, reason: undefined });
    assert.equal(g.onSelectResult.values.length, 1);
  });

  it('ゲストが退出すると、選んでいたキャラクターが空き、全員に反映される', async () => {
    const { url } = await start();
    const h = host(url);
    const { code } = await h.session.createRoom('host');
    const g1 = guest(url);
    const g2 = guest(url);
    await g1.session.joinRoom(code, 'a');
    await g2.session.joinRoom(code, 'b');
    g1.session.selectCharacter(0);
    await g2.onLobbyState.wait((s) => s.members.length === 3 && s.members[1].slot === 0);
    g1.session.leave();
    const state = await g2.onLobbyState.wait(hasMembers(2));
    assert.deepEqual(membersOf(state), [[0, 'host', null], [2, 'b', null]]);
    assert.deepEqual(h.session.selectCharacter(0), { ok: true });
    assert.deepEqual(g1.onClosed.values, [], '自分から出たときは onClosed を呼ばない');
  });

  it('ホストが部屋を閉じるとゲストに host_left', async () => {
    const { url } = await start();
    const h = host(url);
    const { code } = await h.session.createRoom('host');
    const g = guest(url);
    await g.session.joinRoom(code, 'a');
    h.session.close();
    assert.equal(await g.onClosed.wait(), 'host_left');
    assert.deepEqual(h.onClosed.values, []);
  });

  it('ゲームが始まらない部屋の期限切れは、ホストとゲストに idle', async () => {
    const { url } = await start({ ROOM_IDLE_MS: 100, IDLE_CHECK_INTERVAL_MS: 30 });
    const h = host(url);
    const { code } = await h.session.createRoom('host');
    const g = guest(url);
    await g.session.joinRoom(code, 'a');
    assert.equal(await g.onClosed.wait(), 'idle');
    assert.equal(await h.onClosed.wait(), 'idle');
  });

  it('中継サーバーが止まると connection_lost', async () => {
    const { url, relay } = await start();
    const h = host(url);
    const { code } = await h.session.createRoom('host');
    const g = guest(url);
    await g.session.joinRoom(code, 'a');
    running.splice(running.indexOf(relay), 1);
    await relay.close();
    assert.equal(await h.onClosed.wait(), 'connection_lost');
    assert.ok(['connection_lost', 'host_left'].includes(await g.onClosed.wait()));
  });

  it('参加の失敗は code と表示文言で reject する(存在しない・満員・バージョン違い)', async () => {
    const { url } = await start();
    await assert.rejects(guest(url).session.joinRoom('ZZZZZZ', 'a'),
      { code: 'ROOM_NOT_FOUND', message: '部屋が見つかりません。コードを確認してください' });

    const h = host(url);
    const { code } = await h.session.createRoom('host');
    for (let n = 0; n < 3; n++) await guest(url).session.joinRoom(code, `g${n}`);
    const late = guest(url);
    await assert.rejects(late.session.joinRoom(code, 'late'), { code: 'ROOM_FULL', message: 'この部屋は満員です(4/4)' });
    assert.equal(late.session.conn.send({ type: 'ping', t: 0 }), false, '失敗したら接続を閉じる');

    const old = await connect(url);
    raw.push(old);
    old.send({ type: 'create_room', name: 'old', protocolVersion: PROTOCOL_VERSION + 1 });
    const oldCode = (await old.next('room_created')).code;
    await assert.rejects(guest(url).session.joinRoom(oldCode, 'a'), { code: 'VERSION_MISMATCH' });
  });

  it('中継サーバーに接続できなければ CONNECTION_FAILED', async () => {
    const { url, relay } = await start();
    running.splice(running.indexOf(relay), 1);
    await relay.close();
    const h = host(url);
    await assert.rejects(h.session.createRoom('host'), { code: 'CONNECTION_FAILED' });
    await assert.rejects(guest('ws://127.0.0.1:1/ws').session.joinRoom('K7MPQ2', 'a'), { code: 'CONNECTION_FAILED' });
  });

  it('部屋数の上限は ROOM_LIMIT', async () => {
    const { url } = await start({ MAX_ROOMS: 1 });
    await host(url).session.createRoom('a');
    await assert.rejects(host(url).session.createRoom('b'), { code: 'ROOM_LIMIT' });
  });

  it('ホストは範囲外・ホスト自身の番号の peer_joined を無視する', () => {
    const h = host('ws://unused');
    h.session.room = new (require('../../src/client/js/coop/lobby.js').LobbyRoom)('host');
    h.session.conn.send = () => true;
    for (const index of [0, 4, -1, 1.5, '1']) h.session.onPeerJoined({ index, name: 'x' });
    assert.deepEqual(membersOf(h.session.state()), [[0, 'host', null]]);
    h.session.onPeerJoined({ index: 3, name: 'x' });
    assert.deepEqual(membersOf(h.session.state()), [[0, 'host', null], [3, 'x', null]]);
  });

  it('ゲストはホスト以外から届いた relay を捨てる', async () => {
    const g = guest('ws://unused');
    g.session.onRelay({ from: 2, data: { type: 'lobby_state', started: false, members: [], highScore: 0 } });
    g.session.onRelay({ from: 0, data: { type: 'lobby_state', started: false, members: 'x' } });
    g.session.onRelay({ from: 0, data: null });
    assert.deepEqual(g.onLobbyState.values, []);
    g.session.onRelay({ from: 0, data: { type: 'lobby_state', started: false, members: [], highScore: 'x' } });
    assert.deepEqual(g.onLobbyState.values, [{ started: false, members: [], highScore: 0 }]);
    g.session.onRelay({ from: 0, data: { type: 'select_result', ok: 'yes' } });
    assert.deepEqual(g.onSelectResult.values, [{ ok: false, reason: undefined }]);
  });
});
