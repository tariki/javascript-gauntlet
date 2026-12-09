'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { startupLines } = require('../../../src/server/relay.js');

const INTERFACES = {
  lo: [{ address: '127.0.0.1', family: 'IPv4', internal: true }, { address: '::1', family: 'IPv6', internal: true }],
  en0: [{ address: 'fe80::1', family: 'IPv6', internal: false }, { address: '192.168.1.10', family: 'IPv4', internal: false }],
  en1: [{ address: '10.0.0.5', family: 4, internal: false }, { address: '192.168.1.10', family: 'IPv4', internal: false }],
};

describe('startupLines(起動時の表示)', () => {
  it('ポート、この PC と LAN の接続先、接続を許可するページを1行ずつ出す', () => {
    const lines = startupLines(8787, { ALLOWED_ORIGINS: ['http://192.168.1.10:8000', 'http://localhost:8000'], LATENCY_MS: 0 }, INTERFACES);
    assert.deepEqual(lines, [
      'relay server listening on port 8787 (all network interfaces)',
      'connect at ws://localhost:8787/ws (this PC), ws://192.168.1.10:8787/ws (network), ws://10.0.0.5:8787/ws (network)',
      'pages allowed to connect (ALLOWED_ORIGINS): http://192.168.1.10:8000, http://localhost:8000',
    ]);
  });

  it('LAN のアドレスがなければ localhost だけ。許可するページがなければ (none)', () => {
    const lines = startupLines(9000, { ALLOWED_ORIGINS: [], LATENCY_MS: 0 }, { lo: INTERFACES.lo });
    assert.equal(lines[1], 'connect at ws://localhost:9000/ws (this PC)');
    assert.equal(lines[2], 'pages allowed to connect (ALLOWED_ORIGINS): (none)');
    assert.equal(startupLines(9000, { ALLOWED_ORIGINS: [], LATENCY_MS: 0 }, undefined)[1], 'connect at ws://localhost:9000/ws (this PC)');
  });

  it('LATENCY_MS を付けたときだけ、遅延の行を足す', () => {
    const lines = startupLines(8787, { ALLOWED_ORIGINS: ['http://localhost:8000'], LATENCY_MS: 75 }, {});
    assert.equal(lines.length, 4);
    assert.equal(lines[3], 'added latency (LATENCY_MS): 75ms each way');
  });
});
