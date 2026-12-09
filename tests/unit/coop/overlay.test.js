'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const Overlay = require('../../../src/client/js/coop/overlay.js');
const config = require('../../../src/client/js/coop/config.js');

describe('Coop.Overlay', () => {
  const state = (s) => Object.assign({ mode: 'guest', confirm: false, hostHidden: false, unstable: false }, s);

  it('ローカルでは何も出さない', () => {
    assert.equal(Overlay.text(state({ mode: 'local', confirm: true, hostHidden: true, unstable: true })), null);
  });

  it('確認はホストなら「部屋を閉じますか?」、ゲストなら「退出しますか?」。他の表示より優先する', () => {
    assert.equal(Overlay.text(state({ mode: 'host', confirm: true })), 'Close the room? (Y/N)');
    assert.equal(Overlay.text(state({ confirm: true, hostHidden: true, unstable: true })), 'Leave the game? (Y/N)');
  });

  it('ゲストはホスト非表示を通信不安定より優先する。ホストには出さない', () => {
    assert.equal(Overlay.text(state({ hostHidden: true, unstable: true })), 'The host\'s screen is hidden');
    assert.equal(Overlay.text(state({ unstable: true })), 'Connection is unstable');
    assert.equal(Overlay.text(state({})), null);
    assert.equal(Overlay.text(state({ mode: 'host', hostHidden: true, unstable: true })), null);
  });

  it('stalled はスナップショットが UNSTABLE_MS(2秒)以上届かないとき', () => {
    assert.equal(config.NET.UNSTABLE_MS, 2000);
    assert.equal(Overlay.stalled(1000, 2999), false);
    assert.equal(Overlay.stalled(1000, 3000), true);
    assert.equal(Overlay.stalled(null, 1e9), false, '(まだ何も受けていない)');
  });
});
