'use strict';
// 本物の gauntlet.js を vm で動かし、オンラインの部屋の作成・参加・ロビー・切断の状態遷移(PRD F7)を確かめる。
// 画面(LobbyView)と通信(HostSession / GuestSession)は偽物に差し替える(本物は tests/integration/lobby.test.js)。
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { startGame, pressKey } = require('../helpers/gauntlet-vm.js');
const Lobby = require('../../src/client/js/coop/lobby.js');

/** 偽の LobbyView(呼ばれたものを calls に記録する) */
class FakeView {
  constructor(container, callbacks) {
    FakeView.last = this;
    this.callbacks = callbacks;
    this.calls = [];
    this.values = { code: '', name: '' };
  }
  showForm(form) { this.calls.push(['form', Object.assign({}, form)]); }   // (vm の中のオブジェクトはプロトタイプが違うため複製する)
  formValues() { return this.values; }
  setFormState(busy, error) { this.calls.push(['formState', busy, error]); }
  showLobby(model) { this.calls.push(['lobby', model]); }
  flash(text) { this.calls.push(['flash', text]); }
  copy(text) { this.calls.push(['copy', text]); return this.copyFails ? Promise.reject(new Error('denied')) : Promise.resolve(); }
  showMessage(text) { this.calls.push(['message', text]); }
  clear() { this.calls.push(['clear']); }
  last(kind) { return this.calls.filter((c) => c[0] === kind).pop(); }
}

/** 偽のセッション。createRoom / joinRoom の結果はテストから resolve / reject する */
function fakeSessions() {
  const created = [];
  class FakeSession {
    constructor(options) {
      this.options = options;
      this.calls = [];
      this.room = new Lobby.LobbyRoom('host');
      this.lobbyState = null;
      created.push(this);
      this.pending = new Promise((resolve, reject) => { this.resolve = resolve; this.reject = reject; });
    }
    createRoom(name) { this.calls.push(['createRoom', name]); return this.pending; }
    joinRoom(code, name) { this.calls.push(['joinRoom', code, name]); return this.pending; }
    state() { return this.room.toState(0); }
    canStart() { return this.room.canStart(); }
    selectCharacter(slot) {
      this.calls.push(['selectCharacter', slot]);
      return this.room.select(0, slot);
    }
    startGame(nlevel) { this.calls.push(['startGame', nlevel]); return null; }   // (開始後は tests/integration/gauntlet-online.test.js)
    close() { this.calls.push(['close']); }
    leave() { this.calls.push(['leave']); }
  }
  return { created, HostSession: class extends FakeSession { get kind() { return 'host'; } },
    GuestSession: class extends FakeSession { get kind() { return 'guest'; } } };
}

function setup(search) {
  const sessions = fakeSessions();
  const env = startGame({ menu: true, search, coop: {
    LobbyView: FakeView, HostSession: sessions.HostSession, GuestSession: sessions.GuestSession, RELAY_URL: 'ws://relay.test/ws',
  } });
  return Object.assign(env, { sessions, view: () => FakeView.last });
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

describe('gauntlet.js(オンラインのロビー)', () => {
  it('H → 名前を入れて部屋を作ると、ロビーに部屋コードと招待URLが出る', async () => {
    const env = setup();
    const { game, sessions } = env;
    game.storage['gauntlet.name'] = 'けんた';
    assert.ok(pressKey(env, 'H'));
    assert.equal(game.current, 'joining');
    const view = env.view();
    assert.deepEqual(view.last('form')[1], { mode: 'host', code: '', name: 'けんた', error: null });

    view.values = { code: '', name: '  ゆうこ ' };
    pressKey(env, 'RETURN');
    pressKey(env, 'RETURN');
    assert.equal(sessions.created.length, 1, '送信中は二重に送らない');
    const session = sessions.created[0];
    assert.equal(session.kind, 'host');
    assert.equal(session.options.url, 'ws://relay.test/ws');
    assert.deepEqual(session.calls, [['createRoom', '  ゆうこ ']]);
    assert.deepEqual(view.last('formState'), ['formState', true, undefined]);
    assert.equal(game.storage['gauntlet.name'], 'ゆうこ', '名前を次回のために保存する');

    session.resolve({ code: 'K7MPQ2' });
    await flush();
    assert.equal(game.current, 'lobby');
    const lobby = view.last('lobby')[1];
    assert.equal(lobby.code, 'K7MPQ2');
    assert.equal(lobby.url, 'http://localhost:8000/index.html?room=K7MPQ2');
    assert.equal(lobby.view.isHost, true);
    assert.equal(lobby.view.status, 'WAITING FOR PLAYERS');
  });

  it('ホストは ← → と Enter でキャラクターを選び、S で開始を頼む。ESC で部屋を閉じる', async () => {
    const env = setup();
    const { game, sessions } = env;
    pressKey(env, 'H');
    pressKey(env, 'RETURN');
    const session = sessions.created[0];
    session.resolve({ code: 'K7MPQ2' });
    await flush();
    const view = env.view();

    pressKey(env, 'S');
    assert.deepEqual(session.calls.pop(), ['startGame', 9], 'S で保存済みのレベルから開始を頼む(全員が選んだかはセッションが判定する)');
    assert.equal(game.current, 'lobby', '開始できなければロビーのまま');
    pressKey(env, 'LEFT', 'down');
    assert.equal(game.online.cursor, 3);
    pressKey(env, 'RETURN');
    assert.deepEqual(session.calls.pop(), ['selectCharacter', 3]);
    session.options.onLobbyState(session.state());
    assert.equal(view.last('lobby')[1].view.rows[3].isMine, true);

    session.room.addMember(1, 'g');
    session.room.select(1, 1);
    view.callbacks.select(1);
    assert.deepEqual(view.last('flash'), ['flash', Lobby.MESSAGE.TAKEN]);

    view.callbacks.copy();
    await flush();
    assert.deepEqual(view.calls.slice(-2), [['copy', 'http://localhost:8000/index.html?room=K7MPQ2'], ['flash', 'COPIED!']]);
    view.copyFails = true;
    view.callbacks.copy();
    await flush();
    assert.deepEqual(view.last('flash'), ['flash', Lobby.MESSAGE.COPY_MANUALLY], 'コピーできなければ手でコピーするよう案内する');

    pressKey(env, 'ESC');
    assert.equal(game.current, 'menu');
    assert.deepEqual(session.calls.pop(), ['close']);
    assert.equal(game.online.session, null);
  });

  it('J: 部屋コードの形式が違えば送らずに表示する。参加に失敗したら理由を表示して入力画面に留まる', async () => {
    const env = setup();
    const { game, sessions } = env;
    pressKey(env, 'J');
    const view = env.view();
    assert.equal(view.last('form')[1].mode, 'join');
    view.values = { code: 'K7MPQO', name: '' };
    pressKey(env, 'RETURN');
    assert.deepEqual(view.last('formState'), ['formState', false, Lobby.MESSAGE.INVALID_CODE]);
    assert.equal(sessions.created.length, 0);

    view.values = { code: 'k7mpq2', name: '' };
    pressKey(env, 'RETURN');
    assert.equal(game.storage['gauntlet.name'], undefined, '空の名前は保存しない');
    const session = sessions.created[0];
    assert.equal(session.kind, 'guest');
    assert.deepEqual(session.calls, [['joinRoom', 'k7mpq2', '']]);
    session.reject(Object.assign(new Error('x'), { code: 'ROOM_FULL' }));
    await flush();
    assert.equal(game.current, 'joining');
    assert.deepEqual(view.last('formState'), ['formState', false, 'This room is full (4/4)']);

    pressKey(env, 'RETURN');
    sessions.created[1].reject(Object.assign(new Error('x'), { code: 'CONNECTION_FAILED' }));
    await flush();
    assert.deepEqual(view.last('formState'), ['formState', false, Lobby.MESSAGE.CONNECTION_FAILED]);

    pressKey(env, 'ESC');
    assert.equal(game.current, 'menu');
  });

  it('接続中に ESC で戻ったら、後から参加できても部屋を出る', async () => {
    const env = setup();
    const { game, sessions } = env;
    pressKey(env, 'J');
    env.view().values = { code: 'K7MPQ2', name: 'a' };
    pressKey(env, 'RETURN');
    pressKey(env, 'ESC');
    assert.equal(game.current, 'menu');
    const session = sessions.created[0];
    assert.deepEqual(session.calls.pop(), ['leave']);
    session.resolve({ code: 'K7MPQ2', index: 1 });
    await flush();
    assert.equal(game.current, 'menu');
  });

  it('招待URL(?room=)で開くと、参加画面に部屋コードが入った状態で始まる', () => {
    const env = setup('?room=%20k7mpq2');
    assert.equal(env.game.current, 'joining');
    assert.deepEqual(env.view().last('form')[1], { mode: 'join', code: 'K7MPQ2', name: '', error: null });
  });

  it('ゲスト: lobby_state を表示し、選択の失敗を知らせる。ホストの退出で理由と OK → メニュー', async () => {
    const env = setup();
    const { game, sessions } = env;
    pressKey(env, 'J');
    const view = env.view();
    view.values = { code: 'K7MPQ2', name: 'b' };
    pressKey(env, 'RETURN');
    const session = sessions.created[0];
    session.resolve({ code: 'K7MPQ2', index: 2 });
    await flush();
    assert.equal(game.current, 'lobby');
    assert.equal(view.last('lobby')[1].view.loading, true, 'lobby_state が届くまでは読み込み中');

    const state = { started: false, highScore: 0, members: [{ index: 0, name: 'h', slot: 0 }, { index: 2, name: 'b', slot: 2 }] };
    session.options.onLobbyState(state);
    const lobby = view.last('lobby')[1];
    assert.equal(lobby.view.status, 'WAITING FOR HOST');
    assert.equal(lobby.view.rows[2].isMine, true);

    pressKey(env, 'RIGHT', 'down');
    pressKey(env, 'RETURN');
    assert.deepEqual(session.calls.pop(), ['selectCharacter', 1]);
    session.options.onSelectResult({ ok: false, reason: 'taken' });
    assert.deepEqual(view.last('flash'), ['flash', Lobby.MESSAGE.TAKEN]);
    pressKey(env, 'S');
    assert.deepEqual(view.last('flash'), ['flash', Lobby.MESSAGE.TAKEN], 'ゲストは S で開始しない');

    session.options.onClosed('host_left');
    assert.equal(game.current, 'disconnected');
    assert.deepEqual(view.last('message'), ['message', 'The host has left']);
    assert.equal(game.online.session, null);
    session.options.onLobbyState(state);   // (閉じた後に届いたものは無視する)
    pressKey(env, 'RETURN');
    assert.equal(game.current, 'menu');
  });

  it('ロビーで接続が切れたら「Connection lost」。OK ボタンでメニューへ', async () => {
    const env = setup();
    pressKey(env, 'H');
    pressKey(env, 'RETURN');
    const session = env.sessions.created[0];
    session.resolve({ code: 'K7MPQ2' });
    await flush();
    session.options.onClosed('connection_lost');
    assert.deepEqual(env.view().last('message'), ['message', 'Connection lost']);
    env.view().callbacks.ok();
    assert.equal(env.game.current, 'menu');
  });

  it('ロビーのキャラクターの並びは gauntlet.js のスロット順(PLAYERS)と同じ', () => {
    const { game } = startGame({ search: '?players=4' });
    assert.deepEqual(Array.from(game.team.players, (p) => p.type.name.toUpperCase()), Lobby.CHARACTERS.slice());
  });

  it('メニューの 1 キーのローカル開始は変わらない(オンラインの画面は出ない)', () => {
    FakeView.last = undefined;
    const env = setup();
    env.game.cfg.keys[0].action.call(env.game);
    assert.equal(env.game.current, 'playing');
    assert.equal(FakeView.last, undefined);
    assert.equal(env.sessions.created.length, 0);
  });
});
