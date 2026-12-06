'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { loadSettings } = require('../../../src/server/settings.js');

describe('settings', () => {
  it('環境変数がなければ docs/architecture.md の既定値', () => {
    const s = loadSettings({});
    assert.deepEqual(
      [s.PORT, s.MAX_ROOMS, s.MAX_CONNECTIONS, s.MAX_CONNECTIONS_PER_IP, s.MAX_ROOMS_PER_IP, s.ROOM_IDLE_MINUTES, s.TRUSTED_PROXY_HOPS, s.LATENCY_MS, s.STATS],
      [8787, 10, 50, 8, 2, 30, 0, 0, false]);
    assert.deepEqual(Array.from(s.ALLOWED_ORIGINS), ['http://localhost:8000', 'http://127.0.0.1:8000']);
    assert.deepEqual([s.PING_INTERVAL_MS, s.JOIN_TIMEOUT_MS, s.RATE_PER_SECOND, s.RATE_BURST, s.JOIN_FAILURES_PER_MINUTE, s.MAX_PAYLOAD_HOST, s.MAX_PAYLOAD_GUEST],
      [30000, 10000, 120, 240, 20, 65536, 1024]);
    assert.ok(Object.isFrozen(s));
  });

  it('環境変数の文字列を整数にし、不正な値は既定値にする', () => {
    const s = loadSettings({ PORT: '9000', MAX_ROOMS: 'abc', MAX_CONNECTIONS: '-1', LATENCY_MS: '75', STATS: '1', ALLOWED_ORIGINS: ' https://a.example , ,https://b.example' });
    assert.deepEqual([s.PORT, s.MAX_ROOMS, s.MAX_CONNECTIONS, s.LATENCY_MS, s.STATS], [9000, 10, 50, 75, true]);
    assert.deepEqual(Array.from(s.ALLOWED_ORIGINS), ['https://a.example', 'https://b.example']);
  });

  it('options は環境変数より優先し、固定値(PING_INTERVAL_MS など)も上書きできる。固定値は環境変数では変わらない', () => {
    const s = loadSettings({ MAX_ROOMS: '3', PING_INTERVAL_MS: '5' }, { MAX_ROOMS: 7, PING_INTERVAL_MS: 100, ALLOWED_ORIGINS: ['http://x'] });
    assert.deepEqual([s.MAX_ROOMS, s.PING_INTERVAL_MS], [7, 100]);
    assert.deepEqual(Array.from(s.ALLOWED_ORIGINS), ['http://x']);
    assert.equal(loadSettings({ PING_INTERVAL_MS: '5' }).PING_INTERVAL_MS, 30000);
  });

  it('ROOM_IDLE_MS は ROOM_IDLE_MINUTES から決まり、options でだけミリ秒で上書きできる', () => {
    assert.equal(loadSettings({ ROOM_IDLE_MINUTES: '5' }).ROOM_IDLE_MS, 300000);
    assert.equal(loadSettings({ ROOM_IDLE_MS: '1' }).ROOM_IDLE_MS, 1800000);
    assert.equal(loadSettings({}, { ROOM_IDLE_MS: 200 }).ROOM_IDLE_MS, 200);
  });

  it('NODE_ENV=production では LATENCY_MS を無視する', () => {
    assert.equal(loadSettings({ NODE_ENV: 'production', LATENCY_MS: '75' }).LATENCY_MS, 0);
    assert.equal(loadSettings({ NODE_ENV: 'production' }, { LATENCY_MS: 75 }).LATENCY_MS, 0);
    assert.equal(loadSettings({ NODE_ENV: 'development', LATENCY_MS: '75' }).LATENCY_MS, 75);
  });
});
