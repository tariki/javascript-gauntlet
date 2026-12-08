'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const Protocol = require('../../../src/client/js/coop/protocol.js');
const PlayerViewAdapter = require('../../../src/client/js/coop/player-view-adapter.js');

const F = Protocol.PLAYER_FLAG;
const types = ['WARRIOR', 'VALKYRIE', 'WIZARD', 'ELF'].map((name) => ({ name }));

function snap(tick, players) {
  return { tick, players, playerCount: players.length };
}

function p(slot, extra) {
  return Object.assign({ slot, x: 10, y: 20, frame: 3, health: 500, score: 99, keys: 1, potions: 2, flags: F.JOINED,
    hurting: 0, healing: 0, exitCount: 0, exitMax: 0, exitDx: 0, exitDy: 0 }, extra);
}

describe('Coop.PlayerViewAdapter', () => {
  it('スロットごとの Player と同じ形に反映し、いないスロットは参加していない', () => {
    const contexts = [];
    const a = new PlayerViewAdapter(types, () => ({ getContext: (kind) => { contexts.push(kind); return { kind }; } }));
    assert.deepEqual(contexts, ['2d', '2d', '2d', '2d']);
    const players = a.update(snap(10, [p(2, { health: 50, flags: F.JOINED | F.DEAD | F.FROZEN })]));
    assert.equal(players.length, 4);
    const w = players[2];
    assert.equal(w.type, types[2]);
    assert.deepEqual([w.joined, w.dead, w.frozen, w.spectating, w.x, w.y, w.frame, w.score, w.keys, w.potions],
      [true, true, true, false, 10, 20, 3, 99, 1, 2]);
    assert.equal(w.weak(), true);
    assert.equal(w.visible(), true);
    assert.equal(w.exiting, null);
    assert.equal(players[0].joined, false);
    assert.equal(players[0].visible(), false);
    assert.equal(players[0].ctx.kind, '2d');
  });

  it('観戦中・出口の演出・退出', () => {
    const a = new PlayerViewAdapter(types);
    a.update(snap(1, [p(1, { flags: F.JOINED | F.EXITING, exitCount: 4, exitMax: 0, exitDx: -3, exitDy: 5 })]));
    assert.deepEqual(Object.assign({}, a.players[1].exiting), { count: 4, max: 1, dx: -3, dy: 5 });
    a.update(snap(2, [p(1, { flags: F.JOINED | F.SPECTATING })]));
    assert.equal(a.players[1].exiting, null);
    assert.equal(a.players[1].visible(), false);
    a.update(snap(3, []));
    assert.equal(a.players[1].joined, false);
    assert.equal(a.players[1].spectating, false);
    assert.equal(a.players[1].ctx, null);
  });

  it('無敵中は描画 tick の4フレームごとに点滅する', () => {
    const a = new PlayerViewAdapter(types);
    const at = (tick, flags) => { a.update(snap(tick, [p(0, { flags })])); return a.players[0].onrender(); };
    assert.equal(at(0, F.JOINED | F.INVULNERABLE), undefined);
    assert.equal(at(4, F.JOINED | F.INVULNERABLE), false);
    assert.equal(at(8.5, F.JOINED | F.INVULNERABLE), undefined);
    assert.equal(at(5, F.JOINED), undefined);
  });

  it('範囲外のスロットは無視する', () => {
    const a = new PlayerViewAdapter(types.slice(0, 2));
    assert.doesNotThrow(() => a.update(snap(0, [p(3)])));
  });
});
