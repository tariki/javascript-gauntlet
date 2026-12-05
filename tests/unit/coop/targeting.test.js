'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const Targeting = require('../../../src/client/js/coop/targeting.js');
const { createPlayers } = require('../../helpers/factories.js');

describe('Coop.Targeting', () => {
  describe('nearestActive', () => {
    it('チェビシェフ距離が最小のプレイヤーを返す', () => {
      const players = createPlayers([
        { x: 100, y: 0 },     // 距離 100
        { x: 30, y: 60 },     // 距離 60(ユークリッド距離では 67 で2番目)
        { x: 70, y: 0 },      // 距離 70
      ]);
      assert.equal(Targeting.nearestActive(players, 0, 0), players[1]);
    });

    it('同距離ならスロット番号の小さいプレイヤーを返す', () => {
      const players = createPlayers([undefined, { x: -50, y: 0 }, { x: 50, y: 0 }, { x: 0, y: 50 }]);
      assert.equal(Targeting.nearestActive(players, 0, 0), players[1]);
    });

    it('未参加・倒れた・出口中のプレイヤーは対象にしない', () => {
      const players = createPlayers([
        { x: 10, y: 0, dead: true, spectating: true },
        { x: 20, y: 0, exiting: { count: 10 } },
        { x: 30, y: 0, dead: true },
        { x: 500, y: 0 },
      ]);
      assert.equal(Targeting.nearestActive(players, 0, 0), players[3]);
    });

    it('操作可能なプレイヤーがいなければ null を返す', () => {
      const players = createPlayers([{ x: 10, y: 0, exiting: { count: 10 } }]);
      assert.equal(Targeting.nearestActive(players, 0, 0), null);
    });
  });

  describe('nearestVisible', () => {
    it('出口中のプレイヤーも対象にする(away の基準)', () => {
      const players = createPlayers([{ x: 300, y: 0 }, { x: 10, y: 0, exiting: { count: 10 } }]);
      assert.equal(Targeting.nearestVisible(players, 0, 0), players[1]);
    });

    it('観戦中・未参加のプレイヤーは対象にしない', () => {
      const players = createPlayers([{ x: 10, y: 0, dead: true, spectating: true }, undefined, { x: 90, y: 0 }]);
      assert.equal(Targeting.nearestVisible(players, 0, 0), players[2]);
    });

    it('全員観戦中なら null を返す', () => {
      const players = createPlayers([{ x: 10, y: 0, dead: true, spectating: true }]);
      assert.equal(Targeting.nearestVisible(players, 0, 0), null);
    });
  });
});
