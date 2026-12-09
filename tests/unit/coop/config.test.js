'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const config = require('../../../src/client/js/coop/config.js');

describe('Coop.config', () => {
  it('gauntlet.js と同じ FPS / TILE / VIEWPORT を持つ', () => {
    assert.equal(config.FPS, 60);
    assert.equal(config.TILE, 32);
    assert.deepEqual(Object.assign({}, config.VIEWPORT), { TW: 24, TH: 24 });
  });

  it('UI の通知は2秒分のフレーム数、COPIED! は2秒', () => {
    assert.deepEqual(Object.assign({}, config.UI), { NOTICE_FRAMES: 120, COPIED_MS: 2000 });
    assert.ok(Object.isFrozen(config.UI));
  });

  it('通信の間隔は docs/architecture.md の死活確認のとおり', () => {
    assert.deepEqual(Object.assign({}, config.NET), { PING_INTERVAL_MS: 10000, RECEIVE_TIMEOUT_MS: 30000, REQUEST_TIMEOUT_MS: 10000,
      LEVEL_READY_TIMEOUT_MS: 15000, SNAPSHOT_INTERVAL_FRAMES: 3, SLOW_SNAPSHOT_INTERVAL_FRAMES: 6,
      UNSTABLE_MS: 2000, PERF_PING_INTERVAL_MS: 5000, PERF_REPORT_MS: 60000 });
    assert.ok(Object.isFrozen(config.NET));
  });

  it('TEAM は機能設計書の値で、無敵時間は2秒分のフレーム数である', () => {
    assert.deepEqual(Object.assign({}, config.TEAM), {
      INITIAL_LIVES: 5,
      MAX_LIVES: 9,
      EXTRA_LIFE_SCORE: 10000,
      RESPAWN_INVULNERABLE_FRAMES: 120,
      SPAWN_SEARCH_RADIUS: 10,
    });
    assert.equal(config.MAX_PLAYERS, 4);
  });

  it('入れ子のオブジェクトまで凍結されている', () => {
    assert.ok(Object.isFrozen(config));
    assert.ok(Object.isFrozen(config.VIEWPORT));
    assert.ok(Object.isFrozen(config.TEAM));
  });
});
