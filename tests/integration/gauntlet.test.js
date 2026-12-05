'use strict';
// 本物の gauntlet.js を vm で動かし、複数プレイヤーの振る舞い(PRD F1)と1人プレイの回帰を確かめる。
// DOM・音・見た目は確かめられないため、ブラウザでの手動確認(開発ガイドラインの手動回帰チェック)は別に行う。
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  TILE, START_TILE, DIR, startGame, advance, tileOf, movePlayer, treasurePixel, monsterPixel,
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
    const { game } = startGame({ search: '?players=2&noautohurt=1' });
    const [p1, p2] = game.team.players;
    movePlayer(game, p2, p1.x + 3 * TILE, p1.y);
    const nlevel = game.map.nlevel;
    p1.moveRight(true);
    advance(game, 60);
    p1.moveRight(false);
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

  it('倒れたプレイヤーは他に表示中のプレイヤーがいれば観戦になり、最後の1人が倒れるとゲームオーバー', () => {
    const { game } = startGame({ search: '?players=3' });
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
    assert.equal(p3.spectating, false, '最後の1人は倒れた姿のまま');
    assert.equal(game.current, 'lost');
  });

  it('プレイヤーの射撃は他のプレイヤーをすり抜けて食料を壊し、スコアは入らない', () => {
    const { game } = startGame({
      search: '?players=2&noautohurt=1',
      placements: [[16, 10, treasurePixel('FOOD1')]],
    });
    const [p1, p2] = game.team.players;
    movePlayer(game, p1, 10 * TILE, 10 * TILE);
    movePlayer(game, p2, 13 * TILE, 10 * TILE);   // p1 と食料の間
    const food = () => game.map.entities.filter((e) => e.treasure && e.active && e.type.health === 20);
    assert.equal(food().length, 1);
    p1.dir = DIR.RIGHT;
    p1.fire(true);
    advance(game, 30);
    assert.equal(food().length, 0, '食料が壊れる');
    assert.equal(p1.score, 0);
    assert.equal(p2.health, p2.type.health, 'p2 は撃たれない');
  });

  it('プレイヤーの射撃は金貨を壊さない', () => {
    const { game } = startGame({ search: '?noautohurt=1', placements: [[10, 14, treasurePixel('GOLD')]] });
    const [p1] = game.team.players;
    const gold = () => game.map.entities.filter((e) => e.treasure && e.active && e.type.score === 100);
    p1.dir = DIR.DOWN;
    p1.fire(true);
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

describe('gauntlet.js(1人プレイの回帰)', () => {
  it('1人目だけが参加する', () => {
    const { game } = startGame();
    assert.deepEqual(map(game.team.players, (p) => p.joined), [true, false, false, false]);
  });

  it('倒れるとゲームオーバーになり、倒れた姿は表示されたまま', () => {
    const { game } = startGame();
    const [p1] = game.team.players;
    p1.hurt(10000, p1, true);
    assert.equal(game.current, 'lost');
    assert.equal(p1.visible(), true);
  });

  it('ゲームオーバーの後にメニューへ戻ると全員が離脱する', () => {
    const { game } = startGame({ search: '?players=2' });
    for (const p of game.team.players) {
      if (p.joined) p.hurt(10000, p, true);
    }
    assert.equal(game.current, 'lost');
    game.finish();
    assert.equal(game.current, 'menu');
    assert.deepEqual(map(game.team.players, (p) => p.joined), [false, false, false, false]);
  });
});
