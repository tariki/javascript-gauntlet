'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const Join = require('../../../src/client/js/coop/join.js');
const { createPlayers } = require('../../helpers/factories.js');

describe('Coop.Join', () => {
  describe('decide', () => {
    it('playing でレベル移動中でなければ受け付ける', () => {
      assert.equal(Join.decide('playing', false), 'accept');
    });

    it('playing でもレベル移動中(出口演出中)なら保留する', () => {
      assert.equal(Join.decide('playing', true), 'hold');
    });

    it('starting / loading / help は保留する', () => {
      for (const state of ['starting', 'loading', 'help']) assert.equal(Join.decide(state, false), 'hold', state);
    });

    it('menu / booting / lost / won は拒否する', () => {
      for (const state of ['menu', 'booting', 'lost', 'won']) assert.equal(Join.decide(state, false), 'reject', state);
    });
  });

  describe('nextFreeSlot', () => {
    it('空いている最初のスロットを返す', () => {
      assert.equal(Join.nextFreeSlot(createPlayers([{}, undefined, {}])), 1);
    });

    it('満員なら -1', () => {
      assert.equal(Join.nextFreeSlot(createPlayers([{}, {}, {}, {}])), -1);
    });
  });

  describe('joinOrigin', () => {
    it('操作可能なプレイヤーの重心を返す', () => {
      const players = createPlayers([{ x: 0, y: 0 }, { x: 100, y: 50 }, { x: 900, y: 900, exiting: { count: 1 } }]);
      assert.deepEqual(Join.joinOrigin(players), { x: 50, y: 25 });
    });

    it('操作可能なプレイヤーがいなければ、表示中のプレイヤーの重心を返す', () => {
      const players = createPlayers([
        { x: 10, y: 20, exiting: { count: 1 } },
        { x: 500, y: 500, dead: true, spectating: true },
      ]);
      assert.deepEqual(Join.joinOrigin(players), { x: 10, y: 20 });
    });

    it('表示中のプレイヤーもいなければ null', () => {
      assert.equal(Join.joinOrigin(createPlayers([{ dead: true, spectating: true }])), null);
    });
  });
});
