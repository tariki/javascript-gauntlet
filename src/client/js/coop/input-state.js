/**
 * Coop.InputState: キーボード・ゲームパッドの状態を PlayerInput に正規化する(機能設計書の「入力割り当て」、PRD F2)。
 * DOM に依存しない。ブラウザのイベントとゲームパッドの読み取りは input-manager.js が行う。
 * 毎フレーム呼ばれるため、結果は引数の out(使い回しのオブジェクト)に書き込む。
 */
(function(root, factory) {
  'use strict';
  if (typeof module !== 'undefined' && module.exports)
    module.exports = factory();
  else
    (root.Coop = root.Coop || {}).InputState = factory();
})(this, function() {
  'use strict';

  /** キーボードのスキームごとの KeyboardEvent.code(物理キーの位置。配列の違うキーボードでも同じ位置) */
  const KEYBOARD = Object.freeze({
    P1: Object.freeze({ up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight',
                        fire: 'Space', nuke: 'Enter', join: null }),   // P1 はメニューの 1〜4 で開始したときだけ割り当てる
    P2: Object.freeze({ up: 'KeyW', down: 'KeyS', left: 'KeyA', right: 'KeyD',
                        fire: 'KeyF', nuke: 'KeyG', join: 'KeyF' }),
  });

  /** ゲームパッド(標準配置)のボタン番号と不感帯 */
  const GAMEPAD = Object.freeze({
    DEADZONE: 0.5,
    BUTTON: Object.freeze({ A: 0, B: 1, START: 9, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 }),
  });

  /** 同じ役割のキー(テンキーの Enter も P1 のポーション。既存の keyCode 13 と同じ扱い) */
  const KEY_ALIASES = Object.freeze({ NumpadEnter: 'Enter' });

  const INPUT_KEYS = ['up', 'down', 'left', 'right', 'fire', 'nuke'];

  /** @returns {string} 別名を正規化した KeyboardEvent.code */
  function normalizeCode(code) {
    return KEY_ALIASES[code] || code;
  }

  /**
   * @typedef {{ up: boolean, down: boolean, left: boolean, right: boolean, fire: boolean, nuke: boolean }} PlayerInput
   * nuke は押している間 true(レベル値)。発動は true → false に変わったとき(InputState#nukeReleased)
   */

  /** @returns {PlayerInput} 全て離した状態 */
  function createInput() {
    return { up: false, down: false, left: false, right: false, fire: false, nuke: false };
  }

  function clearInput(input) {
    for (let n = 0; n < INPUT_KEYS.length; n++) input[INPUT_KEYS[n]] = false;
  }

  function copyInput(from, to) {
    for (let n = 0; n < INPUT_KEYS.length; n++) to[INPUT_KEYS[n]] = from[INPUT_KEYS[n]];
  }

  /**
   * INPUT のビット(Protocol.INPUT_BIT と同じ値: up 1 / down 2 / left 4 / right 8 / fire 16 / nuke 32)。
   * INPUT_KEYS の順にビットを割り当てる
   * @returns {number}
   */
  function toFlags(input) {
    let flags = 0;
    for (let n = 0; n < INPUT_KEYS.length; n++) {
      if (input[INPUT_KEYS[n]]) flags |= (1 << n);
    }
    return flags;
  }

  /** @returns {PlayerInput} flags を out に展開する */
  function fromFlags(flags, out) {
    for (let n = 0; n < INPUT_KEYS.length; n++) out[INPUT_KEYS[n]] = (flags & (1 << n)) !== 0;
    return out;
  }

  /**
   * @param {Object<string, boolean>} pressed - KeyboardEvent.code → 押されているか
   * @param {'P1'|'P2'} scheme
   * @param {PlayerInput} out
   * @returns {PlayerInput} out
   */
  function readKeyboard(pressed, scheme, out) {
    const keys = KEYBOARD[scheme];
    for (let n = 0; n < INPUT_KEYS.length; n++) out[INPUT_KEYS[n]] = Boolean(pressed[keys[INPUT_KEYS[n]]]);
    return out;
  }

  function isButtonPressed(pad, index) {
    const button = pad.buttons[index];
    return Boolean(button && (button.pressed || button.value > 0.5));
  }

  /**
   * 左スティック(不感帯 0.5)または十字キーで移動、A で射撃、B でポーション。
   * @param {Gamepad|null} pad - null なら切断中(全て離した状態)
   * @param {PlayerInput} out
   * @returns {PlayerInput} out
   */
  function readGamepad(pad, out) {
    if (!pad) {
      clearInput(out);
      return out;
    }
    const x = pad.axes[0] || 0;
    const y = pad.axes[1] || 0;
    const b = GAMEPAD.BUTTON;
    out.up    = y <= -GAMEPAD.DEADZONE || isButtonPressed(pad, b.UP);
    out.down  = y >= GAMEPAD.DEADZONE  || isButtonPressed(pad, b.DOWN);
    out.left  = x <= -GAMEPAD.DEADZONE || isButtonPressed(pad, b.LEFT);
    out.right = x >= GAMEPAD.DEADZONE  || isButtonPressed(pad, b.RIGHT);
    out.fire  = isButtonPressed(pad, b.A);
    out.nuke  = isButtonPressed(pad, b.B);
    return out;
  }

  /**
   * @param {Object<string, boolean>} pressed
   * @param {'P1'|'P2'} scheme
   * @returns {boolean} 参加ボタン(P2 の F)が押されているか。P1 には参加ボタンがない
   */
  function isJoinPressed(pressed, scheme) {
    const code = KEYBOARD[scheme].join;
    return Boolean(code && pressed[code]);
  }

  /** @returns {boolean} ゲームパッドの参加ボタン(Start)が押されているか */
  function isGamepadJoinPressed(pad) {
    return Boolean(pad) && isButtonPressed(pad, GAMEPAD.BUTTON.START);
  }

  /**
   * 接続されているゲームパッドに対応する、既存の割り当て(ControllerRef)を探す。
   * まず index が同じもの、なければ id が同じで切断中のものに戻す
   * (同じ機種を複数台つなぐと id が同じになるため、index を優先する。機能設計書の InputManager)。
   *
   * @param {Array<{ id: string, index: number, connected: boolean }>} refs - これまでのゲームパッドの割り当て
   * @param {{ id: string, index: number }} pad
   * @returns {object|null} 見つからなければ null(新しい割り当てを作る)
   */
  function findGamepadRef(refs, pad) {
    for (let n = 0; n < refs.length; n++) {
      if (refs[n].index === pad.index) return refs[n];
    }
    for (let n = 0; n < refs.length; n++) {
      if (!refs[n].connected && refs[n].id === pad.id) return refs[n];
    }
    return null;
  }

  /** コントローラー1つ分の入力(今回と前回)と、参加ボタンの前回値 */
  class InputState {
    constructor() {
      this.current = createInput();
      this.previous = createInput();
      this.joinHeld = false;
    }

    /** 今回の値を前回の値にする。新しい値を current に読み込む前に毎フレーム呼ぶ */
    advance() {
      copyInput(this.current, this.previous);
    }

    /** @returns {boolean} ポーションのボタンが今回離された(押す → 離すで1回だけ発動する) */
    nukeReleased() {
      return this.previous.nuke && !this.current.nuke;
    }

    /** 前回の値を今回の値と同じにする。playing への復帰・参加の直後に呼び、停止中に離したボタンで発動させない */
    sync() {
      copyInput(this.current, this.previous);
    }

    /**
     * 全て離した状態にする(フォーカス喪失・ゲームパッドの切断)。前回の値も消すため、ポーションの「離した」変化は作らない。
     * 参加ボタンの前回値は残す(押したままのゲームパッドの Start を、戻ったときに新しい押下とみなさない)
     */
    reset() {
      clearInput(this.current);
      clearInput(this.previous);
    }

    /**
     * @param {boolean} pressedNow - 参加ボタンが今押されているか
     * @returns {boolean} 今回押された(前回は押されていなかった)
     */
    joinEdge(pressedNow) {
      const edge = pressedNow && !this.joinHeld;
      this.joinHeld = pressedNow;
      return edge;
    }
  }

  return {
    KEYBOARD, GAMEPAD, InputState,
    createInput, toFlags, fromFlags, normalizeCode, readKeyboard, readGamepad, isJoinPressed, isGamepadJoinPressed, findGamepadRef,
  };
});
