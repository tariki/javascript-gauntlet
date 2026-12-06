/**
 * Coop.ScoreboardState: スコアボードの枠の状態と、通知の表示時間の判定(機能設計書の Scoreboard、PRD F5)。
 * DOM には触れない。gauntlet.js の Scoreboard が結果をクラスと文言に反映する。
 */
(function(root, factory) {
  'use strict';
  if (typeof module !== 'undefined' && module.exports)
    module.exports = factory();
  else
    (root.Coop = root.Coop || {}).ScoreboardState = factory();
})(this, function() {
  'use strict';

  /** 枠の状態 */
  const SLOT = Object.freeze({
    NONE: 'none',               // 未参加(メニュー。既存の「PRESS N TO START」を表示)
    JOIN: 'join',               // 未参加(ローカルのゲーム中)
    WAITING: 'waiting',         // 未参加(オンラインのゲーム中。F6)
    PLAYING: 'playing',
    SPECTATING: 'spectating',
  });

  /** 状態ごとの枠のクラス(`active` は既存の値表示の規則)と `.status` の文言 */
  const VIEW = Object.freeze({
    none: Object.freeze({ classes: [], status: '' }),
    join: Object.freeze({ classes: ['join'], status: 'PRESS START' }),
    waiting: Object.freeze({ classes: ['waiting'], status: 'WAITING' }),
    playing: Object.freeze({ classes: ['active'], status: '' }),
    spectating: Object.freeze({ classes: ['active', 'spectating'], status: 'SPECTATING' }),
  });

  /** Scoreboard が付け外しするクラスの全て */
  const CLASSES = Object.freeze(['active', 'spectating', 'join', 'waiting']);

  /** 通知の文言 */
  const NOTICE = Object.freeze({ EXTRA_LIFE: 'EXTRA LIFE!' });

  /** 画面の種類 */
  const MODE = Object.freeze({ MENU: 'menu', LOCAL: 'local', ONLINE: 'online' });

  /**
   * @param {{joined: boolean, spectating: boolean}} player
   * @param {string} mode - MODE のいずれか
   * @returns {string} SLOT のいずれか
   */
  function slotState(player, mode) {
    if (player.joined) return player.spectating ? SLOT.SPECTATING : SLOT.PLAYING;
    if (mode === MODE.LOCAL) return SLOT.JOIN;
    if (mode === MODE.ONLINE) return SLOT.WAITING;
    return SLOT.NONE;
  }

  /** 一定フレームだけ表示する通知(「EXTRA LIFE!」)。新しい通知は前の通知を置き換える */
  class Notice {
    constructor() {
      this.text = null;
      this.frames = 0;
    }

    show(text, frames) {
      this.text = text;
      this.frames = frames;
    }

    /** 毎フレーム呼ぶ。表示が終わったら text を null にする */
    tick() {
      if (this.frames > 0 && --this.frames === 0) this.text = null;
    }

    clear() {
      this.text = null;
      this.frames = 0;
    }
  }

  return { SLOT, VIEW, CLASSES, MODE, NOTICE, slotState, Notice };
});
