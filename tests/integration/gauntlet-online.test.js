'use strict';
// 本物の gauntlet.js をホストとゲストの2つ vm で動かし、本物の中継サーバーと HostSession / GuestSession でつなぐ(PRD F6)。
// 画面(LobbyView)だけ偽物にする。ゲストの補間の時計は手で進める。
const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const WebSocket = require('ws');
const { startGame, pressKey, treasurePixel, monsterPixel, START_TILE, TILE } = require('../helpers/gauntlet-vm.js');
const { startRelay } = require('../helpers/relay-client.js');
const HostSession = require('../../src/client/js/coop/host-session.js');
const GuestSession = require('../../src/client/js/coop/guest-session.js');

class BrowserLikeWebSocket extends WebSocket {
  constructor(url) { super(url, { origin: 'http://localhost:8000' }); }
}

const running = [];
const games = [];

afterEach(async () => {
  for (const env of games.splice(0)) {
    if (env.game.online.session) env.game.online.session.conn.close();
  }
  await Promise.all(running.splice(0).map((relay) => relay.close()));
});

/** 呼ばれたものを記録する偽の LobbyView(インスタンスごとに別のクラス) */
function fakeViewClass(holder) {
  return class FakeView {
    constructor(container, callbacks) {
      holder.view = this;
      this.callbacks = callbacks;
      this.calls = [];
      this.values = { code: '', name: '' };
    }
    showForm() {}
    formValues() { return this.values; }
    setFormState(busy, error) { this.calls.push(['formState', busy, error]); }
    showLobby(model) { this.calls.push(['lobby', JSON.parse(JSON.stringify(model))]); }
    flash(text) { this.calls.push(['flash', text]); }
    copy() { return Promise.resolve(); }
    showMessage(text) { this.calls.push(['message', text]); }
    clear() {}
    last(kind) { return this.calls.filter((c) => c[0] === kind).pop(); }
  };
}

const placements = [
  [START_TILE.tx + 4, START_TILE.ty, treasurePixel('GOLD')],
  [START_TILE.tx, START_TILE.ty + 5, monsterPixel('GHOST')],
];

function online(url) {
  const holder = { clock: { ms: 0 } };
  const inject = (Base) => class extends Base {
    constructor(options) {
      super(Object.assign({}, options, { WebSocket: BrowserLikeWebSocket, now: () => holder.clock.ms }));
    }
  };
  const env = startGame({ menu: true, placements, coop: {
    LobbyView: fakeViewClass(holder), HostSession: inject(HostSession), GuestSession: inject(GuestSession), RELAY_URL: url,
  } });
  games.push(env);
  return Object.assign(env, { holder, frame: 0 });
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(fn, ms) {
  const end = Date.now() + (ms || 3000);
  while (!fn()) {
    if (Date.now() > end) throw new Error('timeout');
    await sleep(5);
  }
}

const ctx = { drawImage() {}, fillRect() {}, clearRect() {} };

/** ホストとゲストの update / draw を frames フレーム進める(3フレームごとに通信を待つ) */
async function run(envs, frames) {
  for (let n = 0; n < frames; n++) {
    for (const env of envs) {
      env.frame++;
      env.holder.clock.ms += 1000 / 60;
      env.game.update(env.frame);
      env.game.draw(ctx, env.frame);
    }
    if (n % 3 === 2) await sleep(2);
  }
}

/** 部屋を作り、ゲストが参加し、ホスト = Warrior(0)・ゲスト = Valkyrie(1) を選んだロビー */
async function lobby() {
  const { url, relay } = await startRelay();
  lobby.url = url;
  running.push(relay);
  const host = online(url);
  const guest = online(url);
  pressKey(host, 'H');
  host.holder.view.values = { code: '', name: 'けんた' };
  pressKey(host, 'RETURN');
  await until(() => host.game.current === 'lobby');
  pressKey(guest, 'J');
  guest.holder.view.values = { code: host.game.online.code, name: 'ゆうこ' };
  pressKey(guest, 'RETURN');
  await until(() => guest.game.current === 'lobby');
  // ゲストは lobby_state が届くまで選べない(届く前の Enter は無視される。負荷が高いと遅れて届く)
  await until(() => guest.game.online.state && guest.game.online.state.members.length === 2);
  pressKey(host, 'RETURN');
  pressKey(guest, 'RIGHT', 'down');
  pressKey(guest, 'RETURN');
  await until(() => host.game.online.session.canStart() && guest.game.online.state && guest.game.online.state.members.every((m) => m.slot !== null));
  return { host, guest };
}

/** ロビーで S → 両方が playing になるまで */
async function start(host, guest) {
  pressKey(host, 'S');
  assert.equal(host.game.mode, 'host');
  assert.equal(host.game.current, 'loading', 'ゲストの読み込みを待つ');
  await until(() => guest.game.current === 'loading' || guest.game.current === 'playing');
  assert.equal(guest.game.mode, 'guest');
  await until(() => host.game.current === 'playing' || host.game.current === 'help');
  if (host.game.current === 'help') host.game.resume();   // (ゲームオーバー後の Dungeon One は最初にヘルプが出る。setTimeout はスタブ)
  for (let n = 0; n < 60 && guest.game.current !== 'playing'; n++) await run([host, guest], 3);
  assert.equal(guest.game.current, 'playing');
}

describe('gauntlet.js(オンラインのゲーム同期)', { timeout: 20000 }, () => {
  it('開始 → 待ち合わせ → ゲストにホストの画面が届き、ゲストの操作でホストのプレイヤーが動く → ゲームオーバー → ロビー → 再開始', async () => {
    const { host, guest } = await lobby();
    await start(host, guest);
    const hp = host.game.team.players;
    assert.deepEqual([...hp].map((p) => p.joined), [true, true, false, false]);
    assert.equal(hp[0].controller, host.game.input.keyboard.P1);
    assert.equal(hp[1].controller.kind, 'remote');
    assert.equal(guest.game.map.entities.length, 0, 'ゲストの Map は背景だけ');

    await run([host, guest], 30);
    const gp = guest.game.guest.adapter.players;
    assert.deepEqual([...gp].map((p) => p.joined), [true, true, false, false]);
    assert.equal(gp[1].x, hp[1].x);
    assert.equal(gp[1].y, hp[1].y);
    const gold = guest.game.online.session.statics().filter(Boolean);
    assert.ok(gold.some((s) => s.x === (START_TILE.tx + 4) * TILE && s.y === START_TILE.ty * TILE), '宝が届く');
    const view = guest.game.guest.view;
    assert.ok(view.entityCount >= 1, 'モンスターが届く');
    assert.equal(view.lives, host.game.team.lives);

    // ゲストの → でホストの Valkyrie が右へ動く
    const before = hp[1].x;
    guest.input.keyDown('ArrowRight');
    await run([host, guest], 30);
    assert.ok(hp[1].x > before, `${hp[1].x} > ${before}`);
    guest.input.keyUp('ArrowRight');
    await run([host, guest], 15);
    const stopped = hp[1].x;
    await run([host, guest], 15);
    assert.equal(hp[1].x, stopped, '離すと止まる');
    assert.equal(hp[0].x === null, false);

    // ゲームオーバー → ゲストにも伝わる → 演出の後に全員ロビーへ
    host.game.lose();
    assert.equal(host.game.current, 'lost');
    for (let n = 0; n < 40 && guest.game.current !== 'lost'; n++) await run([host, guest], 3);
    assert.equal(guest.game.current, 'lost');
    assert.equal(host.game.storage['gauntlet.nlevel'], 8, '次のゲームは Dungeon One から');
    assert.equal(guest.game.storage['gauntlet.nlevel'], 9, 'ゲストの到達レベルは変えない');
    host.game.endGame();   // (Animator はスタブなので、フェードの終わりを直接呼ぶ)
    assert.equal(host.game.current, 'lobby');
    assert.equal(host.game.mode, 'local');
    await until(() => guest.game.online.state && guest.game.online.state.started === false);
    assert.equal(guest.game.current, 'lost', 'ゲストは自分のフェードが終わるまで待つ');
    guest.game.endGame();
    assert.equal(guest.game.current, 'lobby');
    assert.equal(guest.game.mode, 'local');
    assert.equal(guest.holder.view.last('lobby')[1].view.status, 'WAITING FOR HOST');

    // 同じ部屋・同じ選択で再び開始できる(Dungeon One から)
    await start(host, guest);
    assert.equal(host.game.map.nlevel, 8);
    assert.deepEqual([...host.game.team.players].map((p) => p.joined), [true, true, false, false]);
  });

  it('ゲーム中にゲストが退出すると、ホストのゲームは続き、そのスロットが空く', async () => {
    const { host, guest } = await lobby();
    await start(host, guest);
    await run([host, guest], 6);
    const lives = host.game.team.lives;
    guest.game.online.session.leave();
    await until(() => !host.game.team.players[1].joined);
    assert.equal(host.game.current, 'playing');
    assert.equal(host.game.team.lives, lives, 'チーム残機は変わらない');
    assert.equal(host.game.online.state.members.length, 1);
    assert.equal(host.game.online.state.started, true);
    await run([host], 6);
  });

  it('最終レベルのクリアもゲストに伝わる。到達レベル・ハイスコアを保存するのはホストだけ', async () => {
    const { host, guest } = await lobby();
    await start(host, guest);
    host.game.team.players[1].score = 999999;
    host.game.win();
    for (let n = 0; n < 40 && guest.game.current !== 'won'; n++) await run([host, guest], 3);
    assert.equal(guest.game.current, 'won');
    assert.equal(host.game.storage['gauntlet.nlevel'], 8);
    assert.equal(guest.game.storage['gauntlet.nlevel'], 9, 'ゲストの到達レベルは変えない');
    host.game.endGame();
    assert.equal(host.game.storage['gauntlet.score'], 999999);
    guest.game.endGame();
    assert.equal(guest.game.storage['gauntlet.score'], undefined, 'ゲストはハイスコアを保存しない');
  });

  it('ゲストのフェード中にホストが次のゲームを始めても取りこぼさない。ゲストのハイスコア欄はホストの値', async () => {
    const { host, guest } = await lobby();
    host.game.storage['gauntlet.score'] = 55555;
    await start(host, guest);
    assert.equal(guest.game.scoreboard.high.score, 55555, 'game_start のハイスコアを表示する');
    host.game.lose();
    for (let n = 0; n < 40 && guest.game.current !== 'lost'; n++) await run([host, guest], 3);
    host.game.endGame();
    await until(() => guest.game.online.state && guest.game.online.state.started === false);
    assert.equal(guest.game.current, 'lost', 'ゲストはまだフェード中');
    await start(host, guest);   // (ゲストは lost のまま game_start を受ける)
    assert.equal(guest.game.mode, 'guest');
    assert.equal(guest.game.scoreboard.high.score, 55555);
  });

  it('フェード中に部屋が閉じても、メニューを経由せずに切断の表示になる(フェードの完了処理は動かない)', async () => {
    const { host, guest } = await lobby();
    await start(host, guest);
    const animators = [];
    guest.sandbox.Animator = function(options) {   // stop で onComplete を呼ぶ(本物の animator.js と同じ)
      const a = { options, addSubject() { return a; }, play() {}, stop() { options.onComplete(); } };
      animators.push(a);
      return a;
    };
    guest.sandbox.Animator.tx = {};
    const visited = [];
    guest.game.onmenu = () => visited.push('menu');
    host.game.lose();
    for (let n = 0; n < 40 && guest.game.current !== 'lost'; n++) await run([host, guest], 3);
    assert.equal(animators.length, 1);
    host.game.online.session.close();
    await until(() => guest.game.current === 'disconnected');
    assert.deepEqual(visited, []);
    assert.equal(guest.game.fader, null);
    assert.equal(guest.game.scoreboard.high.score, 10000, 'ゲストのハイスコア欄は自分の値に戻す');
  });

  it('ゲスト: ゲーム中に部屋が閉じたら理由を表示し、ローカルに戻る。オンライン中はローカルの途中参加を受け付けない', async () => {
    const { host, guest } = await lobby();
    await start(host, guest);
    host.input.keyDown('KeyF');   // (キーボード P2 の参加)
    await run([host], 2);
    assert.equal(host.game.team.players.filter((p) => p.joined).length, 2, 'ローカルの途中参加は受け付けない');

    host.game.online.session.close();
    await until(() => guest.game.current === 'disconnected');
    assert.equal(guest.game.mode, 'local');
    assert.deepEqual(guest.holder.view.last('message'), ['message', 'The host has left']);
    assert.equal(guest.game.team.players.some((p) => p.joined), false);
  });
});

/** @returns {string[]} play した音声の id */
const played = (env) => env.audioLog.filter((e) => e[0] === 'play').map((e) => e[1]);
const activeFx = (game) => game.map.entities.filter((e) => e.fx && e.active);

describe('gauntlet.js(オンラインの効果音と演出)', { timeout: 20000 }, () => {
  it('ホストのモンスター撃破の効果音と FX がゲストにも届く(ホストがミュートでも)。FX は終わると消える', async () => {
    const { host, guest } = await lobby();
    await start(host, guest);
    await run([host, guest], 12);
    host.game.sounds.toggleMute(true);
    host.audioLog.length = 0;
    guest.audioLog.length = 0;
    const monster = host.game.map.entities.find((e) => e.monster && e.active);
    monster.hurt(1000, monster);   // (自分自身からの攻撃は種類を問わず当たる)
    assert.ok(activeFx(host.game).length >= 1);
    for (let n = 0; n < 40 && activeFx(guest.game).length === 0; n++) await run([host, guest], 3);
    const fx = activeFx(guest.game);
    assert.ok(fx.length >= 1, 'ゲストの Map に FX が足される');
    assert.ok(fx.every((e) => e.type.cueFx === 1), 'MONSTER_DEATH(番号 1)');
    assert.equal(played(guest).filter((id) => id.startsWith('monsterdeath')).length, 1, 'ゲストで1回鳴る');
    assert.deepEqual(played(host), [], 'ホストはミュート');
    await run([host, guest], 120);
    assert.equal(activeFx(guest.game).length, 0, '終わった FX は消える');
  });

  it('ゲストの BGM はホストの Cue で切り替わり、二重に鳴らない(レベル開始・ゲームオーバー)', async () => {
    const { host, guest } = await lobby();
    await start(host, guest);
    await run([host, guest], 6);
    assert.deepEqual(played(guest).filter((id) => id === 'citrinitas'), ['citrinitas'], 'Dungeon Two の曲を1回だけ');
    guest.audioLog.length = 0;
    host.game.lose();
    for (let n = 0; n < 40 && !played(guest).includes('gameover'); n++) await run([host, guest], 3);
    assert.deepEqual(played(guest), ['gameover'], 'ゲームオーバーの音は1回だけ');
    assert.ok(guest.audioLog.some((e) => e[0] === 'stop' && e[1] === 'citrinitas'), 'レベルの曲を止める');
  });

  it('ホストは出口の BGM の操作(フェード・最終レベルの停止)と勝利の音を Cue に記録する', async () => {
    const { host, guest } = await lobby();
    await start(host, guest);
    const sounds = host.game.sounds;
    const SOUND = host.sandbox.Coop.Protocol.SOUND;
    const take = () => JSON.parse(JSON.stringify(host.game.net.cues.take()));
    take();
    sounds.nlevel = 9;   // Dungeon Two → Three は曲が変わる
    sounds.onPlayerExiting(host.game.team.players[0]);
    assert.deepEqual(take(), [{ kind: 'sound', sound: SOUND.indexOf('exitlevel') }, { kind: 'music', action: 'fade' }]);
    sounds.nlevel = host.game.cfg.levels.length - 1;
    sounds.onPlayerExiting(host.game.team.players[0]);
    assert.deepEqual(take(), [{ kind: 'sound', sound: SOUND.indexOf('exitlevel') }, { kind: 'music', action: 'stop' },
      { kind: 'sound', sound: SOUND.indexOf('victory') }]);
    sounds.toggleMute(true);
    sounds.toggleMusic();
    assert.deepEqual(take(), [], 'ホストのミュートの切り替えでゲストの BGM は止めない');
  });

  it('ゲストのミュート中は鳴らさない。古い Cue・範囲外の番号は捨てる。被弾の声は重ねない', async () => {
    const { host, guest } = await lobby();
    await start(host, guest);
    await run([host, guest], 6);
    const g = guest.game;
    const SOUND = guest.sandbox.Coop.Protocol.SOUND;
    guest.audioLog.length = 0;
    g.onGuestCue({ kind: 'sound', sound: SOUND.indexOf('opendoor') }, true);
    g.onGuestCue({ kind: 'fx', fx: 1, x: 320, y: 320, delay: 0 }, true);
    g.onGuestCue({ kind: 'sound', sound: 200 }, false);
    g.onGuestCue({ kind: 'fx', fx: 9, x: 320, y: 320, delay: 0 }, false);
    assert.deepEqual(played(guest), []);
    assert.equal(activeFx(g).length, 0);
    g.onGuestCue({ kind: 'fx', fx: 1, x: 320, y: 320, delay: 0 }, false);
    assert.equal(activeFx(g).length, 1);

    const pain = SOUND.indexOf('malepain1');
    g.onGuestCue({ kind: 'sound', sound: pain }, false);
    g.onGuestCue({ kind: 'sound', sound: pain }, false);
    assert.deepEqual(played(guest), ['malepain1'], '鳴っている間は重ねない');
    g.sounds.playing.malepain1.ended = true;
    g.onGuestCue({ kind: 'sound', sound: pain }, false);
    assert.deepEqual(played(guest), ['malepain1', 'malepain1']);

    g.onGuestCue({ kind: 'music', action: 'fade' }, true);
    assert.deepEqual(guest.audioLog.pop(), ['fade', 'citrinitas'], 'BGM は古くても従う');

    g.sounds.toggleMute(true);
    guest.audioLog.length = 0;
    g.onGuestCue({ kind: 'sound', sound: SOUND.indexOf('opendoor') }, false);
    assert.deepEqual(played(guest), [], 'ゲスト自身のミュート');
  });

  it('EXTRA LIFE! がゲストにも出て、2秒後に消える', async () => {
    const { host, guest } = await lobby();
    await start(host, guest);
    const p = host.game.team.players[0];
    p.score = 10001;
    host.game.teamRules.onScoreChanged(p);
    assert.equal(host.game.scoreboard.notice.text, 'EXTRA LIFE!');
    for (let n = 0; n < 40 && guest.game.scoreboard.notice.text !== 'EXTRA LIFE!'; n++) await run([host, guest], 3);
    assert.equal(guest.game.scoreboard.notice.text, 'EXTRA LIFE!');
    await run([host, guest], 130);
    assert.equal(guest.game.scoreboard.notice.text, null);
  });

  it('ゲーム中に部屋が閉じたら、ゲストの BGM を止める', async () => {
    const { host, guest } = await lobby();
    await start(host, guest);
    await run([host, guest], 6);
    guest.audioLog.length = 0;
    host.game.online.session.close();
    await until(() => guest.game.current === 'disconnected');
    assert.ok(guest.audioLog.some((e) => e[0] === 'stop' && e[1] === 'citrinitas'));
  });
});

/** ゲーム中に部屋へ入るゲスト(ロビーで「SELECT A CHARACTER TO JOIN」が出るまで) */
async function lateGuest(host, name) {
  const late = online(lobby.url);
  pressKey(late, 'J');
  late.holder.view.values = { code: host.game.online.code, name };
  pressKey(late, 'RETURN');
  await until(() => late.game.current === 'lobby' && late.game.online.state && late.game.online.state.started);
  return late;
}

/** ロビーで slot を選ぶ(カーソルを右へ動かして Enter) */
function choose(env, slot) {
  for (let n = 0; n < slot; n++) pressKey(env, 'RIGHT', 'down');
  pressKey(env, 'RETURN');
}

/** envs を進めながら fn が真になるまで待つ */
async function runUntil(envs, fn, tries) {
  for (let n = 0; n < (tries || 100) && !fn(); n++) await run(envs, 3);
  assert.ok(fn(), 'timeout');
}

describe('gauntlet.js(ゲーム中の途中参加)', { timeout: 30000 }, () => {
  it('ゲーム中に入ったゲストが空いているキャラクターを選ぶと、近くに初期値で登場する(残機は変わらない)。全員に参加の通知', async () => {
    const { host, guest } = await lobby();
    await start(host, guest);
    await run([host, guest], 6);
    const hp = host.game.team.players;
    hp[0].score = 500;
    const lives = host.game.team.lives;
    const noticeDom = { textContent: '', show() {}, hide() {}, update() { throw new Error('innerHTML で書かない'); } };
    host.game.scoreboard.noticeDom = noticeDom;   // (vm の DOM の要素は全部同じスタブ)
    const late = await lateGuest(host, '<b>みき</b>');
    assert.equal(late.holder.view.last('lobby')[1].view.status, 'SELECT A CHARACTER TO JOIN');
    choose(late, 1);   // (ゆうこの Valkyrie)
    await runUntil([host, guest], () => late.holder.view.last('flash'));
    assert.equal(late.game.current, 'lobby', '参加中のキャラクターは選べない');
    choose(late, 1);   // (カーソルは 2 = Wizard)
    await runUntil([host, guest, late], () => late.game.current === 'playing');
    assert.equal(late.game.mode, 'guest');
    assert.equal(hp[2].joined, true);
    assert.equal(hp[2].controller.kind, 'remote');
    assert.deepEqual([hp[2].score, hp[2].keys, hp[2].potions], [0, 0, 0]);
    assert.ok(hp[2].health > hp[2].type.health - 10, '初期体力(1秒ごとに減る)');
    assert.ok(Math.abs(hp[2].x - hp[0].x) <= 4 * TILE && Math.abs(hp[2].y - hp[0].y) <= 4 * TILE, '操作可能なプレイヤーの近く');
    assert.equal(host.game.team.lives, lives);
    assert.equal(host.game.scoreboard.notice.text, '<b>みき</b> joined');
    await runUntil([host, guest, late], () => guest.game.scoreboard.notice.text === '<b>みき</b> joined');
    assert.equal(noticeDom.textContent, '<b>みき</b> joined', 'テキストとして表示する');

    // 途中参加したゲストの操作でホストのプレイヤーが動く
    const x = hp[2].x;
    late.input.keyDown('ArrowRight');
    await runUntil([host, guest, late], () => hp[2].x > x);
    late.input.keyUp('ArrowRight');
    await runUntil([host, guest, late], () => late.game.guest.adapter.players[2].joined);

    // 退出すると全員に退出の通知
    late.game.online.session.leave();
    await until(() => !hp[2].joined);
    assert.equal(host.game.scoreboard.notice.text, '<b>みき</b> left');
    await runUntil([host, guest], () => guest.game.scoreboard.notice.text === '<b>みき</b> left');
  });

  it('ゲーム開始時の一斉参加では通知しない。退出して入り直すとスコア0から始まる', async () => {
    const { host, guest } = await lobby();
    await start(host, guest);
    await run([host, guest], 6);
    assert.equal(host.game.scoreboard.notice.text, null);
    assert.equal(guest.game.scoreboard.notice.text, null);
    const hp = host.game.team.players;
    const keyboard = hp[0].controller;
    host.game.onGuestJoin(5, 0);   // (参加中のスロット: 中継・HostSession が防ぐが、念のため)
    assert.equal(hp[0].controller, keyboard, '参加中のプレイヤーを乗っ取らない');
    assert.equal(host.game.scoreboard.notice.text, null);
    hp[1].score = 1234;
    guest.game.online.session.leave();
    await until(() => !hp[1].joined);
    assert.equal(host.game.scoreboard.notice.text, 'ゆうこ left');
    const again = await lateGuest(host, 'ゆうこ');
    choose(again, 1);
    await runUntil([host, again], () => again.game.current === 'playing');
    assert.equal(hp[1].joined, true);
    assert.equal(hp[1].score, 0);
    assert.equal(host.game.scoreboard.notice.text, 'ゆうこ joined');
  });

  it('出口演出中に準備ができたら保留し、次のレベルで参加する(参加処理中のレベル移動)', async () => {
    const { host, guest } = await lobby();
    await start(host, guest);
    await run([host, guest], 6);
    const hp = host.game.team.players;
    const nlevel = host.game.map.nlevel;
    host.game.team.levelExiting = true;   // (Warrior が出口に入った: 出口演出中)
    host.game.teamRules.onPlayerExiting(hp[0]);
    assert.equal(host.game.canJoin(), false);
    const late = await lateGuest(host, 'みき');
    choose(late, 2);
    await runUntil([host, guest, late], () => host.game.pendingJoins.length === 1 || hp[2].joined);
    assert.equal(hp[2].joined, false, '出口演出中は保留');
    assert.equal(late.game.current, 'loading', 'ゲストは読み込み中のまま待つ');
    host.game.nextLevel();
    await runUntil([host, guest, late], () => host.game.current === 'playing' || host.game.current === 'help');
    if (host.game.current === 'help') host.game.resume();
    await runUntil([host, guest, late], () => late.game.current === 'playing');
    assert.equal(host.game.map.nlevel, nlevel + 1);
    assert.equal(hp[2].joined, true);
    assert.equal(late.game.guest.map.nlevel, nlevel + 1, '新しいレベルを読み込んだ');
    assert.equal(host.game.pendingJoins.length, 0);
  });

  it('保留中に退出したら参加しない。そのキャラクターを他の人が選べる', async () => {
    const { host, guest } = await lobby();
    await start(host, guest);
    await run([host, guest], 6);
    const hp = host.game.team.players;
    host.game.team.levelExiting = true;   // (Warrior が出口に入った: 出口演出中)
    host.game.teamRules.onPlayerExiting(hp[0]);
    const late = await lateGuest(host, 'みき');
    choose(late, 2);
    await runUntil([host, guest, late], () => host.game.pendingJoins.length === 1);
    late.game.online.session.leave();
    await until(() => host.game.pendingJoins.length === 0);
    host.game.team.levelExiting = false;   // (出口演出の終わり)
    await run([host, guest], 6);
    assert.equal(hp[2].joined, false);
    assert.equal(host.game.scoreboard.notice.text, null, '参加していない人の退出は通知しない');
    const next = await lateGuest(host, 'あや');
    choose(next, 2);
    await runUntil([host, guest, next], () => next.game.current === 'playing');
    assert.equal(hp[2].joined, true);
  });
});

describe('gauntlet.js(スコアボードの表示名)', { timeout: 20000 }, () => {
  it('オンラインのゲーム中は各枠に表示名を出し、ゲームを抜けたら消す。ローカルでは出さない', async () => {
    const { host, guest } = await lobby();
    assert.equal(host.game.scoreboard.vonline, false);
    await start(host, guest);
    await run([host, guest], 6);
    for (const env of [host, guest]) {
      assert.equal(env.game.scoreboard.vonline, true);
      assert.deepEqual([...env.game.scoreboard.vnames], ['けんた', 'ゆうこ', '', '']);
    }
    host.game.online.session.close();
    await until(() => guest.game.current === 'disconnected');
    assert.equal(guest.game.scoreboard.vonline, false);
    assert.deepEqual([...guest.game.scoreboard.vnames], ['', '', '', '']);

    const local = startGame({});
    games.push(local);
    local.game.draw(ctx, 1);
    assert.equal(local.game.scoreboard.vonline, false);
  });
});

describe('gauntlet.js(オンラインの ESC と重ね表示)', { timeout: 20000 }, () => {
  it('ホストの ESC で「部屋を閉じますか?」を出し、ゲームは進む。N / ESC で閉じ、Y で部屋を閉じてメニューへ', async () => {
    const { host, guest } = await lobby();
    await start(host, guest);
    assert.equal(host.game.vhostwarn, true, 'ホストのゲーム中は前面に保つ注意');
    assert.equal(guest.game.vhostwarn, false);
    pressKey(host, 'Y');
    assert.equal(host.game.current, 'playing', '確認を開く前の Y は何もしない');
    pressKey(host, 'ESC');
    await run([host, guest], 3);
    assert.equal(host.game.voverlay, 'Close the room? (Y/N)');
    assert.equal(host.game.current, 'playing');
    const frame = host.game.drawFrame;
    await run([host, guest], 3);
    assert.ok(host.game.drawFrame > frame, 'ゲームは止まらない');
    pressKey(host, 'N');
    await run([host], 1);
    assert.equal(host.game.voverlay, null);
    pressKey(host, 'ESC');
    pressKey(host, 'ESC');
    await run([host], 1);
    assert.equal(host.game.voverlay, null, 'もう一度 ESC で閉じる');
    pressKey(host, 'ESC');
    host.audioLog.length = 0;
    pressKey(host, 'Y');
    assert.equal(host.game.current, 'menu');
    const menuMusic = host.audioLog.map((e) => e.join(' '));
    assert.ok(menuMusic.lastIndexOf('play lostcorridors') > menuMusic.lastIndexOf('stop lostcorridors'), `メニューの BGM が鳴る: ${menuMusic.join(', ')}`);
    assert.equal(host.game.mode, 'local');
    assert.equal(host.game.online.session, null);
    await run([host], 1);
    assert.equal(host.game.voverlay, null);
    assert.equal(host.game.vhostwarn, false);
    await until(() => guest.game.current === 'disconnected');
    assert.deepEqual(guest.holder.view.last('message'), ['message', 'The host has left']);
  });

  it('確認を開いたままゲームが終わったら、次のゲームでは閉じている', async () => {
    const { host, guest } = await lobby();
    await start(host, guest);
    pressKey(host, 'ESC');
    pressKey(guest, 'ESC');
    host.game.endGame();   // (ゲームオーバーの演出の後と同じ)
    await until(() => guest.game.current === 'lobby');
    assert.equal(host.game.online.confirm, false);
    assert.equal(guest.game.online.confirm, false);
  });

  it('レベルの読み込み中(ホストの開始待ち)は「Connection is unstable」を出さない', async () => {
    const { host, guest } = await lobby();
    pressKey(host, 'S');
    await until(() => guest.game.current === 'loading');
    guest.holder.clock.ms += 5000;
    guest.game.update(1);
    assert.equal(guest.game.current, 'loading');
    assert.equal(guest.game.online.session.stalled(), true);
    assert.equal(guest.game.voverlay, null);
  });

  it('ゲストの ESC で「退出しますか?」。Y で部屋を出てメニューへ、ホストのゲームは続き退出の通知が出る', async () => {
    const { host, guest } = await lobby();
    await start(host, guest);
    pressKey(guest, 'ESC');
    await run([host, guest], 1);
    assert.equal(guest.game.voverlay, 'Leave the game? (Y/N)');
    assert.equal(host.game.voverlay, null, '他の人には出ない');
    pressKey(guest, 'Y');
    assert.equal(guest.game.current, 'menu');
    assert.equal(guest.game.mode, 'local');
    await until(() => !host.game.team.players[1].joined);
    assert.equal(host.game.current, 'playing');
    assert.equal(host.game.scoreboard.notice.text, 'ゆうこ left');
  });

  it('オンラインのヘルプは Enter / Space で再開しない。ESC は確認を開く。ローカルは既存どおり', async () => {
    const { host, guest } = await lobby();
    await start(host, guest);
    host.game.help('test');
    assert.equal(host.game.current, 'help');
    pressKey(host, 'RETURN');
    pressKey(host, 'SPACE');
    assert.equal(host.game.current, 'help', 'キーでは再開しない(4秒の自動再開だけ)');
    pressKey(host, 'ESC');
    assert.equal(host.game.current, 'help');
    assert.equal(host.game.online.confirm, true);
    host.game.autoresume();
    assert.equal(host.game.current, 'playing');

    const local = startGame({});
    games.push(local);
    local.game.help('test');
    pressKey(local, 'RETURN');
    assert.equal(local.game.current, 'playing');
    local.game.help('test');
    pressKey(local, 'ESC');
    assert.equal(local.game.current, 'playing');
    let asked = 0;
    local.sandbox.confirm = () => { asked++; return false; };
    pressKey(local, 'ESC');
    assert.equal(asked, 1, 'ローカルの ESC は confirm');
    assert.equal(local.game.current, 'playing');
    local.game.update(1);
    assert.equal(local.game.voverlay, null);
    assert.equal(local.game.vhostwarn, false);
  });

  it('ホストのタブが隠れたら、ゲストに「The host\'s screen is hidden」。戻ったら消える', async () => {
    const { host, guest } = await lobby();
    await start(host, guest);
    host.input.hide();
    await until(() => guest.game.online.hostHidden);
    await run([guest], 1);
    assert.equal(guest.game.voverlay, 'The host\'s screen is hidden');
    guest.holder.clock.ms += 5000;   // (スナップショットが止まっても「Connection is unstable」にしない)
    await run([guest], 1);
    assert.equal(guest.game.voverlay, 'The host\'s screen is hidden');
    host.input.show();
    await until(() => !guest.game.online.hostHidden);
    await run([guest], 1);
    assert.equal(guest.game.voverlay, null, '戻った直後は通信不安定にしない');
  });

  it('ゲストはスナップショットが2秒届かなければ「Connection is unstable」。届いたら消す', async () => {
    const { host, guest } = await lobby();
    await start(host, guest);
    await run([host, guest], 6);
    guest.holder.clock.ms += 1900;
    await run([guest], 1);
    assert.equal(guest.game.voverlay, null);
    guest.holder.clock.ms += 200;
    await run([guest], 1);
    assert.equal(guest.game.voverlay, 'Connection is unstable');
    await runUntil([host, guest], () => guest.game.voverlay === null);
  });
});

describe('gauntlet.js(?perf=1 の入力反映の遅延)', { timeout: 20000 }, () => {
  it('ゲストは、自分の入力が反映されたスナップショットを描画した時刻までを測る', async () => {
    const Perf = require('../../src/client/js/coop/perf.js');
    const { host, guest } = await lobby();
    await start(host, guest);
    const perf = new Perf({ now: () => guest.holder.clock.ms, log() {} });
    guest.game.perf = perf;
    guest.game.online.session.perf = perf;
    guest.input.keyDown('ArrowRight');
    await runUntil([host, guest], () => perf.inputs.count === 1);
    guest.input.keyUp('ArrowRight');
    await runUntil([host, guest], () => perf.inputs.count === 2);
    const delay = perf.inputs.values[0];
    assert.ok(delay > 0 && delay < 1000, `${delay}ms(補間の遅延を含む)`);
    perf.inputSent(129);   // (自分の ackSeq 2 からは未来の seq。ホストのプレイヤーの ackSeq 0 からは「追いついた」に見える)
    await run([host, guest], 15);
    assert.equal(perf.inputs.count, 2, '自分のプレイヤーの ackSeq だけを見る');
  });
});

describe('gauntlet.js(ホストが抜けたときのハイスコアと、参加画面・ロビーの BGM)', { timeout: 20000 }, () => {
  it('ホストが ESC → Y で部屋を閉じたら、その時点のスコアでハイスコアを保存する', async () => {
    const { host, guest } = await lobby();
    await start(host, guest);
    host.game.team.players[1].score = 54321;
    pressKey(host, 'ESC');
    pressKey(host, 'Y');
    assert.equal(host.game.loadHighScore(), 54321);
    assert.equal(host.game.loadHighWho(), 'valkyrie');
    await until(() => guest.game.current === 'disconnected');
    assert.notEqual(guest.game.loadHighScore(), 54321, 'ゲストは保存しない');
  });

  it('ホストの接続が切れたときも保存する', async () => {
    const { host, guest } = await lobby();
    await start(host, guest);
    host.game.team.players[0].score = 77777;
    host.game.onOnlineClosed('connection_lost');
    assert.equal(host.game.current, 'disconnected');
    assert.equal(host.game.loadHighScore(), 77777);
  });

  it('招待URLから開いたゲストも、参加画面・ロビーの最初の操作でメニューの BGM を鳴らす。ゲーム中は鳴らさない', async () => {
    const { host, guest } = await lobby();
    guest.audioLog.length = 0;
    guest.input.keyDown('KeyA');
    assert.equal(guest.game.current, 'lobby');
    assert.deepEqual(guest.audioLog.filter((e) => e[0] === 'play').map((e) => e[1]), ['lostcorridors']);
    const joining = online(lobby.url);
    pressKey(joining, 'J');
    assert.equal(joining.game.current, 'joining');
    joining.audioLog.length = 0;
    joining.input.keyDown('KeyA');
    assert.ok(joining.audioLog.some((e) => e[0] === 'play' && e[1] === 'lostcorridors'), '参加画面');
    await start(host, guest);
    guest.audioLog.length = 0;
    guest.input.keyDown('KeyA');
    assert.equal(guest.audioLog.some((e) => e[1] === 'lostcorridors'), false);
  });
});

