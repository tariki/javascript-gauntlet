'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const Collision = require('../../../src/client/js/coop/collision.js');
const { createPlayer } = require('../../helpers/factories.js');

const playerWeapon = (owner) => ({ weapon: true, type: { player: true }, owner, x: 0, y: 0 });
const monsterWeapon = (owner) => ({ weapon: true, type: { monster: true }, owner, x: 0, y: 0 });
const monster = () => ({ monster: true, type: {}, x: 0, y: 0 });

describe('Coop.Collision', () => {
  describe('overlap', () => {
    it('辺が接しているだけ(1px も重ならない)なら重ならない', () => {
      assert.equal(Collision.overlap(0, 0, 10, 10, 10, 0, 10, 10), false);
      assert.equal(Collision.overlap(0, 0, 10, 10, 9, 9, 10, 10), true);
    });
  });

  describe('overlapCbox', () => {
    it('cbox の位置で比較する', () => {
      const a = createPlayer({ x: 0, y: 0 });                // cbox は x 8〜23
      assert.equal(Collision.overlapCbox(a, createPlayer({ x: 15, y: 0 })), true);   // x 23〜38
      assert.equal(Collision.overlapCbox(a, createPlayer({ x: 16, y: 0 })), false);  // x 24〜39
    });
  });

  describe('skipPlayer', () => {
    it('プレイヤーの武器は撃った本人以外のプレイヤーもすり抜ける', () => {
      const shooter = createPlayer({ slot: 0 });
      const other = createPlayer({ slot: 1, x: 200 });
      assert.equal(Collision.skipPlayer(playerWeapon(shooter), shooter, shooter), true);
      assert.equal(Collision.skipPlayer(playerWeapon(shooter), shooter, other), true);
    });

    it('モンスターの武器とモンスターは操作可能なプレイヤーに当たる', () => {
      const p = createPlayer({ x: 200 });
      const m = monster();
      assert.equal(Collision.skipPlayer(monsterWeapon(m), m, p), false);
      assert.equal(Collision.skipPlayer(m, m, p), false);
    });

    it('未参加・観戦中・出口中・マップ外のプレイヤーは判定対象外', () => {
      const m = monster();
      assert.equal(Collision.skipPlayer(m, m, createPlayer({ joined: false })), true);
      assert.equal(Collision.skipPlayer(m, m, createPlayer({ dead: true, spectating: true })), true);
      assert.equal(Collision.skipPlayer(m, m, createPlayer({ exiting: { count: 1 } })), true);
      assert.equal(Collision.skipPlayer(m, m, createPlayer({ x: null, y: null })), true);
    });

    it('倒れているが観戦中でないプレイヤー(1人プレイの最後)とは衝突する', () => {
      const m = monster();
      assert.equal(Collision.skipPlayer(m, m, createPlayer({ dead: true })), false);
    });

    it('プレイヤー同士は、離れていれば衝突する', () => {
      const mover = createPlayer({ slot: 0, x: 0, y: 0 });
      const other = createPlayer({ slot: 1, x: 16, y: 0 });
      assert.equal(Collision.skipPlayer(mover, mover, other), false);
    });

    it('プレイヤー同士は、すでに重なっていれば衝突しない(離れられる)', () => {
      const mover = createPlayer({ slot: 0, x: 0, y: 0 });
      const other = createPlayer({ slot: 1, x: 4, y: 4 });
      assert.equal(Collision.skipPlayer(mover, mover, other), true);
    });

    it('配置前(マップ外)のプレイヤーが空きマスを探すときは、他のプレイヤーと衝突する', () => {
      const placing = createPlayer({ slot: 1, x: null, y: null });
      const placed = createPlayer({ slot: 0, x: 0, y: 0 });   // cbox が (8, 8) を含む
      assert.equal(Collision.skipPlayer(undefined, placing, placed), false);
    });

    it('mover を省略すると ignore を mover として扱う', () => {
      const mover = createPlayer({ slot: 0, x: 0, y: 0 });
      const overlapping = createPlayer({ slot: 1, x: 4, y: 4 });
      const apart = createPlayer({ slot: 2, x: 100, y: 0 });
      assert.equal(Collision.skipPlayer(undefined, mover, mover), true);
      assert.equal(Collision.skipPlayer(undefined, mover, overlapping), true);
      assert.equal(Collision.skipPlayer(undefined, mover, apart), false);
    });

    it('mover も ignore もなければ、参加中のプレイヤーは判定対象', () => {
      assert.equal(Collision.skipPlayer(undefined, undefined, createPlayer()), false);
    });
  });

  describe('destroysTreasure', () => {
    const food = { treasure: true, type: { shootable: true } };
    const gold = { treasure: true, type: {} };

    it('プレイヤーの武器は壊せる宝(食料・毒・ポーション)を壊す', () => {
      assert.equal(Collision.destroysTreasure(playerWeapon(createPlayer()), food), true);
    });

    it('プレイヤーの武器でも鍵・金貨は壊さない', () => {
      assert.equal(Collision.destroysTreasure(playerWeapon(createPlayer()), gold), false);
    });

    it('モンスターの武器は宝を壊さない', () => {
      assert.equal(Collision.destroysTreasure(monsterWeapon(monster()), food), false);
    });

    it('宝以外には当てはまらない', () => {
      assert.equal(Collision.destroysTreasure(playerWeapon(createPlayer()), monster()), false);
    });
  });
});
