'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { DEFAULT_URL, relayUrl } = require('../../../src/client/js/coop/relay-url.js');

function at(hostname, search = '') {
  return { hostname, search };
}

describe('Coop.RELAY_URL の決め方', () => {
  it('既定は開発用の localhost', () => {
    assert.equal(DEFAULT_URL, 'ws://localhost:8787/ws');
    assert.equal(relayUrl(undefined), DEFAULT_URL);
  });

  it('localhost / 127.0.0.1 で開いたら既定値。?relay= で上書きできる', () => {
    assert.equal(relayUrl(at('localhost')), DEFAULT_URL);
    assert.equal(relayUrl(at('127.0.0.1', '?relay=ws://10.0.0.5:9000/ws')), 'ws://10.0.0.5:9000/ws');
    assert.equal(relayUrl(at('localhost', '?room=ABCDEF&relay=wss://relay.example/ws')), 'wss://relay.example/ws');
    assert.equal(relayUrl(at('localhost', '?relay=http://evil.example/')), DEFAULT_URL);
  });

  it('LAN の IP アドレスで開いたら、ページと同じホストの 8787 につなぐ', () => {
    assert.equal(relayUrl(at('192.168.1.10')), 'ws://192.168.1.10:8787/ws');
    assert.equal(relayUrl(at('my-pc.local')), 'ws://my-pc.local:8787/ws');
    assert.equal(relayUrl(at('[fe80::1]')), 'ws://[fe80::1]:8787/ws');
  });

  it('localhost 以外では ?relay= を無視する(招待URLで第三者のサーバーへ送らせない)', () => {
    assert.equal(relayUrl(at('192.168.1.10', '?room=ABCDEF&relay=ws://evil.example/ws')), 'ws://192.168.1.10:8787/ws');
  });

  it('既定値を本番の接続先に書き換えた後は、どのホストで開いてもそれを使う', () => {
    const production = 'wss://relay.example.run.app/ws';
    assert.equal(relayUrl(at('gauntlet.example'), production), production);
    assert.equal(relayUrl(at('192.168.1.10', '?relay=ws://evil.example/ws'), production), production);
    assert.equal(relayUrl(at('localhost'), production), production);
  });
});
