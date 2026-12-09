'use strict';

/**
 * 本物の src/client/js/gauntlet.js を Node.js の vm で動かすための補助。
 * DOM・Canvas・Audio はスタブにし、レベルは合成したピクセル(buildLevel)から作る。
 * gauntlet.js は DOM に強く依存しユニットテストを書かない方針のため、統合テスト
 * (tests/integration/gauntlet.test.js)で複数プレイヤーの振る舞いを確かめるのに使う。
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const JS_DIR = path.resolve(__dirname, '../../src/client/js');

// index.html と同じ順序(vendor.js のうち、ゲームの進行に必要な state-machine.js だけを使う)
const SCRIPTS = [
  'game/base.js', 'game/game.js', 'game/pubsub.js', 'game/key.js', 'game/math.js',
  'game/vendor/state-machine.js',
  'coop/config.js', 'coop/protocol.js', 'coop/lobby.js', 'coop/team-rules.js', 'coop/targeting.js', 'coop/collision.js', 'coop/camera.js', 'coop/spawn.js',
  'coop/input-state.js', 'coop/join.js', 'coop/input-manager.js', 'coop/scoreboard-state.js', 'coop/overlay.js', 'coop/perf.js',
  'coop/net.js', 'coop/cue-buffer.js', 'coop/snapshot-builder.js', 'coop/interpolator.js', 'coop/player-view-adapter.js',
  'gauntlet.js',
];

const TILE = 32;
const LEVEL_TW = 30;
const LEVEL_TH = 30;
const START_TILE = { tx: 10, ty: 10 };

// レベル画像のピクセル値(gauntlet.js の PIXEL)と宝の番号(TREASURES の添字)
const PIXEL = { WALL: 0x404000, START: 0x00F000, TREASURE: 0x008000, MONSTER: 0x400000, FLOOR: 0xFFFFFF };
const TREASURE_INDEX = { POISON: 1, FOOD1: 2, KEY: 5, POTION: 6, GOLD: 7 };
const MONSTER_INDEX = { GHOST: 0 };

// レベル番号 9 は Dungeon Two(ヘルプ表示がなく、開始後すぐ playing になる)
const DEFAULT_NLEVEL = 9;

/**
 * どのプロパティを読んでも、呼んでも自分自身を返すスタブ($('id').down(...).update(...) などの連鎖用)。
 * @returns {Function}
 */
function createDomStub() {
  const proxy = new Proxy(function() {}, {
    get(target, prop) {
      if (prop === 'select') return () => [proxy, proxy, proxy, proxy];
      if (prop === 'state') return 0;                       // Animator.state(描画の透明度に使う)
      if (prop === Symbol.toPrimitive) return () => '';
      return proxy;
    },
    apply() { return proxy; },
    construct() { return proxy; },
  });
  return proxy;
}

/** addEventListener / dispatch だけを持つイベントの送り先(document / window の代わり) */
function createEventTarget() {
  const listeners = {};
  return {
    addEventListener(type, listener) { (listeners[type] = listeners[type] || []).push(listener); },
    dispatch(type, event) {
      const ev = Object.assign({ defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } }, event);
      for (const listener of listeners[type] || []) listener(ev);
      return ev;
    },
  };
}

/**
 * 標準配置のゲームパッド(navigator.getGamepads() の要素の代わり)。
 * @param {{ index?: number, id?: string, pressed?: number[], axes?: number[], mapping?: string }} [options]
 */
function gamepad(options) {
  const opts = options || {};
  const buttons = [];
  for (let n = 0; n < 17; n++) buttons.push({ pressed: (opts.pressed || []).includes(n), value: 0 });
  return {
    id: opts.id || 'Test Pad', index: opts.index || 0, mapping: opts.mapping === undefined ? 'standard' : opts.mapping,
    axes: opts.axes || [0, 0, 0, 0], buttons,
  };
}

/**
 * 外周が壁で、START_TILE に開始地点があるレベル(既定 30×30)を、RGBA のピクセル列で作る。
 * @param {Array<[number, number, number]>} placements - [tx, ty, ピクセル値]
 * @param {number} tw - 幅(タイル)
 * @param {number} th - 高さ(タイル)
 * @returns {number[]}
 */
function buildLevel(placements, tw, th) {
  const grid = [];
  for (let ty = 0; ty < th; ty++) {
    for (let tx = 0; tx < tw; tx++) {
      const border = tx === 0 || ty === 0 || tx === tw - 1 || ty === th - 1;
      grid.push(border ? PIXEL.WALL : PIXEL.FLOOR);
    }
  }
  grid[START_TILE.tx + START_TILE.ty * tw] = PIXEL.START;
  for (const placement of placements) {
    grid[placement[0] + placement[1] * tw] = placement[2];
  }
  const data = [];
  for (const pixel of grid) data.push((pixel >> 16) & 0xFF, (pixel >> 8) & 0xFF, pixel & 0xFF, 255);
  return data;
}

/** @returns {number} 宝のピクセル値 */
function treasurePixel(name) { return PIXEL.TREASURE | (TREASURE_INDEX[name] << 4); }

/** @returns {number} モンスターのピクセル値 */
function monsterPixel(name) { return PIXEL.MONSTER | (MONSTER_INDEX[name] << 4); }

/**
 * gauntlet.js を読み込み、メニューで 1 キー(Warrior)を押してゲームを開始する。
 *
 * @param {{ search?: string, placements?: Array<[number, number, number]>, nlevel?: number, menu?: boolean,
 *           tw?: number, th?: number, coop?: object }} [options]
 *   search: URL のクエリ(例: '?players=4')、placements: レベルに置く物、nlevel: 開始するレベル番号、
 *   menu: 真ならメニューのまま返す(1 キーを押さない)、tw / th: レベルの大きさ(タイル。既定 30×30)、
 *   coop: Coop に足す・差し替えるもの(偽の LobbyView / HostSession / GuestSession / RELAY_URL など)
 * @returns {{ game: object, sandbox: object, input: object, audioLog: Array<[string, string]> }}
 *   audioLog: 音声の操作の記録([操作, 音声の id]。操作は play / stop / fade)
 *   input: 偽のキーボード・マウス・ゲームパッドの操作(keyDown / keyUp / mouseDown / blur / hide / show / setGamepad / removeGamepad)
 */
function startGame(options) {
  const opts = options || {};
  const stub = createDomStub();
  const levelTW = opts.tw || LEVEL_TW;
  const levelTH = opts.th || LEVEL_TH;
  const pixels = buildLevel(opts.placements || [], levelTW, levelTH);
  const documentTarget = createEventTarget();
  const windowTarget = createEventTarget();
  const pads = [null, null, null, null];
  const audioLog = [];   // 音声の操作 [操作, id](play / stop / fade)
  const sandbox = {
    console,
    setTimeout() {},   // ヘルプの自動再開(テストでは明示的に resume する)
    navigator: { userAgent: 'node', getGamepads: () => pads.slice() },
    document: {
      hidden: false,
      addEventListener: documentTarget.addEventListener,
      createElement() { return stub; },
    },
    location: { search: opts.search || '', href: 'http://localhost:8000/index.html' + (opts.search || '') },
    URL,
    URLSearchParams,
    performance,
    $: () => stub,
    Animator: function() { return stub; },
    CSSStyleSubject: function() { return stub; },
    AudioFX: { mute: true },
  };
  sandbox.Animator.tx = {};
  sandbox.window = sandbox;
  sandbox.addEventListener = windowTarget.addEventListener;
  vm.createContext(sandbox);
  for (const file of SCRIPTS) {
    if (file === 'gauntlet.js') Object.assign(sandbox.Coop, opts.coop);   // ブラウザ専用の Coop.*(LobbyView・セッション)の差し替え
    vm.runInContext(fs.readFileSync(path.join(JS_DIR, file), 'utf8'), sandbox, { filename: file });
  }

  const Game = sandbox.Game;
  const fakeContext = { fillRect() {}, clearRect() {}, drawImage() {} };
  Game.createCanvas = () => ({ width: 0, height: 0, getContext: () => fakeContext });
  // Game.parseImage はキャンバスに描いた画像からピクセルを読む。合成したピクセルを返す
  Game.renderToCanvas = () => ({ getContext: () => ({ getImageData: () => ({ data: pixels }) }) });
  Game.storage = () => ({});
  Game.Key.map = () => {};
  Game.loadResources = (images, sounds, callback) => {
    const loaded = {};
    for (const sound of sounds) {
      const id = sound.id;
      loaded[id] = {
        play() { audioLog.push(['play', id]); return { ended: false }; },   // (戻り値は再生中の音。ended を書き換えて「鳴り終わった」にできる)
        stop() { audioLog.push(['stop', id]); },
        fade() { audioLog.push(['fade', id]); },
        audio: { ended: true, paused: true },
      };
    }
    callback({ images: { backgrounds: {}, entities: {} }, sounds: loaded });
  };

  const game = sandbox.Gauntlet();
  game.run({ start() {}, setSize() {}, canvas: { fade() {} } });
  for (const level of game.cfg.levels) level.source = { width: levelTW, height: levelTH };
  game.storage['gauntlet.nlevel'] = opts.nlevel === undefined ? DEFAULT_NLEVEL : opts.nlevel;
  if (!opts.menu) game.cfg.keys[0].action.call(game);   // メニューで 1 キー(Warrior で開始)

  const input = {
    /** @returns {object} 送ったイベント(defaultPrevented を確かめられる) */
    keyDown: (code, modifiers) => documentTarget.dispatch('keydown', Object.assign({ code }, modifiers)),
    keyUp: (code, modifiers) => documentTarget.dispatch('keyup', Object.assign({ code }, modifiers)),
    mouseDown: () => documentTarget.dispatch('mousedown', {}),
    blur: () => windowTarget.dispatch('blur', {}),
    hide: () => {
      sandbox.document.hidden = true;
      documentTarget.dispatch('visibilitychange', {});
    },
    show: () => {
      sandbox.document.hidden = false;
      documentTarget.dispatch('visibilitychange', {});
    },
    setGamepad: (pad) => { pads[pad.index] = pad; },
    removeGamepad: (index) => { pads[index] = null; },
  };
  return { game, sandbox, input, audioLog };
}

/**
 * 指定したフレーム数だけ game.update を呼ぶ。
 * @param {object} game
 * @param {number} frames
 * @param {{ frame: number }} [clock] - フレーム番号を続きから数えるときに渡す
 */
function advance(game, frames, clock) {
  const counter = clock || { frame: 0 };
  for (let n = 0; n < frames; n++) game.update(++counter.frame);
}

/**
 * game.draw を1回呼ぶ(描画先はスタブ。スコアボードの表示の更新を確かめる用)。
 * @param {object} game
 */
function draw(game) {
  game.draw(createDomStub(), 0);
}

/** @returns {string} エンティティがいるタイル('tx,ty') */
function tileOf(entity) {
  return `${Math.floor(entity.x / TILE)},${Math.floor(entity.y / TILE)}`;
}

/**
 * プレイヤーを当たり判定ごと (x, y) に移す(テストの配置用)。
 * @param {object} game
 * @param {object} player
 * @param {number} x
 * @param {number} y
 */
function movePlayer(game, player, x, y) {
  game.map.unoccupy(player);
  game.map.occupy(x, y, player);
}

/**
 * cfg.keys のうち、今の状態でそのキーに対応するものを実行する(Game.Key.map はスタブのため)。
 * @param {{ game: object, sandbox: object }} env - startGame の戻り値
 * @param {string} name - Game.Key の名前(例: 'RETURN')
 * @param {'up'|'down'} [mode] - 既定 'up'
 * @returns {boolean} 対応するものがあった
 */
function pressKey(env, name, mode) {
  const game = env.game;
  const code = env.sandbox.Game.Key[name];
  const entry = game.cfg.keys.find((k) => (k.mode || 'up') === (mode || 'up') &&
    (k.key === code || (k.keys && k.keys.includes(code))) &&
    (!k.state || k.state === game.current || (Array.isArray(k.state) && k.state.includes(game.current))));
  if (!entry) return false;
  entry.action.call(game, code, false);
  return true;
}

module.exports = {
  TILE, START_TILE, DIR: { RIGHT: 2, DOWN: 4 },
  startGame, advance, draw, pressKey, tileOf, movePlayer, treasurePixel, monsterPixel, gamepad,
};
