'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const Camera = require('../../../src/client/js/coop/camera.js');
const { createPlayers } = require('../../helpers/factories.js');

const TILE = 32;
const VIEW = 24 * TILE;          // 既定のビューポート(768)
const MAP = 60 * TILE;           // 60×60 タイルのマップ(1920)
const fits = (players, idx, nx, ny) => Camera.fitsAfterMove(players, idx, nx, ny, MAP, MAP, VIEW, VIEW);

describe('Coop.Camera', () => {
  describe('isTarget', () => {
    it('参加中で観戦中でないプレイヤーが対象。出口中も含み、観戦中・未参加・配置前は除く', () => {
      const [joined, exiting, spectating, absent] = createPlayers([
        { x: 0, y: 0 }, { x: 0, y: 0, exiting: { count: 1 } }, { x: 0, y: 0, spectating: true, dead: true }, undefined,
      ]);
      assert.deepEqual([joined, exiting, spectating, absent].map(Camera.isTarget), [true, true, false, false]);
      assert.equal(Camera.isTarget(createPlayers([{ x: null, y: null }])[0]), false);
    });
  });

  describe('centroid', () => {
    it('対象の座標の平均を返す', () => {
      const players = createPlayers([{ x: 0, y: 100 }, { x: 300, y: 200 }, { x: 900, y: 900, spectating: true }]);
      const out = { x: -1, y: -1 };
      assert.equal(Camera.centroid(players, -1, 0, 0, out), true);
      assert.deepEqual(out, { x: 150, y: 150 });
    });

    it('idx のプレイヤーは (nx, ny) にいるとみなす', () => {
      const players = createPlayers([{ x: 0, y: 0 }, { x: 100, y: 100 }]);
      const out = { x: 0, y: 0 };
      Camera.centroid(players, 1, 300, 500, out);
      assert.deepEqual(out, { x: 150, y: 250 });
    });

    it('対象がいなければ false を返し、out を変えない', () => {
      const out = { x: 7, y: 8 };
      assert.equal(Camera.centroid(createPlayers([{ x: 1, y: 1, spectating: true }]), -1, 0, 0, out), false);
      assert.deepEqual(out, { x: 7, y: 8 });
    });
  });

  describe('clamp', () => {
    it('既存の Viewport.move と同じく、0 から マップ − 画面 − 1 の範囲に収める', () => {
      assert.deepEqual(Camera.clamp(-50, 5000, MAP, MAP, VIEW, VIEW, {}), { x: 0, y: MAP - VIEW - 1 });
      assert.deepEqual(Camera.clamp(100, 200, MAP, MAP, VIEW, VIEW, {}), { x: 100, y: 200 });
    });

    it('対象がいなければ、はみ出しは 0(誰も画面に収めなくてよい)', () => {
      assert.equal(Camera.overflow(createPlayers([]), -1, 0, 0, MAP, MAP, VIEW, VIEW), 0);
    });
  });

  describe('fitsAfterMove', () => {
    it('1人ならマップのどこへでも動ける(1人プレイの回帰)', () => {
      const players = createPlayers([{ x: 960, y: 960 }]);
      assert.equal(fits(players, 0, TILE, TILE), true);
      assert.equal(fits(players, 0, MAP - 2 * TILE, MAP - 2 * TILE), true);
    });

    it('2人が画面の両端にいると、離れる方向へは動けず、近づく方向・画面に沿う方向へは動ける', () => {
      // 中心 960。画面 [576, 1344)。p1 の cbox 左端 584、p2 の cbox 右端 1336(どちらも余り 8px)
      const players = createPlayers([{ x: 576, y: 960 }, { x: 1312, y: 960 }]);
      assert.equal(fits(players, 1, 1312 + 9, 960), false, 'p2 が右へ');
      assert.equal(fits(players, 0, 576 - 9, 960), false, 'p1 が左へ');
      assert.equal(fits(players, 1, 1312 - 3, 960), true, 'p2 が左へ(近づく)');
      assert.equal(fits(players, 1, 1312, 960 + 3), true, 'p2 が下へ(画面に沿う)');
    });

    it('3人の偏った配置でも、止まっている人が画面外に押し出される移動はできない', () => {
      // p1 だけが左端。p2・p3 が右へ動くと重心が右に寄り、p1 が画面の左にはみ出す
      const players = createPlayers([{ x: 450, y: 960 }, { x: 1000, y: 960 }, { x: 1000, y: 1000 }]);
      assert.equal(Camera.overflow(players, -1, 0, 0, MAP, MAP, VIEW, VIEW), 0, '最初は全員が画面内');
      let x = 1000;
      while (fits(players, 1, x + 3, 960)) x += 3;
      players[1].x = x;
      assert.ok(x < 1200, `p2 は止まる: ${x}`);
      assert.equal(Camera.overflow(players, -1, 0, 0, MAP, MAP, VIEW, VIEW), 0, '全員が画面内');
    });

    it('観戦中のプレイヤーは画面に収めなくてよい', () => {
      const players = createPlayers([{ x: 100, y: 100, spectating: true, dead: true }, { x: 1500, y: 1500 }]);
      assert.equal(fits(players, 1, 1600, 1600), true);
    });

    it('移動前からはみ出していれば、はみ出しが増えない移動は許し、増える移動は許さない', () => {
      // 画面幅より離れた2人(途中参加の直後など)
      const players = createPlayers([{ x: 200, y: 960 }, { x: 1200, y: 960 }]);
      const before = Camera.overflow(players, -1, 0, 0, MAP, MAP, VIEW, VIEW);
      assert.ok(before > 0);
      assert.equal(fits(players, 1, 1197, 960), true, '近づく');
      assert.equal(fits(players, 1, 1203, 960), false, '離れる');
    });
  });
});
