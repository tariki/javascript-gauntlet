'use strict';
// 本物の gauntlet.js を vm で動かし、複数プレイヤーの振る舞い(PRD F1)、ローカルの入力と途中参加(PRD F2)、
// 1人プレイの回帰を確かめる。
// DOM・音・見た目は確かめられないため、ブラウザでの手動確認(開発ガイドラインの手動回帰チェック)は別に行う。
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  TILE, START_TILE, DIR, startGame, advance, draw, tileOf, movePlayer, treasurePixel, monsterPixel, gamepad,
} = require('../helpers/gauntlet-vm.js');

/** vm の中の配列を、この realm の配列にする(deepEqual はプロトタイプの違いで一致しないため) */
const map = (players, fn) => Array.from(players, fn);

describe('gauntlet.js(4人)', () => {
  it('4人がキャラクターの重複なく参加する', () => {
    const { game } = startGame({ search: '?players=4' });
    const players = game.team.players;
    assert.equal(game.current, 'playing');
    assert.deepEqual(map(players, (p) => p.joined), [true, true, true, true]);
    assert.deepEqual(map(players, (p) => p.type.name), ['warrior', 'valkyrie', 'wizard', 'elf']);
  });

  it('レベル開始時、開始地点の近くの別々のタイルに配置される', () => {
    const { game } = startGame({ search: '?players=4' });
    const players = game.team.players;
    const tiles = map(players, tileOf);
    assert.equal(new Set(tiles).size, 4, tiles.join(' '));
    assert.equal(tiles[0], `${START_TILE.tx},${START_TILE.ty}`);
    for (const p of players) {
      assert.ok(Math.abs(p.x / TILE - START_TILE.tx) <= 1 && Math.abs(p.y / TILE - START_TILE.ty) <= 1, tileOf(p));
    }
  });

  it('プレイヤーは他のプレイヤーを通り抜けられず、ぶつかっても出口扱いにならない', () => {
    const { game, input } = startGame({ search: '?players=2&noautohurt=1' });
    const [p1, p2] = game.team.players;
    movePlayer(game, p2, p1.x + 3 * TILE, p1.y);
    const nlevel = game.map.nlevel;
    input.keyDown('ArrowRight');
    advance(game, 60);
    input.keyUp('ArrowRight');
    const c = p1.cbox;
    assert.ok(p1.x + c.x + c.w <= p2.x + c.x, `p1 ${p1.x} p2 ${p2.x}`);   // p2 の手前で止まる
    assert.ok(p2.x - p1.x < 3 * TILE, 'p1 は p2 に向かって進んだ');
    assert.equal(p1.exiting, false);
    assert.equal(game.team.levelExiting, false);
    assert.equal(game.map.nlevel, nlevel);
  });

  it('体力・スコアはプレイヤーごとに管理される', () => {
    const { game } = startGame({ search: '?players=2' });
    const [p1, p2] = game.team.players;
    p2.addscore(100);
    assert.equal(p1.score, 0);
    assert.equal(p2.score, 100);
  });

  it('2人が出口に触れても出口に入るのは最初の1人で、レベル移動は1回だけ', () => {
    const { game } = startGame({ search: '?players=4' });
    const players = game.team.players;
    const exit = { x: 20 * TILE, y: 20 * TILE, type: { speed: 180, fpf: 2 } };
    const nlevel = game.map.nlevel;
    players[2].exit(exit);
    players[3].exit(exit);
    assert.ok(players[2].exiting);
    assert.equal(players[3].exiting, false);
    assert.equal(game.team.exitingSlot, 2);
    advance(game, 200);
    assert.equal(game.map.nlevel, nlevel + 1);
    assert.equal(game.team.levelExiting, false);
    assert.equal(new Set(map(players, tileOf)).size, 4, '次のレベルでも別々のタイルに配置される');
  });

  it('残機0で倒れたプレイヤーは観戦になり、全員が観戦になるとゲームオーバー', () => {
    const { game } = startGame({ search: '?players=3&lives=0' });
    const [p1, p2, p3] = game.team.players;
    p2.hurt(10000, p2, true);
    assert.equal(p2.spectating, true);
    assert.equal(p2.cells.length, 0, '当たり判定から外れる');
    assert.equal(game.current, 'playing');
    p2.potions = 1;
    p2.nuke();
    assert.equal(p2.potions, 1, '観戦中はポーションを使えない');
    p1.hurt(10000, p1, true);
    assert.equal(p1.spectating, true);
    assert.equal(game.current, 'playing');
    p3.hurt(10000, p3, true);
    assert.equal(p3.spectating, true, '最後の1人も観戦になる(マップに表示されない)');
    assert.equal(game.current, 'lost');
  });

  it('プレイヤーの射撃は他のプレイヤーをすり抜けて食料を壊し、スコアは入らない', () => {
    const { game, input } = startGame({
      search: '?players=2&noautohurt=1',
      placements: [[16, 10, treasurePixel('FOOD1')]],
    });
    const [p1, p2] = game.team.players;
    movePlayer(game, p1, 10 * TILE, 10 * TILE);
    movePlayer(game, p2, 13 * TILE, 10 * TILE);   // p1 と食料の間
    const food = () => game.map.entities.filter((e) => e.treasure && e.active && e.type.health === 20);
    assert.equal(food().length, 1);
    p1.dir = DIR.RIGHT;
    input.keyDown('Space');
    advance(game, 30);
    assert.equal(food().length, 0, '食料が壊れる');
    assert.equal(p1.score, 0);
    assert.equal(p2.health, p2.type.health, 'p2 は撃たれない');
  });

  it('プレイヤーの射撃は金貨を壊さない', () => {
    const { game, input } = startGame({ search: '?noautohurt=1', placements: [[10, 14, treasurePixel('GOLD')]] });
    const [p1] = game.team.players;
    const gold = () => game.map.entities.filter((e) => e.treasure && e.active && e.type.score === 100);
    p1.dir = DIR.DOWN;
    input.keyDown('Space');
    advance(game, 30);
    assert.equal(gold().length, 1);
  });

  it('モンスターは最も近いプレイヤーを攻撃する', () => {
    const { game } = startGame({
      search: '?players=2&noautohurt=1',
      placements: [[20, 10, monsterPixel('GHOST')]],
    });
    const [p1, p2] = game.team.players;
    movePlayer(game, p2, 17 * TILE, 10 * TILE);
    advance(game, 120);
    assert.ok(p2.health < p2.type.health, `p2 health ${p2.health}`);
    assert.equal(p1.health, p1.type.health);
  });
});

/** 1フレーム進めて、キーを押す・離す(押下状態は次の update で読まれる) */
function press(game, input, code) {
  input.keyDown(code);
  advance(game, 1);
}
function release(game, input, code) {
  input.keyUp(code);
  advance(game, 1);
}

const isNear = (p, x, y, tiles) => Math.abs(p.x - x) <= tiles * TILE && Math.abs(p.y - y) <= tiles * TILE;

describe('gauntlet.js(ローカルの入力と途中参加)', () => {
  it('キーボードの P1 と P2 は同時に別々のプレイヤーを操作する', () => {
    const { game, input } = startGame({ search: '?noautohurt=1' });
    const [p1] = game.team.players;
    press(game, input, 'KeyF');
    release(game, input, 'KeyF');
    const p2 = game.team.players[1];
    movePlayer(game, p1, 10 * TILE, 10 * TILE);
    movePlayer(game, p2, 10 * TILE, 15 * TILE);
    input.keyDown('ArrowRight');
    input.keyDown('KeyA');
    advance(game, 20);
    assert.ok(p1.x > 10 * TILE, `p1 は右へ ${p1.x}`);
    assert.ok(p2.x < 10 * TILE, `p2 は左へ ${p2.x}`);
    assert.equal(p1.y, 10 * TILE);
    assert.equal(p2.y, 15 * TILE);
  });

  it('プレイ中にキーボード P2 の F で、次のキャラクターが初期値で開始地点の近くに途中参加する', () => {
    const { game, input } = startGame({ search: '?noautohurt=1' });
    const [p1] = game.team.players;
    p1.addscore(500);
    press(game, input, 'KeyF');
    const p2 = game.team.players[1];
    assert.equal(p2.joined, true);
    assert.equal(p2.type.name, 'valkyrie');
    assert.equal(p2.controller, game.input.keyboard.P2);
    assert.deepEqual([p2.health, p2.score, p2.keys, p2.potions], [p2.type.health, 0, 0, 0]);
    assert.ok(isNear(p2, p1.x, p1.y, 1), `${tileOf(p1)} の近く: ${tileOf(p2)}`);
    assert.notEqual(tileOf(p2), tileOf(p1));
    release(game, input, 'KeyF');
    press(game, input, 'KeyF');
    assert.equal(game.team.players[2].joined, false, '割り当て済みの P2 の F は射撃で、参加にならない');
  });

  it('途中参加したプレイヤーは、操作可能なプレイヤーの重心の近くに出現する', () => {
    const { game, input } = startGame({ search: '?noautohurt=1' });
    const [p1] = game.team.players;
    movePlayer(game, p1, 20 * TILE, 20 * TILE);
    press(game, input, 'KeyF');
    assert.ok(isNear(game.team.players[1], 20 * TILE, 20 * TILE, 1), tileOf(game.team.players[1]));
  });

  it('ゲームパッドの Start で途中参加し、スティックで移動、A で射撃、B を離すとポーションを使う', () => {
    const { game, input } = startGame({ search: '?noautohurt=1' });
    input.setGamepad(gamepad({ index: 0, pressed: [9] }));
    advance(game, 1);
    const p2 = game.team.players[1];
    assert.equal(p2.joined, true);
    assert.equal(p2.controller.kind, 'gamepad');
    movePlayer(game, p2, 15 * TILE, 15 * TILE);
    input.setGamepad(gamepad({ index: 0, axes: [0, 0.9] }));
    advance(game, 10);
    assert.ok(p2.y > 15 * TILE, `下へ ${p2.y}`);
    input.setGamepad(gamepad({ index: 0, pressed: [0] }));   // (射撃中は移動しない既存の仕様のため、移動と分けて確かめる)
    advance(game, 1);
    assert.equal(p2.firing, true);
    p2.potions = 1;
    input.setGamepad(gamepad({ index: 0, pressed: [1] }));
    advance(game, 1);
    assert.equal(p2.potions, 1, '押しただけでは使わない');
    input.setGamepad(gamepad({ index: 0 }));
    advance(game, 1);
    assert.equal(p2.potions, 0, '離したときに使う');
  });

  it('最大4人まで参加でき、5台目の参加は無視される', () => {
    const { game, input } = startGame({ search: '?noautohurt=1' });
    press(game, input, 'KeyF');
    for (let index = 0; index < 3; index++) input.setGamepad(gamepad({ index, id: 'Same Pad', pressed: [9] }));
    advance(game, 1);
    const players = game.team.players;
    assert.deepEqual(map(players, (p) => p.joined), [true, true, true, true]);
    assert.deepEqual(map(players, (p) => p.type.name), ['warrior', 'valkyrie', 'wizard', 'elf']);
    assert.equal(new Set(map(players, tileOf)).size, 4);
    assert.equal(players[3].controller.index, 1, '同じ機種でも index で区別する');
  });

  it('標準配置でないゲームパッドは使わない', () => {
    const { game, input } = startGame();
    input.setGamepad(gamepad({ index: 0, mapping: '', pressed: [9] }));
    advance(game, 1);
    assert.equal(game.team.players[1].joined, false);
  });

  it('ゲームパッドが外れたプレイヤーは入力なしとして残り、つなぎ直すと同じプレイヤーを操作する', () => {
    const { game, input } = startGame({ search: '?noautohurt=1' });
    input.setGamepad(gamepad({ index: 0, id: 'Pad A', pressed: [9] }));
    advance(game, 1);
    const p2 = game.team.players[1];
    input.setGamepad(gamepad({ index: 0, id: 'Pad A', pressed: [0] }));
    advance(game, 1);
    assert.equal(p2.firing, true);
    input.removeGamepad(0);
    advance(game, 1);
    assert.equal(p2.joined, true, '離脱しない');
    assert.equal(p2.firing, false, '入力なし');
    input.setGamepad(gamepad({ index: 2, id: 'Pad A', pressed: [0] }));   // 別の index でつなぎ直す
    advance(game, 1);
    assert.equal(p2.firing, true);
    assert.equal(game.team.players[2].joined, false);
  });

  it('ゲームパッドの B を押したまま外れても、ポーションを使わない', () => {
    const { game, input } = startGame();
    input.setGamepad(gamepad({ index: 0, pressed: [9] }));
    advance(game, 1);
    const p2 = game.team.players[1];
    p2.potions = 1;
    input.setGamepad(gamepad({ index: 0, pressed: [1] }));
    advance(game, 1);
    input.removeGamepad(0);
    advance(game, 2);
    assert.equal(p2.potions, 1);
  });

  it('同じ機種の2台のうち1台を抜いて別の index でつなぎ直しても、もう1台の割り当ては変わらない', () => {
    const { game, input } = startGame({ search: '?noautohurt=1' });
    input.setGamepad(gamepad({ index: 0, id: 'Same', pressed: [9] }));
    input.setGamepad(gamepad({ index: 1, id: 'Same', pressed: [9] }));
    advance(game, 1);
    const [, p2, p3] = game.team.players;
    input.removeGamepad(0);
    advance(game, 1);
    input.setGamepad(gamepad({ index: 2, id: 'Same', pressed: [0] }));   // 抜いた方を index 2 でつなぎ直す
    input.setGamepad(gamepad({ index: 1, id: 'Same' }));
    advance(game, 1);
    assert.equal(p2.firing, true, '抜いた方は元のプレイヤーに戻る');
    assert.equal(p3.firing, false);
    assert.equal(game.team.players[3].joined, false);
  });

  it('保留中にゲームパッドが外れたら、playing に戻っても参加しない', () => {
    const { game, input } = startGame();
    game.help('test');
    input.setGamepad(gamepad({ index: 0, pressed: [9] }));
    advance(game, 1);
    input.removeGamepad(0);
    game.resume();
    advance(game, 1);
    assert.equal(game.team.players[1].joined, false);
  });

  it('メニューでゲームパッドの Start を押すと、そのゲームパッドの Warrior で開始する', () => {
    const { game, input } = startGame({ menu: true });
    assert.equal(game.current, 'menu');
    input.setGamepad(gamepad({ index: 0, pressed: [9] }));
    advance(game, 1);
    assert.equal(game.current, 'playing');
    const [p1] = game.team.players;
    assert.equal(p1.type.name, 'warrior');
    assert.equal(p1.controller.kind, 'gamepad');
    assert.equal(game.team.players[1].joined, false);
    press(game, input, 'Space');
    assert.equal(p1.firing, false, 'キーボード P1 は割り当てられない');
  });

  it('メニューでキーボード P2 の F を押しても開始しない', () => {
    const { game, input } = startGame({ menu: true });
    press(game, input, 'KeyF');
    assert.equal(game.current, 'menu');
  });

  it('ヘルプ表示中の参加は保留され、playing に戻ってから参加する', () => {
    const { game, input } = startGame();
    game.help('test');
    press(game, input, 'KeyF');
    assert.equal(game.team.players[1].joined, false);
    game.resume();
    advance(game, 1);
    assert.equal(game.team.players[1].joined, true);
  });

  it('レベル移動中の参加は、次のレベルが始まってから開始地点の近くに参加する', () => {
    const { game, input } = startGame();
    const [p1] = game.team.players;
    p1.exit({ x: 20 * TILE, y: 20 * TILE, type: { speed: 180, fpf: 2 } });
    press(game, input, 'KeyF');
    assert.equal(game.team.players[1].joined, false);
    advance(game, 200);
    const p2 = game.team.players[1];
    assert.equal(p2.joined, true);
    assert.ok(isNear(p2, START_TILE.tx * TILE, START_TILE.ty * TILE, 1), tileOf(p2));
  });
});

describe('gauntlet.js(1人プレイの回帰)', () => {
  it('ポーションは Enter を離したときに1回だけ使う', () => {
    const { game, input } = startGame();
    const [p1] = game.team.players;
    p1.potions = 2;
    press(game, input, 'Enter');
    advance(game, 5);
    assert.equal(p1.potions, 2);
    release(game, input, 'Enter');
    advance(game, 5);
    assert.equal(p1.potions, 1);
  });

  it('Enter を押したままフォーカスを失う・ページを隠すと、ポーションは使わない', () => {
    const { game, input } = startGame();
    const [p1] = game.team.players;
    p1.potions = 2;
    for (const lose of [input.blur, input.hide]) {
      press(game, input, 'Enter');
      lose();
      advance(game, 1);
      input.keyUp('Enter');
      advance(game, 1);
    }
    assert.equal(p1.potions, 2);
  });

  it('ヘルプを Enter で閉じても(離したのと同時に playing に戻る)、ポーションを使わない', () => {
    const { game, input } = startGame();
    const [p1] = game.team.players;
    p1.potions = 1;
    press(game, input, 'Enter');
    game.help('test');
    advance(game, 1);
    input.keyUp('Enter');   // 同じ keyup で Game.Key がヘルプを閉じる(cfg.keys の help の RETURN)
    game.resume();
    advance(game, 2);
    assert.equal(p1.potions, 1);
  });

  it('プレイ中は矢印キー・Space の既定動作(スクロール)を止め、メニューでは止めない', () => {
    const { game, input } = startGame({ search: '?lives=0' });
    assert.equal(input.keyDown('ArrowDown').defaultPrevented, true);
    assert.equal(input.keyDown('Space').defaultPrevented, true);
    assert.equal(input.keyDown('KeyQ').defaultPrevented, false, 'ゲームで使わないキーは止めない');
    game.team.players[0].hurt(10000, game.team.players[0], true);
    game.finish();
    assert.equal(game.current, 'menu');
    assert.equal(input.keyDown('ArrowDown').defaultPrevented, false);
  });

  it('テンキーの Enter でもポーションを使う', () => {
    const { game, input } = startGame();
    const [p1] = game.team.players;
    p1.potions = 1;
    press(game, input, 'NumpadEnter');
    release(game, input, 'NumpadEnter');
    assert.equal(p1.potions, 0);
  });

  it('Ctrl / Cmd 付きのキーはゲームで使わず、ブラウザの操作を止めない', () => {
    const { game, input } = startGame({ search: '?noautohurt=1' });
    press(game, input, 'KeyF');
    const p2 = game.team.players[1];
    release(game, input, 'KeyF');
    assert.equal(input.keyDown('KeyF', { ctrlKey: true }).defaultPrevented, false);
    advance(game, 1);
    assert.equal(p2.firing, false);
    input.keyDown('KeyW', { metaKey: true });
    advance(game, 1);
    assert.equal(p2.moving.up, false);
  });

  it('矢印キーを離すと止まる', () => {
    const { game, input } = startGame({ search: '?noautohurt=1' });
    const [p1] = game.team.players;
    press(game, input, 'ArrowDown');
    advance(game, 5);
    release(game, input, 'ArrowDown');
    const y = p1.y;
    advance(game, 5);
    assert.ok(y > START_TILE.ty * TILE);
    assert.equal(p1.y, y);
  });

  it('モンスターを倒すと効果音と FX が出る(ローカルでは Cue を記録しない)', () => {
    const { game, audioLog } = startGame({ placements: [[START_TILE.tx, START_TILE.ty + 5, monsterPixel('GHOST')]] });
    const monster = game.map.entities.find((e) => e.monster && e.active);
    audioLog.length = 0;
    const cues = [];
    game.net = Object.assign({}, game.net, { addCue: (cue) => cues.push(cue) });   // (NullNet は凍結されているため複製して差し替える)
    monster.hurt(1000, monster);
    assert.equal(audioLog.filter((e) => e[0] === 'play' && e[1].startsWith('monsterdeath')).length, 1);
    assert.ok(game.map.entities.some((e) => e.fx && e.active));
    const p = game.team.players[0];
    p.score = 10001;
    game.teamRules.onScoreChanged(p);
    assert.equal(game.scoreboard.notice.text, 'EXTRA LIFE!');
    assert.deepEqual(cues, [], 'ローカルでは Cue を作らない(効果音・FX・EXTRA LIFE!)');
  });

  it('1人目だけが参加する', () => {
    const { game } = startGame();
    assert.deepEqual(map(game.team.players, (p) => p.joined), [true, false, false, false]);
  });

  it('残機0で倒れるとゲームオーバーになり、倒れたプレイヤーは観戦になる', () => {
    const { game } = startGame({ search: '?lives=0' });
    const [p1] = game.team.players;
    p1.hurt(10000, p1, true);
    assert.equal(game.current, 'lost');
    assert.equal(p1.spectating, true);
    assert.equal(p1.visible(), false);
  });

  it('ゲームオーバーでは保存したレベルを Dungeon One(nlevel 8)に戻す。練習用レベルではそのレベルのまま', () => {
    const { game } = startGame({ search: '?lives=0' });   // (Dungeon Two から開始)
    assert.equal(game.storage['gauntlet.nlevel'], 9);
    game.team.players[0].hurt(10000, game.team.players[0], true);
    assert.equal(game.current, 'lost');
    assert.equal(game.storage['gauntlet.nlevel'], 8);

    const training = startGame({ search: '?lives=0', nlevel: 3 });
    training.game.resume();   // (練習用レベルは最初にヘルプが出る)
    training.game.team.players[0].hurt(10000, training.game.team.players[0], true);
    assert.equal(training.game.current, 'lost');
    assert.equal(training.game.storage['gauntlet.nlevel'], 3, '練習を飛ばさない');
  });

  it('ゲームオーバーの後にメニューへ戻ると全員が離脱する', () => {
    const { game } = startGame({ search: '?players=2&lives=0' });
    for (const p of game.team.players) {
      if (p.joined) p.hurt(10000, p, true);
    }
    assert.equal(game.current, 'lost');
    game.finish();
    assert.equal(game.current, 'menu');
    assert.deepEqual(map(game.team.players, (p) => p.joined), [false, false, false, false]);
  });
});

describe('gauntlet.js(メニューの BGM)', () => {
  /** メニューの BGM の再生回数を数え、鳴っているかを切り替えられるようにする */
  function spyMenuMusic(game) {
    const menu = game.sounds.sounds.menu;
    const spy = { plays: 0 };
    menu.audio = { paused: true, ended: false };   // 起動時の再生はブラウザに拒否されて止まったまま
    menu.play = () => {
      spy.plays++;
      return menu.audio;
    };
    return spy;
  }

  it('メニューで最初にキーを押すかクリックしたとき、止まっている BGM を再生する', () => {
    for (const gesture of ['keyDown', 'mouseDown']) {
      const { game, input } = startGame({ menu: true });
      const spy = spyMenuMusic(game);
      if (gesture === 'keyDown') input.keyDown('KeyQ');
      else input.mouseDown();
      assert.equal(spy.plays, 1, gesture);
    }
  });

  it('BGM が鳴っていれば、操作しても再生し直さない', () => {
    const { game, input } = startGame({ menu: true });
    const spy = spyMenuMusic(game);
    input.keyDown('KeyQ');
    game.sounds.sounds.menu.audio.paused = false;   // 再生が始まった
    input.keyDown('KeyQ');
    input.mouseDown();
    assert.equal(spy.plays, 1);
  });

  it('ミュート中は再生しない', () => {
    const { game, input } = startGame({ menu: true });
    const spy = spyMenuMusic(game);
    game.sounds.toggleMute(true);
    input.keyDown('KeyQ');
    assert.equal(spy.plays, 0);
  });

  it('プレイ中はメニューの BGM を再生しない', () => {
    const { game, input } = startGame();
    const spy = spyMenuMusic(game);
    input.keyDown('ArrowUp');
    input.mouseDown();
    assert.equal(game.current, 'playing');
    assert.equal(spy.plays, 0);
  });
});

describe('gauntlet.js(共有カメラ)', () => {
  // 60×60 タイルのマップ(画面は既定の 24×24 タイル = 768px。画面より十分広い)
  const BIG = { tw: 60, th: 60 };

  /** プレイヤーの当たり判定が画面に完全に収まっているか */
  function onScreen(game, p) {
    const v = game.viewport;
    return p.x + p.cbox.x >= v.x && p.x + p.cbox.x + p.cbox.w <= v.x + v.w &&
           p.y + p.cbox.y >= v.y && p.y + p.cbox.y + p.cbox.h <= v.y + v.h;
  }

  it('画面は参加プレイヤーの重心を中心にする', () => {
    const { game } = startGame(Object.assign({ search: '?players=2&noautohurt=1' }, BIG));
    const [p1, p2] = game.team.players;
    movePlayer(game, p1, 20 * TILE, 20 * TILE);
    movePlayer(game, p2, 30 * TILE, 26 * TILE);
    advance(game, 1);
    assert.equal(game.viewport.x, 25 * TILE - game.viewport.w / 2);
    assert.equal(game.viewport.y, 23 * TILE - game.viewport.h / 2);
  });

  it('2人が離れようとすると、画面端で止まり、相手は画面外に出ない', () => {
    const { game, input } = startGame(Object.assign({ search: '?noautohurt=1' }, BIG));
    const [p1] = game.team.players;
    press(game, input, 'KeyF');
    release(game, input, 'KeyF');
    const p2 = game.team.players[1];
    movePlayer(game, p1, 20 * TILE, 20 * TILE);
    movePlayer(game, p2, 22 * TILE, 20 * TILE);
    input.keyDown('ArrowLeft');
    input.keyDown('KeyD');
    advance(game, 300);
    const gap = p2.x - p1.x;
    assert.ok(gap > 15 * TILE && gap < game.viewport.w, `離れられるのは画面幅まで: ${gap}`);
    assert.ok(onScreen(game, p1) && onScreen(game, p2));
    assert.ok(p1.x > TILE, 'p1 はマップの壁ではなく画面端で止まった');
    input.keyUp('KeyD');
    input.keyDown('KeyA');
    advance(game, 10);
    assert.ok(p2.x - p1.x < gap, '近づく方向へは動ける');
  });

  it('斜めに進むと、画面端に沿って滑る', () => {
    const { game, input } = startGame(Object.assign({ search: '?noautohurt=1' }, BIG));
    const [p1] = game.team.players;
    press(game, input, 'KeyF');
    release(game, input, 'KeyF');
    const p2 = game.team.players[1];
    movePlayer(game, p1, 20 * TILE, 20 * TILE);
    movePlayer(game, p2, 22 * TILE, 20 * TILE);
    input.keyDown('KeyD');
    advance(game, 300);   // p2 は右の画面端で止まる
    const x = p2.x;
    const y = p2.y;
    input.keyDown('KeyS');   // 右下
    advance(game, 20);
    assert.ok(p2.y > y, `下へ滑る ${p2.y}`);
    assert.ok(Math.abs(p2.x - x) <= p2.type.speed * 2, `右へはほとんど進まない ${p2.x - x}`);
    assert.ok(onScreen(game, p1) && onScreen(game, p2));
  });

  it('1人プレイでは、マップの端まで移動でき、画面が追う', () => {
    const { game, input } = startGame(Object.assign({ search: '?noautohurt=1' }, BIG));
    const [p1] = game.team.players;
    input.keyDown('ArrowRight');
    input.keyDown('ArrowDown');
    advance(game, 1200);
    assert.ok(p1.x >= 57 * TILE && p1.y >= 57 * TILE, `右下の壁まで: ${tileOf(p1)}`);
    assert.equal(game.viewport.x, 60 * TILE - game.viewport.w - 1, '画面はマップ端でクランプされる');
    assert.ok(onScreen(game, p1));
  });

  it('4人でレベルを始めると、全員が画面に収まる', () => {
    const { game } = startGame(Object.assign({ search: '?players=4&noautohurt=1' }, BIG));
    advance(game, 1);
    for (const p of game.team.players) assert.ok(onScreen(game, p), tileOf(p));
  });

  it('移動前からはみ出していれば、近づく移動はでき、離れる移動はできない(誰も動けなくならない)', () => {
    const { game, input } = startGame(Object.assign({ search: '?noautohurt=1' }, BIG));
    const [p1] = game.team.players;
    press(game, input, 'KeyF');
    release(game, input, 'KeyF');
    const p2 = game.team.players[1];
    movePlayer(game, p1, 10 * TILE, 20 * TILE);
    movePlayer(game, p2, 40 * TILE, 20 * TILE);   // 画面幅(24 タイル)より離れている
    advance(game, 1);
    assert.equal(onScreen(game, p1) && onScreen(game, p2), false);
    input.keyDown('KeyD');
    advance(game, 10);
    assert.equal(p2.x, 40 * TILE, '離れる方向へは動けない');
    input.keyUp('KeyD');
    input.keyDown('KeyA');
    input.keyDown('ArrowRight');
    advance(game, 10);
    assert.ok(p2.x < 40 * TILE && p1.x > 10 * TILE, '近づく方向へは2人とも動ける');
  });

  it('1人が観戦になった直後も、残りの全員が画面に収まる', () => {
    const { game } = startGame(Object.assign({ search: '?players=3&noautohurt=1&lives=0' }, BIG));
    const [p1, p2, p3] = game.team.players;
    movePlayer(game, p1, 20 * TILE, 20 * TILE);
    movePlayer(game, p2, 38 * TILE, 20 * TILE);
    movePlayer(game, p3, 29 * TILE, 30 * TILE);
    advance(game, 1);
    assert.ok([p1, p2, p3].every((p) => onScreen(game, p)), '最初は全員が画面内');
    p3.hurt(10000, p3, true);
    advance(game, 1);
    assert.equal(p3.spectating, true);
    assert.ok(onScreen(game, p1) && onScreen(game, p2));
  });

  it('ゲームオーバーのズームアウトは、最後のプレイヤーの位置を中心に広がる', () => {
    const { game } = startGame(Object.assign({ search: '?players=2&noautohurt=1&lives=0' }, BIG));
    const [p1, p2] = game.team.players;
    movePlayer(game, p1, 30 * TILE, 30 * TILE);
    advance(game, 1);
    p2.hurt(10000, p2, true);
    advance(game, 1);   // (カメラは残った p1 を中心にする)
    p1.hurt(10000, p1, true);
    assert.equal(game.current, 'lost');
    const w = game.viewport.w;
    advance(game, 64);
    assert.ok(game.viewport.w > w, `広がる ${w} → ${game.viewport.w}`);
    assert.equal(game.viewport.x + game.viewport.w / 2, p1.x);
    assert.equal(game.viewport.y + game.viewport.h / 2, p1.y);
  });

  it('観戦中のプレイヤーは画面に収めなくてよい', () => {
    const { game, input } = startGame(Object.assign({ search: '?players=2&noautohurt=1&lives=0' }, BIG));
    const [p1, p2] = game.team.players;
    p2.hurt(10000, p2, true);
    assert.equal(p2.spectating, true);
    input.keyDown('ArrowRight');
    advance(game, 600);
    assert.ok(p1.x - p2.x > game.viewport.w, `${p1.x - p2.x}`);
  });
});

describe('gauntlet.js(チーム残機・復活・出口)', () => {
  const FAKE_EXIT = { x: 20 * TILE, y: 20 * TILE, type: { speed: 180, fpf: 2 } };

  it('開始時の残機は 5 で、倒れると1消費してその場で復活し、体力は初期値、鍵・ポーション・スコアは保持', () => {
    const { game } = startGame({ search: '?noautohurt=1' });
    const [p1] = game.team.players;
    assert.equal(game.team.lives, 5);
    p1.keys = 2;
    p1.potions = 3;
    p1.addscore(500);
    const [x, y] = [p1.x, p1.y];
    p1.hurt(10000, p1, true);
    assert.equal(game.team.lives, 4);
    assert.deepEqual([p1.x, p1.y, p1.dead, p1.spectating], [x, y, false, false]);
    assert.deepEqual([p1.health, p1.keys, p1.potions, p1.score], [p1.type.health, 2, 3, 500]);
    assert.ok(p1.cells.length > 0, '当たり判定に戻る');
    assert.equal(game.current, 'playing');
  });

  it('復活後 2秒間は無敵(自動減少・毒・モンスター)で点滅し、触れたモンスターも自滅しない', () => {
    const { game } = startGame({ placements: [[11, 10, monsterPixel('GHOST')], [10, 12, treasurePixel('POISON')]] });
    const [p1] = game.team.players;
    const ghost = () => game.map.entities.filter((e) => e.monster && e.active)[0];
    p1.hurt(10000, p1, true);
    assert.equal(p1.invulnerableFrames, 120);
    const flashes = new Set();
    for (let f = 0; f < 100; f++) {
      advance(game, 1);
      flashes.add(p1.onrender(f) === false);
    }
    assert.equal(p1.health, p1.type.health, 'ゴーストと自動減少で減らない');
    assert.ok(ghost() && ghost().health === ghost().type.health, 'ゴーストは自滅しない');
    assert.deepEqual([...flashes].sort(), [false, true], '描く・描かないを繰り返す(点滅)');
    movePlayer(game, ghost(), 25 * TILE, 25 * TILE);   // ゴーストを遠ざけ、毒を拾う
    movePlayer(game, p1, 10 * TILE, 11 * TILE);
    game.onPlayerCollide(p1, game.map.entities.filter((e) => e.treasure && e.type.damage)[0]);
    assert.equal(p1.health, p1.type.health, '毒は消えるが体力は減らない');
    advance(game, 60);
    assert.equal(p1.invulnerableFrames, 0);
    assert.notEqual(p1.onrender(0), false);
    assert.ok(p1.health < p1.type.health, '無敵が切れるとダメージを受ける');
  });

  it('10,000 点ごとに残機が増え、上限は 9', () => {
    const { game } = startGame({ search: '?noautohurt=1&lives=7' });
    const [p1] = game.team.players;
    p1.addscore(9990);
    assert.equal(game.team.lives, 7);
    p1.addscore(10);
    assert.equal(game.team.lives, 8);
    p1.addscore(30000);
    assert.equal(game.team.lives, 9);
    assert.equal(p1.nextExtraLifeAt, 50000);
  });

  it('観戦者がいるときに残機が増えると、操作可能なプレイヤーの近くで自動的に復活する', () => {
    const { game } = startGame({ search: '?players=2&noautohurt=1&lives=0' });
    const [p1, p2] = game.team.players;
    movePlayer(game, p1, 15 * TILE, 15 * TILE);
    p2.hurt(10000, p2, true);
    assert.equal(p2.spectating, true);
    p1.addscore(10000);
    assert.equal(game.team.lives, 1, '残機は一度増える');
    advance(game, 1);
    assert.equal(p2.spectating, false);
    assert.equal(game.team.lives, 0, 'すぐに1消費する');
    assert.ok(Math.abs(p2.x - p1.x) <= TILE && Math.abs(p2.y - p1.y) <= TILE, `${tileOf(p1)} の近く: ${tileOf(p2)}`);
    assert.equal(p2.invulnerableFrames > 0, true);
  });

  it('途中参加では残機を消費せず、最初の閾値は 10,000', () => {
    const { game, input } = startGame({ search: '?noautohurt=1' });
    press(game, input, 'KeyF');
    const p2 = game.team.players[1];
    assert.equal(game.team.lives, 5);
    assert.deepEqual([p2.score, p2.nextExtraLifeAt], [0, 10000]);
  });

  it('出口演出の間、他のプレイヤーは動けず、ダメージを受けず、ポーションも使えない。ボーナスは出口に入った人だけ', () => {
    const { game, input } = startGame({ search: '?noautohurt=1' });
    const [p1] = game.team.players;
    press(game, input, 'KeyF');
    release(game, input, 'KeyF');
    const p2 = game.team.players[1];
    p2.potions = 1;
    p1.exit(FAKE_EXIT);
    assert.equal(p2.frozen, true);
    assert.equal(p2.active(), false, 'モンスターに追跡されない');
    const [x, y] = [p2.x, p2.y];
    input.keyDown('KeyD');
    advance(game, 30);
    input.keyUp('KeyD');
    press(game, input, 'KeyG');
    release(game, input, 'KeyG');
    p2.hurt(100, p2);
    assert.deepEqual([p2.x, p2.y, p2.potions, p2.health], [x, y, 1, p2.type.health]);
    input.keyDown('KeyS');
    advance(game, 1);
    assert.equal(p2.moving.dir, null, '待機中は向きも変わらない');
    input.keyUp('KeyS');
    assert.ok(p1.score > 0);
    assert.equal(p2.score, 0, 'ボーナスは出口に入った人だけ');
  });

  it('同じフレームに2人が倒れると、残機1なら先に倒れた方が復活し、もう1人は観戦になる', () => {
    const { game } = startGame({ search: '?players=2&noautohurt=1&lives=1' });
    const [p1, p2] = game.team.players;
    p2.hurt(10000, p2, true);
    p1.hurt(10000, p1, true);
    assert.deepEqual([p2.spectating, p1.spectating, game.team.lives, game.current], [false, true, 0, 'playing']);
  });

  it('自動復活した観戦者は当たり判定に戻る', () => {
    const { game } = startGame({ search: '?players=2&noautohurt=1&lives=0' });
    const [p1, p2] = game.team.players;
    p2.hurt(10000, p2, true);
    assert.equal(p2.cells.length, 0);
    p1.addscore(10000);
    advance(game, 1);
    const c = p2.cbox;
    assert.equal(game.map.occupied(p2.x + c.x, p2.y + c.y, c.w, c.h), p2, '他の物がぶつかる');
  });

  it('出口演出中に残機が増えても、観戦者は次のレベルが始まってから開始地点の近くで復活する', () => {
    const { game } = startGame({ search: '?players=3&noautohurt=1&lives=0' });
    const [p1, p2, p3] = game.team.players;
    p3.hurt(10000, p3, true);
    p1.exit(FAKE_EXIT);
    p2.addscore(10000);
    advance(game, 10);
    assert.equal(p3.spectating, true, 'レベル移動中は復活しない');
    advance(game, 200);
    assert.equal(p3.spectating, false);
    assert.ok(Math.abs(p3.x / TILE - START_TILE.tx) <= 2 && Math.abs(p3.y / TILE - START_TILE.ty) <= 2, tileOf(p3));
  });

  it('観戦者がいるときの途中参加は、空いているスロットに、操作可能なプレイヤーの近くで参加する', () => {
    const { game, input } = startGame({ search: '?players=2&noautohurt=1&lives=0' });
    const [p1, p2] = game.team.players;
    movePlayer(game, p2, 20 * TILE, 20 * TILE);
    p2.hurt(10000, p2, true);
    press(game, input, 'KeyF');
    const p3 = game.team.players[2];
    assert.equal(p3.joined, true, '観戦者のスロット(Valkyrie)は空かない');
    assert.ok(Math.abs(p3.x - p1.x) <= TILE && Math.abs(p3.y - p1.y) <= TILE, `観戦者ではなく p1 の近く: ${tileOf(p3)}`);
  });

  it('最終レベルをクリアすると、全員が待機になり、以後は倒れず・残機も増えない(最後のボーナスでも)', () => {
    const { game } = startGame({ search: '?players=2&noautohurt=1&lives=9', nlevel: 0 });
    game.load(game.cfg.levels.length - 1);
    if (game.current === 'help') game.resume();
    const [p1, p2] = game.team.players;
    assert.equal(game.map.last, true);
    game.team.lives = 5;
    p1.score = 10000 - game.map.level.score;   // 最後のボーナスでちょうど 10,000 点
    p1.exit(FAKE_EXIT);
    assert.equal(game.current, 'won');
    assert.equal(p1.score, 10000);
    assert.equal(game.team.lives, 5, 'クリア後は増えない');
    assert.equal(p2.frozen, true);
    p2.hurt(10000, p2, true);
    assert.equal(p2.health, p2.type.health);
  });

  it('次のレベルでは全員の鍵がリセットされ、待機が解け、観戦者は観戦のまま', () => {
    const { game } = startGame({ search: '?players=3&noautohurt=1&lives=0' });
    const [p1, p2, p3] = game.team.players;
    p3.hurt(10000, p3, true);
    for (const p of [p1, p2, p3]) p.keys = 2;
    const nlevel = game.map.nlevel;
    p1.exit(FAKE_EXIT);
    advance(game, 200);
    assert.equal(game.map.nlevel, nlevel + 1);
    assert.deepEqual(map([p1, p2, p3], (p) => p.keys), [0, 0, 0]);
    assert.deepEqual(map([p1, p2, p3], (p) => p.frozen), [false, false, false]);
    assert.equal(p3.spectating, true);
    assert.equal(p3.visible(), false);
  });
});

describe('gauntlet.js(スコアボード)', () => {
  const slots = (game) => Array.from(game.scoreboard.slots);

  it('ゲーム中、参加中の枠は値を表示し、空いている枠は PRESS START。メニューに戻ると元の表示に戻る', () => {
    const { game } = startGame({ search: '?lives=0' });
    draw(game);
    assert.deepEqual(slots(game), ['playing', 'join', 'join', 'join']);
    game.team.players[0].hurt(10000, game.team.players[0], true);
    game.finish();
    assert.deepEqual(slots(game), ['none', 'none', 'none', 'none']);
  });

  it('開始した時点で(最初のレベルの読み込み中・描画の前でも)枠が切り替わり、2回目のゲームでも同じ', () => {
    const { game } = startGame({ search: '?lives=0' });
    assert.deepEqual(slots(game), ['playing', 'join', 'join', 'join'], 'draw の前');
    game.team.players[0].hurt(10000, game.team.players[0], true);
    game.finish();
    assert.deepEqual(slots(game), ['none', 'none', 'none', 'none']);
    game.cfg.keys[0].action.call(game);   // もう一度メニューで 1 キー
    assert.deepEqual(slots(game), ['playing', 'join', 'join', 'join']);
  });

  it('途中参加で値の表示に、観戦で SPECTATING に、復活で値の表示に戻る', () => {
    const { game, input } = startGame({ search: '?noautohurt=1&lives=0' });
    press(game, input, 'KeyF');
    draw(game);
    assert.deepEqual(slots(game), ['playing', 'playing', 'join', 'join']);
    const [p1, p2] = game.team.players;
    p2.hurt(10000, p2, true);
    draw(game);
    assert.equal(slots(game)[1], 'spectating');
    assert.equal(p2.vweak, false, '観戦中は体力0でも点滅しない');
    p1.addscore(10000);
    advance(game, 1);
    draw(game);
    assert.equal(slots(game)[1], 'playing');
  });

  it('チーム残機の表示が残機の数に追従する', () => {
    const { game } = startGame({ search: '?noautohurt=1' });
    draw(game);
    assert.equal(game.scoreboard.vlives, 5);
    const [p1] = game.team.players;
    p1.hurt(10000, p1, true);
    draw(game);
    assert.equal(game.scoreboard.vlives, 4);
  });

  it('残機が増えると「EXTRA LIFE!」を2秒間表示する(上限で増えないときは表示しない)', () => {
    const { game } = startGame({ search: '?noautohurt=1&lives=8' });
    const [p1] = game.team.players;
    p1.addscore(10000);
    assert.equal(game.scoreboard.vnotice, 'EXTRA LIFE!');
    advance(game, 119);
    assert.equal(game.scoreboard.vnotice, 'EXTRA LIFE!');
    advance(game, 1);
    assert.equal(game.scoreboard.vnotice, null);
    p1.addscore(10000);
    assert.equal(game.team.lives, 9);
    assert.equal(game.scoreboard.vnotice, null, '上限のときは増えないので表示しない');
  });

  it('ゲームが終わると通知を消す', () => {
    const { game } = startGame({ search: '?noautohurt=1&lives=0' });
    const [p1] = game.team.players;
    p1.addscore(10000);
    p1.hurt(10000, p1, true);   // 増えた残機で復活する
    p1.invulnerableFrames = 0;
    p1.hurt(10000, p1, true);
    assert.equal(game.current, 'lost');
    assert.equal(game.scoreboard.vnotice, 'EXTRA LIFE!');
    game.finish();
    assert.equal(game.scoreboard.vnotice, null);
  });

  it('ハイスコアはどのプレイヤーでも更新でき、1人が離脱しても点滅は止まらない(全員の離脱で止まる)', () => {
    const { game } = startGame({ search: '?players=2&noautohurt=1&lives=0' });
    const [p1, p2] = game.team.players;
    p2.addscore(game.scoreboard.high.score + 100);
    for (let n = 0; n < 100; n++) draw(game);   // (表示のスコアは少しずつ増える)
    assert.equal(game.scoreboard.high.who, 'valkyrie');
    assert.equal(game.scoreboard.high.active, true);
    game.saveHighScore();
    assert.deepEqual([game.storage['gauntlet.score'], game.storage['gauntlet.who']], [p2.score, 'valkyrie'], 'ブラウザに1件保存する');
    p2.leave();
    assert.equal(game.scoreboard.high.active, true, '他の人が遊んでいる間は点滅を続ける');
    p1.leave();
    assert.equal(game.scoreboard.high.active, false);
  });
});

describe('gauntlet.js(次のレベルの画像の先読み)', () => {
  it('レベル開始時に次のレベルの画像を読み込み、読み込み中に次のレベルへ進んだら完了を待つ', () => {
    const env = startGame({ menu: true });
    const { game, sandbox } = env;
    const levels = game.cfg.levels;
    const nlevel = game.loadLevel();
    const next = levels[nlevel + 1];
    const created = [];
    const realCreate = sandbox.Game.createImage;
    sandbox.Game.createImage = (url, options) => { const image = { url, options, width: 30, height: 30 }; created.push(image); return image; };
    delete next.source;
    game.cfg.keys[0].action.call(game);   // (1 キー: 開始)
    assert.equal(game.current, 'playing');
    assert.equal(created.length, 1, '次のレベルを1回だけ読み込む');
    assert.ok(created[0].url.startsWith(next.url));
    assert.equal(next.source, undefined, '読み込みが終わるまで source にしない');
    game.nextLevel();
    assert.equal(game.current, 'loading', '先読みの完了を待つ');
    assert.equal(created.length, 1, '同じ画像をもう一度読まない');
    created[0].options.onload();
    assert.equal(next.source, created[0]);
    assert.equal(game.current, 'playing');
    assert.equal(game.map.nlevel, nlevel + 1);
    sandbox.Game.createImage = realCreate;
  });

  it('先読みに失敗しても、次のレベルの読み込みでもう一度読む', () => {
    const { game, sandbox } = startGame({ menu: true });
    const next = game.cfg.levels[game.loadLevel() + 1];
    const created = [];
    const timers = [];
    sandbox.Game.createImage = (url, options) => { const image = { url, options, width: 30, height: 30 }; created.push(image); return image; };
    sandbox.setTimeout = (fn) => timers.push(fn);
    delete next.source;
    game.cfg.keys[0].action.call(game);
    created[0].onerror();   // (先読みの失敗)
    assert.equal(next.waiting, null);
    game.nextLevel();
    assert.equal(created.length, 2, 'もう一度読む');
    created[1].onerror();   // (本読み込みも失敗: 1秒後にやり直す)
    timers.shift()();
    assert.equal(created.length, 3);
    created[2].options.onload();
    assert.equal(game.current, 'playing');
    assert.equal(game.map.nlevel, game.loadLevel());
  });

  it('最後のレベルでは先読みしない', () => {
    const { game, sandbox } = startGame({ nlevel: 17, menu: true });
    let calls = 0;
    sandbox.Game.createImage = () => { calls++; return {}; };
    game.cfg.keys[0].action.call(game);
    assert.equal(game.map.nlevel, game.cfg.levels.length - 1);
    assert.equal(calls, 0);
  });
});

describe('Game.Runner の onstats(?perf=1 の計測の置き場所)', () => {
  it('rAF ごとの update 回数を数え、updateStats の後に game.onstats(update時間, draw時間, update回数) を呼ぶ', () => {
    const { sandbox } = startGame({ menu: true });
    const Runner = sandbox.Game.Runner.prototype;
    const calls = [];
    const runner = { cfg: { stats: false }, dstep: 1 / 60, frame: 0, game: { update() {}, onstats: (...args) => calls.push(args) } };
    const rest = Runner.update.call(runner, 2.5 / 60);
    assert.equal(runner.updates, 2);
    assert.ok(Math.abs(rest - 0.5 / 60) < 1e-9);
    Runner.updateStats.call(runner, 3, 4);
    assert.deepEqual(calls, [[3, 4, 2]]);
    Runner.update.call(runner, 0.1 / 60);
    Runner.updateStats.call(runner, 0, 1);
    assert.deepEqual(calls[1], [0, 1, 0], 'update のない rAF も数える');
    delete runner.game.onstats;
    Runner.updateStats.call(runner, 0, 1);   // (onstats のないゲームでは何もしない)
  });

  it('?perf=1 のときだけ集計する', () => {
    const plain = startGame({});
    assert.equal(plain.game.perf, null);
    plain.game.onstats(1, 1, 1);   // (例外にならない)
    const { game } = startGame({ search: '?perf=1' });
    assert.ok(game.perf);
    game.onstats(2, 1, 1);
    game.onstats(4, 1, 2);
    assert.equal(game.perf.frames.count, 2);
    assert.equal(game.perf.updates, 3);
  });
});

