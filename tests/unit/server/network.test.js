'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { lanAddresses } = require('../../../src/server/network.js');

describe('lanAddresses', () => {
  it('外部に向いた IPv4 アドレスだけを、重複なく見つけた順に返す', () => {
    const interfaces = {
      lo: [{ address: '127.0.0.1', family: 'IPv4', internal: true }, { address: '::1', family: 'IPv6', internal: true }],
      en0: [{ address: 'fe80::1', family: 'IPv6', internal: false }, { address: '192.168.1.10', family: 'IPv4', internal: false }],
      en1: [{ address: '10.0.0.5', family: 4, internal: false }, { address: '192.168.1.10', family: 'IPv4', internal: false }],
    };
    assert.deepEqual(lanAddresses(interfaces), ['192.168.1.10', '10.0.0.5']);
  });

  it('インターフェースがなければ空', () => {
    assert.deepEqual(lanAddresses(undefined), []);
    assert.deepEqual(lanAddresses({ en0: undefined }), []);
  });
});
