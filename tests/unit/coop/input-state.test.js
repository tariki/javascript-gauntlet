'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const InputState = require('../../../src/client/js/coop/input-state.js');

/** 標準配置のゲームパッド(押したボタン番号と軸の値を指定) */
function pad(options) {
  const opts = options || {};
  const buttons = [];
  for (let n = 0; n < 17; n++) buttons.push({ pressed: (opts.pressed || []).includes(n), value: 0 });
  return { id: opts.id || 'pad', index: opts.index || 0, axes: opts.axes || [0, 0, 0, 0], buttons };
}

const plain = (input) => Object.assign({}, input);

describe('Coop.InputState', () => {
  describe('readKeyboard', () => {
    it('P1 は矢印キー・Space・Enter を読む', () => {
      const pressed = { ArrowUp: true, ArrowLeft: true, Space: true, Enter: true };
      assert.deepEqual(plain(InputState.readKeyboard(pressed, 'P1', InputState.createInput())),
        { up: true, down: false, left: true, right: false, fire: true, nuke: true });
    });

    it('P2 は W/A/S/D・F・G を読み、P1 のキーには反応しない(2スキームの分離)', () => {
      const pressed = { KeyS: true, KeyD: true, KeyG: true, ArrowUp: true, Space: true };
      assert.deepEqual(plain(InputState.readKeyboard(pressed, 'P2', InputState.createInput())),
        { up: false, down: true, left: false, right: true, fire: false, nuke: true });
    });

    it('out に書き込み、同じオブジェクトを返す', () => {
      const out = InputState.createInput();
      assert.equal(InputState.readKeyboard({}, 'P1', out), out);
    });
  });

  describe('readGamepad', () => {
    it('左スティックが不感帯 0.5 以上なら移動する', () => {
      const out = InputState.readGamepad(pad({ axes: [0.5, -0.6] }), InputState.createInput());
      assert.deepEqual(plain(out), { up: true, down: false, left: false, right: true, fire: false, nuke: false });
    });

    it('左スティックが不感帯未満なら移動しない', () => {
      const out = InputState.readGamepad(pad({ axes: [0.49, -0.49] }), InputState.createInput());
      assert.deepEqual(plain(out), plain(InputState.createInput()));
    });

    it('十字キー(12-15)で移動し、A で射撃、B でポーション', () => {
      const out = InputState.readGamepad(pad({ pressed: [13, 14, 0, 1] }), InputState.createInput());
      assert.deepEqual(plain(out), { up: false, down: true, left: true, right: false, fire: true, nuke: true });
    });

    it('アナログのボタンは value が 0.5 を超えたら押したとみなす', () => {
      const p = pad();
      p.buttons[0] = { pressed: false, value: 0.8 };
      assert.equal(InputState.readGamepad(p, InputState.createInput()).fire, true);
    });

    it('切断中(null)なら全て離した状態にする', () => {
      const out = InputState.createInput();
      out.fire = true;
      assert.deepEqual(plain(InputState.readGamepad(null, out)), plain(InputState.createInput()));
    });
  });

  describe('参加ボタン', () => {
    it('キーボード P2 は F、P1 には参加ボタンがない', () => {
      assert.equal(InputState.isJoinPressed({ KeyF: true }, 'P2'), true);
      assert.equal(InputState.isJoinPressed({ KeyF: true, Space: true, Enter: true }, 'P1'), false);
    });

    it('ゲームパッドは Start(9)', () => {
      assert.equal(InputState.isGamepadJoinPressed(pad({ pressed: [9] })), true);
      assert.equal(InputState.isGamepadJoinPressed(pad({ pressed: [0] })), false);
      assert.equal(InputState.isGamepadJoinPressed(null), false);
    });
  });

  describe('findGamepadRef', () => {
    it('index が同じ割り当てを優先する', () => {
      const refs = [{ id: 'X', index: 1, connected: false }, { id: 'Y', index: 0, connected: false }];
      assert.equal(InputState.findGamepadRef(refs, { id: 'X', index: 0 }), refs[1]);
    });

    it('index が変わっていたら、id が同じで切断中の割り当てに戻す', () => {
      const refs = [{ id: 'X', index: 0, connected: true }, { id: 'X', index: 1, connected: false }];
      assert.equal(InputState.findGamepadRef(refs, { id: 'X', index: 3 }), refs[1]);
    });

    it('接続中の割り当ては id が同じでも横取りしない', () => {
      const refs = [{ id: 'X', index: 0, connected: true }];
      assert.equal(InputState.findGamepadRef(refs, { id: 'X', index: 2 }), null);
    });
  });

  describe('InputState', () => {
    /** state を1フレーム進め、nuke の値を設定して発動したかを返す */
    function frame(state, nuke) {
      state.advance();
      state.current.nuke = nuke;
      return state.nukeReleased();
    }

    it('ポーションは押して離したときに1回だけ発動する', () => {
      const state = new InputState.InputState();
      assert.deepEqual([frame(state, true), frame(state, true), frame(state, false), frame(state, false)],
        [false, false, true, false]);
    });

    it('reset(フォーカス喪失)ではポーションを押していても発動しない', () => {
      const state = new InputState.InputState();
      frame(state, true);
      state.reset();
      assert.equal(state.nukeReleased(), false);
      assert.equal(frame(state, false), false);
    });

    it('sync(playing への復帰)の後、停止中に離したポーションは発動しない', () => {
      const state = new InputState.InputState();
      frame(state, true);
      state.current.nuke = false;   // 停止中に離した(advance されていない)
      state.sync();
      assert.equal(state.nukeReleased(), false);
    });

    it('joinEdge は押された最初の1回だけ真になる', () => {
      const state = new InputState.InputState();
      assert.deepEqual([state.joinEdge(true), state.joinEdge(true), state.joinEdge(false), state.joinEdge(true)],
        [true, false, false, true]);
    });

    it('reset(フォーカス喪失)の後も、押したままの参加ボタンを新しい押下とみなさない', () => {
      const state = new InputState.InputState();
      state.joinEdge(true);
      state.reset();
      assert.equal(state.joinEdge(true), false);
    });
  });

  describe('normalizeCode', () => {
    it('テンキーの Enter は Enter として扱う', () => {
      assert.equal(InputState.normalizeCode('NumpadEnter'), 'Enter');
      assert.equal(InputState.normalizeCode('KeyW'), 'KeyW');
    });
  });
});

describe('Coop.InputState(INPUT のビット)', () => {
  const Protocol = require('../../../src/client/js/coop/protocol.js');

  it('toFlags は Protocol.INPUT_BIT と同じビットにする', () => {
    const input = InputState.createInput();
    assert.equal(InputState.toFlags(input), 0);
    for (const [name, bit] of [['up', 'UP'], ['down', 'DOWN'], ['left', 'LEFT'], ['right', 'RIGHT'], ['fire', 'FIRE'], ['nuke', 'NUKE']]) {
      const one = InputState.createInput();
      one[name] = true;
      assert.equal(InputState.toFlags(one), Protocol.INPUT_BIT[bit], name);
    }
  });

  it('fromFlags は toFlags の逆', () => {
    for (const flags of [0, 1, 0x15, 0x2A, 0x3F]) {
      assert.equal(InputState.toFlags(InputState.fromFlags(flags, InputState.createInput())), flags);
    }
    const out = InputState.fromFlags(Protocol.INPUT_BIT.LEFT | Protocol.INPUT_BIT.FIRE, InputState.createInput());
    assert.deepEqual(out, { up: false, down: false, left: true, right: false, fire: true, nuke: false });
  });
});
