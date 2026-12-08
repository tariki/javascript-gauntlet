'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const InputManager = require('../../../src/client/js/coop/input-manager.js');
const { INPUT_BIT } = require('../../../src/client/js/coop/protocol.js');

/** イベントを手で送れる InputManager */
function setup(pads) {
  const listeners = {};
  const target = { addEventListener: (type, fn) => { listeners[type] = fn; } };
  const manager = new InputManager({
    keyTarget: target, focusTarget: target, isHidden: () => false,
    getGamepads: () => pads || [], isCapturing: () => false, isAssigned: () => true,
  });
  const key = (code, down) => listeners[down ? 'keydown' : 'keyup']({ code, preventDefault() {} });
  return { manager, key, listeners };
}

function pad(pressed) {
  const buttons = [];
  for (let n = 0; n < 17; n++) buttons.push({ pressed: pressed.includes(n), value: 0 });
  return { id: 'pad', index: 0, mapping: 'standard', axes: [0, 0, 0, 0], buttons };
}

describe('Coop.InputManager(リモート入力)', () => {
  it('ゲストの INPUT を次の poll でそのコントローラーの入力にする', () => {
    const { manager } = setup();
    const ref = manager.remote(2);
    assert.equal(manager.remote(2), ref, '同じ番号は同じ参照');
    assert.equal(ref.kind, 'remote');
    manager.setRemote(2, INPUT_BIT.LEFT | INPUT_BIT.FIRE, 7);
    assert.equal(manager.stateFor(ref).current.left, false, 'poll まで反映しない');
    manager.poll();
    const state = manager.stateFor(ref);
    assert.deepEqual(Object.assign({}, state.current), { up: false, down: false, left: true, right: false, fire: true, nuke: false });
    assert.equal(manager.ackSeq(2), 7);
    assert.equal(manager.ackSeq(3), 0);
  });

  it('ポーションの押す → 離すが同じフレームの間に届いても1回発動する', () => {
    const { manager } = setup();
    const state = manager.stateFor(manager.remote(1));
    manager.setRemote(1, INPUT_BIT.NUKE, 1);
    manager.setRemote(1, 0, 2);
    manager.poll();
    assert.equal(state.current.nuke, true, '1フレームは押したことにする');
    manager.poll();
    assert.equal(state.nukeReleased(), true);
    manager.poll();
    assert.equal(state.nukeReleased(), false, '1回だけ');
    manager.setRemote(1, INPUT_BIT.NUKE, 3);
    manager.poll();
    manager.poll();
    assert.equal(state.current.nuke, true, '押し続けている間は押したまま');
    manager.setRemote(1, 0, 4);
    manager.poll();
    assert.equal(state.nukeReleased(), true);
  });

  it('clearRemote で全部離した状態にする(押していたポーションは発動しない)', () => {
    const { manager } = setup();
    const ref = manager.remote(1);
    manager.setRemote(1, INPUT_BIT.UP | INPUT_BIT.NUKE, 1);
    manager.poll();
    manager.clearRemote(1);
    manager.poll();
    assert.equal(manager.stateFor(ref).current.up, false);
    assert.equal(manager.stateFor(ref).nukeReleased(), false);
    assert.doesNotThrow(() => manager.clearRemote(3));
  });

  it('localFlags はキーボード P1 と接続中のゲームパッドをまとめる(P2 は含めない)', () => {
    const pads = [pad([0])];   // A = 射撃
    const { manager, key } = setup(pads);
    key('ArrowUp', true);
    key('KeyW', true);   // (P2)
    manager.poll();
    assert.equal(manager.localFlags(), INPUT_BIT.UP | INPUT_BIT.FIRE);
    pads.length = 0;
    key('ArrowUp', false);
    manager.poll();
    assert.equal(manager.localFlags(), 0);
  });
});
