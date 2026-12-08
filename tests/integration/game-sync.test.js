'use strict';
/**
 * ゲーム同期(HostSession / GuestSession のゲーム部分)を本物の中継サーバーで動かす統合テスト。
 */
const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const WebSocket = require('ws');
const { startRelay } = require('../helpers/relay-client.js');
const { recorder } = require('../helpers/recorder.js');
const HostSession = require('../../src/client/js/coop/host-session.js');
const GuestSession = require('../../src/client/js/coop/guest-session.js');
const Interpolator = require('../../src/client/js/coop/interpolator.js');
const { INPUT_BIT } = require('../../src/client/js/coop/protocol.js');

class BrowserLikeWebSocket extends WebSocket {
  constructor(url) { super(url, { origin: 'http://localhost:8000' }); }
}

const running = [];
const sessions = [];

afterEach(async () => {
  for (const s of sessions.splice(0)) s.conn.close();
  await Promise.all(running.splice(0).map((relay) => relay.close()));
});

const TILE = 32;
const until = async (fn, ms) => {
  const end = Date.now() + (ms || 2000);
  while (!fn()) {
    if (Date.now() > end) throw new Error('timeout');
    await new Promise((r) => setTimeout(r, 5));
  }
};

/** 部屋を作り、ゲスト n 人が参加して全員がキャラクターを選んだ状態 */
async function room(guestCount, hostExtra) {
  const r = await startRelay();
  running.push(r.relay);
  const h = { onLobbyState: recorder(), onInput: recorder(), onPeerLeft: recorder(), onClosed: recorder() };
  h.session = new HostSession(Object.assign({ url: r.url, WebSocket: BrowserLikeWebSocket, getHighScore: () => 777,
    onLobbyState: h.onLobbyState, onInput: (i, f, s) => h.onInput([i, f, s]), onPeerLeft: h.onPeerLeft, onClosed: h.onClosed }, hostExtra));
  sessions.push(h.session);
  const { code } = await h.session.createRoom('host');
  h.session.selectCharacter(0);
  const guests = [];
  for (let n = 0; n < guestCount; n++) {
    const g = { onGameStart: recorder(), onLevelLoad: recorder(), onCue: recorder(), onLobbyState: recorder(), clock: 0 };
    g.session = new GuestSession({ url: r.url, WebSocket: BrowserLikeWebSocket, now: () => g.clock,
      onGameStart: (nlevel, hs) => g.onGameStart([nlevel, hs]), onLevelLoad: g.onLevelLoad,
      onCue: (cue, stale) => g.onCue([cue, stale]), onLobbyState: g.onLobbyState });
    sessions.push(g.session);
    await g.session.joinRoom(code, `g${n}`);
    await h.onLobbyState.wait((s) => s.members.length === n + 2);
    g.session.selectCharacter(n + 1);
    await h.onLobbyState.wait((s) => s.members.some((m) => m.index === n + 1 && m.slot === n + 1));
    guests.push(g);
  }
  return { h, guests };
}

function gameState() {
  const players = [{ slot: 0, joined: true, x: 64, y: 64, frame: 0, health: 700, score: 0, keys: 0, potions: 0 },
    { slot: 1, joined: true, x: 96, y: 64, frame: 0, health: 600, score: 10, keys: 1, potions: 0 }];
  const door = { door: true, active: true, type: { sx: 10, sy: 10 }, x: 128, y: 64 };
  const monster = { monster: true, active: true, type: { sx: 0, sy: 5 }, x: 160, y: 96, frame: 1, gen: 0 };
  const map = { nlevel: 2, entities: [door, monster] };
  const source = { tick: 0, nlevel: 2, viewport: { x: 0, y: 0, w: 768, h: 768 }, lives: 5, players, entities: map.entities,
    tile: TILE, ackSeq: () => 0, slow: false };
  return { map, source, door, monster, players };
}

describe('ゲーム同期(HostSession / GuestSession と中継サーバー)', { timeout: 15000 }, () => {
  it('開始 → level_load → level_ready の待ち合わせ → スナップショットが届いて補間できる', async () => {
    const { h, guests: [g] } = await room(1);
    const members = h.session.startGame(3);
    assert.deepEqual(members, [{ index: 0, slot: 0 }, { index: 1, slot: 1 }]);
    assert.equal(h.session.startGame(3), null, '2回目は開始しない');
    assert.deepEqual(await g.onGameStart.wait(), [3, 777]);
    assert.equal((await g.onLobbyState.wait((s) => s.started)).started, true);

    const { map, source, door, monster, players } = gameState();
    const net = h.session.net(() => source, TILE);
    let proceeded = 0;
    net.onLevelLoaded(map, () => proceeded++);
    assert.equal(await g.onLevelLoad.wait(), 2);
    assert.deepEqual(g.session.statics()[0], { sx: 10, sy: 10, x: 128, y: 64, w: 32, h: 32, anim: undefined });
    assert.equal(proceeded, 0, 'ゲストの準備を待つ');
    g.session.sendLevelReady(1);   // (違うレベル)
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(proceeded, 0, '違うレベルの level_ready では始めない');
    g.session.sendLevelReady(2);
    await until(() => proceeded === 1);

    net.addCue({ kind: 'state', state: 'playing' });
    net.afterDraw(0);
    net.afterDraw(1);   // (間隔に達していない)
    door.active = false;
    monster.x = 190;
    players[1].x = 126;
    source.tick = 3;
    net.afterDraw(3);
    await until(() => g.session.interpolator.count === 2);
    assert.equal(g.session.statics()[0], undefined, '開いた扉は即座に消える');

    const view = Interpolator.createView();
    g.clock = 1000;   // 十分たった: 最新で静止
    assert.equal(g.session.interpolatedView(view), true);
    assert.equal(view.tick, 3);
    assert.equal(view.playerCount, 2);
    assert.equal(view.players[1].x, 126);
    assert.equal(view.entities[0].x, 190);
    assert.deepEqual(await g.onCue.wait(), [{ kind: 'state', state: 'playing' }, false]);
  });

  it('level_ready が来なければ時間切れで始める。待ち合わせ中に退出したゲストは待たない', async () => {
    const { h, guests: [g1, g2] } = await room(2, { connection: { timing: { LEVEL_READY_TIMEOUT_MS: 300 } } });
    h.session.startGame(1);
    const { map, source } = gameState();
    const net = h.session.net(() => source, TILE);
    let proceeded = 0;
    const started = Date.now();
    net.onLevelLoaded(map, () => proceeded++);
    await g1.onLevelLoad.wait();
    g1.session.sendLevelReady(2);
    await until(() => proceeded === 1, 2000);
    assert.ok(Date.now() - started >= 250, '時間切れまで待った');

    net.onLevelLoaded(map, () => proceeded++);
    await g1.onLevelLoad.wait((n) => n === 2 && g1.onLevelLoad.values.length === 2);
    g1.session.sendLevelReady(2);
    g2.session.leave();
    assert.equal(await h.onPeerLeft.wait(), 2);
    await until(() => proceeded === 2, 250);
    assert.equal(h.session.playing.has(2), false);
  });

  it('ゲストの INPUT は変化したときだけ送られ、ホストに届く。ゲーム外のゲストの INPUT は無視する', async () => {
    const { h, guests: [g] } = await room(1);
    h.session.startGame(1);
    await g.onGameStart.wait();
    g.session.sendInput(INPUT_BIT.UP);
    g.session.sendInput(INPUT_BIT.UP);
    g.session.sendInput(INPUT_BIT.UP | INPUT_BIT.FIRE);
    g.session.sendInput(INPUT_BIT.UP | INPUT_BIT.FIRE, true);
    await until(() => h.onInput.values.length === 3);
    assert.deepEqual(h.onInput.values, [[1, 1, 1], [1, 17, 2], [1, 17, 3]]);
    h.session.onBinary(2, Uint8Array.of(2, 2, 1, 1));   // (ゲームに参加していないピア)
    h.session.onBinary(1, Uint8Array.of(1, 2, 1));      // (形式の誤り)
    assert.equal(h.onInput.values.length, 3);
  });

  it('送信バッファが詰まっていれば送らず、sound / fx を捨てる', async () => {
    const { h, guests: [g] } = await room(1);
    h.session.startGame(1);
    const { map, source } = gameState();
    const net = h.session.net(() => source, TILE);
    net.onLevelLoaded(map, () => {});
    g.session.sendLevelReady(2);
    await g.onLevelLoad.wait();
    net.afterDraw(0);
    const sent = [];
    const original = h.session.conn.sendBinary.bind(h.session.conn);
    h.session.conn.sendBinary = (bytes) => { sent.push(bytes.length); return original(bytes); };
    h.session.conn.bufferedAmount = () => 1000000;
    net.addCue({ kind: 'sound', sound: 1 });
    net.addCue({ kind: 'state', state: 'won' });
    net.afterDraw(3);
    assert.deepEqual(sent, []);
    h.session.conn.bufferedAmount = () => 0;
    source.slow = true;
    source.tick = 6;
    net.afterDraw(6);
    assert.deepEqual(sent, [], '勝敗の演出中は6フレームごと');
    net.afterDraw(9);
    assert.equal(sent.length, 1);
    await until(() => g.session.interpolator.count === 2);
    g.clock = 10000;
    g.session.interpolatedView(Interpolator.createView());
    assert.deepEqual(g.onCue.values.map(([cue]) => cue.kind), ['state'], 'sound は捨て、state は繰り越した');
  });

  it('ゲーム中のゲストの退出は onPeerLeft。endGame でロビーに戻り、再び開始できる', async () => {
    const { h, guests: [g1, g2] } = await room(2);
    h.session.startGame(1);
    g1.session.leave();
    assert.equal(await h.onPeerLeft.wait(), 1);
    h.session.endGame();
    const state = await g2.onLobbyState.wait((s) => !s.started && s.members.length === 2);
    assert.deepEqual(state.members.map((m) => [m.index, m.slot]), [[0, 0], [2, 2]]);
    assert.deepEqual(h.session.startGame(1), [{ index: 0, slot: 0 }, { index: 2, slot: 2 }]);
    h.session.endGame();
    h.session.endGame();
  });

  it('ゲストは不正な game_start / level_load / スナップショットを無視する', async () => {
    const { guests: [g] } = await room(1);
    const s = g.session;
    s.onRelay({ from: 0, data: { type: 'game_start', nlevel: -1 } });
    s.onRelay({ from: 0, data: { type: 'level_load', nlevel: 1, statics: [] } });   // (game_start の前)
    assert.deepEqual(g.onLevelLoad.values, []);
    s.onRelay({ from: 0, data: { type: 'game_start', nlevel: 1, highScore: 'x' } });
    assert.deepEqual(g.onGameStart.values, [[1, 0]]);
    s.onRelay({ from: 0, data: { type: 'level_load', nlevel: 1, statics: 'x' } });
    s.onRelay({ from: 0, data: { type: 'level_load', nlevel: 1, statics: [{ id: 1, sx: 1, sy: 1, x: 0, y: 0, w: 300, h: 1 }] } });
    s.onRelay({ from: 0, data: { type: 'level_load', nlevel: 1, statics: [{ id: 1, sx: 1, sy: 1, x: 0, y: 0, w: 1, h: 1, anim: { frames: 0, fpf: 1 } }] } });
    s.onRelay({ from: 0, data: { type: 'level_load', nlevel: 1, statics: [null] } });
    assert.deepEqual(g.onLevelLoad.values, []);
    s.onBinary(0, Uint8Array.of(0, 1, 2));   // (レベルの読み込み前)
    s.onRelay({ from: 0, data: { type: 'level_load', nlevel: 1, statics: [{ id: 1, sx: 1, sy: 1, x: -4, y: 0, w: 44, h: 32, anim: { frames: 3, fpf: 6 } }] } });
    assert.deepEqual(g.onLevelLoad.values, [1]);
    s.onBinary(0, Uint8Array.of(0, 1, 2));
    s.onBinary(1, Uint8Array.of(1, 1, 2));
    assert.equal(s.interpolator.count, 0);
    assert.equal(s.interpolatedView(Interpolator.createView()), false);
    const { source } = gameState();
    const builder = new (require('../../src/client/js/coop/snapshot-builder.js'))();
    s.onBinary(0, builder.build(Object.assign({}, source, { cues: [] })));   // (nlevel 2: まだ読み込んでいないレベル)
    assert.equal(s.interpolator.count, 0, '違うレベルのスナップショットは捨てる');
    s.onBinary(0, builder.build(Object.assign({}, source, { nlevel: 1, cues: [] })));
    assert.equal(s.interpolator.count, 1);
  });
});
