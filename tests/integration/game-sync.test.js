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
  return { h, guests, url: r.url };
}

/** ゲーム中に部屋へ入るゲスト(キャラクターはまだ選ばない) */
async function lateGuest(url, h, name) {
  const g = { onGameStart: recorder(), onLevelLoad: recorder(), onCue: recorder(), onLobbyState: recorder(), onSelectResult: recorder(), clock: 0 };
  g.session = new GuestSession({ url, WebSocket: BrowserLikeWebSocket, now: () => g.clock,
    onGameStart: (nlevel, hs) => g.onGameStart([nlevel, hs]), onLevelLoad: g.onLevelLoad, onSelectResult: g.onSelectResult,
    onCue: (cue, stale) => g.onCue([cue, stale]), onLobbyState: g.onLobbyState });
  sessions.push(g.session);
  const { index } = await g.session.joinRoom(h.session.code, name);
  g.index = index;
  await g.onLobbyState.wait((s) => s.started && s.members.some((m) => m.index === index));
  return g;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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

describe('途中参加(HostSession / GuestSession と中継サーバー)', { timeout: 15000 }, () => {
  /** ゲスト1人とゲームを始め、レベル2を読み込んで遊んでいる状態 */
  async function playing(extra) {
    const joins = recorder();
    const left = recorder();
    const r = await room(1, Object.assign({ onGuestJoin: (i, slot) => joins([i, slot]), onPeerLeft: left }, extra));
    r.h.session.startGame(9);
    const state = gameState();
    const net = r.h.session.net(() => state.source, TILE);
    let proceeded = 0;
    net.onLevelLoaded(state.map, () => proceeded++);
    r.guests[0].session.sendLevelReady(2);
    await until(() => proceeded === 1);
    return Object.assign(r, { joins, left, state, net });
  }

  it('ゲーム中に選んだゲストだけに game_start と今のレベルの level_load が届き、level_ready で onGuestJoin', async () => {
    const { h, guests: [g1], url, joins, state, net } = await playing();
    state.door.active = false;   // (扉が開いた後に入ってくる)
    const late = await lateGuest(url, h, 'ゆうこ');
    late.session.selectCharacter(1);
    assert.equal((await late.onSelectResult.wait()).reason, 'taken', '参加中のキャラクターは選べない');
    late.session.selectCharacter(2);
    assert.equal((await late.onSelectResult.wait((r) => r.ok)).ok, true);
    assert.deepEqual(await late.onGameStart.wait(), [2, 777]);
    assert.equal(await late.onLevelLoad.wait(), 2);
    assert.equal(late.session.statics()[0], undefined, '開いた扉は今の状態として含まない');
    assert.equal(h.session.state().members.find((m) => m.index === late.index).slot, 2, '予約したスロットは lobby_state に出る');
    await sleep(50);
    assert.equal(g1.onGameStart.values.length, 1, '他のゲストには送らない');
    assert.equal(g1.onLevelLoad.values.length, 1);

    late.session.selectCharacter(3);   // (予約中の選び直し)
    g1.session.selectCharacter(3);     // (ゲーム中のメンバーの選び直し)
    await sleep(50);
    assert.equal(late.onSelectResult.values.length, 2, '返事をしない');
    assert.equal(h.session.state().members.find((m) => m.index === 1).slot, 1);

    late.session.sendLevelReady(1);   // (違うレベル)
    await sleep(50);
    assert.deepEqual(joins.values, []);
    late.session.sendLevelReady(2);
    assert.deepEqual(await joins.wait(), [late.index, 2]);
    assert.equal(h.session.playing.has(late.index), true, '以後は INPUT を受け付ける');

    net.afterDraw(0);   // (扉が開いたことは、参加中のゲストにはまだ送っていない)
    await until(() => g1.session.interpolator.count === 1);
    assert.equal(g1.session.statics()[0], undefined, '途中参加の level_load の後も、参加中のゲストに変化を送る');
  });

  it('参加処理中にレベルが変わったら、新しいレベルの level_ready で参加する', async () => {
    const { h, url, joins, net } = await playing();
    const late = await lateGuest(url, h, 'b');
    late.session.selectCharacter(3);
    await late.onLevelLoad.wait((n) => n === 2);
    net.onLevelLoaded({ nlevel: 3, entities: [] }, () => {});
    assert.equal(await late.onLevelLoad.wait((n) => n === 3), 3, '全員宛ての level_load が届く');
    late.session.sendLevelReady(2);
    await sleep(50);
    assert.deepEqual(joins.values, [], '古いレベルでは参加しない');
    late.session.sendLevelReady(3);
    assert.deepEqual(await joins.wait(), [late.index, 3]);
  });

  it('参加処理中に抜けたら予約が解け、他の人が選べる。ゲーム中の退出は onPeerLeft', async () => {
    const { h, guests: [g1], url, joins, left } = await playing();
    const late = await lateGuest(url, h, 'c');
    late.session.selectCharacter(2);
    await late.onGameStart.wait();
    late.session.leave();
    await until(() => !h.session.state().members.some((m) => m.index === late.index));
    assert.equal(h.session.joiners.size, 0);
    assert.deepEqual(left.values, [], '参加前の退出はゲームに関係しない');
    const next = await lateGuest(url, h, 'd');
    next.session.selectCharacter(2);
    assert.equal((await next.onSelectResult.wait()).ok, true);
    g1.session.leave();
    assert.equal(await left.wait(), 1);
    assert.deepEqual(joins.values, []);
  });

  it('最初のレベルの読み込み中に選んだら、全員宛ての level_load を待って参加する', async () => {
    const joins = recorder();
    const { h, guests: [g1], url } = await room(1, { onGuestJoin: (i, slot) => joins([i, slot]) });
    h.session.startGame(9);
    const state = gameState();
    const net = h.session.net(() => state.source, TILE);
    const late = await lateGuest(url, h, 'e');
    late.session.selectCharacter(2);
    assert.deepEqual(await late.onGameStart.wait(), [0, 777], '(レベルはまだ分からない)');
    await sleep(50);
    assert.deepEqual(late.onLevelLoad.values, []);
    net.onLevelLoaded(state.map, () => {});
    assert.equal(await late.onLevelLoad.wait(), 2);
    late.session.sendLevelReady(2);
    g1.session.sendLevelReady(2);
    assert.deepEqual(await joins.wait(), [late.index, 2]);
  });

  it('endGame で予約を空にする', async () => {
    const { h, url } = await playing();
    const late = await lateGuest(url, h, 'f');
    late.session.selectCharacter(2);
    await late.onGameStart.wait();
    h.session.endGame();
    assert.equal(h.session.joiners.size, 0);
    assert.equal(h.session.hostNet, null);
  });
});

describe('ホストのタブの表示と通信の途絶(HostSession / GuestSession と中継サーバー)', { timeout: 15000 }, () => {
  it('ゲーム中の setHidden は全ゲストに host_visibility を送る(ロビーでは送らない)。途中参加のゲストにも伝える', async () => {
    const vis = recorder();
    const { h, guests: [g], url } = await room(1);
    g.session.options.onHostVisibility = vis;
    h.session.setHidden(true);   // (ロビー)
    h.session.setHidden(false);
    h.session.startGame(9);
    const state = gameState();
    const net = h.session.net(() => state.source, TILE);
    net.onLevelLoaded(state.map, () => {});
    g.session.sendLevelReady(2);
    h.session.setHidden(true);
    h.session.setHidden(true);   // (同じ値は送らない)
    assert.equal(await vis.wait(), true);
    assert.equal(g.session.hostHidden, true);
    const late = await lateGuest(url, h, 'x');
    late.session.selectCharacter(2);
    await until(() => late.session.hostHidden);
    h.session.setHidden(false);
    await vis.wait((v) => v === false);
    assert.deepEqual(vis.values, [true, false]);
    h.session.endGame();
    await until(() => !g.session.inGame);
    assert.equal(g.session.lastSnapshotAt, null);
  });

  it('stalled: level_load から、またはスナップショットから2秒届かなければ真。ゲーム外は偽', async () => {
    const { h, guests: [g] } = await room(1);
    assert.equal(g.session.stalled(), false);
    h.session.startGame(9);
    const state = gameState();
    const net = h.session.net(() => state.source, TILE);
    g.clock = 1000;
    net.onLevelLoaded(state.map, () => {});
    await g.onLevelLoad.wait();
    g.clock = 2999;
    assert.equal(g.session.stalled(), false);
    g.clock = 3000;
    assert.equal(g.session.stalled(), true);
    g.session.sendLevelReady(2);
    net.afterDraw(0);
    await until(() => g.session.interpolator.count === 1);
    assert.equal(g.session.stalled(), false, '届いたら解ける');
    g.session.onRelay({ from: 0, data: { type: 'host_visibility', hidden: true } });
    g.session.onRelay({ from: 0, data: { type: 'host_visibility', hidden: 'no' } });
    assert.equal(g.session.hostHidden, true, '形の違うものは無視する');
    g.clock = 9000;
    g.session.onRelay({ from: 0, data: { type: 'host_visibility', hidden: false } });
    assert.equal(g.session.stalled(), false, '表示に戻った時刻から数え直す');
    g.session.onRelay({ from: 2, data: { type: 'host_visibility', hidden: true } });
    assert.equal(g.session.hostHidden, false, 'ホスト以外からは受けない');
  });
});

describe('?perf=1 の計測(HostSession / GuestSession と中継サーバー)', { timeout: 15000 }, () => {
  const Perf = require('../../src/client/js/coop/perf.js');

  it('ホストはスナップショットの生成時間を測り、perf_ping に perf_pong を返す。ゲストは往復遅延と INPUT の送信時刻を記録する', async () => {
    const clock = 0;
    const hostPerf = new Perf({ now: () => clock, log() {} });
    const { h, guests: [g] } = await room(1, { perf: hostPerf });
    const guestPerf = new Perf({ now: () => g.clock, log() {} });
    g.session.perf = guestPerf;
    h.session.startGame(9);
    const state = gameState();
    const net = h.session.net(() => state.source, TILE);
    net.onLevelLoaded(state.map, () => {});
    await g.onLevelLoad.wait();
    g.session.sendLevelReady(2);
    net.afterDraw(0);
    assert.equal(hostPerf.snapshots.count, 1);

    g.clock = 1000;
    g.session.perfPing();
    g.session.perfPing();   // (間隔に達していない)
    g.clock = 1150;
    await until(() => guestPerf.rtts.count === 1);
    assert.equal(guestPerf.rtts.values[0], 150);
    g.clock = 5999;
    g.session.perfPing();
    g.clock = 6000;
    g.session.perfPing();
    await until(() => guestPerf.rtts.count === 2);

    g.session.sendInput(INPUT_BIT.RIGHT);
    assert.equal(guestPerf.waiting[1], 1, 'seq 1 の送信時刻');
    assert.equal(guestPerf.sentAt[1], 6000);
  });

  it('perf がなければ測らない。不正な perf_ping / perf_pong は無視する', async () => {
    const { h, guests: [g] } = await room(1);
    h.session.startGame(9);
    await g.onGameStart.wait();
    g.session.perfPing();
    g.session.onRelay({ from: 0, data: { type: 'perf_pong', t: 1 } });
    h.session.onRelay({ from: 1, data: { type: 'perf_ping', t: 'x' } });
    await sleep(50);
    assert.equal(g.session.lastPerfPing, null);
  });
});

