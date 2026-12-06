/**
 * Coop.InputManager: キーボード(P1/P2 の2スキーム)とゲームパッド(最大4台)の入力を、
 * コントローラーごとの PlayerInput にする入力層(機能設計書の InputManager、PRD F2)。
 * ブラウザ専用(イベントと Gamepad API に依存する)。計算は Coop.InputState に任せる。
 *
 * 既存の Game.Key は押下状態を持たないため、keydown / keyup を自分で購読して押下状態を持つ。
 * ゲーム状態は変更せず、入力を返すだけ(適用は gauntlet.js が行う)。
 */
(function(root, factory) {
  'use strict';
  if (typeof module !== 'undefined' && module.exports)
    module.exports = factory(require('./input-state.js'));
  else
    (root.Coop = root.Coop || {}).InputManager = factory(root.Coop.InputState);
})(this, function(InputState) {
  'use strict';

  const SCHEMES = ['P1', 'P2'];

  class InputManager {
    /**
     * @param {object} options
     * @param {EventTarget} options.keyTarget - keydown / keyup / visibilitychange を購読する(document)
     * @param {EventTarget} options.focusTarget - blur を購読する(window)
     * @param {function(): boolean} options.isHidden - ページが非表示か(document.hidden)
     * @param {function(): ArrayLike<Gamepad|null>} options.getGamepads - navigator.getGamepads()
     * @param {function(): boolean} options.isCapturing - 真のとき、ゲームのキーの既定動作(スクロールなど)を止める
     * @param {function(object): boolean} options.isAssigned - そのコントローラーで操作中のプレイヤーがいるか
     */
    constructor(options) {
      this.options = options;
      this.pressed = {};                     // KeyboardEvent.code → 押されているか
      this.keyboard = {                      // キーボードの ControllerRef(参照の同一性で比較する)
        P1: { kind: 'keyboard', scheme: 'P1' },
        P2: { kind: 'keyboard', scheme: 'P2' },
      };
      this.gamepads = [];                    // ゲームパッドの ControllerRef(切断後も残し、再接続で同じものに戻す)
      this.states = new Map();               // ControllerRef → InputState
      this.joinCallbacks = [];
      this.joinRequests = [];                // poll 中に見つけた参加要求(使い回し)
      this.gameKeys = {};
      for (const scheme of SCHEMES) {
        const keys = InputState.KEYBOARD[scheme];
        for (const name in keys) {
          if (keys[name]) this.gameKeys[keys[name]] = true;
        }
      }
      this.attach();
    }

    attach() {
      const opts = this.options;
      opts.keyTarget.addEventListener('keydown', (event) => this.onKey(event, true), false);
      opts.keyTarget.addEventListener('keyup', (event) => this.onKey(event, false), false);
      // キーを離したイベントを取りこぼして押しっぱなしになるのを防ぐ
      opts.focusTarget.addEventListener('blur', () => this.reset(), false);
      opts.keyTarget.addEventListener('visibilitychange', () => {
        if (opts.isHidden()) this.reset();
      }, false);
    }

    onKey(event, down) {
      const code = InputState.normalizeCode(event.code);
      if (!this.gameKeys[code]) return;
      // Ctrl / Cmd / Alt 付きはブラウザの操作(Ctrl+F の検索など)に任せる。離したときは必ず記録する
      // (Cmd 付きのキーは keyup が届かないことがあるため、押したときに記録しない)
      if (down && (event.ctrlKey || event.metaKey || event.altKey)) return;
      this.pressed[code] = down;
      if (this.options.isCapturing()) event.preventDefault();   // プレイ中に矢印キー・Space でページをスクロールさせない
    }

    /**
     * @param {function(object): void} callback - 未割り当てのコントローラーで参加ボタンが押されたときに呼ばれる
     */
    onJoinRequest(callback) {
      this.joinCallbacks.push(callback);
    }

    /**
     * @param {object} controller - ControllerRef
     * @returns {InputState} そのコントローラーの入力(current が PlayerInput)
     */
    stateFor(controller) {
      let state = this.states.get(controller);
      if (!state) {
        state = new InputState.InputState();
        this.states.set(controller, state);
      }
      return state;
    }

    /** 毎フレーム、ゲームの update の先頭で呼ぶ。全コントローラーの入力を読み、参加要求を通知する */
    poll() {
      const requests = this.joinRequests;
      requests.length = 0;

      for (const scheme of SCHEMES) {
        const controller = this.keyboard[scheme];
        const state = this.stateFor(controller);
        state.advance();
        InputState.readKeyboard(this.pressed, scheme, state.current);
        this.checkJoin(controller, state, InputState.isJoinPressed(this.pressed, scheme));
      }

      this.pollGamepads();
      for (const controller of this.gamepads) {
        const state = this.stateFor(controller);
        if (!controller.connected) {
          state.reset();   // 切断: 入力なし。B を押したまま外れても、ポーションの「離した」とみなさない
          continue;
        }
        state.advance();
        InputState.readGamepad(controller.pad, state.current);
        this.checkJoin(controller, state, InputState.isGamepadJoinPressed(controller.pad));
      }

      // コールバックでゲームが開始・参加処理をするため、全コントローラーを読み終えてから通知する
      for (const controller of requests) {
        for (const callback of this.joinCallbacks) callback(controller);
      }
    }

    checkJoin(controller, state, pressedNow) {
      if (state.joinEdge(pressedNow) && !this.options.isAssigned(controller))
        this.joinRequests.push(controller);
    }

    /** 接続中のゲームパッドを、既存の割り当て(ControllerRef)に対応づける */
    pollGamepads() {
      const pads = this.readGamepads();
      for (const controller of this.gamepads) {
        controller.connected = false;
        controller.pad = null;
      }
      // 2回に分ける: 先に index が同じものを全て接続済みにしてから、残りを id で探す
      // (まだ処理していない接続中のパッドの割り当てを、id が同じ別のパッドが横取りしないように)
      for (let pass = 0; pass < 2; pass++) {
        for (let n = 0; n < pads.length; n++) {
          const pad = pads[n];
          if (!pad) continue;
          if (pad.mapping !== 'standard') {   // ボタン番号が標準配置で決まるものだけ対応する(理由が分かるよう1回だけ警告)
            this.warnUnsupported(pad);
            continue;
          }
          if (this.isConnected(pad)) continue;
          let controller = InputState.findGamepadRef(this.gamepads, pad);
          if (pass === 0 && (!controller || controller.index !== pad.index)) continue;
          if (!controller) {
            controller = { kind: 'gamepad', id: pad.id, index: pad.index, connected: false, pad: null };
            this.gamepads.push(controller);
          }
          controller.id = pad.id;
          controller.index = pad.index;
          controller.connected = true;
          controller.pad = pad;
        }
      }
    }

    warnUnsupported(pad) {
      this.unsupportedWarned = this.unsupportedWarned || {};
      if (!this.unsupportedWarned[pad.id]) {
        this.unsupportedWarned[pad.id] = true;
        console.warn('Gamepad without the standard mapping is ignored:', pad.id);
      }
    }

    isConnected(pad) {
      for (const controller of this.gamepads) {
        if (controller.pad === pad) return true;
      }
      return false;
    }

    readGamepads() {
      try {
        return this.options.getGamepads() || [];
      }
      catch (err) {
        // 安全でないコンテキストなど、Gamepad API が使えない環境ではキーボードだけで動かす(警告は1回だけ)
        if (!this.gamepadWarned) {
          this.gamepadWarned = true;
          console.warn('Gamepad API is not available, keyboard only:', err.message);
        }
        return [];
      }
    }

    /** 全コントローラーの前回値を今回値に揃える(playing への復帰時。停止中に離したポーションを発動させない) */
    syncAll() {
      for (const state of this.states.values()) state.sync();
    }

    /** 全入力を離した状態にする(フォーカス喪失)。ポーションを押したままでも発動しない */
    reset() {
      this.pressed = {};
      for (const state of this.states.values()) state.reset();
    }
  }

  return InputManager;
});
